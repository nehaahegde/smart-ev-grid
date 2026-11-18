import React from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Gauge,
  PlugZap,
  Plus,
} from 'lucide-react';
import type { EvSlot } from '../types/grid';
import { SlotMiniChart } from './SlotMiniChart';

interface EvSlotCardProps {
  slot: EvSlot;
  onSelectSlot: (slot: EvSlot) => void;
  onExpandChart: (slot: EvSlot) => void;
}

function formatDepartureClock(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const EvSlotCard: React.FC<EvSlotCardProps> = ({
  slot,
  onSelectSlot,
  onExpandChart,
}) => {
  const borderTone =
    slot.status === 'at_risk'
      ? 'border-rose-300 hover:border-rose-400'
      : slot.status === 'throttled'
        ? 'border-amber-300 hover:border-amber-400'
        : 'border-slate-200 hover:border-slate-300';

  const statusMeta = (() => {
    switch (slot.status) {
      case 'at_risk':
        return {
          icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
          label: 'At Risk · Deadline Shortfall',
          tone: 'text-rose-700',
        };
      case 'throttled':
        return {
          icon: <Gauge className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
          label: 'Throttled · Overload Mitigation',
          tone: 'text-amber-700',
        };
      case 'completed':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
          label: 'Target Charge Reached',
          tone: 'text-emerald-700',
        };
      case 'charging_full':
        return {
          icon: <BatteryCharging className="w-3.5 h-3.5 text-sky-600 shrink-0" />,
          label: 'Priority Full Rate',
          tone: 'text-sky-700',
        };
      default:
        return {
          icon: <PlugZap className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
          label: 'Bay Available',
          tone: 'text-slate-500',
        };
    }
  })();

  if (!slot.connected) {
    return (
      <div
        onClick={() => onSelectSlot(slot)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectSlot(slot);
          }
        }}
        role="button"
        tabIndex={0}
        className="bg-white border border-dashed border-slate-300 hover:border-sky-400 hover:bg-slate-50/60 rounded-lg p-4 transition-colors cursor-pointer flex items-center justify-between gap-4 focus-visible:outline-2 focus-visible:outline-sky-600"
      >
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="font-mono font-semibold text-slate-700">{slot.label}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-slate-500">
              {statusMeta.icon}
              {statusMeta.label}
            </span>
          </div>
          <div className="text-sm font-medium text-slate-800">
            Click to connect an EV and set departure target
          </div>
          <div className="text-xs text-slate-500">
            Supports up to 50 kW bay capacity with automatic grid headroom allocation
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {slot.history.length > 1 && (
            <SlotMiniChart
              slot={slot}
              onExpand={(e) => {
                e.stopPropagation();
                onExpandChart(slot);
              }}
            />
          )}
          <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap shrink-0">
            <Plus className="w-3.5 h-3.5" />
            Connect EV
          </span>
        </div>
      </div>
    );
  }

  const socPct = Math.min(100, Math.max(0, slot.currentSoc));
  const targetPct = Math.min(100, Math.max(socPct, slot.targetSoc));

  return (
    <div
      onClick={() => onSelectSlot(slot)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectSlot(slot);
        }
      }}
      role="button"
      tabIndex={0}
      className={`bg-white border ${borderTone} rounded-lg p-4 transition-colors cursor-pointer flex items-center justify-between gap-4 focus-visible:outline-2 focus-visible:outline-sky-600`}
    >
      {/* Left: EV telemetry & SoC progress */}
      <div className="flex-1 min-w-0 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-mono font-semibold text-slate-500 shrink-0">
              {slot.label}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-sm font-semibold text-slate-900 truncate">
              {slot.vehicleName}
            </span>
            {slot.priorityRank !== null && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-xs font-mono text-slate-600 whitespace-nowrap">
                  Priority #{slot.priorityRank}
                </span>
              </>
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${statusMeta.tone}`}
          >
            {statusMeta.icon}
            {statusMeta.label}
          </span>
        </div>

        {/* SoC Progress Track with Target Marker */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="text-slate-700">
              Battery <strong className="text-slate-900">{slot.currentSoc.toFixed(0)}%</strong>
              <span className="text-slate-400"> · Next </span>
              <strong className="text-slate-900">{slot.distanceNeededKm.toFixed(0)} km</strong>
            </span>
            <span className="text-slate-600">
              <strong className="text-slate-900">{slot.allocatedKw.toFixed(1)}</strong>
              <span className="text-slate-400"> / {slot.requestedKw.toFixed(1)} kW</span>
            </span>
          </div>

          <div className="relative h-2 w-full bg-slate-100 rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                slot.status === 'at_risk'
                  ? 'bg-rose-600'
                  : slot.status === 'throttled'
                    ? 'bg-amber-500'
                    : 'bg-sky-600'
              }`}
              style={{ width: `${socPct}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-slate-800"
              style={{ left: `${targetPct}%` }}
              title={`Equivalent Target ${slot.targetSoc.toFixed(0)}%`}
            />
          </div>
        </div>

        {/* Metadata row: unboxed text with separators */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
          <span>
            Departs {formatDepartureClock(slot.departureTimeIso)} ({slot.minutesRemaining}m)
          </span>
          <span aria-hidden="true">·</span>
          <span>Need {slot.energyNeededKwh.toFixed(1)} kWh</span>
          <span aria-hidden="true">·</span>
          <span className={slot.deadlineRisk ? 'text-rose-700 font-semibold' : 'text-slate-600'}>
            Proj {slot.projectedSocAtDeparture.toFixed(0)}% / {slot.targetSoc.toFixed(0)}%
          </span>
        </div>
      </div>

      {/* Right: Tiny Before & After Overload Graph with Expand trigger */}
      <SlotMiniChart
        slot={slot}
        onExpand={(e) => {
          e.stopPropagation();
          onExpandChart(slot);
        }}
      />
    </div>
  );
};
