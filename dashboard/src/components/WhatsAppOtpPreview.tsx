import { Fragment, type ReactNode } from 'react';
import { CheckCheck } from 'lucide-react';
import type { OtpStyle } from '../services/otpApi';

interface WhatsAppOtpPreviewProps {
  template: string;
  appName: string;
  otpLength: 4 | 6;
  otpStyle: OtpStyle;
  boldOtp: boolean;
  ttlSeconds: number;
}

function formatSampleOtp(length: 4 | 6, style: OtpStyle, bold: boolean): string {
  const sample = length === 4 ? '4829' : '482915';
  let formatted = sample;
  if (style === 'spaced_grouped') {
    formatted = length === 4 ? '4 8  2 9' : '4 8 2  9 1 5';
  } else if (style === 'spaced') {
    formatted = sample.split('').join(' ');
  }
  return bold ? `*${formatted}*` : formatted;
}

function renderFormattedLine(line: string, lineKey: number): ReactNode {
  const regex = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  const parts = line.split(regex);
  return parts.map((part, i) => {
    const key = `${lineKey}-${i}`;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <strong key={key}>{part.slice(1, -1)}</strong>;
    }
    if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    if (part.startsWith('~') && part.endsWith('~') && part.length > 2) {
      return <del key={key}>{part.slice(1, -1)}</del>;
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

export function WhatsAppOtpPreview({
  template,
  appName,
  otpLength,
  otpStyle,
  boldOtp,
  ttlSeconds,
}: WhatsAppOtpPreviewProps) {
  const sampleOtp = formatSampleOtp(otpLength, otpStyle, boldOtp);
  const expiryMinutes = Math.max(1, Math.round(ttlSeconds / 60));
  const merged = (template || '')
    .replace(/\{([^{}|]+)\|([^{}]+)\}/g, (_m, first: string) => first.trim())
    .replaceAll('{{appName}}', appName.trim() || 'My App')
    .replaceAll('{{otp}}', sampleOtp)
    .replaceAll('{{expiry}}', String(expiryMinutes));

  const lines = merged.split('\n');

  return (
    <div className="otp-wa-preview">
      <div className="otp-wa-bubble">
        <div className="otp-wa-body">
          {lines.map((line, idx) =>
            line === '' ? (
              <div key={idx} className="otp-wa-blank" aria-hidden="true" />
            ) : (
              <p key={idx}>{renderFormattedLine(line, idx)}</p>
            ),
          )}
        </div>
        <div className="otp-wa-meta">
          <span>10:42 PM</span>
          <CheckCheck size={14} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
