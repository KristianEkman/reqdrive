import { ApiHardBlockError, AppState, ComputedItem, ItemState, ItemType, PendingPrInfo } from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

  if (res.status === 204) return undefined as T;

  const data = await res.json();
  if (!res.ok) {
    if (res.status === 409 && data.error === 'HARD_BLOCK') {
      throw new ApiHardBlockError(data.itemId, data.targetState, data.reasons);
    }
    throw new Error(data.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getState: () => request<AppState>('/api/state'),

  createItem: (payload: {
    type: ItemType;
    title: string;
    parent?: string;
    description?: string;
    state?: ItemState;
    assignee?: string;
    branch?: string;
    blocked_by?: string[];
    acceptance_criteria?: string[];
  }) =>
    request<ComputedItem>('/api/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateItem: (
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      parent: string | null;
      order: number;
      assignee: string | null;
      branch: string | null;
      blocked_by: string[];
      prs: string[];
      acceptance_criteria: { text: string; checked: boolean }[];
    }>
  ) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteItem: (id: string) =>
    request<void>(`/api/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  moveState: (
    id: string,
    state: ItemState,
    opts?: { force?: boolean; reason?: string }
  ) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: JSON.stringify({ state, ...opts }),
    }),

  resetOverride: (id: string) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}/reset-override`, {
      method: 'POST',
    }),

  addCriterion: (id: string, text: string) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}/criteria`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  toggleCriterion: (id: string, index: number, checked: boolean) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}/criteria/${index}`, {
      method: 'PATCH',
      body: JSON.stringify({ checked }),
    }),

  addVerification: (id: string, payload: { author?: string; pr?: string; body: string }) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  linkPr: (id: string, url: string) =>
    request<ComputedItem>(`/api/items/${encodeURIComponent(id)}/prs`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

  syncGitHub: () =>
    request<{
      pendingPrs?: Record<string, PendingPrInfo[]>;
      autoTransitioned: { id: string; pr: string }[];
      blockedMerges: { id: string; pr: string; reasons: unknown[] }[];
    }>('/api/sync', { method: 'POST' }),
};
