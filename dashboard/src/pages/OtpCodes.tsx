import { useTranslation } from 'react-i18next';

// The OTP console is served by the Cloudflare worker at /otp, so it is only available on the Cloudflare site.
export function OtpCodes() {
  const { t } = useTranslation();
  return <iframe src="/otp" title={t('nav.otp')} style={{ width: '100%', height: '100dvh', border: 0 }} />;
}
