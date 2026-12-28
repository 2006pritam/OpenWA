import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import type { Request } from 'express';
import { Capability, RequireRole, RequireUnscopedKey } from '../auth/decorators/auth.decorators';
import { ApiKeyCapability } from '../auth/api-key-permissions';
import { ApiKeyRole } from '../auth/entities/api-key.entity';
import { OtpStoreService } from './otp-store.service';
import { OtpService } from './otp.service';
import {
  DEFAULT_OTP_TEMPLATE,
  type CreateOtpAppInput,
  type UpdateOtpAppInput,
  type UpdateOtpSettingsInput,
} from './otp.types';

@ApiTags('otp-admin')
@RequireRole(ApiKeyRole.ADMIN)
@RequireUnscopedKey()
@Capability(ApiKeyCapability.MESSAGES_SEND)
@Controller('otp')
export class OtpAdminController {
  constructor(
    private readonly store: OtpStoreService,
    private readonly otpService: OtpService,
  ) {}

  private getBaseUrl(req: Request): string {
    const advertised = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
    if (advertised) return advertised;
    const proto = req.header('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = req.header('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
    return `${proto}://${host}`;
  }

  @Get('overview')
  @ApiOperation({ summary: 'Get OTP Gateway overview, stats, settings, apps, sessions, and logs' })
  async getOverview(@Req() req: Request) {
    const sessionInfo = await this.otpService.getSessionCounts();
    return {
      ok: true,
      baseUrl: this.getBaseUrl(req),
      defaultTemplate: DEFAULT_OTP_TEMPLATE,
      sessions: sessionInfo.sessions,
      settings: this.store.getSettings(),
      stats: this.store.getSummaryStats(sessionInfo.total, sessionInfo.ready),
      apps: this.store.listApps(),
      logs: this.store.listLogs(50),
    };
  }

  @Get('settings')
  @ApiOperation({ summary: 'Get OTP Gateway anti-ban and security settings' })
  getSettings() {
    return { ok: true, settings: this.store.getSettings() };
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Update OTP Gateway anti-ban and security settings' })
  updateSettings(@Body() body: UpdateOtpSettingsInput) {
    const settings = this.store.updateSettings(body || {});
    this.store.addLog({
      appName: 'Security',
      event: 'settings_updated',
      status: 'ok',
      detail: 'Updated anti-ban / security settings',
    });
    return { ok: true, settings };
  }

  @Get('apps')
  @ApiOperation({ summary: 'List all OTP apps' })
  listApps() {
    return { ok: true, apps: this.store.listApps() };
  }

  @Post('apps')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new OTP app and generate its initial SHA-256 API key' })
  createApp(@Body() body: CreateOtpAppInput) {
    const result = this.store.createApp(body || {});
    this.store.addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'app_created',
      status: 'ok',
      detail: `Endpoint /api/v1/apps/${result.app.slug}`,
    });
    return { ok: true, ...result };
  }

  @Patch('apps/:id')
  @ApiOperation({ summary: 'Update an OTP app configuration or message template' })
  updateApp(@Param('id') id: string, @Body() body: UpdateOtpAppInput) {
    const updated = this.store.updateApp(id, body || {});
    this.store.addLog({
      appId: updated.id,
      appName: updated.name,
      event: 'app_updated',
      status: 'ok',
      detail: 'Updated settings or message template',
    });
    return { ok: true, app: updated };
  }

  @Delete('apps/:id')
  @ApiOperation({ summary: 'Delete an OTP app' })
  deleteApp(@Param('id') id: string) {
    const removed = this.store.deleteApp(id);
    this.store.addLog({
      appName: removed.name,
      event: 'app_deleted',
      status: 'warn',
      detail: `Removed /api/v1/apps/${removed.slug}`,
    });
    return { ok: true, app: removed };
  }

  @Post('apps/:id/keys')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create an additional API key for an OTP app' })
  createApiKey(@Param('id') id: string, @Body() body: { name?: string }) {
    const result = this.store.createApiKeyForApp(id, body?.name);
    this.store.addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'key_created',
      status: 'ok',
      detail: `Created key "${result.key.name}"`,
    });
    return { ok: true, ...result };
  }

  @Delete('apps/:id/keys/:keyId')
  @ApiOperation({ summary: 'Revoke an individual API key from an OTP app' })
  revokeApiKey(@Param('id') id: string, @Param('keyId') keyId: string) {
    const result = this.store.revokeApiKeyForApp(id, keyId);
    this.store.addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'key_revoked',
      status: 'warn',
      detail: `Revoked key "${result.removedKey.name}"`,
    });
    return { ok: true, ...result };
  }

  @Post('apps/:id/rotate-key')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke all existing keys and generate a fresh default key for an OTP app' })
  rotateApiKey(@Param('id') id: string) {
    const result = this.store.rotateApiKey(id);
    this.store.addLog({
      appId: result.app.id,
      appName: result.app.name,
      event: 'key_rotated',
      status: 'warn',
      detail: 'Previous API keys revoked',
    });
    return { ok: true, ...result };
  }

  @Post('apps/:id/test-send-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a test OTP from the dashboard Test Console' })
  async testSendOtp(@Param('id') id: string, @Body() body: { phone?: string }) {
    const targetApp = this.store.getAppById(id);
    if (!targetApp) {
      throw new NotFoundException({ ok: false, error: 'OTP app not found.' });
    }
    return this.otpService.sendOtpForApp(targetApp, body?.phone, { isAdminTest: true });
  }

  @Post('apps/:id/test-verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a test OTP from the dashboard Test Console' })
  testVerifyOtp(@Param('id') id: string, @Body() body: { phone?: string; otp?: string }) {
    const targetApp = this.store.getAppById(id);
    if (!targetApp) {
      throw new NotFoundException({ ok: false, error: 'OTP app not found.' });
    }
    return this.otpService.verifyOtpForApp(targetApp, body?.phone, body?.otp);
  }

  @Get('logs')
  @ApiOperation({ summary: 'List recent OTP activity logs and summary stats' })
  async getLogs() {
    const sessionInfo = await this.otpService.getSessionCounts();
    return {
      ok: true,
      logs: this.store.listLogs(50),
      stats: this.store.getSummaryStats(sessionInfo.total, sessionInfo.ready),
    };
  }
}
