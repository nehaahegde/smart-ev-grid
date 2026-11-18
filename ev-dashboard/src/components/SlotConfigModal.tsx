import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  AlertTriangle,
  Trash2,
  BatteryCharging,
  CheckCircle2,
  Gauge,
} from 'lucide-react';
import type { EvSlot, EvSlotInput } from '../types/grid';

interface SlotConfigModalProps {
  slot: EvSlot | null;
  onClose: () => void;
  onSave: (slotId: 1 | 2 | 3 | 4, input: EvSlotInput) => Promise<void>;
  onDisconnect: (slotId: 1 | 2 | 3 | 4) => Promise<void>;
}

const KWH_PER_KM = 0.18;
const DEFAULT_PACK_KWH = 75;
const DEFAULT_BAY_KW = 22;

function toLocalTimeInputValue(isoString: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function timeInputToIso(hhmm: string): string | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [hStr, mStr] = hhmm.split(':');
  const hours = Number(hStr);
  const mins = Number(mStr);
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
  const now = new Date();
  const target = new Date(now);
  target.setHours(hours, mins, 0, 0);
  if (target.getTime() <= now.getTime() + 60_000) {
    target.setDate(target.getDate() + 1);
  }
  return target.toISOString();
}

function formatDepartureClock(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const SlotConfigModal: React.FC<SlotConfigModalProps> = ({
  slot,
  onClose,
  onSave,
  onDisconnect,
}) => {
  const [vehicleName, setVehicleName] = useState('');
  const [currentSocStr, setCurrentSocStr] = useState('');
  const [distanceNeededKmStr, setDistanceNeededKmStr] = useState('');
  const [departureTimeStr, setDepartureTimeStr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Track which slot ID was initialized so live SSE telemetry ticks never wipe user typing
  const initializedSlotIdRef = useRef<number | null>(null);
  const slotId = slot?.id ?? null;

  useEffect(() => {
    if (!slot) {
      initializedSlotIdRef.current = null;
      return;
    }

    if (initializedSlotIdRef.current === slot.id) {
      return;
    }
    initializedSlotIdRef.current = slot.id;

    if (slot.connected) {
      setVehicleName(slot.vehicleName);
      setCurrentSocStr(String(Math.round(slot.currentSoc)));
      setDistanceNeededKmStr(String(Math.max(1, Math.round(slot.distanceNeededKm))));
      setDepartureTimeStr(toLocalTimeInputValue(slot.departureTimeIso));
    } else {
      setVehicleName('');
      setCurrentSocStr('');
      setDistanceNeededKmStr('');
      setDepartureTimeStr('');
    }
    setErrorMsg(null);
  }, [slotId, slot]);

  useEffect(() => {
    if (!slotId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slotId, onClose]);

  const bayCapacityKwh = slot?.batteryCapacityKwh || DEFAULT_PACK_KWH;
  const bayMaxKw = slot?.maxChargerKw || DEFAULT_BAY_KW;

  const parsed = useMemo(() => {
    const currentSoc = Number(currentSocStr);
    const distanceNeededKm = Number(distanceNeededKmStr);
    const depIso = timeInputToIso(departureTimeStr);

    const hasNumbers =
      currentSocStr.trim() !== '' &&
      distanceNeededKmStr.trim() !== '' &&
      Number.isFinite(currentSoc) &&
      Number.isFinite(distanceNeededKm) &&
      depIso !== null;

    if (!hasNumbers || !depIso) {
      return { ready: false as const };
    }

    const minutes = Math.max(
      1,
      Math.round((new Date(depIso).getTime() - Date.now()) / 60_000)
    );
    const maxRoomKwh = ((100 - currentSoc) / 100) * bayCapacityKwh;
    const rawEnergyKwh = Math.max(0, distanceNeededKm) * KWH_PER_KM;
    const energyKwh = Math.min(maxRoomKwh, rawEnergyKwh);
    const equivTargetSoc = Math.min(
      100,
      currentSoc + (rawEnergyKwh / Math.max(1, bayCapacityKwh)) * 100
    );
    const minAvgKw = energyKwh / (minutes / 60);
    const exceedsBayLimit = minAvgKw > bayMaxKw;
    const exceedsBatteryCap = rawEnergyKwh > maxRoomKwh + 0.5;

    return {
      ready: true as const,
      currentSoc,
      distanceNeededKm,
      depIso,
      minutes,
      energyKwh,
      equivTargetSoc,
      minAvgKw,
      exceedsBayLimit,
      exceedsBatteryCap,
    };
  }, [currentSocStr, distanceNeededKmStr, departureTimeStr, bayCapacityKwh, bayMaxKw]);

  if (!slot) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed.ready) {
      setErrorMsg('Please enter current battery %, distance needed (km), and departure time.');
      return;
    }
    if (parsed.currentSoc < 0 || parsed.currentSoc > 99) {
      setErrorMsg('Current battery level must be between 0% and 99%.');
      return;
    }
    if (parsed.distanceNeededKm < 1) {
      setErrorMsg('Distance needed must be at least 1 km.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onSave(slot.id, {
        vehicleName: vehicleName.trim() || `EV Unit 0${slot.id}`,
        currentSoc: parsed.currentSoc,
        distanceNeededKm: parsed.distanceNeededKm,
        batteryCapacityKwh: bayCapacityKwh,
        maxChargerKw: bayMaxKw,
        departureTimeIso: parsed.depIso,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update charging bay');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDisconnect = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onDisconnect(slot.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to disconnect EV');
    } finally {
      setSubmitting(false);
    }
  };

  const socPct = Math.min(100, Math.max(0, slot.currentSoc));
  const targetPct = Math.min(100, Math.max(socPct, slot.targetSoc));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-emerald-950/35 backdrop-blur-[1px] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="slot-modal-title"
    >
      <div
        className="w-full max-w-xl bg-[#f4faf5] border border-emerald-200 rounded-xl shadow-xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header in deep forest green */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 bg-emerald-900 text-emerald-50 border-b border-emerald-800 shrink-0">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-emerald-200">
              <BatteryCharging className="w-3.5 h-3.5" />
              <span>{slot.label}</span>
              {slot.connected && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{slot.vehicleName}</span>
                </>
              )}
              {slot.connected && slot.priorityRank !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Priority #{slot.priorityRank}</span>
                </>
              )}
            </div>
            <h3 id="slot-modal-title" className="text-lg font-semibold text-white mt-0.5">
              {slot.connected ? 'Expanded Bay Telemetry & Settings' : 'Connect EV to Charging Bay'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-emerald-200 hover:text-white hover:bg-emerald-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1">
          {/* Expanded Live Slot Data Section (Shades of Green) */}
          {slot.connected && (
            <div className="px-6 py-4 bg-emerald-100/65 border-b border-emerald-200 flex flex-col gap-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-lg p-2.5">
                  <div className="text-emerald-800">Allocated Power</div>
                  <div className="font-mono font-semibold tabular-nums text-emerald-950 text-sm mt-0.5">
                    {slot.allocatedKw.toFixed(1)} <span className="text-xs font-normal">/ {slot.requestedKw.toFixed(1)} kW</span>
                  </div>
                </div>
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-lg p-2.5">
                  <div className="text-emerald-800">Battery SoC</div>
                  <div className="font-mono font-semibold tabular-nums text-emerald-950 text-sm mt-0.5">
                    {slot.currentSoc.toFixed(0)}% <span className="text-xs font-normal">→ {slot.projectedSocAtDeparture.toFixed(0)}%</span>
                  </div>
                </div>
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-lg p-2.5">
                  <div className="text-emerald-800">Distance / Energy</div>
                  <div className="font-mono font-semibold tabular-nums text-emerald-950 text-sm mt-0.5">
                    {slot.distanceNeededKm.toFixed(0)} km <span className="text-xs font-normal">({slot.energyNeededKwh.toFixed(1)} kWh)</span>
                  </div>
                </div>
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-lg p-2.5">
                  <div className="text-emerald-800">Departure</div>
                  <div className="font-mono font-semibold tabular-nums text-emerald-950 text-sm mt-0.5">
                    {formatDepartureClock(slot.departureTimeIso)} <span className="text-xs font-normal">({slot.minutesRemaining}m)</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-emerald-900">
                  <span>Charge Progress ({slot.currentSoc.toFixed(0)}% current · {slot.targetSoc.toFixed(0)}% target equiv)</span>
                  <span className="inline-flex items-center gap-1 font-sans font-medium">
                    {slot.deadlineRisk ? (
                      <span className="inline-flex items-center gap-1 text-rose-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        At Risk (-{slot.shortfallKwh.toFixed(1)} kWh shortfall)
                      </span>
                    ) : slot.status === 'throttled' ? (
                      <span className="inline-flex items-center gap-1 text-amber-800">
                        <Gauge className="w-3.5 h-3.5" />
                        Throttled (On Track)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-800">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Priority On Track (Min {slot.minRequiredKw.toFixed(1)} kW)
                      </span>
                    )}
                  </span>
                </div>
                <div className="relative h-2 w-full bg-emerald-200/80 rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      slot.status === 'at_risk'
                        ? 'bg-rose-600'
                        : slot.status === 'throttled'
                          ? 'bg-amber-600'
                          : 'bg-emerald-700'
                    }`}
                    style={{ width: `${socPct}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-emerald-950"
                    style={{ left: `${targetPct}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
            {errorMsg && (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {errorMsg}
              </div>
            )}

            {/* Vehicle Name */}
            <div>
              <label
                htmlFor="ev-vehicle-name"
                className="block text-xs font-medium text-emerald-950 mb-1"
              >
                Vehicle Identifier
              </label>
              <input
                id="ev-vehicle-name"
                type="text"
                required
                maxLength={48}
                value={vehicleName}
                onChange={(e) => setVehicleName(e.target.value)}
                placeholder="Enter vehicle name or plate"
                className="w-full rounded-md bg-white border border-emerald-300 px-3 py-2 text-sm text-emerald-950 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-700"
              />
            </div>

            {/* Current Battery & Distance Needed Next (km) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white border border-emerald-200 rounded-md p-3">
                <label
                  htmlFor="ev-current-soc"
                  className="block text-xs font-medium text-emerald-950 mb-1.5"
                >
                  Current Battery Level (%)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="ev-current-soc"
                    type="number"
                    required
                    min={0}
                    max={99}
                    step="any"
                    value={currentSocStr}
                    onChange={(e) => setCurrentSocStr(e.target.value)}
                    placeholder="0–99"
                    className="w-full rounded-md bg-emerald-50/40 border border-emerald-200 px-2.5 py-1.5 text-sm font-mono tabular-nums text-emerald-950 focus:outline-none focus:border-emerald-600"
                  />
                  <span className="text-xs font-mono text-emerald-700 shrink-0">%</span>
                </div>
              </div>

              <div className="bg-white border border-emerald-200 rounded-md p-3">
                <label
                  htmlFor="ev-distance-km"
                  className="block text-xs font-medium text-emerald-950 mb-1.5"
                >
                  Distance Needed Next (km)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="ev-distance-km"
                    type="number"
                    required
                    min={1}
                    max={2000}
                    step="any"
                    value={distanceNeededKmStr}
                    onChange={(e) => setDistanceNeededKmStr(e.target.value)}
                    placeholder="Enter km"
                    className="w-full rounded-md bg-emerald-50/40 border border-emerald-200 px-2.5 py-1.5 text-sm font-mono tabular-nums text-emerald-950 focus:outline-none focus:border-emerald-600"
                  />
                  <span className="text-xs font-mono text-emerald-700 shrink-0">km</span>
                </div>
              </div>
            </div>

            {/* Departure Time */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="ev-departure-time"
                  className="text-xs font-medium text-emerald-950"
                >
                  Departure Time
                </label>
                {parsed.ready && (
                  <span className="text-xs font-mono tabular-nums text-emerald-800">
                    {parsed.minutes} min from now
                  </span>
                )}
              </div>
              <input
                id="ev-departure-time"
                type="time"
                required
                value={departureTimeStr}
                onChange={(e) => setDepartureTimeStr(e.target.value)}
                className="w-full sm:w-48 rounded-md bg-white border border-emerald-300 px-3 py-1.5 text-sm font-mono tabular-nums text-emerald-950 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-700"
              />
            </div>

            {/* Live Energy & Feasibility Preview */}
            {parsed.ready && (
              <div
                className={`rounded-md border p-3 text-xs flex items-start gap-2.5 ${
                  parsed.exceedsBayLimit
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-emerald-200 bg-emerald-100/60 text-emerald-950'
                }`}
              >
                {parsed.exceedsBayLimit && (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                )}
                <div className="flex flex-col gap-0.5">
                  <div className="font-mono tabular-nums">
                    Energy Needed: <strong>{parsed.energyKwh.toFixed(1)} kWh</strong> (Target{' '}
                    <strong>{parsed.equivTargetSoc.toFixed(0)}%</strong>) · Min Avg Rate:{' '}
                    <strong>{parsed.minAvgKw.toFixed(1)} kW</strong>
                  </div>
                  {parsed.exceedsBayLimit && (
                    <div>
                      Minimum required rate exceeds this bay&apos;s {bayMaxKw} kW hardware limit.
                      The grid will flag this departure as At Risk.
                    </div>
                  )}
                  {parsed.exceedsBatteryCap && !parsed.exceedsBayLimit && (
                    <div>
                      Trip distance requires more energy than remaining battery headroom; capped at 100% SoC.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Modal Footer Actions */}
            <div className="flex items-center justify-between gap-3 pt-2 border-t border-emerald-200">
              <div>
                {slot.connected && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleDisconnect}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Disconnect EV
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-emerald-900 bg-white border border-emerald-200 rounded-md hover:bg-emerald-50 transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-800 rounded-md hover:bg-emerald-900 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Saving...' : slot.connected ? 'Update Session' : 'Connect & Charge'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
