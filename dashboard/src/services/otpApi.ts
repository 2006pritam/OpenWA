import { API_BASE_URL } from './api';
import { DASHBOARD_CSRF_HEADER, DASHBOARD_CSRF_HEADER_VALUE } from '../utils/authLifecycle';

export type OtpStyle = 'spaced_grouped' | 'spaced' | 'compact';

export interface OtpApiKeyMeta {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface OtpApp {
  id: string;
  name: string;
  slug: string;
  sessionId: string | null;
  apiKeyPrefix: string;
  apiKeys: OtpApiKeyMeta[];
  messageTemplate: string;
  otpLength: 4 | 6;
  otpTtlSeconds: number;
  otpStyle: OtpStyle;
  boldOtp: boolean;
  stats: {
    sent: number;
    verified: number;
    failed: number;
  };
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface OtpSettings {
  ipAllowlistEnabled: boolean;
  ipAllowlist: string[];
  spintaxEnabled: boolean;
  recipientCooldownSeconds: number;
  minDelayMs: number;
  maxDelayMs: number;
  maxAttempts: number;
}

export interface OtpLogEntry {
  id: string;
  ts: string;
  appId: string | null;
  appName: string;
  sessionName: string;
  event: string;
  status: 'ok' | 'warn' | 'err';
  phone: string;
  detail: string;
}

export interface OtpSessionItem {
  id: string;
  name: string;
  status: string;
  phone: string | null;
}

export interface OtpSummaryStats {
  appsCount: number;
  sessionsTotal: number;
  sessionsReady: number;
  sent: number;
  verified: number;
  failed: number;
  authDenied: number;
}

export interface OtpOverviewResponse {
  ok: true;
  baseUrl: string;
  defaultTemplate: string;
  sessions: OtpSessionItem[];
  settings: OtpSettings;
  stats: OtpSummaryStats;
  apps: OtpApp[];
  logs: OtpLogEntry[];
}

export interface OtpAppFormPayload {
  name: string;
  slug?: string;
  sessionId?: string | null;
  keyName?: string;
  messageTemplate: string;
  otpLength: 4 | 6;
  otpTtlSeconds: number;
  otpStyle: OtpStyle;
  boldOtp: boolean;
}

async function otpRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers[DASHBOARD_CSRF_HEADER] = DASHBOARD_CSRF_HEADER_VALUE;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    method,
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      `Request failed (HTTP ${res.status})`;
    const err = new Error(message) as Error & { status?: number; payload?: Record<string, unknown> };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export const otpApi = {
  getOverview: () => otpRequest<OtpOverviewResponse>('/otp/overview'),

  updateSettings: (payload: Partial<OtpSettings>) =>
    otpRequest<{ ok: true; settings: OtpSettings }>('/otp/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createApp: (payload: OtpAppFormPayload) =>
    otpRequest<{ ok: true; app: OtpApp; apiKey: string; key: OtpApiKeyMeta }>('/otp/apps', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateApp: (id: string, payload: Partial<OtpAppFormPayload>) =>
    otpRequest<{ ok: true; app: OtpApp }>(`/otp/apps/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteApp: (id: string) =>
    otpRequest<{ ok: true; app: OtpApp }>(`/otp/apps/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createApiKey: (appId: string, name?: string) =>
    otpRequest<{ ok: true; app: OtpApp; apiKey: string; key: OtpApiKeyMeta }>(
      `/otp/apps/${encodeURIComponent(appId)}/keys`,
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      },
    ),

  revokeApiKey: (appId: string, keyId: string) =>
    otpRequest<{ ok: true; app: OtpApp; removedKey: OtpApiKeyMeta }>(
      `/otp/apps/${encodeURIComponent(appId)}/keys/${encodeURIComponent(keyId)}`,
      {
        method: 'DELETE',
      },
    ),

  rotateApiKey: (appId: string) =>
    otpRequest<{ ok: true; app: OtpApp; apiKey: string; key: OtpApiKeyMeta }>(
      `/otp/apps/${encodeURIComponent(appId)}/rotate-key`,
      {
        method: 'POST',
      },
    ),

  testSendOtp: (appId: string, phone: string) =>
    otpRequest<Record<string, unknown>>(`/otp/apps/${encodeURIComponent(appId)}/test-send-otp`, {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),

  testVerifyOtp: (appId: string, phone: string, otp: string) =>
    otpRequest<Record<string, unknown>>(`/otp/apps/${encodeURIComponent(appId)}/test-verify-otp`, {
      method: 'POST',
      body: JSON.stringify({ phone, otp }),
    }),
};
