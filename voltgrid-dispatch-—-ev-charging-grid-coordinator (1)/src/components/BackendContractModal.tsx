import React, { useEffect, useState } from 'react';
import { X, Check } from 'lucide-react';
import { getApiBaseUrl, setCustomApiBaseUrl } from '../services/gridApi';

interface BackendContractModalProps {
  open: boolean;
  transportMode: 'sse' | 'polling' | 'reconnecting';
  onClose: () => void;
  onEndpointUpdated: () => void;
}

export const BackendContractModal: React.FC<BackendContractModalProps> = ({
  open,
  transportMode,
  onClose,
  onEndpointUpdated,
}) => {
  const [apiUrl, setApiUrl] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (open) {
      setApiUrl(getApiBaseUrl());
      setSavedNotice(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setCustomApiBaseUrl(apiUrl);
    setSavedNotice(true);
    onEndpointUpdated();
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="backend-modal-title"
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div>
            <div className="text-xs font-mono text-slate-500">
              Transport: {transportMode.toUpperCase()}
            </div>
            <h3 id="backend-modal-title" className="text-lg font-semibold text-slate-900">
              Backend Branch Integration &amp; API Contract
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backend modal"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 flex flex-col gap-5 max-h-[80vh] overflow-y-auto">
          <form onSubmit={handleSaveUrl} className="flex flex-col gap-2">
            <label
              htmlFor="backend-base-url"
              className="text-xs font-medium text-slate-700"
            >
              Backend API Base URL (leave blank for same-origin /api or set VITE_API_BASE_URL)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="backend-base-url"
                type="text"
                value={apiUrl}
                onChange={(e) => setApiUrl(e.target.value)}
                placeholder="e.g. http://localhost:8000"
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {savedNotice ? (
                  <span className="inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Connected
                  </span>
                ) : (
                  'Apply Endpoint'
                )}
              </button>
            </div>
            <p className="text-xs text-slate-500">
              When deploying your frontend GitHub branch separately from your backend branch, set{' '}
              <code className="font-mono text-slate-700">VITE_API_BASE_URL</code> or configure it above.
              The client automatically falls back from SSE to REST polling if your backend only exposes{' '}
              <code className="font-mono text-slate-700">GET /api/grid/state</code>.
            </p>
          </form>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 text-xs font-semibold text-slate-800">
              Expected REST &amp; Stream Endpoints
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="px-4 py-2.5 flex items-baseline justify-between gap-4">
                <code className="font-mono font-semibold text-sky-700">GET /api/grid/state</code>
                <span className="text-slate-600 text-right">Returns full GridStateSnapshot</span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between gap-4">
                <code className="font-mono font-semibold text-sky-700">GET /api/grid/stream</code>
                <span className="text-slate-600 text-right">Optional SSE stream emitting GridStateSnapshot</span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between gap-4">
                <code className="font-mono font-semibold text-emerald-700">PUT /api/slots/:slotId</code>
                <span className="text-slate-600 text-right">Connect or update bay (EvSlotInput)</span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between gap-4">
                <code className="font-mono font-semibold text-rose-700">DELETE /api/slots/:slotId</code>
                <span className="text-slate-600 text-right">Disconnect EV from bay 1–4</span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between gap-4">
                <code className="font-mono font-semibold text-amber-700">PATCH /api/grid/config</code>
                <span className="text-slate-600 text-right">Update transformerLimitKw, coordinationEnabled, loadSpikeActive</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
