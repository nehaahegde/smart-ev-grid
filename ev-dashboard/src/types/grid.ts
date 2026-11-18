export type SlotStatus =
  | 'empty'
  | 'charging_full'
  | 'throttled'
  | 'at_risk'
  | 'completed';

export interface SlotPowerHistoryPoint {
  timestamp: string;
  timeLabel: string;
  /** Uncoordinated power draw the vehicle would pull without grid protection (kW) */
  beforeOverloadKw: number;
  /** Coordinated power allocated by the priority algorithm (kW) */
  afterOverloadKw: number;
  /** Whether the substation transformer was in an overload condition at this tick */
  gridOverloaded: boolean;
  /** Vehicle state-of-charge percentage at this tick */
  soc: number;
}

export interface EvSlot {
  id: 1 | 2 | 3 | 4;
  label: string;
  connected: boolean;
  status: SlotStatus;
  vehicleName: string;
  currentSoc: number;
  targetSoc: number;
  distanceNeededKm: number;
  batteryCapacityKwh: number;
  maxChargerKw: number;
  departureTimeIso: string | null;
  minutesRemaining: number;
  energyNeededKwh: number;
  minRequiredKw: number;
  requestedKw: number;
  allocatedKw: number;
  priorityScore: number;
  priorityRank: number | null;
  projectedSocAtDeparture: number;
  deadlineRisk: boolean;
  shortfallKwh: number;
  history: SlotPowerHistoryPoint[];
}

export interface EvSlotInput {
  vehicleName: string;
  currentSoc: number;
  distanceNeededKm: number;
  batteryCapacityKwh?: number;
  maxChargerKw?: number;
  departureTimeIso: string;
}

export interface GridTelemetryPoint {
  timestamp: string;
  timeLabel: string;
  baseLoadKw: number;
  coordinatedEvKw: number;
  uncoordinatedEvKw: number;
  totalCoordinatedKw: number;
  totalUncoordinatedKw: number;
  transformerLimitKw: number;
  headroomKw: number;
  overloadTriggered: boolean;
}

export interface GridConfig {
  transformerLimitKw: number;
  coordinationEnabled: boolean;
  loadSpikeActive: boolean;
  baseLoadBaselineKw: number;
  fluctuationEnabled: boolean;
}

export type SystemStatus =
  | 'nominal'
  | 'mitigating'
  | 'at_risk'
  | 'critical_overload';

export interface GridStateSnapshot {
  updatedAt: string;
  config: GridConfig;
  metrics: {
    baseLoadKw: number;
    headroomKw: number;
    totalCoordinatedEvKw: number;
    totalUncoordinatedEvKw: number;
    totalCoordinatedGridKw: number;
    totalUncoordinatedGridKw: number;
    peakShavedKw: number;
    utilizationPct: number;
    uncoordinatedUtilizationPct: number;
    overloadActive: boolean;
    throttledSlotsCount: number;
    atRiskSlotsCount: number;
    connectedSlotsCount: number;
  };
  systemStatus: SystemStatus;
  warningMessage: string | null;
  slots: EvSlot[];
  telemetry: GridTelemetryPoint[];
}
