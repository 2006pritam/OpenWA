import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Copy,
  Edit3,
  FlaskConical,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Modal } from '../components/Modal';
import CountryCodeSelect from '../components/CountryCodeSelect';
import { WhatsAppOtpPreview } from '../components/WhatsAppOtpPreview';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useToast } from '../hooks/useToast';
import {
  otpApi,
  type OtpApp,
  type OtpAppFormPayload,
  type OtpOverviewResponse,
  type OtpSettings,
  type OtpStyle,
} from '../services/otpApi';
import { combineCountryCodeAndNumber, detectDefaultCountryIso, getDialCodeForIso } from '../utils/countryCodes';
import './OtpGateway.css';

type OtpTab = 'overview' | 'apps' | 'test' | 'docs';
type DocLang = 'curl' | 'js' | 'node' | 'python';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function OtpGateway() {
  useDocumentTitle('OTP Gateway');
  const toast = useToast();

  const [tab, setTab] = useState<OtpTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [overview, setOverview] = useState<OtpOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Settings form state
  const [settingsDraft, setSettingsDraft] = useState<OtpSettings | null>(null);
  const [allowlistText, setAllowlistText] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // App editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<OtpApp | null>(null);
  const [appForm, setAppForm] = useState<OtpAppFormPayload>({
    name: '',
    slug: '',
    sessionId: null,
    keyName: 'Default Key',
    messageTemplate: '',
    otpLength: 6,
    otpTtlSeconds: 300,
    otpStyle: 'spaced_grouped',
    boldOtp: true,
  });
  const [savingApp, setSavingApp] = useState(false);

  // Revealed secret key modal/banner (shown once on create/add/rotate)
  const [revealedKey, setRevealedKey] = useState<{ appName: string; keyName: string; apiKey: string } | null>(null);

  // Manage API Keys modal
  const [keysAppId, setKeysAppId] = useState<string | null>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<OtpApp | null>(null);
  const [deletingApp, setDeletingApp] = useState(false);

  // Test Console state
  const [testAppId, setTestAppId] = useState('');
  const [testCountryIso, setTestCountryIso] = useState<string>(() => detectDefaultCountryIso());
  const [testPhone, setTestPhone] = useState('');
  const [testOtp, setTestOtp] = useState('');
  const [testBusy, setTestBusy] = useState<'send' | 'verify' | null>(null);
  const [testResult, setTestResult] = useState<Record<string, unknown> | null>(null);

  // Docs state
  const [docLang, setDocLang] = useState<DocLang>('curl');
  const [docSlug, setDocSlug] = useState('my-app');

  const loadOverview = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await otpApi.getOverview();
      setOverview(data);
      setSettingsDraft(data.settings);
      setAllowlistText(data.settings.ipAllowlist.join('\n'));
      setTestAppId(prev => (prev && data.apps.some(a => a.id === prev) ? prev : (data.apps[0]?.id ?? '')));
      setDocSlug(prev => (data.apps.some(a => a.slug === prev) ? prev : (data.apps[0]?.slug ?? 'my-app')));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load OTP Gateway');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const apps = overview?.apps ?? [];
  const sessions = overview?.sessions ?? [];
  const logs = overview?.logs ?? [];
  const stats = overview?.stats;
  const baseUrl = overview?.baseUrl || window.location.origin;
  const defaultTemplate = overview?.defaultTemplate || '';

  const keysApp = useMemo(() => apps.find(a => a.id === keysAppId) ?? null, [apps, keysAppId]);

  const openCreateModal = () => {
    setEditingApp(null);
    setAppForm({
      name: '',
      slug: '',
      sessionId: null,
      keyName: 'Default Key',
      messageTemplate: defaultTemplate,
      otpLength: 6,
      otpTtlSeconds: 300,
      otpStyle: 'spaced_grouped',
      boldOtp: true,
    });
    setEditorOpen(true);
  };

  const openEditModal = (app: OtpApp) => {
    setEditingApp(app);
    setAppForm({
      name: app.name,
      slug: app.slug,
      sessionId: app.sessionId,
      messageTemplate: app.messageTemplate,
      otpLength: app.otpLength,
      otpTtlSeconds: app.otpTtlSeconds,
      otpStyle: app.otpStyle,
      boldOtp: app.boldOtp,
    });
    setEditorOpen(true);
  };

  const handleSaveApp = async () => {
    setSavingApp(true);
    try {
      if (editingApp) {
        await otpApi.updateApp(editingApp.id, appForm);
        toast.success('OTP App Updated', `Saved changes for ${appForm.name}.`);
      } else {
        const res = await otpApi.createApp(appForm);
        setRevealedKey({ appName: res.app.name, keyName: res.key.name, apiKey: res.apiKey });
        toast.success('OTP App Created', `Created /api/v1/apps/${res.app.slug}`);
      }
      setEditorOpen(false);
      await loadOverview(true);
    } catch (err) {
      toast.error('Save Failed', err instanceof Error ? err.message : 'Could not save OTP app.');
    } finally {
      setSavingApp(false);
    }
  };

  const handleDeleteApp = async () => {
    if (!deleteTarget) return;
    setDeletingApp(true);
    try {
      await otpApi.deleteApp(deleteTarget.id);
      toast.success('OTP App Deleted', `Removed ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await loadOverview(true);
    } catch (err) {
      toast.error('Delete Failed', err instanceof Error ? err.message : 'Could not delete OTP app.');
    } finally {
      setDeletingApp(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft) return;
    setSavingSettings(true);
    try {
      const ipList = allowlistText
        .split(/[\n,]/)
        .map(s => s.trim())
        .filter(Boolean);
      const res = await otpApi.updateSettings({
        ...settingsDraft,
        ipAllowlist: ipList,
      });
      setSettingsDraft(res.settings);
      setAllowlistText(res.settings.ipAllowlist.join('\n'));
      toast.success('Settings Saved', 'Updated OTP anti-ban & security settings.');
      await loadOverview(true);
    } catch (err) {
      toast.error('Save Failed', err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateKey = async () => {
    if (!keysApp) return;
    setKeyBusy(true);
    try {
      const res = await otpApi.createApiKey(keysApp.id, newKeyName.trim() || undefined);
      setNewKeyName('');
      setRevealedKey({ appName: keysApp.name, keyName: res.key.name, apiKey: res.apiKey });
      toast.success('API Key Created', `Created "${res.key.name}". Copy it now — it will not be shown again.`);
      await loadOverview(true);
    } catch (err) {
      toast.error('Key Creation Failed', err instanceof Error ? err.message : 'Could not create key.');
    } finally {
      setKeyBusy(false);
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    if (!keysApp) return;
    setKeyBusy(true);
    try {
      await otpApi.revokeApiKey(keysApp.id, keyId);
      toast.success('API Key Revoked', 'The key can no longer authenticate OTP requests.');
      await loadOverview(true);
    } catch (err) {
      toast.error('Revoke Failed', err instanceof Error ? err.message : 'Could not revoke key.');
    } finally {
      setKeyBusy(false);
    }
  };

  const handleRotateKeys = async () => {
    if (!keysApp) return;
    setKeyBusy(true);
    try {
      const res = await otpApi.rotateApiKey(keysApp.id);
      setRevealedKey({ appName: keysApp.name, keyName: res.key.name, apiKey: res.apiKey });
      toast.success('API Keys Rotated', 'All previous keys were revoked and a new key was issued.');
      await loadOverview(true);
    } catch (err) {
      toast.error('Rotate Failed', err instanceof Error ? err.message : 'Could not rotate keys.');
    } finally {
      setKeyBusy(false);
    }
  };

  const combinedTestPhone = combineCountryCodeAndNumber(getDialCodeForIso(testCountryIso), testPhone);

  const handleTestSend = async () => {
    if (!testAppId || !combinedTestPhone) return;
    setTestBusy('send');
    setTestResult(null);
    try {
      const res = await otpApi.testSendOtp(testAppId, combinedTestPhone);
      setTestResult(res);
      toast.success('Test OTP Sent', String(res.message || 'OTP dispatched via WhatsApp.'));
      await loadOverview(true);
    } catch (err) {
      const e = err as Error & { payload?: Record<string, unknown> };
      setTestResult(e.payload ?? { ok: false, error: e.message });
      toast.error('Send Failed', e.message);
    } finally {
      setTestBusy(null);
    }
  };

  const handleTestVerify = async () => {
    if (!testAppId || !combinedTestPhone || !testOtp.trim()) return;
    setTestBusy('verify');
    setTestResult(null);
    try {
      const res = await otpApi.testVerifyOtp(testAppId, combinedTestPhone, testOtp.trim());
      setTestResult(res);
      toast.success('OTP Verified', String(res.message || 'Code matched!'));
      await loadOverview(true);
    } catch (err) {
      const e = err as Error & { payload?: Record<string, unknown> };
      setTestResult(e.payload ?? { ok: false, verified: false, error: e.message });
      toast.error('Verification Failed', e.message);
    } finally {
      setTestBusy(null);
    }
  };

  const sendUrl = `${baseUrl}/api/v1/apps/${docSlug}/send-otp`;
  const verifyUrl = `${baseUrl}/api/v1/apps/${docSlug}/verify-otp`;

  const sendSnippets: Record<DocLang, string> = {
    curl: `curl -X POST "${sendUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: wa_live_YOUR_SECRET_KEY" \\\n  -d '{"phone": "919876543210"}'`,
    js: `async function sendOtp(phone) {\n  const res = await fetch("${sendUrl}", {\n    method: "POST",\n    headers: {\n      "Content-Type": "application/json",\n      "x-api-key": "wa_live_YOUR_SECRET_KEY",\n    },\n    body: JSON.stringify({ phone }),\n  });\n  const data = await res.json();\n  if (!res.ok) throw new Error(data.error || "Send failed");\n  return data;\n}`,
    node: `const res = await fetch("${sendUrl}", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "x-api-key": process.env.WA_OTP_API_KEY,\n  },\n  body: JSON.stringify({ phone: "919876543210" }),\n});\nconsole.log(await res.json());`,
    python: `import os, requests\n\nres = requests.post(\n    "${sendUrl}",\n    headers={"x-api-key": os.environ["WA_OTP_API_KEY"]},\n    json={"phone": "919876543210"},\n)\nprint(res.json())`,
  };

  const verifySnippets: Record<DocLang, string> = {
    curl: `curl -X POST "${verifyUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: wa_live_YOUR_SECRET_KEY" \\\n  -d '{"phone": "919876543210", "otp": "482915"}'`,
    js: `async function verifyOtp(phone, otp) {\n  const res = await fetch("${verifyUrl}", {\n    method: "POST",\n    headers: {\n      "Content-Type": "application/json",\n      "x-api-key": "wa_live_YOUR_SECRET_KEY",\n    },\n    body: JSON.stringify({ phone, otp }),\n  });\n  const data = await res.json();\n  if (!res.ok) throw new Error(data.error || "Invalid OTP");\n  return data;\n}`,
    node: `const res = await fetch("${verifyUrl}", {\n  method: "POST",\n  headers: {\n    "Content-Type": "application/json",\n    "x-api-key": process.env.WA_OTP_API_KEY,\n  },\n  body: JSON.stringify({ phone: "919876543210", otp: userOtp }),\n});\nconsole.log(await res.json());`,
    python: `import os, requests\n\nres = requests.post(\n    "${verifyUrl}",\n    headers={"x-api-key": os.environ["WA_OTP_API_KEY"]},\n    json={"phone": "919876543210", "otp": user_otp},\n)\nprint(res.json())`,
  };

  if (loading) {
    return (
      <div className="otp-page" style={{ alignItems: 'center', justifyContent: 'center', minHeight: '360px' }}>
        <Loader2 className="animate-spin" size={32} />
      </div>
    );
  }

  return (
    <div className="otp-page">
      <PageHeader
        title="OTP Gateway"
        subtitle="Self-hosted WhatsApp OTP apps, isolated /api/v1/apps/:slug endpoints, SHA-256 keys, and live message designer"
        actions={
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="otp-btn" onClick={() => void loadOverview(true)} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />
              Refresh
            </button>
            <button type="button" className="otp-btn otp-btn-primary" onClick={openCreateModal}>
              <Plus size={16} />
              New OTP App
            </button>
          </div>
        }
      />

      {error && (
        <div className="error-banner" role="alert">
          <span className="error-banner-text">{error}</span>
        </div>
      )}

      {revealedKey && (
        <div className="otp-secret-banner" role="status">
          <strong>
            New API Key for {revealedKey.appName} ({revealedKey.keyName}) — copy now, shown only once:
          </strong>
          <div className="otp-secret-row">
            <code className="otp-secret-code">{revealedKey.apiKey}</code>
            <button
              type="button"
              className="otp-btn otp-btn-primary"
              onClick={async () => {
                if (await copyText(revealedKey.apiKey)) {
                  toast.success('Copied', 'API key copied to clipboard.');
                }
              }}
            >
              <Copy size={14} /> Copy Key
            </button>
            <button type="button" className="otp-btn" onClick={() => setRevealedKey(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="otp-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          className={`otp-tab-btn ${tab === 'overview' ? 'active' : ''}`}
          onClick={() => setTab('overview')}
        >
          <Activity size={15} /> Overview &amp; Security
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'apps'}
          className={`otp-tab-btn ${tab === 'apps' ? 'active' : ''}`}
          onClick={() => setTab('apps')}
        >
          <Layers size={15} /> Apps ({apps.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'test'}
          className={`otp-tab-btn ${tab === 'test' ? 'active' : ''}`}
          onClick={() => setTab('test')}
        >
          <FlaskConical size={15} /> Test Console
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'docs'}
          className={`otp-tab-btn ${tab === 'docs' ? 'active' : ''}`}
          onClick={() => setTab('docs')}
        >
          <BookOpen size={15} /> API Docs
        </button>
      </div>

      {tab === 'overview' && (
        <>
          <div className="otp-stats-grid">
            <div className="otp-stat-card">
              <span className="otp-stat-label">OTP Apps</span>
              <span className="otp-stat-value">{stats?.appsCount ?? 0}</span>
            </div>
            <div className="otp-stat-card">
              <span className="otp-stat-label">Ready Sessions</span>
              <span className="otp-stat-value">
                {stats?.sessionsReady ?? 0} / {stats?.sessionsTotal ?? 0}
              </span>
            </div>
            <div className="otp-stat-card">
              <span className="otp-stat-label">OTPs Sent</span>
              <span className="otp-stat-value">{stats?.sent ?? 0}</span>
            </div>
            <div className="otp-stat-card">
              <span className="otp-stat-label">Verified</span>
              <span className="otp-stat-value">{stats?.verified ?? 0}</span>
            </div>
            <div className="otp-stat-card">
              <span className="otp-stat-label">Failed</span>
              <span className="otp-stat-value">{stats?.failed ?? 0}</span>
            </div>
            <div className="otp-stat-card">
              <span className="otp-stat-label">Auth / IP Blocked</span>
              <span className="otp-stat-value">{stats?.authDenied ?? 0}</span>
            </div>
          </div>

          <div className="otp-overview-grid">
            {settingsDraft && (
              <div className="otp-card">
                <div className="otp-card-header">
                  <h3>Anti-Ban &amp; Security Settings</h3>
                  <ShieldCheck size={18} />
                </div>

                <label className="otp-checkbox-row">
                  <input
                    type="checkbox"
                    checked={settingsDraft.spintaxEnabled}
                    onChange={e => setSettingsDraft({ ...settingsDraft, spintaxEnabled: e.target.checked })}
                  />
                  Enable spintax &amp; anti-fingerprint phrase variation
                </label>

                <div className="otp-form-grid">
                  <div className="otp-field">
                    <label htmlFor="otp-cooldown">Recipient Cooldown (sec)</label>
                    <input
                      id="otp-cooldown"
                      type="number"
                      min={0}
                      max={600}
                      value={settingsDraft.recipientCooldownSeconds}
                      onChange={e =>
                        setSettingsDraft({ ...settingsDraft, recipientCooldownSeconds: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="otp-field">
                    <label htmlFor="otp-max-attempts">Max Verify Attempts</label>
                    <input
                      id="otp-max-attempts"
                      type="number"
                      min={1}
                      max={20}
                      value={settingsDraft.maxAttempts}
                      onChange={e => setSettingsDraft({ ...settingsDraft, maxAttempts: Number(e.target.value) })}
                    />
                  </div>
                  <div className="otp-field">
                    <label htmlFor="otp-min-delay">Min Jitter Delay (ms)</label>
                    <input
                      id="otp-min-delay"
                      type="number"
                      min={0}
                      max={30000}
                      value={settingsDraft.minDelayMs}
                      onChange={e => setSettingsDraft({ ...settingsDraft, minDelayMs: Number(e.target.value) })}
                    />
                  </div>
                  <div className="otp-field">
                    <label htmlFor="otp-max-delay">Max Jitter Delay (ms)</label>
                    <input
                      id="otp-max-delay"
                      type="number"
                      min={0}
                      max={60000}
                      value={settingsDraft.maxDelayMs}
                      onChange={e => setSettingsDraft({ ...settingsDraft, maxDelayMs: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <label className="otp-checkbox-row">
                  <input
                    type="checkbox"
                    checked={settingsDraft.ipAllowlistEnabled}
                    onChange={e => setSettingsDraft({ ...settingsDraft, ipAllowlistEnabled: e.target.checked })}
                  />
                  Restrict public OTP API endpoints to IP allowlist
                </label>

                {settingsDraft.ipAllowlistEnabled && (
                  <div className="otp-field">
                    <label htmlFor="otp-ip-allowlist">Allowed IPs / IPv4 CIDRs (one per line)</label>
                    <textarea
                      id="otp-ip-allowlist"
                      value={allowlistText}
                      onChange={e => setAllowlistText(e.target.value)}
                      placeholder={'203.0.113.10\n10.0.0.0/8'}
                    />
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    className="otp-btn otp-btn-primary"
                    onClick={() => void handleSaveSettings()}
                    disabled={savingSettings}
                  >
                    {savingSettings ? <Loader2 size={14} className="animate-spin" /> : null}
                    Save Settings
                  </button>
                </div>
              </div>
            )}

            <div className="otp-card">
              <div className="otp-card-header">
                <h3>Recent OTP Activity</h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Last {logs.length} events</span>
              </div>
              {logs.length === 0 ? (
                <div className="otp-empty">No OTP events yet. Create an app and send a test OTP.</div>
              ) : (
                <div className="otp-logs-list">
                  {logs.map(log => (
                    <div key={log.id} className="otp-log-item">
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <span className={`otp-log-badge ${log.status}`}>{log.event}</span>
                          <strong>{log.appName}</strong>
                          {log.phone && <code>{log.phone}</code>}
                          {log.sessionName && (
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                              via {log.sessionName}
                            </span>
                          )}
                        </div>
                        {log.detail && (
                          <div style={{ marginTop: '0.2rem', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
                            {log.detail}
                          </div>
                        )}
                      </div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                        {new Date(log.ts).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {tab === 'apps' && (
        <>
          {apps.length === 0 ? (
            <div className="otp-empty">
              <p>No OTP apps configured yet.</p>
              <button type="button" className="otp-btn otp-btn-primary" onClick={openCreateModal}>
                <Plus size={15} /> Create First OTP App
              </button>
            </div>
          ) : (
            <div className="otp-apps-grid">
              {apps.map(app => {
                const pinnedSession = app.sessionId ? sessions.find(s => s.id === app.sessionId) : null;
                return (
                  <div key={app.id} className="otp-app-card">
                    <div className="otp-card-header">
                      <h3>{app.name}</h3>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        {app.otpLength}-digit · {Math.round(app.otpTtlSeconds / 60)}m TTL
                      </span>
                    </div>
                    <div className="otp-app-slug">/api/v1/apps/{app.slug}</div>
                    <div className="otp-app-meta">
                      <span>Sender: {pinnedSession ? pinnedSession.name : 'Auto-Rotate (Ready Sessions)'}</span>
                      <span>Keys: {app.apiKeys.length}</span>
                    </div>
                    <div className="otp-app-meta">
                      <span>Sent: {app.stats.sent}</span>
                      <span>Verified: {app.stats.verified}</span>
                      <span>Failed: {app.stats.failed}</span>
                    </div>
                    <div className="otp-app-actions">
                      <button type="button" className="otp-btn" onClick={() => openEditModal(app)}>
                        <Edit3 size={14} /> Edit
                      </button>
                      <button type="button" className="otp-btn" onClick={() => setKeysAppId(app.id)}>
                        <KeyRound size={14} /> Keys ({app.apiKeys.length})
                      </button>
                      <button
                        type="button"
                        className="otp-btn otp-btn-danger"
                        onClick={() => setDeleteTarget(app)}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'test' && (
        <div className="otp-overview-grid">
          <div className="otp-card">
            <div className="otp-card-header">
              <h3>Send &amp; Verify Test OTP</h3>
              <FlaskConical size={18} />
            </div>

            {apps.length === 0 ? (
              <div className="otp-empty">Create an OTP app first to test sending and verifying OTPs.</div>
            ) : (
              <>
                <div className="otp-field">
                  <label htmlFor="otp-test-app">OTP App</label>
                  <select id="otp-test-app" value={testAppId} onChange={e => setTestAppId(e.target.value)}>
                    {apps.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name} (/api/v1/apps/{a.slug})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="otp-field">
                  <label htmlFor="otp-test-phone">Recipient Phone</label>
                  <div className="phone-input-group">
                    <CountryCodeSelect value={testCountryIso} onChange={setTestCountryIso} />
                    <input
                      id="otp-test-phone"
                      type="tel"
                      value={testPhone}
                      onChange={e => setTestPhone(e.target.value)}
                      placeholder="9876543210"
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="otp-btn otp-btn-primary"
                    onClick={() => void handleTestSend()}
                    disabled={testBusy !== null || !testAppId || !combinedTestPhone}
                  >
                    {testBusy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Send Test OTP
                  </button>
                </div>

                <div className="otp-field" style={{ marginTop: '0.5rem' }}>
                  <label htmlFor="otp-test-code">Received OTP Code</label>
                  <input
                    id="otp-test-code"
                    type="text"
                    inputMode="numeric"
                    value={testOtp}
                    onChange={e => setTestOtp(e.target.value)}
                    placeholder="Enter 4 or 6 digit code"
                  />
                </div>

                <div>
                  <button
                    type="button"
                    className="otp-btn"
                    onClick={() => void handleTestVerify()}
                    disabled={testBusy !== null || !testAppId || !combinedTestPhone || !testOtp.trim()}
                  >
                    {testBusy === 'verify' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={14} />
                    )}
                    Verify OTP
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="otp-card">
            <div className="otp-card-header">
              <h3>Response</h3>
            </div>
            {testResult ? (
              <div className="otp-code-card">
                <pre>{JSON.stringify(testResult, null, 2)}</pre>
              </div>
            ) : (
              <div className="otp-empty">Send or verify an OTP to inspect the live JSON response.</div>
            )}
          </div>
        </div>
      )}

      {tab === 'docs' && (
        <div className="otp-card">
          <div className="otp-card-header" style={{ flexWrap: 'wrap' }}>
            <h3>Integration Snippets</h3>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {apps.length > 0 && (
                <select
                  aria-label="Select OTP app for docs"
                  value={docSlug}
                  onChange={e => setDocSlug(e.target.value)}
                  style={{
                    padding: '0.4rem 0.65rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {apps.map(a => (
                    <option key={a.id} value={a.slug}>
                      {a.name} ({a.slug})
                    </option>
                  ))}
                </select>
              )}
              {(['curl', 'js', 'node', 'python'] as const).map(lang => (
                <button
                  key={lang}
                  type="button"
                  className={`otp-tab-btn ${docLang === lang ? 'active' : ''}`}
                  onClick={() => setDocLang(lang)}
                >
                  {lang === 'curl' ? 'cURL' : lang === 'js' ? 'JavaScript' : lang === 'node' ? 'Node.js' : 'Python'}
                </button>
              ))}
            </div>
          </div>

          <div className="otp-code-card">
            <div className="otp-code-header">
              <span>POST /api/v1/apps/{docSlug}/send-otp</span>
              <button
                type="button"
                className="otp-btn"
                onClick={async () => {
                  if (await copyText(sendSnippets[docLang])) toast.success('Copied', 'Send OTP snippet copied.');
                }}
              >
                <Copy size={13} /> Copy
              </button>
            </div>
            <pre>{sendSnippets[docLang]}</pre>
          </div>

          <div className="otp-code-card">
            <div className="otp-code-header">
              <span>POST /api/v1/apps/{docSlug}/verify-otp</span>
              <button
                type="button"
                className="otp-btn"
                onClick={async () => {
                  if (await copyText(verifySnippets[docLang])) toast.success('Copied', 'Verify OTP snippet copied.');
                }}
              >
                <Copy size={13} /> Copy
              </button>
            </div>
            <pre>{verifySnippets[docLang]}</pre>
          </div>

          <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Pass your app key via <code>x-api-key: wa_live_...</code> or <code>Authorization: Bearer wa_live_...</code>.
            Never expose secret keys in client-side code or mobile apps.
          </p>
        </div>
      )}

      {editorOpen && (
        <Modal
          open
          onClose={() => !savingApp && setEditorOpen(false)}
          title={editingApp ? `Edit OTP App — ${editingApp.name}` : 'Create OTP App'}
          closeLabel="Close"
          footer={
            <>
              <button type="button" className="otp-btn" onClick={() => setEditorOpen(false)} disabled={savingApp}>
                Cancel
              </button>
              <button
                type="button"
                className="otp-btn otp-btn-primary"
                onClick={() => void handleSaveApp()}
                disabled={savingApp || appForm.name.trim().length < 2}
              >
                {savingApp ? <Loader2 size={14} className="animate-spin" /> : null}
                {editingApp ? 'Save Changes' : 'Create App'}
              </button>
            </>
          }
        >
          <div className="otp-editor-split">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="otp-field">
                <label htmlFor="otp-app-name">App Name</label>
                <input
                  id="otp-app-name"
                  type="text"
                  value={appForm.name}
                  onChange={e => setAppForm({ ...appForm, name: e.target.value })}
                  placeholder="My SaaS App"
                />
              </div>

              <div className="otp-field">
                <label htmlFor="otp-app-slug">Endpoint Slug (optional)</label>
                <input
                  id="otp-app-slug"
                  type="text"
                  value={appForm.slug ?? ''}
                  onChange={e => setAppForm({ ...appForm, slug: e.target.value })}
                  placeholder="my-saas-app"
                />
              </div>

              <div className="otp-field">
                <label htmlFor="otp-app-session">WhatsApp Sender Session</label>
                <select
                  id="otp-app-session"
                  value={appForm.sessionId ?? ''}
                  onChange={e => setAppForm({ ...appForm, sessionId: e.target.value || null })}
                >
                  <option value="">Auto-Rotate (All Ready Sessions)</option>
                  {sessions.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="otp-form-grid">
                <div className="otp-field">
                  <label htmlFor="otp-length">OTP Length</label>
                  <select
                    id="otp-length"
                    value={appForm.otpLength}
                    onChange={e => setAppForm({ ...appForm, otpLength: Number(e.target.value) === 4 ? 4 : 6 })}
                  >
                    <option value={6}>6 digits</option>
                    <option value={4}>4 digits</option>
                  </select>
                </div>
                <div className="otp-field">
                  <label htmlFor="otp-ttl">Expiry (seconds)</label>
                  <input
                    id="otp-ttl"
                    type="number"
                    min={60}
                    max={1800}
                    value={appForm.otpTtlSeconds}
                    onChange={e => setAppForm({ ...appForm, otpTtlSeconds: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="otp-field">
                <label htmlFor="otp-style">OTP Formatting Style</label>
                <select
                  id="otp-style"
                  value={appForm.otpStyle}
                  onChange={e => setAppForm({ ...appForm, otpStyle: e.target.value as OtpStyle })}
                >
                  <option value="spaced_grouped">Spaced Grouped (4 8 2  9 1 5)</option>
                  <option value="spaced">Spaced (4 8 2 9 1 5)</option>
                  <option value="compact">Compact (482915)</option>
                </select>
              </div>

              <label className="otp-checkbox-row">
                <input
                  type="checkbox"
                  checked={appForm.boldOtp}
                  onChange={e => setAppForm({ ...appForm, boldOtp: e.target.checked })}
                />
                Bold OTP digits (*code*)
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="otp-field">
                <label htmlFor="otp-template">
                  Message Template (<code>{'{{appName}}'}</code>, <code>{'{{otp}}'}</code>, <code>{'{{expiry}}'}</code>)
                </label>
                <textarea
                  id="otp-template"
                  rows={6}
                  value={appForm.messageTemplate}
                  onChange={e => setAppForm({ ...appForm, messageTemplate: e.target.value })}
                />
              </div>

              <div className="otp-field">
                <label>Live WhatsApp Preview</label>
                <WhatsAppOtpPreview
                  template={appForm.messageTemplate}
                  appName={appForm.name}
                  otpLength={appForm.otpLength}
                  otpStyle={appForm.otpStyle}
                  boldOtp={appForm.boldOtp}
                  ttlSeconds={appForm.otpTtlSeconds}
                />
              </div>
            </div>
          </div>
        </Modal>
      )}

      {keysApp && (
        <Modal
          open
          onClose={() => !keyBusy && setKeysAppId(null)}
          title={`API Keys — ${keysApp.name}`}
          closeLabel="Close"
          footer={
            <>
              <button
                type="button"
                className="otp-btn otp-btn-danger"
                onClick={() => void handleRotateKeys()}
                disabled={keyBusy}
              >
                <RotateCcw size={14} /> Rotate All Keys
              </button>
              <button type="button" className="otp-btn" onClick={() => setKeysAppId(null)}>
                Close
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={newKeyName}
                onChange={e => setNewKeyName(e.target.value)}
                placeholder="New key label (e.g. Production Backend)"
                style={{
                  flex: 1,
                  padding: '0.5rem 0.7rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                className="otp-btn otp-btn-primary"
                onClick={() => void handleCreateKey()}
                disabled={keyBusy}
              >
                <Plus size={14} /> Add Key
              </button>
            </div>

            {keysApp.apiKeys.length === 0 ? (
              <div className="otp-empty">No active API keys for this app.</div>
            ) : (
              keysApp.apiKeys.map(k => (
                <div key={k.id} className="otp-key-row">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{k.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      <code>{k.keyPrefix}</code>
                      {k.lastUsedAt ? ` · Last used ${new Date(k.lastUsedAt).toLocaleString()}` : ' · Never used'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="otp-btn otp-btn-danger"
                    onClick={() => void handleRevokeKey(k.id)}
                    disabled={keyBusy}
                  >
                    Revoke
                  </button>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => !deletingApp && setDeleteTarget(null)}
          title="Delete OTP App"
          closeLabel="Close"
          footer={
            <>
              <button type="button" className="otp-btn" onClick={() => setDeleteTarget(null)} disabled={deletingApp}>
                Cancel
              </button>
              <button
                type="button"
                className="otp-btn otp-btn-danger"
                onClick={() => void handleDeleteApp()}
                disabled={deletingApp}
              >
                {deletingApp ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                Delete
              </button>
            </>
          }
        >
          <p>
            Delete <strong>{deleteTarget.name}</strong> (<code>/api/v1/apps/{deleteTarget.slug}</code>)? All API keys
            for this app will stop working immediately.
          </p>
        </Modal>
      )}
    </div>
  );
}
