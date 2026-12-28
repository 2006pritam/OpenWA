import {
  Controller,
  Post,
  Param,
  Body,
  Req,
  HttpCode,
  HttpStatus,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../auth/decorators/auth.decorators';
import { OtpStoreService } from './otp-store.service';
import { OtpService, type SendOtpResponse, type VerifyOtpResponse } from './otp.service';
import type { OtpAppRecord } from './otp.types';
import { isIpAllowed, normalizeClientIp } from './otp.utils';

@ApiTags('otp-public')
@Public()
@Controller('v1')
export class OtpPublicController {
  constructor(
    private readonly store: OtpStoreService,
    private readonly otpService: OtpService,
  ) {}

  private extractApiKey(req: Request): string {
    const direct = req.header('x-api-key');
    if (direct) return direct.trim();
    const auth = req.header('authorization') || '';
    if (auth.toLowerCase().startsWith('bearer ')) {
      return auth.slice(7).trim();
    }
    return '';
  }

  private enforceIpAllowlist(req: Request): void {
    const settings = this.store.getSettings();
    if (!settings.ipAllowlistEnabled || settings.ipAllowlist.length === 0) return;
    const clientIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);
    if (!isIpAllowed(clientIp, settings.ipAllowlist)) {
      this.store.addLog({
        appName: 'Firewall',
        event: 'ip_blocked',
        status: 'err',
        detail: `Blocked IP ${clientIp}`,
      });
      throw new ForbiddenException({
        ok: false,
        error: 'Forbidden: client IP is not in the OTP gateway allowlist.',
      });
    }
  }

  private authenticateBySlug(req: Request, slug: string): OtpAppRecord {
    const providedKey = this.extractApiKey(req);
    const targetApp = this.store.getAppBySlug(slug);
    const matchedKey = providedKey && targetApp ? this.store.verifyAppApiKey(targetApp, providedKey) : null;

    if (!targetApp || !matchedKey) {
      this.store.addLog({
        appId: targetApp?.id ?? null,
        appName: targetApp?.name ?? slug ?? 'Unknown',
        event: 'invalid_key',
        status: 'err',
        detail: providedKey ? 'Invalid API key' : 'Missing API key',
      });
      throw new UnauthorizedException({
        ok: false,
        error: 'Unauthorized: invalid or missing API key for this endpoint.',
      });
    }
    return targetApp;
  }

  private authenticateByKeyOnly(req: Request): OtpAppRecord {
    const providedKey = this.extractApiKey(req);
    const targetApp = this.store.findAppByApiKey(providedKey);

    if (!targetApp) {
      this.store.addLog({
        appName: 'OTP Gateway',
        event: 'invalid_key',
        status: 'err',
        detail: providedKey ? 'Invalid API key' : 'Missing API key',
      });
      throw new UnauthorizedException({
        ok: false,
        error: 'Unauthorized: invalid or missing x-api-key.',
      });
    }
    return targetApp;
  }

  @Post('apps/:slug/send-otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ medium: { limit: 40, ttl: 900_000 } })
  @ApiOperation({ summary: 'Send a WhatsApp OTP via an isolated app slug endpoint' })
  async sendOtpBySlug(
    @Param('slug') slug: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ): Promise<SendOtpResponse> {
    this.enforceIpAllowlist(req);
    const app = this.authenticateBySlug(req, slug);
    return this.otpService.sendOtpForApp(app, body?.phone);
  }

  @Post('apps/:slug/verify-otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ medium: { limit: 60, ttl: 900_000 } })
  @ApiOperation({ summary: 'Verify a WhatsApp OTP via an isolated app slug endpoint' })
  verifyOtpBySlug(
    @Param('slug') slug: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ): VerifyOtpResponse {
    this.enforceIpAllowlist(req);
    const app = this.authenticateBySlug(req, slug);
    return this.otpService.verifyOtpForApp(app, body?.phone, body?.otp);
  }

  @Post('send-otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ medium: { limit: 40, ttl: 900_000 } })
  @ApiOperation({ summary: 'Send a WhatsApp OTP authenticated by app API key' })
  async sendOtpByKey(
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ): Promise<SendOtpResponse> {
    this.enforceIpAllowlist(req);
    const app = this.authenticateByKeyOnly(req);
    return this.otpService.sendOtpForApp(app, body?.phone);
  }

  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  @Throttle({ medium: { limit: 60, ttl: 900_000 } })
  @ApiOperation({ summary: 'Verify a WhatsApp OTP authenticated by app API key' })
  verifyOtpByKey(
    @Body() body: Record<string, unknown>,
    @Req() req: Request,
  ): VerifyOtpResponse {
    this.enforceIpAllowlist(req);
    const app = this.authenticateByKeyOnly(req);
    return this.otpService.verifyOtpForApp(app, body?.phone, body?.otp);
  }
}
