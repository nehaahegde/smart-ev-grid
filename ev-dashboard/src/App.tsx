import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Gauge,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { EvSlotCard } from './components/EvSlotCard';
import { ExpandedSlotChartModal } from './components/ExpandedSlotChartModal';
import { LivePowerChart } from './components/LivePowerChart';
import { SlotConfigModal } from './components/SlotConfigModal';
import { gridApi } from './services/gridApi';
import type { EvSlot, EvSlotInput, GridConfig, GridStateSnapshot } from './types/grid';

export default function App() {
  const [snapshot, setSnapshot] = useState<GridStateSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [updatingConfig, setUpdatingConfig] = useState(false);

  const [selectedSlotId, setSelectedSlotId] = useState<1 | 2 | 3 | 4 | null>(null);
  const [expandedSlotId, setExpandedSlotId] = useState<1 | 2 | 3 | 4 | null>(null);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [streamVersion, setStreamVersion] = useState(0);

  useEffect(() => {
    let active = true;

    gridApi
      .getState()
      .then((data) => {
        if (!active) return;
        setSnapshot(data);
        setConnectionError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setConnectionError(err instanceof Error ? err.message : 'Unable to reach grid backend');
        setLoading(false);
      });

    const unsubscribe = gridApi.subscribe(
      (data) => {
        if (!active) return;
        setSnapshot(data);
        setConnectionError(null);
        setLoading(false);
      },
      (_mode, err) => {
        if (!active) return;
        if (err) setConnectionError(err);
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [streamVersion]);

  const handleUpdateConfig = useCallback(async (patch: Partial<GridConfig>) => {
    setUpdatingConfig(true);
    try {
      const next = await gridApi.updateConfig(patch);
      setSnapshot(next);
      setConnectionError(null);
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Failed to update configuration');
    } finally {
      setUpdatingConfig(false);
    }
  }, []);

  const handleSaveSlot = useCallback(async (slotId: 1 | 2 | 3 | 4, input: EvSlotInput) => {
    const next = await gridApi.connectSlot(slotId, input);
    setSnapshot(next);
  }, []);

  const handleDisconnectSlot = useCallback(async (slotId: 1 | 2 | 3 | 4) => {
    const next = await gridApi.disconnectSlot(slotId);
    setSnapshot(next);
  }, []);

  const handleResetDemo = useCallback(async () => {
    setUpdatingConfig(true);
    try {
      const next = await gridApi.resetSimulation();
      setSnapshot(next);
      setConnectionError(null);
    } catch (err) {
      setConnectionError(err instanceof Error ? err.message : 'Failed to reset simulation');
    } finally {
      setUpdatingConfig(false);
    }
  }, []);

  const selectedSlot: EvSlot | null =
    snapshot?.slots.find((s) => s.id === selectedSlotId) ?? null;
  const expandedSlot: EvSlot | null =
    snapshot?.slots.find((s) => s.id === expandedSlotId) ?? null;

  const isSpikeActive = snapshot?.config.loadSpikeActive ?? false;

  return (
    <div className="min-h-screen bg-[#f4f5f2] text-slate-900 flex flex-col">
      {/* Clean 3-Zone Top Navigation */}
      <header className="bg-white/95 backdrop-blur-xs border-b border-[#e2e5e0] sticky top-0 z-30">
        <div className="max-w-[1400px] mx-auto px-6 h-15 flex items-center justify-between gap-8">
          <a
            href="#station-overview"
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            VoltGrid Dispatch
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#charging-bays"
              className="hover:text-emerald-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Charging Bays
            </a>
            <a
              href="#live-telemetry"
              className="hover:text-emerald-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Live Feeder
            </a>
            <button
              type="button"
              onClick={() => {
                setMatrixOpen(true);
                window.setTimeout(() => {
                  document.getElementById('priority-queue')?.scrollIntoView({ behavior: 'smooth' });
                }, 40);
              }}
              className="hover:text-emerald-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Priority Matrix
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={!snapshot || updatingConfig}
              onClick={() =>
                handleUpdateConfig({ loadSpikeActive: !isSpikeActive })
              }
              className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                isSpikeActive
                  ? 'bg-rose-700 text-white hover:bg-rose-800'
                  : 'bg-emerald-900 text-white hover:bg-emerald-950'
              }`}
            >
              {isSpikeActive ? 'Clear Grid Spike' : 'Simulate Grid Spike'}
            </button>
          </div>
        </div>
      </header>

      <main
        id="station-overview"
        className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-7 flex flex-col gap-6"
      >
        {/* Approachable Station Intro Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-[28px] font-display font-semibold tracking-tight text-slate-900 text-balance leading-tight">
              Substation Load &amp; EV Bay Coordination
            </h1>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Balancing live transformer headroom against driver departure deadlines across four active charging bays.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={updatingConfig}
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-[#e2e5e0] rounded-lg hover:border-emerald-300 hover:text-emerald-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Connection Error Alert */}
        {connectionError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                <strong>Connection Issue:</strong> {connectionError}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStreamVersion((v) => v + 1)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-rose-200 rounded-md text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loading && !snapshot && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
            <div className="lg:col-span-12 h-24 bg-white border border-[#e2e5e0] rounded-xl" />
            <div className="lg:col-span-5 h-96 bg-white border border-[#e2e5e0] rounded-xl" />
            <div className="lg:col-span-7 h-96 bg-white border border-[#e2e5e0] rounded-xl" />
          </div>
        )}

        {snapshot && (
          <>
            {/* Overload / At-Risk Warning Banner */}
            {snapshot.warningMessage ? (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm ${
                  snapshot.systemStatus === 'critical_overload' ||
                  snapshot.systemStatus === 'at_risk'
                    ? 'border-rose-300 bg-rose-50/90 text-rose-950'
                    : 'border-amber-300 bg-amber-50/90 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      snapshot.systemStatus === 'critical_overload' ||
                      snapshot.systemStatus === 'at_risk'
                        ? 'text-rose-600'
                        : 'text-amber-600'
                    }`}
                  />
                  <span className="font-medium leading-snug">
                    {snapshot.warningMessage}
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums whitespace-nowrap shrink-0 text-slate-700">
                  Headroom: {snapshot.metrics.headroomKw.toFixed(1)} kW · Peak Shaved:{' '}
                  {snapshot.metrics.peakShavedKw.toFixed(1)} kW
                </span>
              </div>
            ) : (
              <div className="rounded-xl border border-[#dce4dc] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    <strong className="text-slate-900">Grid Nominal:</strong> Substation operating
                    within {snapshot.config.transformerLimitKw} kW safe limit with all departure
                    targets supported.
                  </span>
                </div>
                <span className="font-mono tabular-nums text-slate-500">
                  Available Headroom: {snapshot.metrics.headroomKw.toFixed(1)} kW
                </span>
              </div>
            )}

            {/* 4-Column Station Summary Strip */}
            <section
              aria-label="Key station telemetry"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              <div className="bg-white border border-[#e2e5e0] rounded-xl p-4">
                <div className="text-xs text-slate-500">Total Transformer Load</div>
                <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span
                    className={`text-2xl font-bold ${
                      !snapshot.config.coordinationEnabled &&
                      snapshot.metrics.overloadActive
                        ? 'text-rose-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {snapshot.metrics.totalCoordinatedGridKw.toFixed(1)}
                  </span>
                  <span className="text-xs text-slate-500">
                    / {snapshot.config.transformerLimitKw} kW
                  </span>
                </div>
                <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                  {snapshot.metrics.utilizationPct.toFixed(1)}% utilized ·{' '}
                  {Math.max(
                    0,
                    snapshot.config.transformerLimitKw -
                      snapshot.metrics.totalCoordinatedGridKw
                  ).toFixed(1)}{' '}
                  kW margin
                </div>
              </div>

              <div className="bg-white border border-[#e2e5e0] rounded-xl p-4">
                <div className="text-xs text-slate-500">Peak Load Mitigated</div>
                <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-emerald-800">
                    {snapshot.metrics.peakShavedKw.toFixed(1)}
                  </span>
                  <span className="text-xs text-slate-500">kW shaved</span>
                </div>
                <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                  Uncoord: {snapshot.metrics.totalUncoordinatedGridKw.toFixed(1)} kW · EV:{' '}
                  {snapshot.metrics.totalCoordinatedEvKw.toFixed(1)} kW
                </div>
              </div>

              <div className="bg-white border border-[#e2e5e0] rounded-xl p-4">
                <div className="text-xs text-slate-500">Active Charging Bays</div>
                <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-slate-900">
                    {snapshot.metrics.connectedSlotsCount}
                  </span>
                  <span className="text-xs text-slate-500">/ 4 bays</span>
                </div>
                <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                  {snapshot.metrics.throttledSlotsCount} throttled ·{' '}
                  <span
                    className={
                      snapshot.metrics.atRiskSlotsCount > 0
                        ? 'text-rose-700 font-semibold'
                        : ''
                    }
                  >
                    {snapshot.metrics.atRiskSlotsCount} at risk
                  </span>
                </div>
              </div>

              <div className="bg-white border border-[#e2e5e0] rounded-xl p-4">
                <div className="text-xs text-slate-500">Local Base Feeder Load</div>
                <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="text-2xl font-bold text-slate-900">
                    {snapshot.metrics.baseLoadKw.toFixed(1)}
                  </span>
                  <span className="text-xs text-slate-500">kW</span>
                </div>
                <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                  EV Headroom: {snapshot.metrics.headroomKw.toFixed(1)} kW available
                </div>
              </div>
            </section>

            {/* Primary Asymmetric Split: 4 Visual Charging Bays (Left) + Live Feeder Graph (Right) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section
                id="charging-bays"
                className="lg:col-span-5 flex flex-col gap-3"
                aria-label="EV Charging Bays"
              >
                <div className="flex items-baseline justify-between px-0.5">
                  <div>
                    <h2 className="text-base font-display font-semibold text-slate-900">
                      Charging Bays
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select any bay to inspect full telemetry and edit session details
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-3">
                  {snapshot.slots.map((slot) => (
                    <EvSlotCard
                      key={slot.id}
                      slot={slot}
                      onSelectSlot={(s) => setSelectedSlotId(s.id)}
                      onExpandChart={(s) => setExpandedSlotId(s.id)}
                    />
                  ))}
                </div>
              </section>

              <div className="lg:col-span-7">
                <LivePowerChart
                  telemetry={snapshot.telemetry}
                  config={snapshot.config}
                  onUpdateConfig={handleUpdateConfig}
                  updatingConfig={updatingConfig}
                />
              </div>
            </div>

            {/* Collapsible Priority Matrix (Collapsed by default so slot details stay hidden until expanded) */}
            <section
              id="priority-queue"
              className="bg-white border border-[#e2e5e0] rounded-xl overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setMatrixOpen((open) => !open)}
                className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-[#f9faf8] transition-colors cursor-pointer"
              >
                <div>
                  <h2 className="text-sm font-display font-semibold text-slate-900">
                    Station Priority &amp; Departure Matrix
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {matrixOpen
                      ? 'Comparing urgency rank, energy deficit, and departure feasibility across all four bays'
                      : 'Expand to view full cross-bay urgency ranking and departure feasibility table'}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-900 whitespace-nowrap shrink-0">
                  {matrixOpen ? 'Hide Matrix' : 'View Matrix'}
                  {matrixOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </span>
              </button>

              {matrixOpen && (
                <div className="overflow-x-auto border-t border-[#e2e5e0]">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-[#f7f8f6] text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4">Bay</th>
                        <th className="py-2.5 px-4">Vehicle</th>
                        <th className="py-2.5 px-4 text-right">Priority</th>
                        <th className="py-2.5 px-4 text-right">Battery / Next km</th>
                        <th className="py-2.5 px-4 text-right">Energy Needed</th>
                        <th className="py-2.5 px-4 text-right">Min Avg Rate</th>
                        <th className="py-2.5 px-4 text-right">Allocated / Req</th>
                        <th className="py-2.5 px-4 text-right">Proj. at Dep</th>
                        <th className="py-2.5 px-4">Feasibility</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {snapshot.slots.map((slot) => (
                        <tr
                          key={slot.id}
                          onClick={() => setSelectedSlotId(slot.id)}
                          className="hover:bg-emerald-50/40 transition-colors cursor-pointer h-11"
                        >
                          <td className="py-2 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {slot.label}
                          </td>
                          <td className="py-2 px-4 text-slate-900 font-medium whitespace-nowrap">
                            {slot.connected ? slot.vehicleName : 'Available'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-700">
                            {slot.priorityRank !== null ? `#${slot.priorityRank}` : '—'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-700">
                            {slot.connected
                              ? `${slot.currentSoc.toFixed(0)}% · ${slot.distanceNeededKm.toFixed(0)} km`
                              : '—'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-700">
                            {slot.connected ? `${slot.energyNeededKwh.toFixed(1)} kWh` : '—'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-700">
                            {slot.connected ? `${slot.minRequiredKw.toFixed(1)} kW` : '—'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 font-semibold">
                            {slot.connected
                              ? `${slot.allocatedKw.toFixed(1)} / ${slot.requestedKw.toFixed(1)} kW`
                              : '—'}
                          </td>
                          <td
                            className={`py-2 px-4 text-right font-mono tabular-nums font-semibold ${
                              slot.deadlineRisk ? 'text-rose-700' : 'text-slate-800'
                            }`}
                          >
                            {slot.connected
                              ? `${slot.projectedSocAtDeparture.toFixed(0)}%`
                              : '—'}
                          </td>
                          <td className="py-2 px-4 whitespace-nowrap">
                            {!slot.connected ? (
                              <span className="text-slate-400">Standby</span>
                            ) : slot.deadlineRisk ? (
                              <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                At Risk (-{slot.shortfallKwh.toFixed(1)} kWh)
                              </span>
                            ) : slot.status === 'throttled' ? (
                              <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                <Gauge className="w-3.5 h-3.5" />
                                Throttled (On Track)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                On Track
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Modals */}
      <SlotConfigModal
        slot={selectedSlot}
        onClose={() => setSelectedSlotId(null)}
        onSave={handleSaveSlot}
        onDisconnect={handleDisconnectSlot}
      />

      <ExpandedSlotChartModal
        slot={expandedSlot}
        onClose={() => setExpandedSlotId(null)}
      />
    </div>
  );
}
