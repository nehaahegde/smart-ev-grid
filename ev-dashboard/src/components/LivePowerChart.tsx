import React, { useEffect, useMemo, useState } from 'react';
import type { GridConfig, GridTelemetryPoint } from '../types/grid';

interface LivePowerChartProps {
  telemetry: GridTelemetryPoint[];
  config: GridConfig;
  onUpdateConfig: (patch: Partial<GridConfig>) => void;
  updatingConfig: boolean;
}

export const LivePowerChart: React.FC<LivePowerChartProps> = ({
  telemetry,
  config,
  onUpdateConfig,
  updatingConfig,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [loadDraft, setLoadDraft] = useState(String(config.baseLoadBaselineKw));
  const [limitDraft, setLimitDraft] = useState(String(config.transformerLimitKw));
  const [editingLoad, setEditingLoad] = useState(false);
  const [editingLimit, setEditingLimit] = useState(false);

  useEffect(() => {
    if (!editingLoad) {
      setLoadDraft(String(config.baseLoadBaselineKw));
    }
  }, [config.baseLoadBaselineKw, editingLoad]);

  useEffect(() => {
    if (!editingLimit) {
      setLimitDraft(String(config.transformerLimitKw));
    }
  }, [config.transformerLimitKw, editingLimit]);

  const width = 760;
  const height = 310;
  const pad = { top: 20, right: 56, bottom: 32, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { maxY, yTicks, points } = useMemo(() => {
    const peakSeries = telemetry.flatMap((d) => [
      d.totalUncoordinatedKw,
      d.totalCoordinatedKw,
      d.transformerLimitKw,
    ]);
    const rawMax = Math.max(config.transformerLimitKw * 1.15, ...peakSeries, 100);
    const roundedMax = Math.ceil(rawMax / 20) * 20;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(roundedMax * r));

    const pts = telemetry.map((d, i) => {
      const x =
        telemetry.length <= 1
          ? pad.left + plotW
          : pad.left + (i / (telemetry.length - 1)) * plotW;
      const toY = (val: number) =>
        pad.top + plotH - (Math.min(roundedMax, Math.max(0, val)) / roundedMax) * plotH;

      return {
        ...d,
        index: i,
        x,
        yBase: toY(d.baseLoadKw),
        yCoord: toY(d.totalCoordinatedKw),
        yUncoord: toY(d.totalUncoordinatedKw),
        yLimit: toY(d.transformerLimitKw),
      };
    });

    return { maxY: roundedMax, yTicks: ticks, points: pts };
  }, [telemetry, config.transformerLimitKw, plotW, plotH]);

  const toPath = (coords: Array<{ x: number; y: number }>) => {
    if (coords.length === 0) return '';
    return coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  };

  const toArea = (coords: Array<{ x: number; y: number }>, baselineY: number) => {
    if (coords.length === 0) return '';
    const line = toPath(coords);
    const last = coords[coords.length - 1];
    const first = coords[0];
    return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
  };

  const coordLine = toPath(points.map((p) => ({ x: p.x, y: p.yCoord })));
  const coordArea = toArea(
    points.map((p) => ({ x: p.x, y: p.yCoord })),
    pad.top + plotH
  );
  const uncoordLine = toPath(points.map((p) => ({ x: p.x, y: p.yUncoord })));
  const baseLine = toPath(points.map((p) => ({ x: p.x, y: p.yBase })));
  const baseArea = toArea(
    points.map((p) => ({ x: p.x, y: p.yBase })),
    pad.top + plotH
  );

  const limitY =
    pad.top +
    plotH -
    (Math.min(maxY, Math.max(0, config.transformerLimitKw)) / maxY) * plotH;

  const activePoint =
    hoverIndex !== null && points[hoverIndex]
      ? points[hoverIndex]
      : points[points.length - 1] ?? null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, relX));
    const ratio = (clampedX - pad.left) / plotW;
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIndex(Math.max(0, Math.min(points.length - 1, idx)));
  };

  const latest = points[points.length - 1];
  const isCurrentlyOverloaded = latest?.overloadTriggered ?? false;

  return (
    <section
      id="live-telemetry"
      className="bg-white border border-[#e2e5e0] rounded-xl p-6 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-display font-semibold text-slate-900">
            Live Feeder &amp; EV Grid Load Fluctuations
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time substation power draw comparing uncoordinated EV demand against priority-allocated load
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              disabled={updatingConfig}
              onClick={() => onUpdateConfig({ coordinationEnabled: true })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                config.coordinationEnabled
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Priority Coordination
            </button>
            <button
              type="button"
              disabled={updatingConfig}
              onClick={() => onUpdateConfig({ coordinationEnabled: false })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !config.coordinationEnabled
                  ? 'bg-white text-rose-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Uncoordinated Mode
            </button>
          </div>
        </div>
      </div>

      {/* Legend & Live Inspection Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-5 text-slate-600">
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 h-0.5 bg-emerald-700" />
            <span>Coordinated Total Load</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 border-t-2 border-dashed border-amber-600" />
            <span>Uncoordinated Demand</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-4 border-t-2 border-dashed border-rose-600" />
            <span>Transformer Safe Limit ({config.transformerLimitKw} kW)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block w-3 h-2 bg-slate-300/70 border border-slate-400/50" />
            <span>Base Grid Load</span>
          </div>
        </div>

        {activePoint && (
          <div className="flex items-center gap-3 font-mono tabular-nums text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1">
            <span className="text-slate-500">{activePoint.timeLabel}</span>
            <span aria-hidden="true" className="text-slate-300">|</span>
            <span>
              Total: <strong className="text-slate-900">{activePoint.totalCoordinatedKw.toFixed(1)} kW</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">|</span>
            <span>
              Uncoord: <strong className="text-amber-700">{activePoint.totalUncoordinatedKw.toFixed(1)} kW</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">|</span>
            <span>
              Base: <strong className="text-slate-700">{activePoint.baseLoadKw.toFixed(1)} kW</strong>
            </span>
          </div>
        )}
      </div>

      {/* SVG Real-Time Chart */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto select-none cursor-crosshair overflow-visible"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIndex(null)}
          role="img"
          aria-label="Real-time EV charging station power fluctuations chart"
        >
          <defs>
            <linearGradient id="coordLoadGrad" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={
                  !config.coordinationEnabled && isCurrentlyOverloaded
                    ? '#dc2626'
                    : isCurrentlyOverloaded
                      ? '#d97706'
                      : '#15803d'
                }
                stopOpacity="0.16"
              />
              <stop offset="100%" stopColor="#15803d" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Y gridlines */}
          {yTicks.map((tick) => {
            const y = pad.top + plotH - (tick / maxY) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={pad.left + plotW}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeWidth="1"
                />
                <text
                  x={pad.left - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px] font-mono tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Y axis unit label */}
          <text
            x={pad.left - 8}
            y={pad.top - 7}
            textAnchor="end"
            className="fill-slate-400 text-[10px] font-mono"
          >
            kW
          </text>

          {/* Overload event vertical shading */}
          {points.map((pt, idx) => {
            if (!pt.overloadTriggered || idx === 0) return null;
            const prev = points[idx - 1];
            return (
              <rect
                key={`ov-${pt.index}`}
                x={prev.x}
                y={pad.top}
                width={Math.max(1, pt.x - prev.x)}
                height={plotH}
                fill="#fef3c7"
                opacity="0.45"
              />
            );
          })}

          {/* Base load filled area + line */}
          {baseArea && <path d={baseArea} fill="#cbd5e1" fillOpacity="0.35" />}
          {baseLine && (
            <path d={baseLine} fill="none" stroke="#94a3b8" strokeWidth="1.25" />
          )}

          {/* Coordinated total load area + line */}
          {coordArea && <path d={coordArea} fill="url(#coordLoadGrad)" />}

          {/* Uncoordinated theoretical demand (dashed amber) */}
          {uncoordLine && (
            <path
              d={uncoordLine}
              fill="none"
              stroke="#d97706"
              strokeWidth="1.75"
              strokeDasharray="5 4"
              opacity="0.85"
            />
          )}

          {/* Coordinated actual total load line */}
          {coordLine && (
            <path
              d={coordLine}
              fill="none"
              stroke={
                !config.coordinationEnabled && isCurrentlyOverloaded
                  ? '#dc2626'
                  : '#15803d'
              }
              strokeWidth="2.4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Transformer Safe Operating Limit threshold line */}
          <line
            x1={pad.left}
            y1={limitY}
            x2={pad.left + plotW}
            y2={limitY}
            stroke="#dc2626"
            strokeWidth="1.5"
            strokeDasharray="6 4"
          />
          <text
            x={pad.left + plotW + 6}
            y={limitY + 3.5}
            className="fill-rose-600 text-[10px] font-mono font-semibold tabular-nums"
          >
            {config.transformerLimitKw}kW
          </text>

          {/* X-axis timestamps */}
          {points
            .filter((_, i) => i === 0 || i === points.length - 1 || i % 8 === 0)
            .map((pt) => (
              <text
                key={`tx-${pt.index}`}
                x={pt.x}
                y={pad.top + plotH + 18}
                textAnchor="middle"
                className="fill-slate-400 text-[10px] font-mono tabular-nums"
              >
                {pt.timeLabel}
              </text>
            ))}

          {/* Crosshair & Active point markers */}
          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={pad.top}
                x2={activePoint.x}
                y2={pad.top + plotH}
                stroke="#64748b"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.yUncoord}
                r="3.5"
                fill="#ffffff"
                stroke="#d97706"
                strokeWidth="2"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.yCoord}
                r="4"
                fill="#15803d"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Simulation & Transformer Control Bar */}
      <div className="flex flex-col gap-3 pt-3 border-t border-slate-100 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2.5 text-slate-700">
              <span className="font-medium whitespace-nowrap">Manual Grid Load (0–100 kW)</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={config.baseLoadBaselineKw}
                onChange={(e) =>
                  onUpdateConfig({ baseLoadBaselineKw: Number(e.target.value) })
                }
                className="w-28 accent-emerald-700 cursor-pointer"
              />
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                aria-label="Manual Grid Load kW"
                value={loadDraft}
                onFocus={() => setEditingLoad(true)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setLoadDraft(raw);
                  if (raw.trim() !== '') {
                    const num = Number(raw);
                    if (Number.isFinite(num)) {
                      onUpdateConfig({
                        baseLoadBaselineKw: Math.min(100, Math.max(0, num)),
                      });
                    }
                  }
                }}
                onBlur={() => {
                  setEditingLoad(false);
                  setLoadDraft(String(config.baseLoadBaselineKw));
                }}
                className="w-16 rounded border border-slate-300 px-2 py-1 text-xs font-mono tabular-nums font-semibold text-slate-900"
              />
              <span className="font-mono text-slate-500">kW</span>
            </label>

            <label className="flex items-center gap-2.5 text-slate-700">
              <span className="font-medium whitespace-nowrap">Overload Threshold</span>
              <input
                type="range"
                min={40}
                max={160}
                step={5}
                value={config.transformerLimitKw}
                onChange={(e) =>
                  onUpdateConfig({ transformerLimitKw: Number(e.target.value) })
                }
                className="w-24 accent-rose-600 cursor-pointer"
              />
              <input
                type="number"
                min={1}
                max={500}
                step={1}
                aria-label="Overload Threshold kW"
                value={limitDraft}
                onFocus={() => setEditingLimit(true)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setLimitDraft(raw);
                  if (raw.trim() !== '') {
                    const num = Number(raw);
                    if (Number.isFinite(num) && num >= 10) {
                      onUpdateConfig({
                        transformerLimitKw: Math.min(500, Math.max(10, num)),
                      });
                    }
                  }
                }}
                onBlur={() => {
                  setEditingLimit(false);
                  setLimitDraft(String(config.transformerLimitKw));
                }}
                className="w-16 rounded border border-slate-300 px-2 py-1 text-xs font-mono tabular-nums font-semibold text-rose-700"
              />
              <span className="font-mono text-slate-500">kW</span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={config.fluctuationEnabled}
              onChange={(e) =>
                onUpdateConfig({ fluctuationEnabled: e.target.checked })
              }
              className="rounded border-slate-300 accent-emerald-700 cursor-pointer"
            />
            <span>Live grid fluctuations (±2.5 kW ripple around manual setpoint)</span>
          </label>

          <button
            type="button"
            disabled={updatingConfig}
            onClick={() => onUpdateConfig({ loadSpikeActive: !config.loadSpikeActive })}
            className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              config.loadSpikeActive
                ? 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {config.loadSpikeActive ? 'Clear Grid Spike (+32 kW)' : 'Inject Grid Spike (+32 kW)'}
          </button>
        </div>
      </div>
    </section>
  );
};
