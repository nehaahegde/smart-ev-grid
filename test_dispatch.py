from dispatch import *

def test_never_overloads():
    evs = [make_ev(f"EV-{i}", 100, 5) for i in range(4)]
    for policy in ("edf", "lst", "hybrid"):
        total = dispatch(evs, base_load_kw=65, policy=policy)
        assert total <= CAPACITY_KW + 0.1

def test_slack_calculation():
    ev = make_ev("X", km=180, hours_left=4.9)
    ev["slack_h"] = slack_hours(ev)
    assert 0.3 < ev["slack_h"] < 0.6

def test_lst_prefers_low_slack():
    a = make_ev("A", km=60, hours_left=3)      # leaves sooner, lots of slack
    b = make_ev("B", km=180, hours_left=4.9)   # leaves later, tiny slack
    dispatch([a, b], base_load_kw=66, policy="lst")
    assert b["amps"] > a["amps"]

def test_edf_serves_early_departure_first():
    a = make_ev("A", km=60, hours_left=3)
    b = make_ev("B", km=180, hours_left=4.9)
    dispatch([a, b], base_load_kw=66, policy="edf")
    assert a["status"] == "ON TRACK"   # A's need was met first
    assert b["amps"] < b["req_A"]      # B got the leftovers and is short

def test_stops_when_charged():
    evs = [make_ev("EV-1", 40, 5)]
    for _ in range(600):
        dispatch(evs, 20)
        tick(evs, 1)
    assert evs[0]["status"] == "DONE"
    assert abs(evs[0]["delivered_kwh"] - evs[0]["needed_kwh"]) < 0.01