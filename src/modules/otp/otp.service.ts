import {
  Injectable,
  OnModuleDestroy,
  BadRequestException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as crypto from 'node:crypto';
import { SessionService } from '../session/session.service';
import { MessageService } from '../message/message.service';
import { SessionStatus, type Session } from '../session/entities/session.entity';
import { OtpStoreService } from './otp-store.service';
import type { OtpAppRecord } from './otp.types';
import {
  generateOtp,
  hashOtp,
  normalizeOtpPhone,
  renderOtpMessage,
  verifyOtpHash,
} from './otp.utils';

interface StoredOtpRecord {
  hash: string;
  expiresAt: number;
  attempts: number;
}

export interface SendOtpResponse {
  ok: true;
  app: string;
  message: string;
  expiresIn: number;
  messageId?: string;
  session?: string;
}

export interface VerifyOtpResponse {
  ok: true;
  app: string;
  verified: true;
  message: string;
}

@Injectable()
export class OtpService implements OnModuleDestroy {
  private readonly otpStore = new Map<string, StoredOtpRecord>();
  private readonly recipientCooldowns = new Map<string, number>();
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly store: OtpStoreService,
    private readonly sessionService: SessionService,
    private readonly messageService: MessageService,
  ) {
    this.cleanupTimer = setInterval(() => this.sweepExpired(), 60_000);
    this.cleanupTimer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.cleanupTimer);
  }

  private sweepExpired(): void {
    const now = Date.now();
    for (const [key, record] of this.otpStore.entries()) {
      if (record.expiresAt <= now) this.otpStore.delete(key);
    }
    for (const [phone, until] of this.recipientCooldowns.entries()) {
      if (until <= now) this.recipientCooldowns.delete(phone);
    }
  }

  private checkRecipientCooldown(phone: string, cooldownSeconds: number): { limited: boolean; retryAfter: number } {
    if (cooldownSeconds <= 0) return { limited: false, retryAfter: 0 };
    const until = this.recipientCooldowns.get(phone);
    if (until && until > Date.now()) {
      return {
        limited: true,
        retryAfter: Math.ceil((until - Date.now()) / 1000),
      };
    }
    return { limited: false, retryAfter: 0 };
  }

  private startRecipientCooldown(phone: string, cooldownSeconds: number): void {
    if (cooldownSeconds <= 0) return;
    this.recipientCooldowns.set(phone, Date.now() + cooldownSeconds * 1000);
  }

  private saveOtp(appId: string, phone: string, otp: string, ttlSeconds: number): number {
    const key = `${appId}:${phone}`;
    const expiresAt = Date.now() + ttlSeconds * 1000;
    this.otpStore.set(key, {
      hash: hashOtp(appId, phone, otp),
      expiresAt,
      attempts: 0,
    });
    return expiresAt;
  }

  private verifyStoredOtp(
    appId: string,
    phone: string,
    otp: string,
    maxAttempts: number,
  ): { ok: true } | { ok: false; status: number; error: string; attemptsLeft?: number } {
    const key = `${appId}:${phone}`;
    const record = this.otpStore.get(key);
    if (!record) {
      return { ok: false, status: HttpStatus.BAD_REQUEST, error: 'OTP not found or already used.' };
    }
    if (Date.now() > record.expiresAt) {
      this.otpStore.delete(key);
      return { ok: false, status: HttpStatus.BAD_REQUEST, error: 'OTP expired. Request a new one.' };
    }
    if (record.attempts >= maxAttempts) {
      this.otpStore.delete(key);
      return {
        ok: false,
        status: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too many invalid attempts. Request a new OTP.',
      };
    }

    record.attempts += 1;
    const candidate = hashOtp(appId, phone, otp);
    if (!verifyOtpHash(record.hash, candidate)) {
      return {
        ok: false,
        status: HttpStatus.BAD_REQUEST,
        error: 'Invalid OTP.',
        attemptsLeft: Math.max(0, maxAttempts - record.attempts),
      };
    }

    this.otpStore.delete(key);
    return { ok: true };
  }

  private async pickReadySession(preferredSessionId: string | null): Promise<Session> {
    const allSessions = await this.sessionService.findAll();
    const readySessions = allSessions.filter(s => s.status === SessionStatus.READY);

    if (readySessions.length === 0) {
      throw new ServiceUnavailableException(
        'No ready WhatsApp session available. Connect a session in Sessions first.',
      );
    }

    if (preferredSessionId) {
      const pinned = readySessions.find(s => s.id === preferredSessionId);
      if (!pinned) {
        throw new ServiceUnavailableException(
          'The assigned WhatsApp session for this OTP app is not ready. Check Sessions or switch to Auto-Rotate.',
        );
      }
      return pinned;
    }

    // Round-robin across all ready sessions
    const lastId = this.store.getLastUsedSessionId();
    const lastIdx = lastId ? readySessions.findIndex(s => s.id === lastId) : -1;
    const nextIdx = (lastIdx + 1) % readySessions.length;
    const chosen = readySessions[nextIdx];
    this.store.setLastUsedSessionId(chosen.id);
    return chosen;
  }

  private async applyJitterDelay(minDelayMs: number, maxDelayMs: number): Promise<void> {
    const min = Math.max(0, minDelayMs);
    const max = Math.max(min, maxDelayMs);
    if (max <= 0) return;
    const delay = min === max ? min : crypto.randomInt(min, max + 1);
    await new Promise(resolve => setTimeout(resolve, delay));
  }

  async sendOtpForApp(
    targetApp: OtpAppRecord,
    rawPhone: unknown,
    options: { isAdminTest?: boolean } = {},
  ): Promise<SendOtpResponse> {
    const phone = normalizeOtpPhone(rawPhone);
    if (phone.length < 7 || phone.length > 15) {
      throw new BadRequestException(
        'Provide a valid international mobile number with country code (e.g. 919876543210).',
      );
    }

    const settings = this.store.getSettings();
    const cooldown = this.checkRecipientCooldown(phone, settings.recipientCooldownSeconds);
    if (cooldown.limited) {
      throw new HttpException(
        {
          ok: false,
          error: `Please wait ${cooldown.retryAfter}s before requesting another OTP for this number.`,
          retryAfter: cooldown.retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const otp = generateOtp(targetApp.otpLength);
    const text = renderOtpMessage({
      template: targetApp.messageTemplate,
      appName: targetApp.name,
      otp,
      ttlSeconds: targetApp.otpTtlSeconds,
      otpStyle: targetApp.otpStyle,
      boldOtp: targetApp.boldOtp,
      spintaxEnabled: settings.spintaxEnabled,
    });

    try {
      const session = await this.pickReadySession(targetApp.sessionId);
      if (!options.isAdminTest) {
        await this.applyJitterDelay(settings.minDelayMs, settings.maxDelayMs);
      }

      const result = await this.messageService.sendText(session.id, {
        chatId: `${phone}@c.us`,
        text,
      });

      this.saveOtp(targetApp.id, phone, otp, targetApp.otpTtlSeconds);
      this.startRecipientCooldown(phone, settings.recipientCooldownSeconds);
      this.store.recordAppStat(targetApp.id, 'sent');
      this.store.addLog({
        appId: targetApp.id,
        appName: targetApp.name,
        sessionName: session.name,
        event: 'otp_sent',
        status: 'ok',
        phone,
        detail: `Expires in ${Math.max(1, Math.round(targetApp.otpTtlSeconds / 60))}m`,
      });

      // Security: NEVER expose the OTP or sender phone number in responses
      return {
        ok: true,
        app: targetApp.slug,
        message: `OTP sent to +${phone} on WhatsApp.`,
        expiresIn: targetApp.otpTtlSeconds,
        messageId: result?.messageId,
        ...(options.isAdminTest ? { session: session.name } : {}),
      };
    } catch (err) {
      if (err instanceof HttpException) {
        this.store.recordAppStat(targetApp.id, 'failed');
        this.store.addLog({
          appId: targetApp.id,
          appName: targetApp.name,
          event: 'send_failed',
          status: 'err',
          phone,
          detail: err.message,
        });
        throw err;
      }

      const detail = err instanceof Error ? err.message : 'Failed to send WhatsApp OTP.';
      this.store.recordAppStat(targetApp.id, 'failed');
      this.store.addLog({
        appId: targetApp.id,
        appName: targetApp.name,
        event: 'send_failed',
        status: 'err',
        phone,
        detail,
      });
      throw new HttpException({ ok: false, error: detail }, HttpStatus.BAD_GATEWAY);
    }
  }

  verifyOtpForApp(targetApp: OtpAppRecord, rawPhone: unknown, rawOtp: unknown): VerifyOtpResponse {
    const phone = normalizeOtpPhone(rawPhone);
    const otp = String(rawOtp ?? '').replace(/\s+/g, '');

    if (!phone || !otp) {
      throw new BadRequestException({ ok: false, error: 'Phone number and OTP are required.' });
    }

    const settings = this.store.getSettings();
    const check = this.verifyStoredOtp(targetApp.id, phone, otp, settings.maxAttempts);
    if (!check.ok) {
      this.store.recordAppStat(targetApp.id, 'failed');
      this.store.addLog({
        appId: targetApp.id,
        appName: targetApp.name,
        event: 'verify_failed',
        status: 'warn',
        phone,
        detail: check.error,
      });
      throw new HttpException(
        {
          ok: false,
          verified: false,
          error: check.error,
          ...(check.attemptsLeft !== undefined ? { attemptsLeft: check.attemptsLeft } : {}),
        },
        check.status,
      );
    }

    this.store.recordAppStat(targetApp.id, 'verified');
    this.store.addLog({
      appId: targetApp.id,
      appName: targetApp.name,
      event: 'otp_verified',
      status: 'ok',
      phone,
      detail: 'Verified successfully',
    });

    return {
      ok: true,
      app: targetApp.slug,
      verified: true,
      message: 'OTP verified successfully.',
    };
  }

  async getSessionCounts(): Promise<{
    total: number;
    ready: number;
    sessions: Array<{ id: string; name: string; status: string; phone: string | null }>;
  }> {
    const all = await this.sessionService.findAll();
    const ready = all.filter(s => s.status === SessionStatus.READY).length;
    return {
      total: all.length,
      ready,
      sessions: all.map(s => ({
        id: s.id,
        name: s.name,
        status: s.status,
        phone: s.phone ?? null,
      })),
    };
  }
}
