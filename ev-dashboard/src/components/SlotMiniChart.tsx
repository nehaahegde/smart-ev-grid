import React from 'react';
import { Maximize2 } from 'lucide-react';
import type { EvSlot } from '../types/grid';

interface SlotMiniChartProps {
  slot: EvSlot;
  onExpand: (e: React.MouseEvent) => void;
}

export const SlotMiniChart: React.FC<SlotMiniChartProps> = ({ slot, onExpand }) => {
  const width = 136;
  const height = 50;
  const padX = 4;
  const padY = 5;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const history = slot.history.slice(-24);
  const maxVal = Math.max(
    slot.maxChargerKw || 22,
    ...history.map((h) => Math.max(h.beforeOverloadKw, h.afterOverloadKw)),
    10
  );

  const toCoords = (selector: (h: (typeof history)[number]) => number) =>
    history.map((h, i) => {
      const x = history.length <= 1 ? padX + plotW : padX + (i / (history.length - 1)) * plotW;
      const y = padY + plotH - (Math.min(maxVal, Math.max(0, selector(h))) / maxVal) * plotH;
      return { x, y };
    });

  const toPath = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const beforePts = toCoords((h) => h.beforeOverloadKw);
  const afterPts = toCoords((h) => h.afterOverloadKw);

  const beforePath = toPath(beforePts);
  const afterPath = toPath(afterPts);

  // Area between Before (uncoordinated) and After (coordinated) showing curtailed/distributed kW
  const curtailedArea =
    beforePts.length > 1
      ? `${beforePath} ${afterPts
          .slice()
          .reverse()
          .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')} Z`
      : '';

  const strokeColor =
    slot.status === 'at_risk'
      ? '#dc2626'
      : slot.status === 'throttled'
        ? '#d97706'
        : '#15803d';

  return (
    <div className="flex flex-col items-end gap-1.5 shrink-0">
      <div className="flex items-center justify-between w-full gap-2">
        <span className="text-[10px] font-mono text-slate-500 whitespace-nowrap">
          Before / After kW
        </span>
        <button
          type="button"
          onClick={onExpand}
          title={`Expand ${slot.label} before/after overload chart`}
          aria-label={`Expand ${slot.label} before/after overload chart`}
          className="p-1 rounded-md border border-[#e2e5e0] bg-[#f7f8f6] text-slate-600 hover:text-emerald-900 hover:border-emerald-300 hover:bg-emerald-50 transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      </div>

      <button
        type="button"
        onClick={onExpand}
        className="block rounded-lg border border-[#e2e5e0] bg-[#f9faf8] hover:border-emerald-300 transition-colors p-1 cursor-pointer"
        title="Click to inspect full before/after overload distribution"
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="block overflow-visible"
        >
          {/* Midline */}
          <line
            x1={padX}
            y1={padY + plotH / 2}
            x2={padX + plotW}
            y2={padY + plotH / 2}
            stroke="#e2e8f0"
            strokeWidth="0.75"
          />

          {/* Overload shaded regions */}
          {history.map((pt, idx) => {
            if (!pt.gridOverloaded || idx === 0) return null;
            const prevX = padX + ((idx - 1) / Math.max(1, history.length - 1)) * plotW;
            const currX = padX + (idx / Math.max(1, history.length - 1)) * plotW;
            return (
              <rect
                key={`mini-ov-${idx}`}
                x={prevX}
                y={padY}
                width={Math.max(1, currX - prevX)}
                height={plotH}
                fill="#fde68a"
                opacity="0.35"
              />
            );
          })}

          {curtailedArea && <path d={curtailedArea} fill="#f59e0b" fillOpacity="0.14" />}

          {beforePath && (
            <path
              d={beforePath}
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.25"
              strokeDasharray="3 2"
            />
          )}

          {afterPath && (
            <path
              d={afterPath}
              fill="none"
              stroke={slot.connected ? strokeColor : '#cbd5e1'}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </button>
    </div>
  );
};
