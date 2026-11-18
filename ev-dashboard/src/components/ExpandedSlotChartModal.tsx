import React, { useEffect, useMemo, useState } from 'react';
import { X, AlertTriangle, CheckCircle2, Gauge } from 'lucide-react';
import type { EvSlot } from '../types/grid';

interface ExpandedSlotChartModalProps {
  slot: EvSlot | null;
  onClose: () => void;
}

export const ExpandedSlotChartModal: React.FC<ExpandedSlotChartModalProps> = ({
  slot,
  onClose,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!slot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [slot, onClose]);

  const chartData = useMemo(() => {
    if (!slot) return null;
    const history = slot.history;
    const width = 680;
    const height = 250;
    const pad = { top: 20, right: 24, bottom: 32, left: 44 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxKw = Math.max(
      slot.maxChargerKw || 22,
      ...history.map((h) => Math.max(h.beforeOverloadKw, h.afterOverloadKw)),
      10
    );
    const roundedMax = Math.ceil(maxKw / 5) * 5;
    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(roundedMax * r));

    const pts = history.map((h, i) => {
      const x =
        history.length <= 1
          ? pad.left + plotW
          : pad.left + (i / (history.length - 1)) * plotW;
      const toY = (v: number) =>
        pad.top + plotH - (Math.min(roundedMax, Math.max(0, v)) / roundedMax) * plotH;
      return {
        ...h,
        index: i,
        x,
        yBefore: toY(h.beforeOverloadKw),
        yAfter: toY(h.afterOverloadKw),
      };
    });

    const toPath = (coords: Array<{ x: number; y: number }>) =>
      coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

    const beforeLine = toPath(pts.map((p) => ({ x: p.x, y: p.yBefore })));
    const afterLine = toPath(pts.map((p) => ({ x: p.x, y: p.yAfter })));

    const curtailedArea =
      pts.length > 1
        ? `${beforeLine} ${pts
            .slice()
            .reverse()
            .map((p) => `L ${p.x.toFixed(1)} ${p.yAfter.toFixed(1)}`)
            .join(' ')} Z`
        : '';

    return {
      width,
      height,
      pad,
      plotW,
      plotH,
      roundedMax,
      yTicks,
      pts,
      beforeLine,
      afterLine,
      curtailedArea,
    };
  }, [slot]);

  if (!slot || !chartData) return null;

  const activePt =
    hoverIdx !== null && chartData.pts[hoverIdx]
      ? chartData.pts[hoverIdx]
      : chartData.pts[chartData.pts.length - 1] ?? null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (chartData.pts.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * chartData.width;
    const clampedX = Math.max(
      chartData.pad.left,
      Math.min(chartData.pad.left + chartData.plotW, relX)
    );
    const ratio = (clampedX - chartData.pad.left) / chartData.plotW;
    const idx = Math.round(ratio * (chartData.pts.length - 1));
    setHoverIdx(Math.max(0, Math.min(chartData.pts.length - 1, idx)));
  };

  const curtailedKwNow = Math.max(0, slot.requestedKw - slot.allocatedKw);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="expanded-chart-title"
    >
      <div
        className="w-full max-w-3xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-700">{slot.label}</span>
              <span aria-hidden="true">·</span>
              <span>{slot.connected ? slot.vehicleName : 'Standby Bay'}</span>
              {slot.priorityRank !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Priority Rank #{slot.priorityRank}</span>
                </>
              )}
            </div>
            <h3
              id="expanded-chart-title"
              className="text-lg font-semibold text-slate-900 mt-0.5"
            >
              Power Distribution Before &amp; After Grid Overload
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chart modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-5">
          {/* Summary metrics strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border border-slate-200 rounded-lg p-3.5 bg-slate-50">
            <div>
              <div className="text-xs text-slate-500">Before (Requested)</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                {slot.requestedKw.toFixed(1)} <span className="text-xs text-slate-500">kW</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">After (Allocated)</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-emerald-800 mt-0.5">
                {slot.allocatedKw.toFixed(1)} <span className="text-xs text-slate-500">kW</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Load Curtailed</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-amber-700 mt-0.5">
                {curtailedKwNow.toFixed(1)} <span className="text-xs text-slate-500">kW</span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Projected at Departure</div>
              <div
                className={`text-lg font-mono font-semibold tabular-nums mt-0.5 ${
                  slot.deadlineRisk ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {slot.projectedSocAtDeparture.toFixed(0)}%{' '}
                <span className="text-xs text-slate-500">/ {slot.targetSoc}%</span>
              </div>
            </div>
          </div>

          {/* Legend & Hover Telemetry */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-5 text-slate-600">
              <div className="flex items-center gap-2">
                <span className="inline-block w-4 border-t-2 border-dashed border-slate-500" />
                <span>Before Overload (Uncoordinated Request)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block w-4 h-0.5 bg-sky-600" />
                <span>After Overload (Allocated Power)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block w-3 h-2 bg-amber-300/60 border border-amber-400/50" />
                <span>Grid Overload Mitigation Window</span>
              </div>
            </div>

            {activePt && (
              <div className="font-mono tabular-nums text-slate-700 bg-slate-100 rounded px-2.5 py-1">
                {activePt.timeLabel} · Before: {activePt.beforeOverloadKw.toFixed(1)} kW · After:{' '}
                {activePt.afterOverloadKw.toFixed(1)} kW · SoC: {activePt.soc.toFixed(1)}%
              </div>
            )}
          </div>

          {/* Full SVG Chart */}
          <div className="border border-slate-200 rounded-lg p-3 bg-white">
            <svg
              viewBox={`0 0 ${chartData.width} ${chartData.height}`}
              className="w-full h-auto cursor-crosshair select-none"
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setHoverIdx(null)}
            >
              {chartData.yTicks.map((tick) => {
                const y =
                  chartData.pad.top +
                  chartData.plotH -
                  (tick / chartData.roundedMax) * chartData.plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={chartData.pad.left}
                      y1={y}
                      x2={chartData.pad.left + chartData.plotW}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeWidth="1"
                    />
                    <text
                      x={chartData.pad.left - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono tabular-nums"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              <text
                x={chartData.pad.left - 8}
                y={chartData.pad.top - 7}
                textAnchor="end"
                className="fill-slate-400 text-[10px] font-mono"
              >
                kW
              </text>

              {/* Overload window highlights */}
              {chartData.pts.map((pt, idx) => {
                if (!pt.gridOverloaded || idx === 0) return null;
                const prev = chartData.pts[idx - 1];
                return (
                  <rect
                    key={`exp-ov-${pt.index}`}
                    x={prev.x}
                    y={chartData.pad.top}
                    width={Math.max(1, pt.x - prev.x)}
                    height={chartData.plotH}
                    fill="#fef3c7"
                    opacity="0.55"
                  />
                );
              })}

              {chartData.curtailedArea && (
                <path d={chartData.curtailedArea} fill="#f59e0b" fillOpacity="0.18" />
              )}

              {chartData.beforeLine && (
                <path
                  d={chartData.beforeLine}
                  fill="none"
                  stroke="#64748b"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
              )}

              {chartData.afterLine && (
                <path
                  d={chartData.afterLine}
                  fill="none"
                  stroke={slot.status === 'at_risk' ? '#dc2626' : '#15803d'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {chartData.pts
                .filter(
                  (_, i) =>
                    i === 0 || i === chartData.pts.length - 1 || i % 8 === 0
                )
                .map((pt) => (
                  <text
                    key={`exp-tx-${pt.index}`}
                    x={pt.x}
                    y={chartData.pad.top + chartData.plotH + 18}
                    textAnchor="middle"
                    className="fill-slate-400 text-[10px] font-mono tabular-nums"
                  >
                    {pt.timeLabel}
                  </text>
                ))}

              {activePt && (
                <g>
                  <line
                    x1={activePt.x}
                    y1={chartData.pad.top}
                    x2={activePt.x}
                    y2={chartData.pad.top + chartData.plotH}
                    stroke="#64748b"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={activePt.x}
                    cy={activePt.yBefore}
                    r="3.5"
                    fill="#ffffff"
                    stroke="#64748b"
                    strokeWidth="2"
                  />
                  <circle
                    cx={activePt.x}
                    cy={activePt.yAfter}
                    r="4"
                    fill="#15803d"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </g>
              )}
            </svg>
          </div>

          {/* Priority explanation footer */}
          <div className="flex items-start gap-3 text-xs rounded-lg border border-slate-200 p-3.5 bg-slate-50 text-slate-700">
            {slot.deadlineRisk ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : slot.status === 'throttled' ? (
              <Gauge className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            )}
            <div className="leading-relaxed">
              {!slot.connected ? (
                <span>No vehicle currently connected to {slot.label}. Connect an EV to begin recording charging allocation telemetry.</span>
              ) : slot.deadlineRisk ? (
                <span>
                  <strong>Departure Deadline At Risk:</strong> Needs{' '}
                  <span className="font-mono font-semibold">{slot.minRequiredKw.toFixed(1)} kW</span>{' '}
                  average for the next {slot.distanceNeededKm.toFixed(0)} km ({slot.targetSoc.toFixed(0)}% SoC) in {slot.minutesRemaining} min, but current allocation is{' '}
                  <span className="font-mono font-semibold">{slot.allocatedKw.toFixed(1)} kW</span>{' '}
                  (projected shortfall of{' '}
                  <span className="font-mono font-semibold">{slot.shortfallKwh.toFixed(1)} kWh</span>).
                </span>
              ) : slot.status === 'throttled' ? (
                <span>
                  <strong>Throttled by Overload Mitigation:</strong> Uncoordinated request was{' '}
                  <span className="font-mono font-semibold">{slot.requestedKw.toFixed(1)} kW</span>;
                  throttled to{' '}
                  <span className="font-mono font-semibold">{slot.allocatedKw.toFixed(1)} kW</span>{' '}
                  because {slot.minutesRemaining} minutes remain before departure, preserving grid headroom for higher-urgency bays.
                </span>
              ) : (
                <span>
                  <strong>Full Priority Allocation:</strong> Delivering{' '}
                  <span className="font-mono font-semibold">{slot.allocatedKw.toFixed(1)} kW</span>{' '}
                  to cover the next {slot.distanceNeededKm.toFixed(0)} km ({slot.targetSoc.toFixed(0)}% SoC) in {slot.minutesRemaining} minutes without exceeding transformer safe limits.
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
