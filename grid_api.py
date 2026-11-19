"""
grid_api.py - the REST + SSE contract the React frontend expects:

  GET    /api/health
  GET    /api/grid/state
  GET    /api/grid/stream        (Server-Sent Events, frontend falls back to polling)
  PUT    /api/slots/{id}         connect / update a bay
  DELETE /api/slots/{id}         disconnect a bay
  PATCH  /api/grid/config        transformerLimitKw, coordinationEnabled, loadSpikeActive,
                                 baseLoadBaselineKw, fluctuationEnabled, policy
  POST   /api/grid/reset
"""
import asyncio
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.responses import StreamingResponse

from grid_engine import TICK_SECONDS, GridEngine

router = APIRouter(prefix="/api")
engine = GridEngine()


async def loop():
    """Background simulation: one tick every TICK_SECONDS."""
    while True:
        await asyncio.sleep(TICK_SECONDS)
        engine.tick(datetime.now(timezone.utc), advance_soc=True)


# Handlers are `async def` on purpose: they run on the event loop, so they can
# never interleave with the background tick (no locks needed).
@router.get("/health")
async def health():
    return {"status": "ok", "service": "voltsync-backend"}


@router.get("/grid/state")
async def grid_state():
    return engine.last


@router.get("/grid/stream")
async def grid_stream(request: Request):
    async def events():
        while True:
            if await request.is_disconnected():
                break
            yield f"data: {json.dumps(engine.last)}\n\n"
            await asyncio.sleep(TICK_SECONDS)

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.put("/slots/{slot_id}")
@router.post("/slots/{slot_id}/connect")
async def connect_slot(slot_id: int, body: dict = Body(default={})):
    try:
        return engine.connect(slot_id, body)
    except KeyError as e:
        raise HTTPException(404, str(e))


@router.delete("/slots/{slot_id}")
async def disconnect_slot(slot_id: int):
    try:
        return engine.disconnect(slot_id)
    except KeyError as e:
        raise HTTPException(404, str(e))


@router.patch("/grid/config")
async def patch_config(body: dict = Body(default={})):
    return engine.patch_config(body)


@router.post("/grid/reset")
async def reset():
    return engine.reset()
