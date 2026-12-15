import { PublishState } from "../types";
import { enquiryOnly } from './release-mode';
import { readReviewedCollection } from './enquiry-catalogue';
import type { NewWatchCopy, RetailEntry, RetailQueue } from "../server/retailers/types";
export type { RetailEntry, RetailQueue } from "../server/retailers/types";
import type { PricingQuote } from "../api/_lib/pricing";
import type {
  Operation,
  OperationState,
  RefundReason,
  SourceCheck,
} from "../api/_lib/order-operations";
import type { WatchPhoto } from "./watch-photos";
import type { CoverProof, MattePortrait } from "./matte-portraits";
export type { CoverProof } from "./matte-portraits";

const TOKEN_KEY = "chronos_admin_token";
const AUTH_CHANGE = "mvw-admin-auth-change";

const API_BASE = (import.meta as any).env?.VITE_API_BASE || "";

export function studioRequest<T = any>(
  method: "GET" | "POST",
  body?: unknown,
): Promise<T> {
  return request<T>(
    "/api/studio",
    { method, ...(body ? { body: JSON.stringify(body) } : {}) },
    true,
  );
}

// Binary PNG avoids base64 inflating a lossless photograph beyond serverless response limits.
export async function studioRender(
  body: Record<string, unknown>,
): Promise<{ imageDataUrl: string; manifest: Record<string, any>; proof?: string }> {
  const token = getToken();
  const res = await fetch(`${API_BASE}/api/studio`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ ...body, responseFormat: "png" }),
  });
  if (!res.ok) {
    if (res.status === 401 && token === getToken()) clearToken();
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "REQUEST_FAILED");
  }
  const manifest = JSON.parse(
    decodeURIComponent(res.headers.get("X-Studio-Manifest") || "{}"),
  );
  const blob = await res.blob();
  const imageDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  return { imageDataUrl, manifest, proof: res.headers.get("X-Studio-Photo-Proof") ?? undefined };
}

export function fetchMattePortraits(signal: AbortSignal) {
  return request<{ portraits: MattePortrait[] }>('/api/studio?portraits=1', { signal }, true);
}

export function fetchCoverProofs(signal: AbortSignal) {
  return request<{ proofs: CoverProof[] }>('/api/studio?espressoProofs=1', { signal }, true);
}

export async function studioSavedPhoto(path: string, signal?: AbortSignal): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, { signal, headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401 && token === getToken()) clearToken();
  if (!res.ok) throw new Error("STUDIO_STORAGE_UNAVAILABLE");
  return res.blob();
}

function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
  window.dispatchEvent(new Event(AUTH_CHANGE));
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event(AUTH_CHANGE));
}

export function hasToken(): boolean {
  return !!getToken();
}

export function subscribeAdminAuth(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === TOKEN_KEY || event.key === null) onChange();
  };
  window.addEventListener(AUTH_CHANGE, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTH_CHANGE, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

async function request<T>(
  path: string,
  opts: RequestInit = {},
  auth = false,
): Promise<T> {
  const headers: Record<string, string> = {
    ...(opts.headers as any),
  };

  if (!headers["Content-Type"] && !(opts.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const token = auth ? getToken() : "";
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    if (res.status === 401 && token && token === getToken()) clearToken();
    const err: any = new Error(data?.error || "REQUEST_FAILED");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}

export async function login(password: string): Promise<void> {
  const { token } = await request<{ token: string }>(
    "/api/auth/login",
    {
      method: "POST",
      body: JSON.stringify({ password }),
    },
    false,
  );
  setToken(token);
}

export async function fetchNewWatches(signal:AbortSignal) {
  if (enquiryOnly) return (await readReviewedCollection(signal)).models;
  const {watches}=await request<{watches:import('../server/retailers/types').NewWatchListing[]}>(
    '/api/items?collection=new', {method:'GET',signal}, false);
  return watches;
}

export async function fetchPublicItems() {
  if (enquiryOnly) return (await readReviewedCollection()).items;
  const { items } = await request<{ items: any[] }>(
    "/api/items",
    { method: "GET" },
    false,
  );
  return items;
}

export async function fetchAllItems() {
  const { items } = await request<{ items: any[] }>(
    "/api/items",
    { method: "GET" },
    true,
  );
  return items;
}

export async function fetchItem(id: string, admin = false) {
  if (enquiryOnly) {
    if (admin) throw new Error('Staff tools are unavailable on this site');
    return (await readReviewedCollection()).items.find(item => item.id === id) ?? null;
  }
  const { item } = await request<{ item: any }>(
    `/api/item/${encodeURIComponent(id)}`,
    { method: "GET" },
    admin,
  );
  return item;
}

type PhotoSelectionInput = {
  decision: 'suitable' | 'hold';
  sourceUrl: string | null;
  note: string;
  version: string;
};

export function savePhotoSelection(id: string, input: PhotoSelectionInput) {
  return patchItem(id, { photoSelection: input });
}

export async function patchItem(
  id: string,
  patch: Partial<{
    publishStatus: PublishState;
    titleBoutique: string;
    description: string;
    score: number;
    photoReview: WatchPhoto[];
    oakCoverUrl: string;
    photoSelection: PhotoSelectionInput;
  }>,
) {
  const { item } = await request<{ item: any }>(
    `/api/item/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
    true,
  );
  return item;
}

export async function checkPhotoSource(id: string) {
  return request<{
    status: 'current' | 'changed' | 'unavailable' | 'unknown';
    photosChanged?: boolean;
    priceChanged?: boolean;
    checkedAt: string;
  }>(`/api/jobs/ingest?itemId=${encodeURIComponent(id)}`, { method: 'GET' }, true);
}

export async function runIngest() {
  return await request<{ ok: boolean; discovered: number; upserted: number }>(
    "/api/jobs/ingest",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
    true,
  );
}

function retailRequest(body?: object) {
  const init = body ? { method: 'POST', body: JSON.stringify(body) } : { method: 'GET' };
  return request<RetailQueue>('/api/jobs/ingest?channel=retail', init, true);
}
export const fetchRetailOffers = () => retailRequest();
export const scanRetailOffers = (source: string, automatic = false) => retailRequest({ action: 'scan', source, automatic });
export const addRetailOffer = (offer: RetailEntry) => retailRequest({ action: 'add', offer });
export const importRetailCSV = (csv: string) => retailRequest({ action: 'csv', csv });
export const updateNewWatchPreview = (revision: string, offerId: string, selection: NewWatchCopy | null) =>
  retailRequest({ action: 'newPreview', revision, offerId, selection });

export async function runCurate(id: string) {
  const { item } = await request<{ ok: boolean; item: any }>(
    "/api/jobs/curate",
    {
      method: "POST",
      body: JSON.stringify({ id }),
    },
    true,
  );
  return item;
}

export async function fetchSettings() {
  const { settings } = await request<{ settings: any }>(
    "/api/settings",
    { method: "GET" },
    true,
  );
  return settings;
}

export async function saveSettings(settings: any) {
  return await request<{ ok: boolean }>(
    "/api/settings",
    { method: "PUT", body: JSON.stringify({ settings }) },
    true,
  );
}

export async function fetchLogs(limit = 50) {
  const { logs } = await request<{ logs: any[] }>(
    `/api/logs?limit=${limit}`,
    { method: "GET" },
    true,
  );
  return logs;
}

export interface AdminOrderSummary {
  id: string;
  status: string;
  totalPence: number;
  currency: string;
  createdAt: string;
  stripeSessionId: string | null;
  operation: Operation | null;
  lines: Array<{
    itemId: string;
    title: string;
    amountPence: number;
    sourceUrl: string;
    ebayItemId: string;
    pricing?: PricingQuote | null;
  }>;
}

export async function fetchOrders(): Promise<AdminOrderSummary[]> {
  const { orders } = await request<{ orders: AdminOrderSummary[] }>(
    "/api/orders",
    { method: "GET" },
    true,
  );
  return orders;
}

type OrderAction =
  | { action: "check_source"; itemId: string }
  | { action: "refund_requested"; revision: number; reason: RefundReason }
  | {
      action:
        | Exclude<OperationState, "refunded" | "refund_requested">
        | "check_refund";
      revision: number;
      receipt?: string;
      acknowledged?: boolean;
    };

export async function manageOrder(orderId: string, action: OrderAction) {
  return request<{
    source?: SourceCheck;
    operation?: Operation;
    review?: { receipt: string; expiresAt: number } | null;
    refund?: {
      succeededPence: number;
      pending: boolean;
      needsAttention: boolean;
      complete: boolean;
    };
  }>(
    "/api/orders",
    { method: "POST", body: JSON.stringify({ orderId, ...action }) },
    true,
  );
}
