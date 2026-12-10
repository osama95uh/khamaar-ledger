import type { FarmStateSnapshot } from '../types/farm.ts';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });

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

  seedDemo: () => request<FarmStateSnapshot>('/api/demo-seed', { method: 'POST' }),
  resetData: () => request<FarmStateSnapshot>('/api/reset-data', { method: 'POST' }),
  restoreBackup: (payload: unknown) =>
    request<FarmStateSnapshot>('/api/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
