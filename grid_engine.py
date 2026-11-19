"""
grid_engine.py - produces the frontend's GridStateSnapshot (see frontend src/types/grid.ts).

Pure Python (no FastAPI) so it can be tested on its own.
Allocation uses the VoltSync policies from dispatch.py's idea:
  - "edf"    : Priority = earliest departure first
  - "lst"    : Least Slack Time first
  - "hybrid" : departure priority, but cars with tiny slack jump the queue
Three passes (floor -> SLA need -> top-up) so nobody is cut to zero while headroom exists.
"""
import math
from datetime import datetime, timedelta, timezone

from dispatch import energy_needed

TICK_SECONDS = 1.5
SIM_SPEEDUP = 12            # charging advances 12x faster than the wall clock (demo speed)
MAX_HISTORY = 40
KWH_PER_KM = energy_needed(1.0)   # ~0.183 kWh/km (0.15 x 1.10 buffer / 0.90 efficiency)
MIN_FLOOR_KW = 2.3                # same as the 10A floor at 230V
CRITICAL_SLACK_H = 0.5
POLICIES = ("edf", "lst", "hybrid")


def r1(x):
    return math.floor(x * 10 + 0.5) / 10


def r2(x):
    return math.floor(x * 100 + 0.5) / 100


def iso(dt):
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso(text):
    try:
        dt = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def target_soc(current, distance_km, capacity):
    added = (distance_km * KWH_PER_KM / max(1, capacity)) * 100
    return r1(min(100, current + added))


class GridEngine:
    def __init__(self):
        self.reset()

    # ------------------------------------------------------------ setup
    def reset(self):
        self.config = {
            "transformerLimitKw": 90,
            "coordinationEnabled": True,
            "loadSpikeActive": False,
            "baseLoadBaselineKw": 20,
            "fluctuationEnabled": True,
            "policy": "hybrid",
        }
        self.tick_counter = 0
        self.base_load = self.config["baseLoadBaselineKw"]
        self.telemetry = []
        self.slots = self._initial_slots()
        now = datetime.now(timezone.utc)
        for i in range(24, 0, -1):          # pre-seed a little chart history
            self.config["loadSpikeActive"] = 8 <= i <= 14
            self.tick(now - timedelta(seconds=i * TICK_SECONDS), advance_soc=False)
        self.config["loadSpikeActive"] = False
        self.last = self.tick(now, advance_soc=False)
        return self.last

    def _initial_slots(self):
        now = datetime.now(timezone.utc)

        def slot(i, name, soc, km, cap, mins):
            return {"id": i, "label": f"Bay 0{i}", "connected": name != "",
                    "vehicleName": name, "currentSoc": soc, "distanceNeededKm": km,
                    "batteryCapacityKwh": cap, "maxChargerKw": 22,
                    "departure": now + timedelta(minutes=mins) if mins else None,
                    "history": []}

        return [slot(1, "Tesla Model 3 LR", 35, 190, 75, 105),
                slot(2, "Hyundai Ioniq 5", 40, 140, 77, 145),
                slot(3, "Rivian R1S", 50, 115, 105, 240),
                slot(4, "", 25, 120, 75, 0)]

    # ------------------------------------------------------------ load model
    def _sample_base_load(self):
        c = self.config
        ripple = (math.sin(self.tick_counter * 0.32) * 2.2 +
                  math.cos(self.tick_counter * 0.17) * 1.3) if c["fluctuationEnabled"] else 0
        spike = 32 if c["loadSpikeActive"] else 0
        return r1(min(132, max(0, c["baseLoadBaselineKw"] + ripple + spike)))

    @staticmethod
    def _order(active, policy):
        def key(w):
            if policy == "edf":
                return (w["minutes"], w["slack"])
            if policy == "lst":
                return (w["slack"], w["minutes"])
            if w["slack"] <= CRITICAL_SLACK_H:           # hybrid
                return (0, w["slack"])
            return (1, w["minutes"])
        return sorted(active, key=key)

    # ------------------------------------------------------------ allocation
    def _evaluate(self, now):
        cfg = self.config
        base = self.base_load
        headroom = r1(max(0, cfg["transformerLimitKw"] - base))
        work = []
        for s in self.slots:
            w = {"raw": s, "minutes": 0, "energy": 0.0, "min_kw": 0.0, "req_kw": 0.0,
                 "urgency": 0.0, "alloc": 0.0, "rank": None, "slack": 0.0}
            if s["connected"] and s["departure"]:
                w["minutes"] = max(1, int(math.floor((s["departure"] - now).total_seconds() / 60 + 0.5)))
                max_deliver = (100 - s["currentSoc"]) / 100 * s["batteryCapacityKwh"]
                dist_energy = max(0, s["distanceNeededKm"]) * KWH_PER_KM
                w["energy"] = r2(min(max_deliver, dist_energy))
                if w["energy"] <= 0.05:
                    w["energy"] = 0.0
                else:
                    hours = max(1 / 60, w["minutes"] / 60)
                    w["min_kw"] = r1(w["energy"] / hours)
                    tgt = target_soc(s["currentSoc"], s["distanceNeededKm"], s["batteryCapacityKwh"])
                    deficit = max(0, tgt - s["currentSoc"])
                    taper = max(0.35, deficit / 4) if deficit < 4 else 1
                    mk = s["maxChargerKw"]
                    w["req_kw"] = r1(min(mk, max(1.4, mk * taper)))
                    w["alloc"] = w["req_kw"]
                    pressure = 180 / max(10, w["minutes"])
                    intensity = w["min_kw"] / max(1, mk)
                    w["urgency"] = r1(intensity * 65 + pressure * 35)
                    w["slack"] = hours - w["energy"] / mk       # Least-Slack-Time metric (hours)
            work.append(w)

        active = self._order([w for w in work if w["raw"]["connected"] and w["req_kw"] > 0],
                             cfg["policy"])
        for i, w in enumerate(active):
            w["rank"] = i + 1

        total_unco = r1(sum(w["req_kw"] for w in active))
        overload = base + total_unco > cfg["transformerLimitKw"]

        if cfg["coordinationEnabled"] and overload:
            left = headroom
            for w in active:                      # pass 1: floor so nobody is cut off
                w["alloc"] = 0.0
                floor = min(MIN_FLOOR_KW, w["req_kw"])
                if floor <= left:
                    w["alloc"] = floor
                    left = r1(left - floor)
            for w in active:                      # pass 2: raise to what the deadline needs
                want = min(w["req_kw"], max(w["alloc"], w["min_kw"] * 1.05))
                add = r1(min(max(0, want - w["alloc"]), left))
                w["alloc"] = r1(w["alloc"] + add)
                left = r1(left - add)
            for w in active:                      # pass 3: spend leftover toward max rate
                add = r1(min(max(0, w["req_kw"] - w["alloc"]), left))
                w["alloc"] = r1(w["alloc"] + add)
                left = r1(left - add)

        total_co = r1(sum(w["alloc"] for w in active))
        return work, base, headroom, total_co, total_unco, overload

    # ------------------------------------------------------------ one tick
    def tick(self, now, advance_soc=True):
        self.tick_counter += 1
        self.base_load = self._sample_base_load()
        work, base, headroom, total_co, total_unco, overload = self._evaluate(now)
        label, stamp = now.astimezone().strftime("%H:%M:%S"), iso(now)

        if advance_soc:
            dt_h = TICK_SECONDS / 3600 * SIM_SPEEDUP
            for w in work:
                s = w["raw"]
                if s["connected"] and w["alloc"] > 0 and s["distanceNeededKm"] > 0 and s["currentSoc"] < 100:
                    kwh = w["alloc"] * dt_h
                    s["currentSoc"] = min(100, s["currentSoc"] + kwh / s["batteryCapacityKwh"] * 100)
                    s["distanceNeededKm"] = max(0, s["distanceNeededKm"] - kwh / KWH_PER_KM)

        for w in work:
            s = w["raw"]
            s["history"].append({
                "timestamp": stamp, "timeLabel": label,
                "beforeOverloadKw": w["req_kw"] if s["connected"] else 0,
                "afterOverloadKw": w["alloc"] if s["connected"] else 0,
                "gridOverloaded": overload, "soc": r1(s["currentSoc"])})
            del s["history"][:-MAX_HISTORY]

        self.telemetry.append({
            "timestamp": stamp, "timeLabel": label, "baseLoadKw": base,
            "coordinatedEvKw": total_co, "uncoordinatedEvKw": total_unco,
            "totalCoordinatedKw": r1(base + total_co), "totalUncoordinatedKw": r1(base + total_unco),
            "transformerLimitKw": self.config["transformerLimitKw"], "headroomKw": headroom,
            "overloadTriggered": overload})
        del self.telemetry[:-MAX_HISTORY]

        self.last = self._snapshot(now, work, base, headroom, total_co, total_unco, overload)
        return self.last

    # ------------------------------------------------------------ snapshot
    def _slot_view(self, w):
        s = w["raw"]
        tgt = target_soc(s["currentSoc"], s["distanceNeededKm"], s["batteryCapacityKwh"])
        v = {"id": s["id"], "label": s["label"], "connected": s["connected"], "status": "empty",
             "vehicleName": s["vehicleName"], "currentSoc": r1(s["currentSoc"]), "targetSoc": tgt,
             "distanceNeededKm": r1(s["distanceNeededKm"]), "batteryCapacityKwh": s["batteryCapacityKwh"],
             "maxChargerKw": s["maxChargerKw"],
             "departureTimeIso": iso(s["departure"]) if s["connected"] and s["departure"] else None,
             "minutesRemaining": w["minutes"], "energyNeededKwh": w["energy"], "minRequiredKw": w["min_kw"],
             "requestedKw": w["req_kw"], "allocatedKw": w["alloc"], "priorityScore": w["urgency"],
             "priorityRank": w["rank"], "projectedSocAtDeparture": r1(s["currentSoc"]),
             "deadlineRisk": False, "shortfallKwh": 0, "slackHours": r2(w["slack"]),
             "history": s["history"]}
        if not s["connected"]:
            v["departureTimeIso"] = None
            return v
        if w["energy"] <= 0:
            v["status"] = "completed"
            return v
        deliverable = w["alloc"] * (w["minutes"] / 60)
        shortfall = r2(max(0, w["energy"] - deliverable))
        v["shortfallKwh"] = shortfall
        v["projectedSocAtDeparture"] = r1(min(100, s["currentSoc"] + deliverable / s["batteryCapacityKwh"] * 100))
        v["deadlineRisk"] = shortfall > 0.4 or w["min_kw"] > s["maxChargerKw"] + 0.1
        if v["deadlineRisk"]:
            v["status"] = "at_risk"
        elif w["alloc"] < w["req_kw"] - 0.5:
            v["status"] = "throttled"
        else:
            v["status"] = "charging_full"
        return v

    def _snapshot(self, now, work, base, headroom, total_co, total_unco, overload):
        limit = self.config["transformerLimitKw"]
        slots = [self._slot_view(w) for w in work]
        grid_co, grid_unco = r1(base + total_co), r1(base + total_unco)
        throttled = [s for s in slots if s["status"] == "throttled"]
        at_risk = [s for s in slots if s["deadlineRisk"]]
        status, warn = "nominal", None
        if overload and not self.config["coordinationEnabled"]:
            status = "critical_overload"
            warn = (f"Critical overload: Uncoordinated EV charging ({grid_unco} kW) "
                    f"exceeds the {limit} kW transformer limit.")
        elif at_risk and overload:
            status = "at_risk"
            names = ", ".join(s["label"] for s in at_risk)
            warn = (f"At risk: Grid threshold exceeded - some vehicles may charge slowly due to overload "
                    f"({len(throttled) + len(at_risk)} bay(s) curtailed). {names} cannot meet target departure capacity.")
        elif overload:
            status = "mitigating"
            warn = (f"At risk: Grid demand crossed the {limit} kW threshold. Some vehicles may charge slowly "
                    f"due to overload while priority coordination protects urgent departures.")
        elif at_risk:
            status = "at_risk"
            names = ", ".join(s["label"] for s in at_risk)
            warn = f"Departure risk: {names} cannot reach target charge before departure even at maximum bay power."
        return {
            "updatedAt": iso(now), "config": dict(self.config),
            "metrics": {
                "baseLoadKw": base, "headroomKw": headroom,
                "totalCoordinatedEvKw": total_co, "totalUncoordinatedEvKw": total_unco,
                "totalCoordinatedGridKw": grid_co, "totalUncoordinatedGridKw": grid_unco,
                "peakShavedKw": r1(max(0, grid_unco - grid_co)),
                "utilizationPct": r1(grid_co / limit * 100),
                "uncoordinatedUtilizationPct": r1(grid_unco / limit * 100),
                "overloadActive": overload, "throttledSlotsCount": len(throttled),
                "atRiskSlotsCount": len(at_risk),
                "connectedSlotsCount": len([s for s in slots if s["connected"]])},
            "systemStatus": status, "warningMessage": warn,
            "slots": slots, "telemetry": list(self.telemetry)}

    # ------------------------------------------------------------ commands
    def _refresh(self):
        now = datetime.now(timezone.utc)
        return self.tick(now, advance_soc=False)

    def connect(self, slot_id, body):
        slot = next((s for s in self.slots if s["id"] == slot_id), None)
        if slot is None:
            raise KeyError(f"Slot {slot_id} not found. Valid slots: 1-4.")

        def num(key, default, lo, hi):
            try:
                return min(hi, max(lo, float(body.get(key, default))))
            except (TypeError, ValueError):
                return default

        name = str(body.get("vehicleName") or "").strip()[:48] or f"EV Unit 0{slot_id}"
        dep = parse_iso(body.get("departureTimeIso")) or datetime.now(timezone.utc) + timedelta(minutes=90)
        slot.update(connected=True, vehicleName=name,
                    currentSoc=num("currentSoc", 25, 0, 99),
                    distanceNeededKm=num("distanceNeededKm", 120, 1, 800),
                    batteryCapacityKwh=num("batteryCapacityKwh", 75, 20, 200),
                    maxChargerKw=num("maxChargerKw", 22, 3.7, 100), departure=dep)
        return self._refresh()

    def disconnect(self, slot_id):
        slot = next((s for s in self.slots if s["id"] == slot_id), None)
        if slot is None:
            raise KeyError(f"Slot {slot_id} not found.")
        slot.update(connected=False, vehicleName="", departure=None)
        return self._refresh()

    def patch_config(self, body):
        c = self.config
        if isinstance(body.get("transformerLimitKw"), (int, float)):
            c["transformerLimitKw"] = min(200, max(40, body["transformerLimitKw"]))
        for key in ("coordinationEnabled", "loadSpikeActive", "fluctuationEnabled"):
            if isinstance(body.get(key), bool):
                c[key] = body[key]
        if isinstance(body.get("baseLoadBaselineKw"), (int, float)):
            c["baseLoadBaselineKw"] = min(100, max(0, body["baseLoadBaselineKw"]))
        if body.get("policy") in POLICIES:
            c["policy"] = body["policy"]
        return self._refresh()
