import type {
  FarmStateSnapshot,
  WeatherForecastResponse,
  WeatherLocation,
  WeatherSearchResult,
} from '../types/farm.ts';

let inMemoryAuthToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function setOnUnauthorized(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

function buildAuthHeaders(extra?: HeadersInit): Record<string, string> {
  const headers: Record<string, string> = {};
  if (extra) {
    const incoming = new Headers(extra);
    incoming.forEach((value, key) => {
      headers[key] = value;
    });
  }
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  return headers;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(options?.headers),
    },
  });

  if (res.status === 401 && !url.startsWith('/api/lock/')) {
    inMemoryAuthToken = null;
    unauthorizedHandler?.();
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export interface LockStatusResponse {
  pinEnabled: boolean;
  unlocked: boolean;
}

export interface LockAuthResponse {
  pinEnabled: boolean;
  unlocked: boolean;
  token?: string | null;
}

export const lockApi = {
  getStatus: () => request<LockStatusResponse>('/api/lock/status'),

  setupPin: async (pin: string) => {
    const data = await request<LockAuthResponse>('/api/lock/setup', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
    if (data.token) setApiAuthToken(data.token);
    return data;
  },

  unlock: async (pin: string) => {
    const data = await request<LockAuthResponse>('/api/lock/unlock', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
    if (data.token) setApiAuthToken(data.token);
    return data;
  },

  changePin: async (currentPin: string, newPin: string) => {
    const data = await request<LockAuthResponse>('/api/lock/change', {
      method: 'POST',
      body: JSON.stringify({ currentPin, newPin }),
    });
    if (data.token) setApiAuthToken(data.token);
    return data;
  },

  disablePin: async (currentPin: string) => {
    const data = await request<LockAuthResponse>('/api/lock/disable', {
      method: 'POST',
      body: JSON.stringify({ currentPin }),
    });
    setApiAuthToken(null);
    return data;
  },

  lockNow: async () => {
    try {
      await request<{ ok: boolean }>('/api/lock/logout', { method: 'POST' });
    } finally {
      setApiAuthToken(null);
    }
  },
};

export const farmApi = {
  getState: () => request<FarmStateSnapshot>('/api/farm-state'),

  createBatch: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/batches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateBatch: (id: number, payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>(`/api/batches/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteBatch: (id: number) =>
    request<FarmStateSnapshot>(`/api/batches/${id}`, { method: 'DELETE' }),

  createFlock: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/flocks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateFlock: (id: number, payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>(`/api/flocks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteFlock: (id: number) =>
    request<FarmStateSnapshot>(`/api/flocks/${id}`, { method: 'DELETE' }),

  createEggLog: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/egg-logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteEggLog: (id: number) =>
    request<FarmStateSnapshot>(`/api/egg-logs/${id}`, { method: 'DELETE' }),

  createSale: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/sales', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  collectPayment: (saleId: number, payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>(`/api/sales/${saleId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteSale: (id: number) =>
    request<FarmStateSnapshot>(`/api/sales/${id}`, { method: 'DELETE' }),

  createExpense: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteExpense: (id: number) =>
    request<FarmStateSnapshot>(`/api/expenses/${id}`, { method: 'DELETE' }),

  createFeedRecipe: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/feed-recipes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteFeedRecipe: (id: number) =>
    request<FarmStateSnapshot>(`/api/feed-recipes/${id}`, { method: 'DELETE' }),

  createFlockPhoto: (payload: Record<string, unknown>) =>
    request<FarmStateSnapshot>('/api/flock-photos', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteFlockPhoto: (id: number) =>
    request<FarmStateSnapshot>(`/api/flock-photos/${id}`, { method: 'DELETE' }),

  seedDemo: () => request<FarmStateSnapshot>('/api/demo-seed', { method: 'POST' }),
  resetData: () => request<FarmStateSnapshot>('/api/reset-data', { method: 'POST' }),
  restoreBackup: (payload: unknown) =>
    request<FarmStateSnapshot>('/api/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  exportBackup: async () => {
    const res = await fetch('/api/export', {
      headers: buildAuthHeaders(),
    });
    if (res.status === 401) {
      inMemoryAuthToken = null;
      unauthorizedHandler?.();
      throw new Error('App is locked.');
    }
    if (!res.ok) {
      throw new Error(`Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'khamaar-ledger-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};

export const weatherApi = {
  getForecast: (refresh = false) =>
    request<WeatherForecastResponse>(`/api/weather${refresh ? '?refresh=1' : ''}`),

  searchLocations: (query: string) =>
    request<{ results: WeatherSearchResult[] }>(
      `/api/weather/search?q=${encodeURIComponent(query)}`
    ),

  saveLocation: (location: WeatherLocation) =>
    request<WeatherForecastResponse>('/api/weather/location', {
      method: 'POST',
      body: JSON.stringify(location),
    }),
};

