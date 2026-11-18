import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import type {
  EvSlot,
  EvSlotInput,
  GridConfig,
  GridStateSnapshot,
  GridTelemetryPoint,
  SlotPowerHistoryPoint,
  SlotStatus,
  SystemStatus,
} from './src/types/grid.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_HISTORY_POINTS = 40;
const TICK_INTERVAL_MS = 1500;

const KWH_PER_KM = 0.18;

interface InternalSlotState {
  id: 1 | 2 | 3 | 4;
  label: string;
  connected: boolean;
  vehicleName: string;
  currentSoc: number;
  distanceNeededKm: number;
  batteryCapacityKwh: number;
  maxChargerKw: number;
  departureTimeIso: string | null;
  history: SlotPowerHistoryPoint[];
}

const config: GridConfig = {
  transformerLimitKw: 90,
  coordinationEnabled: true,
  loadSpikeActive: false,
  baseLoadBaselineKw: 20,
  fluctuationEnabled: true,
};

let tickCounter = 0;
let currentBaseLoadKw = config.baseLoadBaselineKw;
const telemetryHistory: GridTelemetryPoint[] = [];

function formatTimeLabel(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function computeTargetSoc(currentSoc: number, distanceKm: number, capacityKwh: number): number {
  const neededKwh = distanceKm * KWH_PER_KM;
  const addedSoc = (neededKwh / Math.max(1, capacityKwh)) * 100;
  return round1(Math.min(100, currentSoc + addedSoc));
}

function createInitialSlots(): InternalSlotState[] {
  const now = Date.now();
  return [
    {
      id: 1,
      label: 'Bay 01',
      connected: true,
      vehicleName: 'Tesla Model 3 LR',
      currentSoc: 35,
      distanceNeededKm: 190,
      batteryCapacityKwh: 75,
      maxChargerKw: 22,
      departureTimeIso: new Date(now + 105 * 60_000).toISOString(),
      history: [],
    },
    {
      id: 2,
      label: 'Bay 02',
      connected: true,
      vehicleName: 'Hyundai Ioniq 5',
      currentSoc: 40,
      distanceNeededKm: 140,
      batteryCapacityKwh: 77,
      maxChargerKw: 22,
      departureTimeIso: new Date(now + 145 * 60_000).toISOString(),
      history: [],
    },
    {
      id: 3,
      label: 'Bay 03',
      connected: true,
      vehicleName: 'Rivian R1S',
      currentSoc: 50,
      distanceNeededKm: 115,
      batteryCapacityKwh: 105,
      maxChargerKw: 22,
      departureTimeIso: new Date(now + 240 * 60_000).toISOString(),
      history: [],
    },
    {
      id: 4,
      label: 'Bay 04',
      connected: false,
      vehicleName: '',
      currentSoc: 25,
      distanceNeededKm: 120,
      batteryCapacityKwh: 75,
      maxChargerKw: 22,
      departureTimeIso: null,
      history: [],
    },
  ];
}

let slotsState: InternalSlotState[] = createInitialSlots();

/**
 * Computes feeder base load from manual 0-100 kW setpoint plus optional live fluctuation.
 */
function sampleBaseLoadKw(step: number): number {
  const ripple = config.fluctuationEnabled
    ? Math.sin(step * 0.32) * 2.2 + Math.cos(step * 0.17) * 1.3
    : 0;
  const spikeOffset = config.loadSpikeActive ? 32 : 0;
  return round1(Math.min(132, Math.max(0, config.baseLoadBaselineKw + ripple + spikeOffset)));
}

/**
 * Core Priority Power Distribution Engine:
 * Evaluates each connected EV's energy deficit, departure deadline slack, and urgency score.
 * When total uncoordinated demand exceeds transformer safe limit, throttles low-urgency bays
 * to protect urgent departures while keeping total substation load <= transformerLimitKw.
 */
function evaluateAndAllocate(nowDate: Date): {
  computedSlots: EvSlot[];
  baseLoadKw: number;
  headroomKw: number;
  totalCoordinatedEvKw: number;
  totalUncoordinatedEvKw: number;
  overloadActive: boolean;
} {
  const nowMs = nowDate.getTime();
  const baseLoadKw = currentBaseLoadKw;
  const headroomKw = round1(Math.max(0, config.transformerLimitKw - baseLoadKw));

  interface WorkingSlot {
    raw: InternalSlotState;
    minutesRemaining: number;
    energyNeededKwh: number;
    minRequiredKw: number;
    requestedKw: number;
    urgencyScore: number;
    allocatedKw: number;
    priorityRank: number | null;
  }

  const working: WorkingSlot[] = slotsState.map((s) => {
    if (!s.connected || !s.departureTimeIso) {
      return {
        raw: s,
        minutesRemaining: 0,
        energyNeededKwh: 0,
        minRequiredKw: 0,
        requestedKw: 0,
        urgencyScore: 0,
        allocatedKw: 0,
        priorityRank: null,
      };
    }

    const depMs = new Date(s.departureTimeIso).getTime();
    const minutesRemaining = Math.max(1, Math.round((depMs - nowMs) / 60_000));
    const maxDeliverableToFullKwh = ((100 - s.currentSoc) / 100) * s.batteryCapacityKwh;
    const distanceEnergyKwh = Math.max(0, s.distanceNeededKm) * KWH_PER_KM;
    const energyNeededKwh = round2(Math.min(maxDeliverableToFullKwh, distanceEnergyKwh));
    const targetSoc = computeTargetSoc(s.currentSoc, s.distanceNeededKm, s.batteryCapacityKwh);
    const socDeficit = Math.max(0, targetSoc - s.currentSoc);

    if (energyNeededKwh <= 0.05) {
      return {
        raw: s,
        minutesRemaining,
        energyNeededKwh: 0,
        minRequiredKw: 0,
        requestedKw: 0,
        urgencyScore: 0,
        allocatedKw: 0,
        priorityRank: null,
      };
    }

    const hoursRemaining = Math.max(1 / 60, minutesRemaining / 60);
    const minRequiredKw = round1(energyNeededKwh / hoursRemaining);
    // Uncoordinated charger pulls its maximum rated power (tapers lightly only near target)
    const taperFactor = socDeficit < 4 ? Math.max(0.35, socDeficit / 4) : 1;
    const requestedKw = round1(Math.min(s.maxChargerKw, Math.max(1.4, s.maxChargerKw * taperFactor)));

    // Urgency combines deadline proximity and required power intensity
    const deadlinePressure = 180 / Math.max(10, minutesRemaining);
    const powerIntensity = minRequiredKw / Math.max(1, s.maxChargerKw);
    const urgencyScore = round1(powerIntensity * 65 + deadlinePressure * 35);

    return {
      raw: s,
      minutesRemaining,
      energyNeededKwh,
      minRequiredKw,
      requestedKw,
      urgencyScore,
      allocatedKw: requestedKw,
      priorityRank: null,
    };
  });

  const activeSlots = working
    .filter((w) => w.raw.connected && w.requestedKw > 0)
    .sort((a, b) => b.urgencyScore - a.urgencyScore);

  activeSlots.forEach((slot, idx) => {
    slot.priorityRank = idx + 1;
  });

  const totalUncoordinatedEvKw = round1(
    activeSlots.reduce((sum, s) => sum + s.requestedKw, 0)
  );
  const overloadActive = baseLoadKw + totalUncoordinatedEvKw > config.transformerLimitKw;

  if (config.coordinationEnabled && overloadActive) {
    let remainingHeadroom = headroomKw;

    // Pass 1: Allocate minimum required power (or pro-rata urgent share) in priority order
    // while leaving a small 1.4 kW floor for connected lower-priority vehicles if headroom allows.
    const trickleReservePerOther = 1.4;

    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      const remainingOthers = activeSlots.length - 1 - i;
      const reserveForRest = Math.min(remainingHeadroom * 0.25, remainingOthers * trickleReservePerOther);
      const usableHeadroom = Math.max(0, remainingHeadroom - reserveForRest);

      // Priority slot wants at least minRequiredKw (capped at requestedKw), plus buffer if tight
      const desiredProtectedKw = Math.min(
        slot.requestedKw,
        Math.max(trickleReservePerOther, slot.minRequiredKw * 1.05)
      );

      const grant = round1(Math.min(usableHeadroom, desiredProtectedKw));
      slot.allocatedKw = grant;
      remainingHeadroom = round1(Math.max(0, remainingHeadroom - grant));
    }

    // Pass 2: Distribute any leftover headroom in priority order up to requestedKw
    if (remainingHeadroom > 0.1) {
      for (const slot of activeSlots) {
        if (remainingHeadroom <= 0.1) break;
        const gap = round1(Math.max(0, slot.requestedKw - slot.allocatedKw));
        if (gap > 0) {
          const bonus = round1(Math.min(gap, remainingHeadroom));
          slot.allocatedKw = round1(slot.allocatedKw + bonus);
          remainingHeadroom = round1(Math.max(0, remainingHeadroom - bonus));
        }
      }
    }
  }

  const totalCoordinatedEvKw = round1(
    activeSlots.reduce((sum, s) => sum + s.allocatedKw, 0)
  );

  const computedSlots: EvSlot[] = working.map((w) => {
    const s = w.raw;
    const targetSoc = computeTargetSoc(s.currentSoc, s.distanceNeededKm, s.batteryCapacityKwh);
    if (!s.connected) {
      return {
        id: s.id,
        label: s.label,
        connected: false,
        status: 'empty',
        vehicleName: '',
        currentSoc: s.currentSoc,
        targetSoc,
        distanceNeededKm: s.distanceNeededKm,
        batteryCapacityKwh: s.batteryCapacityKwh,
        maxChargerKw: s.maxChargerKw,
        departureTimeIso: null,
        minutesRemaining: 0,
        energyNeededKwh: 0,
        minRequiredKw: 0,
        requestedKw: 0,
        allocatedKw: 0,
        priorityScore: 0,
        priorityRank: null,
        projectedSocAtDeparture: s.currentSoc,
        deadlineRisk: false,
        shortfallKwh: 0,
        history: s.history,
      };
    }

    if (w.energyNeededKwh <= 0.05) {
      return {
        id: s.id,
        label: s.label,
        connected: true,
        status: 'completed',
        vehicleName: s.vehicleName,
        currentSoc: round1(s.currentSoc),
        targetSoc,
        distanceNeededKm: round1(s.distanceNeededKm),
        batteryCapacityKwh: s.batteryCapacityKwh,
        maxChargerKw: s.maxChargerKw,
        departureTimeIso: s.departureTimeIso,
        minutesRemaining: w.minutesRemaining,
        energyNeededKwh: 0,
        minRequiredKw: 0,
        requestedKw: 0,
        allocatedKw: 0,
        priorityScore: 0,
        priorityRank: null,
        projectedSocAtDeparture: round1(s.currentSoc),
        deadlineRisk: false,
        shortfallKwh: 0,
        history: s.history,
      };
    }

    const hoursLeft = w.minutesRemaining / 60;
    const deliverableKwh = w.allocatedKw * hoursLeft;
    const shortfallKwh = round2(Math.max(0, w.energyNeededKwh - deliverableKwh));
    const projectedSoc = round1(
      Math.min(100, s.currentSoc + (deliverableKwh / s.batteryCapacityKwh) * 100)
    );

    const deadlineRisk = shortfallKwh > 0.4 || w.minRequiredKw > s.maxChargerKw + 0.1;
    const isThrottled = w.allocatedKw < w.requestedKw - 0.5;

    let status: SlotStatus = 'charging_full';
    if (deadlineRisk) {
      status = 'at_risk';
    } else if (isThrottled) {
      status = 'throttled';
    }

    return {
      id: s.id,
      label: s.label,
      connected: true,
      status,
      vehicleName: s.vehicleName,
      currentSoc: round1(s.currentSoc),
      targetSoc,
      distanceNeededKm: round1(s.distanceNeededKm),
      batteryCapacityKwh: s.batteryCapacityKwh,
      maxChargerKw: s.maxChargerKw,
      departureTimeIso: s.departureTimeIso,
      minutesRemaining: w.minutesRemaining,
      energyNeededKwh: w.energyNeededKwh,
      minRequiredKw: w.minRequiredKw,
      requestedKw: w.requestedKw,
      allocatedKw: w.allocatedKw,
      priorityScore: w.urgencyScore,
      priorityRank: w.priorityRank,
      projectedSocAtDeparture: projectedSoc,
      deadlineRisk,
      shortfallKwh,
      history: s.history,
    };
  });

  return {
    computedSlots,
    baseLoadKw,
    headroomKw,
    totalCoordinatedEvKw,
    totalUncoordinatedEvKw,
    overloadActive,
  };
}

function advanceSimulationTick(nowDate: Date, advanceSoc = true): GridStateSnapshot {
  tickCounter += 1;
  currentBaseLoadKw = sampleBaseLoadKw(tickCounter);

  const evalResult = evaluateAndAllocate(nowDate);
  const timeLabel = formatTimeLabel(nowDate);
  const timestamp = nowDate.toISOString();

  // Advance battery SoC & reduce remaining distance needed smoothly
  if (advanceSoc) {
    const dtHours = (TICK_INTERVAL_MS / 1000 / 3600) * 12;
    for (const computed of evalResult.computedSlots) {
      const targetRaw = slotsState.find((s) => s.id === computed.id);
      if (!targetRaw || !targetRaw.connected) continue;
      if (computed.allocatedKw > 0 && targetRaw.distanceNeededKm > 0 && targetRaw.currentSoc < 100) {
        const addedKwh = computed.allocatedKw * dtHours;
        const deltaSoc = (addedKwh / targetRaw.batteryCapacityKwh) * 100;
        const coveredKm = addedKwh / KWH_PER_KM;
        targetRaw.currentSoc = Math.min(100, targetRaw.currentSoc + deltaSoc);
        targetRaw.distanceNeededKm = Math.max(0, targetRaw.distanceNeededKm - coveredKm);
      }
    }
  }

  // Record per-slot before/after overload history
  for (const computed of evalResult.computedSlots) {
    const targetRaw = slotsState.find((s) => s.id === computed.id);
    if (!targetRaw) continue;
    const point: SlotPowerHistoryPoint = {
      timestamp,
      timeLabel,
      beforeOverloadKw: computed.connected ? computed.requestedKw : 0,
      afterOverloadKw: computed.connected ? computed.allocatedKw : 0,
      gridOverloaded: evalResult.overloadActive,
      soc: round1(targetRaw.currentSoc),
    };
    targetRaw.history.push(point);
    if (targetRaw.history.length > MAX_HISTORY_POINTS) {
      targetRaw.history.shift();
    }
  }

  // Record substation telemetry
  const totalCoordinatedKw = round1(evalResult.baseLoadKw + evalResult.totalCoordinatedEvKw);
  const totalUncoordinatedKw = round1(evalResult.baseLoadKw + evalResult.totalUncoordinatedEvKw);

  telemetryHistory.push({
    timestamp,
    timeLabel,
    baseLoadKw: evalResult.baseLoadKw,
    coordinatedEvKw: evalResult.totalCoordinatedEvKw,
    uncoordinatedEvKw: evalResult.totalUncoordinatedEvKw,
    totalCoordinatedKw,
    totalUncoordinatedKw,
    transformerLimitKw: config.transformerLimitKw,
    headroomKw: evalResult.headroomKw,
    overloadTriggered: evalResult.overloadActive,
  });
  if (telemetryHistory.length > MAX_HISTORY_POINTS) {
    telemetryHistory.shift();
  }

  return buildSnapshot(nowDate, evalResult);
}

function buildSnapshot(
  nowDate = new Date(),
  precomputed?: ReturnType<typeof evaluateAndAllocate>
): GridStateSnapshot {
  const evalResult = precomputed ?? evaluateAndAllocate(nowDate);
  const { computedSlots, baseLoadKw, headroomKw, totalCoordinatedEvKw, totalUncoordinatedEvKw, overloadActive } =
    evalResult;

  const totalCoordinatedGridKw = round1(baseLoadKw + totalCoordinatedEvKw);
  const totalUncoordinatedGridKw = round1(baseLoadKw + totalUncoordinatedEvKw);
  const peakShavedKw = round1(Math.max(0, totalUncoordinatedGridKw - totalCoordinatedGridKw));
  const utilizationPct = round1((totalCoordinatedGridKw / config.transformerLimitKw) * 100);
  const uncoordinatedUtilizationPct = round1(
    (totalUncoordinatedGridKw / config.transformerLimitKw) * 100
  );

  const connectedSlots = computedSlots.filter((s) => s.connected);
  const throttledSlots = computedSlots.filter((s) => s.status === 'throttled');
  const atRiskSlots = computedSlots.filter((s) => s.deadlineRisk);

  let systemStatus: SystemStatus = 'nominal';
  let warningMessage: string | null = null;

  if (overloadActive && !config.coordinationEnabled) {
    systemStatus = 'critical_overload';
    warningMessage = `Critical overload: Uncoordinated EV charging (${totalUncoordinatedGridKw} kW) exceeds the ${config.transformerLimitKw} kW transformer limit.`;
  } else if (atRiskSlots.length > 0 && overloadActive) {
    systemStatus = 'at_risk';
    const bayNames = atRiskSlots.map((s) => s.label).join(', ');
    warningMessage = `At risk: Grid threshold exceeded — some vehicles may charge slowly due to overload (${throttledSlots.length + atRiskSlots.length} bay(s) curtailed). ${bayNames} cannot meet target departure capacity.`;
  } else if (overloadActive) {
    systemStatus = 'mitigating';
    warningMessage = `At risk: Grid demand crossed the ${config.transformerLimitKw} kW threshold. Some vehicles may charge slowly due to overload while priority coordination protects urgent departures.`;
  } else if (atRiskSlots.length > 0) {
    systemStatus = 'at_risk';
    const bayNames = atRiskSlots.map((s) => s.label).join(', ');
    warningMessage = `Departure risk: ${bayNames} cannot reach target charge before departure even at maximum bay power.`;
  }

  return {
    updatedAt: nowDate.toISOString(),
    config: { ...config },
    metrics: {
      baseLoadKw,
      headroomKw,
      totalCoordinatedEvKw,
      totalUncoordinatedEvKw,
      totalCoordinatedGridKw,
      totalUncoordinatedGridKw,
      peakShavedKw,
      utilizationPct,
      uncoordinatedUtilizationPct,
      overloadActive,
      throttledSlotsCount: throttledSlots.length,
      atRiskSlotsCount: atRiskSlots.length,
      connectedSlotsCount: connectedSlots.length,
    },
    systemStatus,
    warningMessage,
    slots: computedSlots,
    telemetry: [...telemetryHistory],
  };
}

// Pre-seed 24 historical ticks showing realistic baseline + a brief earlier load wave
function seedInitialHistory() {
  const nowMs = Date.now();
  const totalSeedTicks = 24;
  for (let i = totalSeedTicks; i >= 1; i--) {
    const tickTime = new Date(nowMs - i * TICK_INTERVAL_MS);
    // Simulate a brief baseline peak in ticks 10..16 so initial chart displays before/after behavior
    config.loadSpikeActive = i >= 8 && i <= 14;
    advanceSimulationTick(tickTime, false);
  }
  config.loadSpikeActive = false;
  advanceSimulationTick(new Date(nowMs), false);
}

seedInitialHistory();

const sseClients = new Set<Response>();

function broadcastSnapshot(snapshot: GridStateSnapshot) {
  const payload = `data: ${JSON.stringify(snapshot)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

setInterval(() => {
  const snapshot = advanceSimulationTick(new Date(), true);
  broadcastSnapshot(snapshot);
}, TICK_INTERVAL_MS);

async function startServer() {
  const app = express();

  // CORS middleware so external/separated frontend branches connect seamlessly
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'voltgrid-dispatch-backend', timestamp: new Date().toISOString() });
  });

  app.get('/api/grid/state', (_req: Request, res: Response) => {
    res.json(buildSnapshot());
  });

  app.get('/api/grid/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
    res.write(`data: ${JSON.stringify(buildSnapshot())}\n\n`);

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  const handleConnectSlot = (req: Request, res: Response) => {
    const slotId = Number(req.params.slotId);
    const slot = slotsState.find((s) => s.id === slotId);
    if (!slot) {
      res.status(404).json({ error: `Slot ${slotId} not found. Valid slots: 1-4.` });
      return;
    }

    const body = req.body as Partial<EvSlotInput>;
    const currentSoc = Math.min(99, Math.max(0, Number(body.currentSoc ?? 25)));
    const distanceNeededKm = Math.min(800, Math.max(1, Number(body.distanceNeededKm ?? 120)));
    const batteryCapacityKwh = Math.min(200, Math.max(20, Number(body.batteryCapacityKwh ?? 75)));
    const maxChargerKw = Math.min(100, Math.max(3.7, Number(body.maxChargerKw ?? 22)));
    const vehicleName =
      typeof body.vehicleName === 'string' && body.vehicleName.trim().length > 0
        ? body.vehicleName.trim().slice(0, 48)
        : `EV Unit 0${slotId}`;

    let departureTimeIso = body.departureTimeIso;
    if (!departureTimeIso || Number.isNaN(new Date(departureTimeIso).getTime())) {
      departureTimeIso = new Date(Date.now() + 90 * 60_000).toISOString();
    }

    slot.connected = true;
    slot.vehicleName = vehicleName;
    slot.currentSoc = currentSoc;
    slot.distanceNeededKm = distanceNeededKm;
    slot.batteryCapacityKwh = batteryCapacityKwh;
    slot.maxChargerKw = maxChargerKw;
    slot.departureTimeIso = departureTimeIso;

    const snapshot = advanceSimulationTick(new Date(), false);
    broadcastSnapshot(snapshot);
    res.json(snapshot);
  };

  app.put('/api/slots/:slotId', handleConnectSlot);
  app.post('/api/slots/:slotId/connect', handleConnectSlot);

  app.delete('/api/slots/:slotId', (req: Request, res: Response) => {
    const slotId = Number(req.params.slotId);
    const slot = slotsState.find((s) => s.id === slotId);
    if (!slot) {
      res.status(404).json({ error: `Slot ${slotId} not found.` });
      return;
    }

    slot.connected = false;
    slot.vehicleName = '';
    slot.departureTimeIso = null;

    const snapshot = advanceSimulationTick(new Date(), false);
    broadcastSnapshot(snapshot);
    res.json(snapshot);
  });

  app.patch('/api/grid/config', (req: Request, res: Response) => {
    const body = req.body as Partial<GridConfig>;
    if (typeof body.transformerLimitKw === 'number' && !Number.isNaN(body.transformerLimitKw)) {
      config.transformerLimitKw = Math.min(200, Math.max(40, body.transformerLimitKw));
    }
    if (typeof body.coordinationEnabled === 'boolean') {
      config.coordinationEnabled = body.coordinationEnabled;
    }
    if (typeof body.loadSpikeActive === 'boolean') {
      config.loadSpikeActive = body.loadSpikeActive;
    }
    if (typeof body.fluctuationEnabled === 'boolean') {
      config.fluctuationEnabled = body.fluctuationEnabled;
    }
    if (typeof body.baseLoadBaselineKw === 'number' && !Number.isNaN(body.baseLoadBaselineKw)) {
      config.baseLoadBaselineKw = Math.min(100, Math.max(0, body.baseLoadBaselineKw));
    }

    const snapshot = advanceSimulationTick(new Date(), false);
    broadcastSnapshot(snapshot);
    res.json(snapshot);
  });

  app.post('/api/grid/reset', (_req: Request, res: Response) => {
    config.transformerLimitKw = 90;
    config.coordinationEnabled = true;
    config.loadSpikeActive = false;
    config.baseLoadBaselineKw = 20;
    config.fluctuationEnabled = true;
    slotsState = createInitialSlots();
    telemetryHistory.length = 0;
    seedInitialHistory();
    const snapshot = buildSnapshot();
    broadcastSnapshot(snapshot);
    res.json(snapshot);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VoltGrid Dispatch server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
