from datetime import datetime, timedelta, timezone
from grid_engine import GridEngine


def run(patch, steps=40):
    e = GridEngine()
    e.patch_config(patch)
    t = datetime.now(timezone.utc)
    for _ in range(steps):
        t += timedelta(seconds=1.5)
        s = e.tick(t, True)
        yield s


def test_coordinated_never_exceeds_transformer_limit():
    for policy in ("edf", "lst", "hybrid"):
        for s in run({"loadSpikeActive": True, "baseLoadBaselineKw": 40, "policy": policy}):
            assert s["metrics"]["totalCoordinatedGridKw"] <= s["config"]["transformerLimitKw"] + 0.2


def test_uncoordinated_overloads_during_spike():
    *_, s = run({"loadSpikeActive": True, "baseLoadBaselineKw": 40, "coordinationEnabled": False})
    assert s["systemStatus"] == "critical_overload"


def test_nobody_cut_to_zero_while_headroom_exists():
    *_, s = run({"loadSpikeActive": True, "baseLoadBaselineKw": 30})
    assert all(x["allocatedKw"] > 0 for x in s["slots"] if x["connected"] and x["status"] != "completed")


def test_connect_and_disconnect_slot():
    e = GridEngine()
    dep = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()
    s = e.connect(4, {"vehicleName": "T", "currentSoc": 20, "distanceNeededKm": 100,
                      "batteryCapacityKwh": 60, "maxChargerKw": 11, "departureTimeIso": dep})
    assert s["slots"][3]["connected"] and s["slots"][3]["energyNeededKwh"] > 0
    assert e.disconnect(4)["slots"][3]["status"] == "empty"
