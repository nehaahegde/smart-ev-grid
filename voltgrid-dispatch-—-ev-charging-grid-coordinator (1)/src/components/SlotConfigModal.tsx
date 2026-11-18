import React, { useEffect, useMemo, useState } from 'react';
import { X, AlertTriangle, Trash2 } from 'lucide-react';
import type { EvSlot, EvSlotInput } from '../types/grid';

interface SlotConfigModalProps {
  slot: EvSlot | null;
  onClose: () => void;
  onSave: (slotId: 1 | 2 | 3 | 4, input: EvSlotInput) => Promise<void>;
  onDisconnect: (slotId: 1 | 2 | 3 | 4) => Promise<void>;
}

const KWH_PER_KM = 0.18;

function toLocalTimeInputValue(isoString: string | null, fallbackMinutes = 90): string {
  const date = isoString ? new Date(isoString) : new Date(Date.now() + fallbackMinutes * 60_000);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function timeInputToIso(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const hours = Number(hStr);
  const mins = Number(mStr);
  const now = new Date();
  const target = new Date(now);
  target.setHours(Number.isFinite(hours) ? hours : now.getHours() + 1);
  target.setMinutes(Number.isFinite(mins) ? mins : now.getMinutes());
  target.setSeconds(0, 0);
  if (target.getTime() <= now.getTime() + 60_000) {
    target.setDate(target.getDate() + 1);
  }
  return target.toISOString();
}

const VEHICLE_PRESETS = [
  { name: 'Compact EV (60 kWh)', capacity: 60, rate: 11 },
  { name: 'Crossover EV (77 kWh)', capacity: 77, rate: 22 },
  { name: 'Long-Range SUV (105 kWh)', capacity: 105, rate: 22 },
  { name: 'Fast Fleet Van (90 kWh)', capacity: 90, rate: 50 },
];

export const SlotConfigModal: React.FC<SlotConfigModalProps> = ({
  slot,
  onClose,
  onSave,
  onDisconnect,
}) => {
  const [vehicleName, setVehicleName] = useState('Tesla Model Y');
  const [currentSoc, setCurrentSoc] = useState(25);
  const [distanceNeededKm, setDistanceNeededKm] = useState(140);
  const [batteryCapacityKwh, setBatteryCapacityKwh] = useState(75);
  const [maxChargerKw, setMaxChargerKw] = useState(22);
  const [departureTimeStr, setDepartureTimeStr] = useState(() =>
    toLocalTimeInputValue(null, 90)
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!slot) return;
    if (slot.connected) {
      setVehicleName(slot.vehicleName || `EV Unit 0${slot.id}`);
      setCurrentSoc(Math.round(slot.currentSoc));
      setDistanceNeededKm(Math.max(1, Math.round(slot.distanceNeededKm || 120)));
      setBatteryCapacityKwh(slot.batteryCapacityKwh);
      setMaxChargerKw(slot.maxChargerKw);
      setDepartureTimeStr(toLocalTimeInputValue(slot.departureTimeIso, 90));
    } else {
      setVehicleName(`EV Unit 0${slot.id}`);
      setCurrentSoc(25);
      setDistanceNeededKm(140);
      setBatteryCapacityKwh(75);
      setMaxChargerKw(22);
      setDepartureTimeStr(toLocalTimeInputValue(null, 75));
    }
    setErrorMsg(null);
  }, [slot]);

  useEffect(() => {
    if (!slot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slot, onClose]);

  const preview = useMemo(() => {
    const depIso = timeInputToIso(departureTimeStr);
    const minutes = Math.max(
      1,
      Math.round((new Date(depIso).getTime() - Date.now()) / 60_000)
    );
    const maxRoomKwh = ((100 - currentSoc) / 100) * batteryCapacityKwh;
    const rawEnergyKwh = Math.max(0, distanceNeededKm) * KWH_PER_KM;
    const energyKwh = Math.min(maxRoomKwh, rawEnergyKwh);
    const equivTargetSoc = Math.min(
      100,
      currentSoc + (rawEnergyKwh / Math.max(1, batteryCapacityKwh)) * 100
    );
    const minAvgKw = energyKwh / (minutes / 60);
    const exceedsBayLimit = minAvgKw > maxChargerKw;
    const exceedsBatteryCap = rawEnergyKwh > maxRoomKwh + 0.5;
    return {
      depIso,
      minutes,
      energyKwh,
      equivTargetSoc,
      minAvgKw,
      exceedsBayLimit,
      exceedsBatteryCap,
    };
  }, [departureTimeStr, distanceNeededKm, currentSoc, batteryCapacityKwh, maxChargerKw]);

  if (!slot) return null;

  const setQuickDepartureMinutes = (mins: number) => {
    const iso = new Date(Date.now() + mins * 60_000).toISOString();
    setDepartureTimeStr(toLocalTimeInputValue(iso));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(distanceNeededKm) || distanceNeededKm < 1) {
      setErrorMsg('Distance needed must be at least 1 km.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onSave(slot.id, {
        vehicleName: vehicleName.trim() || `EV Unit 0${slot.id}`,
        currentSoc: Math.min(99, Math.max(0, Number(currentSoc))),
        distanceNeededKm: Math.min(800, Math.max(1, Number(distanceNeededKm))),
        batteryCapacityKwh: Math.min(200, Math.max(20, Number(batteryCapacityKwh))),
        maxChargerKw: Math.min(100, Math.max(3.7, Number(maxChargerKw))),
        departureTimeIso: preview.depIso,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="slot-modal-title"
    >
      <div
        className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div>
            <div className="text-xs font-mono text-slate-500">{slot.label}</div>
            <h3 id="slot-modal-title" className="text-lg font-semibold text-slate-900">
              {slot.connected ? 'Configure Connected EV Session' : 'Connect EV to Charging Bay'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          {errorMsg && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}

          {/* Quick Vehicle Presets */}
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-1.5">
              Quick Vehicle Profile
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {VEHICLE_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    setVehicleName(preset.name.split(' (')[0]);
                    setBatteryCapacityKwh(preset.capacity);
                    setMaxChargerKw(preset.rate);
                  }}
                  className="text-left px-2.5 py-1.5 text-xs border border-slate-200 rounded-md hover:bg-slate-50 hover:border-slate-300 text-slate-700 transition-colors cursor-pointer truncate"
                >
                  {preset.name}
                </button>
              ))}
            </div>
          </div>

          {/* Vehicle Name */}
          <div>
            <label
              htmlFor="ev-vehicle-name"
              className="block text-xs font-medium text-slate-700 mb-1"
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
              placeholder="e.g., Tesla Model 3 LR"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
            />
          </div>

          {/* Current Battery & Distance Needed Next (km) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="ev-current-soc"
                  className="text-xs font-medium text-slate-700"
                >
                  Current Battery Level
                </label>
                <span className="text-xs font-mono font-semibold tabular-nums text-slate-900">
                  {currentSoc}%
                </span>
              </div>
              <input
                id="ev-current-soc"
                type="range"
                min={0}
                max={99}
                value={currentSoc}
                onChange={(e) => setCurrentSoc(Number(e.target.value))}
                className="w-full accent-sky-600 cursor-pointer"
              />
              <input
                type="number"
                min={0}
                max={99}
                value={currentSoc}
                onChange={(e) =>
                  setCurrentSoc(Math.min(99, Math.max(0, Number(e.target.value) || 0)))
                }
                className="mt-1.5 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="ev-distance-km"
                  className="text-xs font-medium text-slate-700"
                >
                  Distance Needed Next (km)
                </label>
                <span className="text-xs font-mono font-semibold tabular-nums text-sky-700">
                  {distanceNeededKm} km
                </span>
              </div>
              <input
                id="ev-distance-km"
                type="range"
                min={10}
                max={450}
                step={5}
                value={Math.min(450, distanceNeededKm)}
                onChange={(e) => setDistanceNeededKm(Number(e.target.value))}
                className="w-full accent-sky-600 cursor-pointer"
              />
              <div className="mt-1.5 flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={800}
                  value={distanceNeededKm}
                  onChange={(e) =>
                    setDistanceNeededKm(Math.min(800, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-mono tabular-nums text-slate-900"
                />
                <span className="text-xs font-mono text-slate-500 shrink-0">km</span>
              </div>
            </div>
          </div>

          {/* Quick Distance Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-500 mr-1">Quick trip:</span>
            {[50, 100, 150, 220, 300].map((km) => (
              <button
                key={km}
                type="button"
                onClick={() => setDistanceNeededKm(km)}
                className={`px-2.5 py-1 text-xs font-mono border rounded-md transition-colors cursor-pointer ${
                  distanceNeededKm === km
                    ? 'border-sky-600 bg-sky-50 text-sky-800 font-semibold'
                    : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                }`}
              >
                {km} km
              </button>
            ))}
          </div>

          {/* Departure Time */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="ev-departure-time"
                className="text-xs font-medium text-slate-700"
              >
                Departure Time
              </label>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {preview.minutes} min from now
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="ev-departure-time"
                type="time"
                required
                value={departureTimeStr}
                onChange={(e) => setDepartureTimeStr(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
              <div className="flex items-center gap-1">
                {[30, 60, 120, 240].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setQuickDepartureMinutes(mins)}
                    className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                  >
                    +{mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Battery Capacity & Max Charger Power */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="ev-capacity"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Battery Pack (kWh)
              </label>
              <input
                id="ev-capacity"
                type="number"
                min={20}
                max={200}
                step={1}
                value={batteryCapacityKwh}
                onChange={(e) => setBatteryCapacityKwh(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="ev-max-kw"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Max Bay Power (kW)
              </label>
              <select
                id="ev-max-kw"
                value={maxChargerKw}
                onChange={(e) => setMaxChargerKw(Number(e.target.value))}
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm font-mono tabular-nums text-slate-900 bg-white"
              >
                <option value={7.4}>7.4 kW (Level 2 AC)</option>
                <option value={11}>11.0 kW (3-Phase AC)</option>
                <option value={22}>22.0 kW (High-Rate AC)</option>
                <option value={35}>35.0 kW (Compact DC)</option>
                <option value={50}>50.0 kW (DC Fast)</option>
              </select>
            </div>
          </div>

          {/* Live Energy & Feasibility Preview */}
          <div
            className={`rounded-md border p-3 text-xs flex items-start gap-2.5 ${
              preview.exceedsBayLimit
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            {preview.exceedsBayLimit && (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            )}
            <div className="flex flex-col gap-0.5">
              <div className="font-mono tabular-nums">
                Energy Needed: <strong>{preview.energyKwh.toFixed(1)} kWh</strong> (Target{' '}
                <strong>{preview.equivTargetSoc.toFixed(0)}%</strong>) · Min Avg Rate:{' '}
                <strong>{preview.minAvgKw.toFixed(1)} kW</strong>
              </div>
              {preview.exceedsBayLimit && (
                <div>
                  Minimum required rate exceeds this charger&apos;s {maxChargerKw} kW hardware limit.
                  The grid will flag this departure as At Risk.
                </div>
              )}
              {preview.exceedsBatteryCap && !preview.exceedsBayLimit && (
                <div>
                  Trip distance requires more energy than remaining battery headroom; capped at 100% SoC.
                </div>
              )}
            </div>
          </div>

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div>
              {slot.connected && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 border border-rose-200 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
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
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Saving...' : slot.connected ? 'Update Session' : 'Connect & Charge'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
