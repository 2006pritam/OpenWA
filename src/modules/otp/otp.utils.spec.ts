import {
  applyInlineSpintax,
  formatOtpValue,
  generateApiKey,
  generateOtp,
  hashApiKey,
  hashOtp,
  isIpAllowed,
  maskApiKey,
  maskPhone,
  normalizeClientIp,
  normalizeOtpPhone,
  renderOtpMessage,
  slugify,
  verifyApiKeyHash,
  verifyOtpHash,
} from './otp.utils';

describe('otp.utils', () => {
  it('slugifies app names cleanly', () => {
    expect(slugify('My SaaS App!!')).toBe('my-saas-app');
    expect(slugify('  Hello_World 123  ')).toBe('hello-world-123');
  });

  it('normalizes phone numbers and strips 00 international prefix', () => {
    expect(normalizeOtpPhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizeOtpPhone('00447911123456')).toBe('447911123456');
    expect(normalizeOtpPhone('')).toBe('');
  });

  it('masks phone numbers for activity logs', () => {
    expect(maskPhone('919876543210')).toBe('+91 ••••••3210');
    expect(maskPhone('14155550123')).toBe('+14 ••••••0123');
    expect(maskPhone('123')).toBe('••••');
  });

  it('generates and verifies SHA-256 API keys in constant time', () => {
    const key = generateApiKey();
    expect(key.startsWith('wa_live_')).toBe(true);
    const hash = hashApiKey(key);
    expect(verifyApiKeyHash(key, hash)).toBe(true);
    expect(verifyApiKeyHash(`${key}x`, hash)).toBe(false);
    expect(maskApiKey(key)).toContain('••••••••');
  });

  it('generates 4-digit and 6-digit numeric OTPs', () => {
    const otp4 = generateOtp(4);
    const otp6 = generateOtp(6);
    expect(otp4).toMatch(/^\d{4}$/);
    expect(otp6).toMatch(/^\d{6}$/);
  });

  it('formats OTP values according to style and bold flag', () => {
    expect(formatOtpValue('482915', 'spaced_grouped', true)).toBe('*4 8 2  9 1 5*');
    expect(formatOtpValue('4829', 'spaced_grouped', false)).toBe('4 8  2 9');
    expect(formatOtpValue('482915', 'spaced', false)).toBe('4 8 2 9 1 5');
    expect(formatOtpValue('482915', 'compact', true)).toBe('*482915*');
  });

  it('resolves inline spintax blocks and preserves placeholders', () => {
    const resolved = applyInlineSpintax('{Hello|Hi} {{appName}}');
    expect(['Hello {{appName}}', 'Hi {{appName}}']).toContain(resolved);
  });

  it('renders OTP message template with placeholders', () => {
    const text = renderOtpMessage({
      template: '*{{appName}}* code: {{otp}} ({{expiry}}m)',
      appName: 'Acme',
      otp: '123456',
      ttlSeconds: 300,
      otpStyle: 'compact',
      boldOtp: true,
      spintaxEnabled: false,
    });
    expect(text).toBe('*Acme* code: *123456* (5m)');
  });

  it('hashes and verifies OTPs in constant time', () => {
    const h = hashOtp('app-1', '919876543210', '482915');
    expect(verifyOtpHash(h, hashOtp('app-1', '919876543210', '482915'))).toBe(true);
    expect(verifyOtpHash(h, hashOtp('app-1', '919876543210', '000000'))).toBe(false);
  });

  it('matches IP allowlist entries including IPv4-mapped IPv6 and CIDR', () => {
    expect(normalizeClientIp('::ffff:192.168.1.5')).toBe('192.168.1.5');
    expect(isIpAllowed('::ffff:10.0.5.12', ['10.0.0.0/8'])).toBe(true);
    expect(isIpAllowed('192.168.1.5', ['10.0.0.0/8'])).toBe(false);
    expect(isIpAllowed('203.0.113.7', ['203.0.113.7'])).toBe(true);
  });
});
