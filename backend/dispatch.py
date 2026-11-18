"""
VoltSync dispatch (Person A): km-based charging + departure-time priority.

Flow each simulated step:
    dispatch(evs, base_load)  -> decides amps for every car
    tick(evs, minutes)        -> charges cars for that time, updates ETA/status
"""

VOLTAGE = 230       # volts
MIN_A = 10          # floor current
MAX_A = 32          # charger max
CAPACITY_KW = 75    # transformer safe capacity


# ---------- Step 1: unit helpers ----------
def amps_to_kw(a):
    return a * VOLTAGE / 1000


def kw_to_amps(kw):
    return kw * 1000 / VOLTAGE


# ---------- Step 2: km -> energy ----------
def energy_needed(km, kwh_per_km=0.15, buffer=1.10, efficiency=0.90):
    """kWh to draw from the grid so the rider can travel `km`."""
    return km * kwh_per_km * buffer / efficiency


def make_ev(ev_id, km, hours_left, kwh_per_km=0.15):
    return {
        "id": ev_id,
        "km": km,
        "hours_left": hours_left,
        "needed_kwh": round(energy_needed(km, kwh_per_km), 2),
        "delivered_kwh": 0.0,
        "amps": 0.0,
        "status": "WAITING",
    }


# ---------- Step 3: per-car numbers ----------
def remaining_kwh(ev):
    return max(0.0, ev["needed_kwh"] - ev["delivered_kwh"])


def required_amps(ev):
    """Amps needed from now to finish before departure."""
    hours = max(ev["hours_left"], 0.1)
    return min(MAX_A, kw_to_amps(remaining_kwh(ev) / hours))


def eta_hours(ev):
    """Hours to finish at the current amps (None if not charging)."""
    if ev["amps"] <= 0:
        return None
    return remaining_kwh(ev) / amps_to_kw(ev["amps"])


def slack_hours(ev):
    """Slack = time left - time needed at full speed (32A).
    Small or negative slack = car is in danger of missing its deadline."""
    full_speed_h = remaining_kwh(ev) / amps_to_kw(MAX_A)
    return ev["hours_left"] - full_speed_h


CRITICAL_SLACK_H = 0.5   # hybrid: below this, a car jumps the queue


def priority_key(ev, policy):
    """Lower key = served first."""
    if policy == "edf":      # Priority: earliest departure first
        return (ev["hours_left"], ev["slack_h"])
    if policy == "lst":      # Least Slack Time first
        return (ev["slack_h"], ev["hours_left"])
    # hybrid: critical cars (tiny slack) by slack, everyone else by departure
    if ev["slack_h"] <= CRITICAL_SLACK_H:
        return (0, ev["slack_h"])
    return (1, ev["hours_left"])


# ---------- Step 4: priority + least-slack allocation ----------
def dispatch(evs, base_load_kw, capacity_kw=CAPACITY_KW, policy="hybrid"):
    """policy: "edf" (departure priority), "lst" (least slack), "hybrid"."""
    headroom = capacity_kw - base_load_kw
    active = [e for e in evs if e["status"] not in ("DONE", "MISSED")]

    for ev in evs:
        ev["amps"] = 0.0
    for ev in active:
        ev["req_A"] = required_amps(ev)
        ev["slack_h"] = slack_hours(ev)

    ordered = sorted(active, key=lambda e: priority_key(e, policy))

    # Pass 1: floor current, in priority order
    for ev in ordered:
        if amps_to_kw(MIN_A) <= headroom:
            ev["amps"] = MIN_A
            headroom -= amps_to_kw(MIN_A)

    # Pass 2: raise to SLA need, in priority order
    for ev in ordered:
        if ev["amps"] == 0:
            continue
        extra = min(max(ev["req_A"] - ev["amps"], 0),
                    kw_to_amps(max(headroom, 0)))
        ev["amps"] += extra
        headroom -= amps_to_kw(extra)

    # Pass 3: spend leftover toward 32A
    for ev in ordered:
        if ev["amps"] == 0:
            continue
        extra = min(MAX_A - ev["amps"], kw_to_amps(max(headroom, 0)))
        ev["amps"] += extra
        headroom -= amps_to_kw(extra)

    # Status for the dashboard
    for ev in ordered:
        ev["amps"] = round(ev["amps"], 1)
        if ev["amps"] == 0:
            ev["status"] = "PAUSED"
        elif ev["amps"] >= ev["req_A"] - 0.1:
            ev["status"] = "ON TRACK"
        else:
            ev["status"] = "AT RISK"

    total_kw = base_load_kw + sum(amps_to_kw(e["amps"]) for e in evs)
    return round(total_kw, 1)


# ---------- Step 5: time simulation ----------
def tick(evs, minutes=1):
    """Advance time: deliver energy, shrink time left, mark DONE/MISSED."""
    h = minutes / 60
    for ev in evs:
        if ev["status"] in ("DONE", "MISSED"):
            ev["amps"] = 0.0
            continue
        ev["delivered_kwh"] = min(
            ev["needed_kwh"], ev["delivered_kwh"] + amps_to_kw(ev["amps"]) * h)
        ev["hours_left"] = max(0.0, ev["hours_left"] - h)
        if remaining_kwh(ev) < 1e-6:
            ev["status"], ev["amps"] = "DONE", 0.0
        elif ev["hours_left"] <= 0:
            ev["status"], ev["amps"] = "MISSED", 0.0


def snapshot(evs):
    """Clean dict list for the FastAPI /state endpoint."""
    out = []
    for e in evs:
        eta = eta_hours(e)
        out.append({
            "id": e["id"], "km": e["km"], "status": e["status"],
            "amps": e["amps"], "needed_kwh": e["needed_kwh"],
            "delivered_kwh": round(e["delivered_kwh"], 2),
            "progress_pct": round(100 * e["delivered_kwh"] / e["needed_kwh"]),
            "eta_h": None if eta is None else round(eta, 2),
            "hours_left": round(e["hours_left"], 2),
            "slack_h": round(e.get("slack_h", 0), 2),
        })
    return out


# ---------- Quick test: compare policies ----------
if __name__ == "__main__":
    def fleet():
        return [make_ev("A-leaves-soon", km=60, hours_left=3),
                make_ev("B-tight-slack", km=180, hours_left=4.9),
                make_ev("C-relaxed", km=80, hours_left=10)]

    for policy in ("edf", "lst", "hybrid"):
        evs = fleet()
        print(f"\n===== POLICY: {policy.upper()} | SURGE base load 66 kW =====")
        dispatch(evs, 66, policy=policy)
        for e in evs:
            print(f'{e["id"]:14s} leaves {e["hours_left"]:>4}h | '
                  f'slack {e["slack_h"]:5.2f}h | {e["amps"]:4.1f}A | {e["status"]}')

        # full run with surge then reset
        evs = fleet()
        base = 20
        for minute in range(0, 600, 5):
            if minute == 30:
                base = 66
            if minute == 90:
                base = 20
            total = dispatch(evs, base, policy=policy)
            assert total <= CAPACITY_KW + 0.1, "Transformer overloaded!"
            tick(evs, 5)
        print("Final:", {e["id"]: e["status"] for e in evs})