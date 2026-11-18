import React, { useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  ChevronRight,
  Gauge,
  PlugZap,
} from 'lucide-react';
import type { EvSlot } from '../types/grid';
import { SlotMiniChart } from './SlotMiniChart';

interface EvSlotCardProps {
  slot: EvSlot;
  onSelectSlot: (slot: EvSlot) => void;
  onExpandChart: (slot: EvSlot) => void;
}

const ACTIVE_BAY_IMG = '/src/assets/images/bay_charging_active_1794992273044.jpg';
const STANDBY_BAY_IMG = '/src/assets/images/bay_standby_empty_1794992274000.jpg';

export const EvSlotCard: React.FC<EvSlotCardProps> = ({
  slot,
  onSelectSlot,
  onExpandChart,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const borderTone = !slot.connected
    ? 'border-[#e2e5e0] hover:border-emerald-700/50'
    : slot.status === 'at_risk'
      ? 'border-rose-300 hover:border-rose-400'
      : slot.status === 'throttled'
        ? 'border-amber-300 hover:border-amber-400'
        : 'border-[#e2e5e0] hover:border-emerald-700/60';

  const statusMeta = (() => {
    switch (slot.status) {
      case 'at_risk':
        return {
          icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" />,
          label: 'At Risk',
          tone: 'text-rose-700',
        };
      case 'throttled':
        return {
          icon: <Gauge className="w-3.5 h-3.5 text-amber-700 shrink-0" />,
          label: 'Throttled',
          tone: 'text-amber-700',
        };
      case 'completed':
        return {
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />,
          label: 'Charged',
          tone: 'text-emerald-800',
        };
      case 'charging_full':
        return {
          icon: <BatteryCharging className="w-3.5 h-3.5 text-emerald-700 shrink-0" />,
          label: 'Charging',
          tone: 'text-emerald-800',
        };
      default:
        return {
          icon: <PlugZap className="w-3.5 h-3.5 text-slate-400 shrink-0" />,
          label: 'Available',
          tone: 'text-slate-500',
        };
    }
  })();

  const bayImageSrc = slot.connected ? ACTIVE_BAY_IMG : STANDBY_BAY_IMG;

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
      aria-label={`${slot.label} — ${statusMeta.label}. Click to expand bay details.`}
      className={`group bg-white border ${borderTone} rounded-xl p-3 transition-colors cursor-pointer flex items-center justify-between gap-4 focus-visible:outline-2 focus-visible:outline-emerald-800`}
    >
      {/* Left: Real-life futuristic charging bay visual + minimal bay identifier */}
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        <div className="relative w-32 h-24 rounded-lg overflow-hidden border border-[#e2e5e0] bg-slate-100 shrink-0">
          {!imgFailed ? (
            <img
              src={bayImageSrc}
              alt={
                slot.connected
                  ? `${slot.label} occupied EV charging station bay`
                  : `${slot.label} available EV charging station bay`
              }
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-emerald-50 text-slate-500">
              <PlugZap className="w-5 h-5 text-emerald-700 mb-1" />
              <span className="text-[10px] font-mono">{slot.label}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-display font-semibold text-slate-900 whitespace-nowrap">
              {slot.label}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span
              className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${statusMeta.tone}`}
            >
              {statusMeta.icon}
              {statusMeta.label}
            </span>
          </div>

          <span className="inline-flex items-center gap-1 text-xs text-slate-500 group-hover:text-emerald-800 transition-colors">
            <span>{slot.connected ? 'Expand bay details' : 'Plug in & configure'}</span>
            <ChevronRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>

      {/* Right: Tiny Before / After Overload Graph next to the bay */}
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
