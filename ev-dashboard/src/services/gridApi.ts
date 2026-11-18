import type { EvSlotInput, GridConfig, GridStateSnapshot } from '../types/grid';

const STORAGE_KEY = 'voltgrid_api_base_url';

/**
 * Resolves the active backend base URL.
 * Priority:
 * 1. Runtime override saved in localStorage (useful when testing an external GitHub backend branch)
 * 2. Build-time VITE_API_BASE_URL env variable
 * 3. Same-origin ('') for integrated Express / proxy deployments
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored !== null && stored.trim().length > 0) {
      return stored.trim().replace(/\/+$/, '');
    }
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return envUrl ? envUrl.trim().replace(/\/+$/, '') : '';
}

export function setCustomApiBaseUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const normalized = url.trim().replace(/\/+$/, '');
  if (!normalized) {
    window.localStorage.removeItem(STORAGE_KEY);
  } else {
    window.localStorage.setItem(STORAGE_KEY, normalized);
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(errorText || `Request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}

export const gridApi = {
  getState(): Promise<GridStateSnapshot> {
    return requestJson<GridStateSnapshot>('/api/grid/state');
  },

  connectSlot(slotId: 1 | 2 | 3 | 4, payload: EvSlotInput): Promise<GridStateSnapshot> {
    return requestJson<GridStateSnapshot>(`/api/slots/${slotId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  disconnectSlot(slotId: 1 | 2 | 3 | 4): Promise<GridStateSnapshot> {
    return requestJson<GridStateSnapshot>(`/api/slots/${slotId}`, {
      method: 'DELETE',
    });
  },

  updateConfig(patch: Partial<GridConfig>): Promise<GridStateSnapshot> {
    return requestJson<GridStateSnapshot>('/api/grid/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  resetSimulation(): Promise<GridStateSnapshot> {
    return requestJson<GridStateSnapshot>('/api/grid/reset', {
      method: 'POST',
    });
  },

  /**
   * Subscribes to live grid telemetry via Server-Sent Events (/api/grid/stream),
   * automatically falling back to REST polling (/api/grid/state) if SSE is unavailable
   * on an external backend implementation.
   */
  subscribe(
    onSnapshot: (snapshot: GridStateSnapshot) => void,
    onTransportChange: (mode: 'sse' | 'polling' | 'reconnecting', error?: string) => void
  ): () => void {
    let closed = false;
    let eventSource: EventSource | null = null;
    let pollTimer: number | null = null;

    const startPolling = () => {
      if (closed || pollTimer !== null) return;
      onTransportChange('polling');
      const poll = async () => {
        if (closed) return;
        try {
          const snapshot = await gridApi.getState();
          if (!closed) {
            onSnapshot(snapshot);
            onTransportChange('polling');
          }
        } catch (err) {
          if (!closed) {
            onTransportChange(
              'reconnecting',
              err instanceof Error ? err.message : 'Backend connection interrupted'
            );
          }
        }
      };
      void poll();
      pollTimer = window.setInterval(poll, 1800);
    };

    const connectSse = () => {
      if (closed) return;
      if (typeof EventSource === 'undefined') {
        startPolling();
        return;
      }

      const baseUrl = getApiBaseUrl();
      eventSource = new EventSource(`${baseUrl}/api/grid/stream`);

      eventSource.onopen = () => {
        if (!closed) {
          onTransportChange('sse');
        }
      };

      eventSource.onmessage = (event) => {
        if (closed) return;
        try {
          const parsed = JSON.parse(event.data) as GridStateSnapshot;
          onSnapshot(parsed);
          onTransportChange('sse');
        } catch {
          // Ignore malformed heartbeat frames
        }
      };

      eventSource.onerror = () => {
        if (closed) return;
        eventSource?.close();
        eventSource = null;
        startPolling();
      };
    };

    connectSse();

    return () => {
      closed = true;
      eventSource?.close();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
    };
  },
};
