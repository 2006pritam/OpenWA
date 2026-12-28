import * as crypto from 'node:crypto';
import * as net from 'node:net';
import { DEFAULT_OTP_TEMPLATE, type OtpStyle } from './otp.types';

const FOOTNOTE_VARIATIONS = [
  'Do not share this code with anyone.',
  'Please keep this verification code private.',
  'For your security, never share this OTP.',
  'If you did not request this, you can safely ignore this message.',
];

const INTRO_VARIATIONS = [
  'Your one-time password (OTP) is:',
  'Here is your verification code:',
  'Use this one-time code to continue:',
];

export function slugify(input: unknown): string {
  return String(input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

/**
 * Normalize a phone number string to E.164 digits without leading '+'.
 * Strips formatting characters and leading '00' international exit prefix.
 */
export function normalizeOtpPhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00') && digits.length > 9) {
    digits = digits.slice(2);
  }
  return digits;
}

export function maskPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length <= 4) return '••••';
  const last4 = digits.slice(-4);
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ••••••${last4}`;
  }
  return `+${digits.slice(0, Math.min(2, digits.length - 4))} ••••••${last4}`;
}

export function generateApiKey(): string {
  const token = crypto.randomBytes(24).toString('base64url');
  return `wa_live_${token}`;
}

export function hashApiKey(key: string): string {
  return crypto.createHash('sha256').update(String(key || '')).digest('hex');
}

export function maskApiKey(key: string): string {
  if (!key || key.length < 16) return 'wa_live_••••••••';
  return `${key.slice(0, 12)}••••••••${key.slice(-4)}`;
}

export function verifyApiKeyHash(providedKey: string, storedHash: string): boolean {
  if (!providedKey || !storedHash) return false;
  const candidate = Buffer.from(hashApiKey(providedKey), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function generateOtp(length: number = 6): string {
  const len = Number(length) === 4 ? 4 : 6;
  const max = 10 ** len;
  const min = 10 ** (len - 1);
  return String(crypto.randomInt(min, max));
}

export function formatOtpValue(otp: string, style: OtpStyle = 'spaced_grouped', bold = true): string {
  const clean = String(otp || '');
  let formatted = clean;

  if (style === 'spaced_grouped') {
    if (clean.length === 6) {
      formatted = `${clean.slice(0, 3).split('').join(' ')}  ${clean.slice(3).split('').join(' ')}`;
    } else if (clean.length === 4) {
      formatted = `${clean.slice(0, 2).split('').join(' ')}  ${clean.slice(2).split('').join(' ')}`;
    } else {
      formatted = clean.split('').join(' ');
    }
  } else if (style === 'spaced') {
    formatted = clean.split('').join(' ');
  } else {
    formatted = clean;
  }

  return bold ? `*${formatted}*` : formatted;
}

function pickRandom<T>(items: readonly T[]): T {
  return items[crypto.randomInt(0, items.length)];
}

/** Resolve inline {opt1|opt2|opt3} spintax blocks. */
export function applyInlineSpintax(text: string): string {
  return text.replace(/\{([^{}]+)\}/g, (match, group: string) => {
    if (!group.includes('|')) return match;
    const options = group
      .split('|')
      .map(s => s.trim())
      .filter(Boolean);
    if (options.length === 0) return match;
    return pickRandom(options);
  });
}

export interface RenderOtpMessageParams {
  template?: string;
  appName: string;
  otp: string;
  ttlSeconds?: number;
  otpStyle?: OtpStyle;
  boldOtp?: boolean;
  spintaxEnabled?: boolean;
}

export function renderOtpMessage({
  template,
  appName,
  otp,
  ttlSeconds = 300,
  otpStyle = 'spaced_grouped',
  boldOtp = true,
  spintaxEnabled = false,
}: RenderOtpMessageParams): string {
  let body = (template || DEFAULT_OTP_TEMPLATE).trim();
  const formattedOtp = formatOtpValue(otp, otpStyle, boldOtp);
  const expiryMinutes = Math.max(1, Math.round(ttlSeconds / 60));

  if (spintaxEnabled) {
    body = applyInlineSpintax(body);
    if (body.includes('Your one-time password (OTP) is:')) {
      body = body.replace('Your one-time password (OTP) is:', pickRandom(INTRO_VARIATIONS));
    }
    if (body.includes('Do not share this code with anyone.')) {
      body = body.replace('Do not share this code with anyone.', pickRandom(FOOTNOTE_VARIATIONS));
    }
  }

  return body
    .replaceAll('{{appName}}', String(appName || 'App'))
    .replaceAll('{{otp}}', formattedOtp)
    .replaceAll('{{expiry}}', String(expiryMinutes));
}

export function hashOtp(appId: string, phone: string, otp: string): string {
  return crypto.createHash('sha256').update(`${appId}:${phone}:${otp}`).digest('hex');
}

export function verifyOtpHash(expectedHex: string, candidateHex: string): boolean {
  const bufA = Buffer.from(expectedHex, 'hex');
  const bufB = Buffer.from(candidateHex, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function normalizeClientIp(rawIp: string | undefined | null): string {
  const ip = String(rawIp || '').trim();
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  return ip;
}

function ipv4ToInt(ip: string): number | null {
  if (net.isIPv4(ip) === false) return null;
  const parts = ip.split('.').map(Number);
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + (parts[3] >>> 0)) >>> 0;
}

export function isIpAllowed(clientIp: string, allowlist: readonly string[]): boolean {
  const ip = normalizeClientIp(clientIp);
  if (!ip) return false;
  for (const rawEntry of allowlist) {
    const entry = normalizeClientIp(rawEntry);
    if (!entry) continue;
    if (entry === '*' || entry === ip) return true;
    if (entry.includes('/')) {
      const [network, prefixStr] = entry.split('/');
      const prefix = Number(prefixStr);
      const clientInt = ipv4ToInt(ip);
      const networkInt = ipv4ToInt(network);
      if (clientInt !== null && networkInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        if ((clientInt & mask) === (networkInt & mask)) return true;
      }
    }
  }
  return false;
}
