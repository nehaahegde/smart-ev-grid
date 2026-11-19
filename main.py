"""
VoltSync backend (FastAPI) - wraps dispatch.py.

Run:   uvicorn main:app --reload
Docs:  http://127.0.0.1:8000/docs
"""
import asyncio
from contextlib import asynccontextmanager
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import grid_api
from dispatch import (CAPACITY_KW, dispatch, make_ev, snapshot, tick)

NORMAL_LOAD_KW = 20      # background building load
SURGE_LOAD_KW = 66       # load during a simulated surge
MAX_SLOTS = 4             # 4 charging slots in the demo
SIM_MINUTES_PER_TICK = 1  # 1 real second = 1 simulated minute
TICK_SECONDS = 1.0

# ---------------- in-memory state ----------------
state = {
    "evs": [],
    "base_load": NORMAL_LOAD_KW,
    "surge": False,
    "policy": "hybrid",
    "sim_minutes": 0,
    "running": True,
    "total_kw": NORMAL_LOAD_KW,
    "history": [],        # last points for the load chart
    "next_id": 1,
}


def load_demo_riders():
    """3 riders preloaded, slot 4 left empty so you can demo a live entry."""
    riders = [("EV-1", 60, 3), ("EV-2", 180, 4.9), ("EV-3", 80, 10)]
    state["evs"] = []
    for i, (ev_id, km, hrs) in enumerate(riders, start=1):
        ev = make_ev(ev_id, km=km, hours_left=hrs)
        ev["slot"] = i
        state["evs"].append(ev)
    state["next_id"] = 4


def first_free_slot():
    used = {e["slot"] for e in state["evs"]}
    return next((n for n in range(1, MAX_SLOTS + 1) if n not in used), None)


def step():
    """One simulation step: decide amps, record load, advance time."""
    state["total_kw"] = dispatch(state["evs"], state["base_load"],
                                 policy=state["policy"])
    state["history"].append({"t": state["sim_minutes"],
                             "load_kw": state["total_kw"]})
    state["history"] = state["history"][-120:]
    tick(state["evs"], SIM_MINUTES_PER_TICK)
    state["sim_minutes"] += SIM_MINUTES_PER_TICK


async def sim_loop():
    while True:
        if state["running"]:
            step()
        await asyncio.sleep(TICK_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    load_demo_riders()
    task = asyncio.create_task(sim_loop())
    grid_task = asyncio.create_task(grid_api.loop())   # drives the /api/... frontend contract
    yield
    task.cancel()
    grid_task.cancel()


app = FastAPI(title="VoltSync API", lifespan=lifespan)
app.include_router(grid_api.router)
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])


# ---------------- request models ----------------
class NewEV(BaseModel):
    id: Optional[str] = None
    slot: Optional[int] = Field(default=None, ge=1, le=4,
                                description="Slot 1-4 (omit = first free slot)")
    km: float = Field(gt=0, le=1000, description="Distance rider wants to travel")
    hours_left: float = Field(gt=0, le=48, description="Hours until departure")
    kwh_per_km: float = Field(default=0.15, gt=0, le=1)


class PolicyIn(BaseModel):
    policy: Literal["edf", "lst", "hybrid"]


class SurgeIn(BaseModel):
    active: Optional[bool] = None   # omit to toggle


# ---------------- endpoints ----------------
@app.get("/")
def root():
    return {"service": "VoltSync API", "docs": "/docs"}


def build_slots():
    """Always 4 entries: the car in each slot, or null if empty."""
    snaps = {s["id"]: s for s in snapshot(state["evs"])}
    by_slot = {e["slot"]: snaps[e["id"]] for e in state["evs"]}
    return [{"slot": n, "ev": by_slot.get(n)} for n in range(1, MAX_SLOTS + 1)]


@app.get("/state")
def get_state():
    """Everything the dashboard needs, in one call (poll every 1s)."""
    return {
        "sim_minutes": state["sim_minutes"],
        "capacity_kw": CAPACITY_KW,
        "base_load_kw": state["base_load"],
        "total_kw": state["total_kw"],
        "load_pct": round(100 * state["total_kw"] / CAPACITY_KW),
        "surge": state["surge"],
        "policy": state["policy"],
        "running": state["running"],
        "evs": snapshot(state["evs"]),
        "slots": build_slots(),
        "history": state["history"],
    }


@app.post("/ev")
def add_ev(body: NewEV):
    slot = body.slot or first_free_slot()
    if slot is None:
        raise HTTPException(409, "All 4 slots are occupied")
    if any(e["slot"] == slot for e in state["evs"]):
        raise HTTPException(400, f"Slot {slot} is already occupied")
    ev_id = body.id or f"EV-{state['next_id']}"
    state["next_id"] += 1
    if any(e["id"] == ev_id for e in state["evs"]):
        raise HTTPException(400, f"{ev_id} already exists")
    ev = make_ev(ev_id, body.km, body.hours_left, body.kwh_per_km)
    ev["slot"] = slot
    state["evs"].append(ev)
    return {"added": ev_id, "slot": slot}


@app.delete("/ev/{ev_id}")
def remove_ev(ev_id: str):
    before = len(state["evs"])
    state["evs"] = [e for e in state["evs"] if e["id"] != ev_id]
    if len(state["evs"]) == before:
        raise HTTPException(404, "EV not found")
    return {"removed": ev_id}


@app.delete("/slot/{slot}")
def free_slot(slot: int):
    """Unplug whatever is in this slot."""
    before = len(state["evs"])
    state["evs"] = [e for e in state["evs"] if e["slot"] != slot]
    if len(state["evs"]) == before:
        raise HTTPException(404, f"Slot {slot} is already empty")
    return {"freed": slot}


@app.post("/surge")
def surge(body: SurgeIn = SurgeIn()):
    """Judges' button: simulate a grid load surge (omit body to toggle)."""
    state["surge"] = (not state["surge"]) if body.active is None else body.active
    state["base_load"] = SURGE_LOAD_KW if state["surge"] else NORMAL_LOAD_KW
    return {"surge": state["surge"], "base_load_kw": state["base_load"]}


@app.post("/policy")
def set_policy(body: PolicyIn):
    state["policy"] = body.policy
    return {"policy": state["policy"]}


@app.post("/pause")
def pause(body: SurgeIn = SurgeIn()):
    state["running"] = (not state["running"]) if body.active is None else not body.active
    return {"running": state["running"]}


@app.post("/reset")
def reset():
    """Back to normal load, demo riders, clock at zero."""
    state.update(base_load=NORMAL_LOAD_KW, surge=False, sim_minutes=0,
                 total_kw=NORMAL_LOAD_KW, history=[], running=True)
    load_demo_riders()
    return {"reset": True}
