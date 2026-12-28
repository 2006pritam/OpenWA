import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import {
  DEFAULT_OTP_TEMPLATE,
  type CreateOtpAppInput,
  type OtpApiKeyMeta,
  type OtpApiKeyRecord,
  type OtpAppRecord,
  type OtpAppSummary,
  type OtpDbSchema,
  type OtpLogEntry,
  type OtpLogStatus,
  type OtpSettings,
  type OtpStyle,
  type OtpSummaryStats,
  type UpdateOtpAppInput,
  type UpdateOtpSettingsInput,
} from './otp.types';
import { generateApiKey, hashApiKey, maskApiKey, maskPhone, slugify, verifyApiKeyHash } from './otp.utils';

const MAX_LOGS = 100;
const ALLOWED_STYLES: readonly OtpStyle[] = ['spaced_grouped', 'spaced', 'compact'];

export function getDefaultOtpSettings(): OtpSettings {
  return {
    ipAllowlistEnabled: false,
    ipAllowlist: [],
    spintaxEnabled: process.env.OTP_SPINTAX !== 'false',
    recipientCooldownSeconds: Math.max(0, Number(process.env.OTP_RECIPIENT_COOLDOWN_SECONDS ?? 60)),
    minDelayMs: Math.max(0, Number(process.env.OTP_MIN_DELAY_MS ?? 500)),
    maxDelayMs: Math.max(0, Number(process.env.OTP_MAX_DELAY_MS ?? 2000)),
    maxAttempts: Math.min(Math.max(1, Number(process.env.OTP_MAX_ATTEMPTS ?? 5)), 20),
  };
}

@Injectable()
export class OtpStoreService {
  private readonly dataDir: string;
  private readonly dbPath: string;
  private readonly bakPath: string;
  private db: OtpDbSchema;

  constructor() {
    this.dataDir = process.env.OTP_DATA_DIR || path.resolve(process.cwd(), 'data');
    this.dbPath = path.join(this.dataDir, 'otp-db.json');
    this.bakPath = path.join(this.dataDir, 'otp-db.json.bak');
    this.db = this.loadDb();
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private makeEmptyDb(): OtpDbSchema {
    return {
      apps: [],
      rotationState: { lastSessionId: null },
      settings: getDefaultOtpSettings(),
      logs: [],
      createdAt: new Date().toISOString(),
    };
  }

  private hydrateDb(parsed: Partial<OtpDbSchema> | null | undefined): OtpDbSchema {
    const defaults = getDefaultOtpSettings();
    const apps: OtpAppRecord[] = Array.isArray(parsed?.apps)
      ? parsed.apps.map(app => ({
          ...app,
          sessionId: typeof app.sessionId === 'string' && app.sessionId.trim() ? app.sessionId.trim() : null,
          apiKeys: Array.isArray(app.apiKeys) ? app.apiKeys : [],
          stats: app.stats ?? { sent: 0, verified: 0, failed: 0 },
        }))
      : [];
    return {
      apps,
      rotationState: {
        lastSessionId: parsed?.rotationState?.lastSessionId ?? null,
      },
      settings: {
        ...defaults,
        ...(parsed?.settings ?? {}),
        ipAllowlist: Array.isArray(parsed?.settings?.ipAllowlist)
          ? parsed.settings.ipAllowlist.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          : [],
      },
      logs: Array.isArray(parsed?.logs) ? parsed.logs : [],
      createdAt: parsed?.createdAt ?? new Date().toISOString(),
    };
  }

  private loadDb(): OtpDbSchema {
    this.ensureDir();
    for (const candidatePath of [this.dbPath, this.bakPath]) {
      if (!fs.existsSync(candidatePath)) continue;
      try {
        const raw = fs.readFileSync(candidatePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<OtpDbSchema>;
        return this.hydrateDb(parsed);
      } catch {
        // Fallback to backup or fresh db
      }
    }
    const fresh = this.makeEmptyDb();
    this.persist(fresh);
    return fresh;
  }

  private persist(target: OtpDbSchema = this.db): void {
    this.ensureDir();
    try {
      if (fs.existsSync(this.dbPath)) {
        fs.copyFileSync(this.dbPath, this.bakPath);
      }
    } catch {
      // Ignore backup copy errors
    }
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(target, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dbPath);
  }

  // ---------- Settings ----------

  getSettings(): OtpSettings {
    return { ...this.db.settings, ipAllowlist: [...this.db.settings.ipAllowlist] };
  }

  updateSettings(input: UpdateOtpSettingsInput = {}): OtpSettings {
    const next: OtpSettings = {
      ...this.db.settings,
      ipAllowlist: [...this.db.settings.ipAllowlist],
    };

    if (typeof input.ipAllowlistEnabled === 'boolean') {
      next.ipAllowlistEnabled = input.ipAllowlistEnabled;
    }
    if (Array.isArray(input.ipAllowlist)) {
      next.ipAllowlist = input.ipAllowlist
        .map(item => String(item || '').trim())
        .filter(item => item.length > 0 && item.length <= 64)
        .slice(0, 50);
    } else if (typeof input.ipAllowlist === 'string') {
      next.ipAllowlist = input.ipAllowlist
        .split(/[\n,]/)
        .map(item => item.trim())
        .filter(item => item.length > 0 && item.length <= 64)
        .slice(0, 50);
    }
    if (typeof input.spintaxEnabled === 'boolean') {
      next.spintaxEnabled = input.spintaxEnabled;
    }
    if (input.recipientCooldownSeconds !== undefined) {
      const val = Number(input.recipientCooldownSeconds);
      if (Number.isFinite(val)) next.recipientCooldownSeconds = Math.min(Math.max(Math.round(val), 0), 600);
    }
    if (input.minDelayMs !== undefined) {
      const val = Number(input.minDelayMs);
      if (Number.isFinite(val)) next.minDelayMs = Math.min(Math.max(Math.round(val), 0), 30_000);
    }
    if (input.maxDelayMs !== undefined) {
      const val = Number(input.maxDelayMs);
      if (Number.isFinite(val)) next.maxDelayMs = Math.min(Math.max(Math.round(val), next.minDelayMs), 60_000);
    }
    if (next.maxDelayMs < next.minDelayMs) {
      next.maxDelayMs = next.minDelayMs;
    }
    if (input.maxAttempts !== undefined) {
      const val = Number(input.maxAttempts);
      if (Number.isFinite(val)) next.maxAttempts = Math.min(Math.max(Math.round(val), 1), 20);
    }

    this.db.settings = next;
    this.persist();
    return this.getSettings();
  }

  // ---------- Rotation ----------

  getLastUsedSessionId(): string | null {
    return this.db.rotationState.lastSessionId;
  }

  setLastUsedSessionId(sessionId: string): void {
    this.db.rotationState.lastSessionId = sessionId;
    this.persist();
  }

  // ---------- Apps & Keys ----------

  private sanitizeApiKeyMeta(k: OtpApiKeyRecord): OtpApiKeyMeta {
    return {
      id: k.id,
      name: k.name,
      keyPrefix: k.keyPrefix,
      createdAt: k.createdAt,
      lastUsedAt: k.lastUsedAt ?? null,
    };
  }

  sanitizeApp(app: OtpAppRecord): OtpAppSummary {
    const keys = app.apiKeys ?? [];
    return {
      id: app.id,
      name: app.name,
      slug: app.slug,
      sessionId: app.sessionId ?? null,
      apiKeyPrefix: keys[0]?.keyPrefix ?? 'No keys',
      apiKeys: keys.map(k => this.sanitizeApiKeyMeta(k)),
      messageTemplate: app.messageTemplate,
      otpLength: app.otpLength,
      otpTtlSeconds: app.otpTtlSeconds,
      otpStyle: app.otpStyle,
      boldOtp: app.boldOtp,
      stats: { ...app.stats },
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      lastUsedAt: app.lastUsedAt ?? null,
    };
  }

  listApps(): OtpAppSummary[] {
    return this.db.apps.map(app => this.sanitizeApp(app));
  }

  getAppById(id: string): OtpAppRecord | null {
    return this.db.apps.find(a => a.id === id) ?? null;
  }

  getAppBySlug(slug: string): OtpAppRecord | null {
    const normalized = slugify(slug);
    return this.db.apps.find(a => a.slug === normalized) ?? null;
  }

  verifyAppApiKey(app: OtpAppRecord | null, providedKey: string): OtpApiKeyMeta | null {
    if (!app || !providedKey) return null;
    for (const k of app.apiKeys) {
      if (verifyApiKeyHash(providedKey, k.keyHash)) {
        k.lastUsedAt = new Date().toISOString();
        this.persist();
        return this.sanitizeApiKeyMeta(k);
      }
    }
    return null;
  }

  findAppByApiKey(apiKey: string): OtpAppRecord | null {
    if (!apiKey) return null;
    for (const app of this.db.apps) {
      for (const k of app.apiKeys) {
        if (verifyApiKeyHash(apiKey, k.keyHash)) {
          k.lastUsedAt = new Date().toISOString();
          this.persist();
          return app;
        }
      }
    }
    return null;
  }

  private normalizeAppConfig(
    input: Partial<CreateOtpAppInput>,
    fallback?: Partial<OtpAppRecord>,
  ): Pick<OtpAppRecord, 'otpLength' | 'otpTtlSeconds' | 'otpStyle' | 'boldOtp' | 'messageTemplate' | 'sessionId'> {
    const otpLength: 4 | 6 = Number(input.otpLength ?? fallback?.otpLength ?? 6) === 4 ? 4 : 6;
    const rawTtl = Number(input.otpTtlSeconds ?? fallback?.otpTtlSeconds ?? 300);
    const otpTtlSeconds = Number.isFinite(rawTtl) ? Math.min(Math.max(Math.round(rawTtl), 60), 1800) : 300;
    const otpStyle: OtpStyle =
      input.otpStyle && ALLOWED_STYLES.includes(input.otpStyle)
        ? input.otpStyle
        : (fallback?.otpStyle ?? 'spaced_grouped');
    const boldOtp = typeof input.boldOtp === 'boolean' ? input.boldOtp : (fallback?.boldOtp ?? true);
    const rawTemplate =
      typeof input.messageTemplate === 'string'
        ? input.messageTemplate.trim()
        : (fallback?.messageTemplate ?? DEFAULT_OTP_TEMPLATE);
    const messageTemplate = (rawTemplate || DEFAULT_OTP_TEMPLATE).slice(0, 800);
    const sessionId =
      input.sessionId === undefined
        ? (fallback?.sessionId ?? null)
        : typeof input.sessionId === 'string' && input.sessionId.trim()
          ? input.sessionId.trim()
          : null;

    return { otpLength, otpTtlSeconds, otpStyle, boldOtp, messageTemplate, sessionId };
  }

  createApp(input: CreateOtpAppInput): { app: OtpAppSummary; apiKey: string; key: OtpApiKeyMeta } {
    const name = String(input?.name ?? '')
      .trim()
      .slice(0, 40);
    if (name.length < 2) {
      throw new BadRequestException('App name must be at least 2 characters.');
    }

    const slug = slugify(input?.slug || name);
    if (slug.length < 2) {
      throw new BadRequestException('Endpoint slug must contain at least 2 letters or numbers.');
    }

    if (this.db.apps.some(a => a.slug === slug)) {
      throw new ConflictException(`An app with endpoint slug "${slug}" already exists.`);
    }

    const rawKey = generateApiKey();
    const now = new Date().toISOString();
    const keyEntry: OtpApiKeyRecord = {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name:
        String(input?.keyName || 'Default Key')
          .trim()
          .slice(0, 40) || 'Default Key',
      keyHash: hashApiKey(rawKey),
      keyPrefix: maskApiKey(rawKey),
      createdAt: now,
      lastUsedAt: null,
    };

    const config = this.normalizeAppConfig(input);
    const record: OtpAppRecord = {
      id: crypto.randomUUID(),
      name,
      slug,
      apiKeys: [keyEntry],
      ...config,
      stats: { sent: 0, verified: 0, failed: 0 },
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
    };

    this.db.apps.unshift(record);
    this.persist();
    return {
      app: this.sanitizeApp(record),
      apiKey: rawKey,
      key: this.sanitizeApiKeyMeta(keyEntry),
    };
  }

  updateApp(id: string, input: UpdateOtpAppInput): OtpAppSummary {
    const app = this.getAppById(id);
    if (!app) {
      throw new NotFoundException('OTP app not found.');
    }

    if (input?.name !== undefined) {
      const name = String(input.name).trim().slice(0, 40);
      if (name.length < 2) {
        throw new BadRequestException('App name must be at least 2 characters.');
      }
      app.name = name;
    }

    if (input?.slug !== undefined) {
      const slug = slugify(input.slug);
      if (slug.length < 2) {
        throw new BadRequestException('Endpoint slug must contain at least 2 letters or numbers.');
      }
      if (this.db.apps.some(a => a.slug === slug && a.id !== id)) {
        throw new ConflictException(`Endpoint slug "${slug}" is already in use.`);
      }
      app.slug = slug;
    }

    Object.assign(app, this.normalizeAppConfig(input, app));
    app.updatedAt = new Date().toISOString();
    this.persist();
    return this.sanitizeApp(app);
  }

  createApiKeyForApp(id: string, keyName?: string): { app: OtpAppSummary; apiKey: string; key: OtpApiKeyMeta } {
    const app = this.getAppById(id);
    if (!app) {
      throw new NotFoundException('OTP app not found.');
    }
    if (app.apiKeys.length >= 20) {
      throw new BadRequestException('Maximum 20 API keys allowed per app.');
    }

    const rawKey = generateApiKey();
    const cleanName = String(keyName || '').trim().slice(0, 40) || `Key ${app.apiKeys.length + 1}`;
    const entry: OtpApiKeyRecord = {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: cleanName,
      keyHash: hashApiKey(rawKey),
      keyPrefix: maskApiKey(rawKey),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    app.apiKeys.unshift(entry);
    app.updatedAt = new Date().toISOString();
    this.persist();
    return {
      app: this.sanitizeApp(app),
      apiKey: rawKey,
      key: this.sanitizeApiKeyMeta(entry),
    };
  }

  revokeApiKeyForApp(id: string, keyId: string): { app: OtpAppSummary; removedKey: OtpApiKeyMeta } {
    const app = this.getAppById(id);
    if (!app) {
      throw new NotFoundException('OTP app not found.');
    }
    const idx = app.apiKeys.findIndex(k => k.id === keyId);
    if (idx === -1) {
      throw new NotFoundException('API key not found.');
    }
    const [removed] = app.apiKeys.splice(idx, 1);
    app.updatedAt = new Date().toISOString();
    this.persist();
    return {
      app: this.sanitizeApp(app),
      removedKey: this.sanitizeApiKeyMeta(removed),
    };
  }

  rotateApiKey(id: string): { app: OtpAppSummary; apiKey: string; key: OtpApiKeyMeta } {
    const app = this.getAppById(id);
    if (!app) {
      throw new NotFoundException('OTP app not found.');
    }
    const rawKey = generateApiKey();
    const entry: OtpApiKeyRecord = {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: 'Default Key',
      keyHash: hashApiKey(rawKey),
      keyPrefix: maskApiKey(rawKey),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    app.apiKeys = [entry];
    app.updatedAt = new Date().toISOString();
    this.persist();
    return {
      app: this.sanitizeApp(app),
      apiKey: rawKey,
      key: this.sanitizeApiKeyMeta(entry),
    };
  }

  deleteApp(id: string): OtpAppSummary {
    const idx = this.db.apps.findIndex(a => a.id === id);
    if (idx === -1) {
      throw new NotFoundException('OTP app not found.');
    }
    const [removed] = this.db.apps.splice(idx, 1);
    this.persist();
    return this.sanitizeApp(removed);
  }

  recordAppStat(id: string, field: keyof OtpAppRecord['stats']): void {
    const app = this.getAppById(id);
    if (!app) return;
    app.stats[field] = (app.stats[field] || 0) + 1;
    app.lastUsedAt = new Date().toISOString();
    this.persist();
  }

  // ---------- Logs & Stats ----------

  addLog(params: {
    appId?: string | null;
    appName?: string;
    sessionName?: string;
    event: string;
    status: OtpLogStatus;
    phone?: string;
    detail?: string;
  }): OtpLogEntry {
    const entry: OtpLogEntry = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      appId: params.appId ?? null,
      appName: params.appName ?? 'OTP Gateway',
      sessionName: String(params.sessionName || '').slice(0, 40),
      event: params.event,
      status: params.status,
      phone: params.phone ? maskPhone(params.phone) : '',
      detail: String(params.detail || '').slice(0, 140),
    };
    this.db.logs.unshift(entry);
    if (this.db.logs.length > MAX_LOGS) {
      this.db.logs = this.db.logs.slice(0, MAX_LOGS);
    }
    this.persist();
    return entry;
  }

  listLogs(limit = 50): OtpLogEntry[] {
    return this.db.logs.slice(0, limit);
  }

  getSummaryStats(sessionsTotal: number, sessionsReady: number): OtpSummaryStats {
    const totals = this.db.apps.reduce(
      (acc, a) => {
        acc.sent += a.stats.sent || 0;
        acc.verified += a.stats.verified || 0;
        acc.failed += a.stats.failed || 0;
        return acc;
      },
      { sent: 0, verified: 0, failed: 0 },
    );
    const authDenied = this.db.logs.filter(l => l.event === 'invalid_key' || l.event === 'ip_blocked').length;
    return {
      appsCount: this.db.apps.length,
      sessionsTotal,
      sessionsReady,
      ...totals,
      authDenied,
    };
  }
}
