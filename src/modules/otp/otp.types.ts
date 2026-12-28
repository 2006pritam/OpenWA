export type OtpStyle = 'spaced_grouped' | 'spaced' | 'compact';

export interface OtpApiKeyRecord {
  id: string;
  name: string;
  keyHash: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface OtpApiKeyMeta {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface OtpAppStats {
  sent: number;
  verified: number;
  failed: number;
}

export interface OtpAppRecord {
  id: string;
  name: string;
  slug: string;
  sessionId: string | null;
  apiKeys: OtpApiKeyRecord[];
  messageTemplate: string;
  otpLength: 4 | 6;
  otpTtlSeconds: number;
  otpStyle: OtpStyle;
  boldOtp: boolean;
  stats: OtpAppStats;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface OtpAppSummary {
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
  stats: OtpAppStats;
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

export type OtpLogStatus = 'ok' | 'warn' | 'err';

export interface OtpLogEntry {
  id: string;
  ts: string;
  appId: string | null;
  appName: string;
  sessionName: string;
  event: string;
  status: OtpLogStatus;
  phone: string;
  detail: string;
}

export interface OtpDbSchema {
  apps: OtpAppRecord[];
  rotationState: {
    lastSessionId: string | null;
  };
  settings: OtpSettings;
  logs: OtpLogEntry[];
  createdAt: string;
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

export interface CreateOtpAppInput {
  name?: string;
  slug?: string;
  sessionId?: string | null;
  keyName?: string;
  messageTemplate?: string;
  otpLength?: number;
  otpTtlSeconds?: number;
  otpStyle?: OtpStyle;
  boldOtp?: boolean;
}

export interface UpdateOtpAppInput {
  name?: string;
  slug?: string;
  sessionId?: string | null;
  messageTemplate?: string;
  otpLength?: number;
  otpTtlSeconds?: number;
  otpStyle?: OtpStyle;
  boldOtp?: boolean;
}

export interface UpdateOtpSettingsInput {
  ipAllowlistEnabled?: boolean;
  ipAllowlist?: string[] | string;
  spintaxEnabled?: boolean;
  recipientCooldownSeconds?: number;
  minDelayMs?: number;
  maxDelayMs?: number;
  maxAttempts?: number;
}

export const DEFAULT_OTP_TEMPLATE = [
  '*{{appName}}* — Verification Code',
  '',
  'Your one-time password (OTP) is:',
  '',
  '{{otp}}',
  '',
  'Valid for *{{expiry}} minutes*.',
  'Do not share this code with anyone.',
].join('\n');
