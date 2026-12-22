'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';

interface OverviewData {
  providers: Array<{
    code: string;
    name: string;
    servicesOffered: string[];
    monthlyQuota: number;
    leadsReceivedCount: number;
    remainingQuota: number;
    isActive: boolean;
    subscriptionStatus: string;
  }>;
  rules: Array<{
    serviceCode: string;
    mandatoryProviderCodes: string[];
    poolProviderCodes: string[];
    rotationPointer: number;
    strategyType: string;
  }>;
  pendingLeads: Array<{
    id: string;
    customerName: string;
    mobileNumber: string;
    serviceCode: string;
    pendingReason: string | null;
    createdAt: string;
  }>;
  failedNotifications: Array<{
    id: string;
    leadId: string;
    providerCode: string;
    providerEmail: string;
    attempts: number;
    lastError: string | null;
  }>;
  recentPayments: Array<{
    paymentRef: string;
    providerCode: string;
    amount: number;
    status: string;
    createdAt: string;
  }>;
  recentEvents: Array<{
    eventId: string;
    paymentRef: string;
    providerCode: string;
    eventType: string;
    status: string;
    signatureValid: boolean;
    reason: string | null;
    createdAt: string;
  }>;
}

export default function TestToolsPage() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{ title: string; payload: unknown } | null>(null);

  const [selectedService, setSelectedService] = useState<string>('');
  const [simulateEmailFailure, setSimulateEmailFailure] = useState(false);
  const [duplicateMobile, setDuplicateMobile] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState('P1');

  const loadOverview = useCallback(async () => {
    const res = await fetch('/api/test-tools/overview', { cache: 'no-store' });
    if (res.status === 401 || res.status === 403) {
      setAuthenticated(false);
      return;
    }
    const json = await res.json();
    if (json.ok) {
      setOverview(json);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/test-tools/auth', { cache: 'no-store' });
        const json = await res.json();
        setAuthenticated(Boolean(json.authenticated));
        if (json.authenticated) {
          await loadOverview();
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, [loadOverview]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch('/api/test-tools/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      setAuthError(json.message ?? 'Invalid passcode');
      return;
    }
    setAuthenticated(true);
    setPasscode('');
    await loadOverview();
  }

  async function handleLogout() {
    await fetch('/api/test-tools/auth', { method: 'DELETE' });
    setAuthenticated(false);
    setOverview(null);
    setLastResult(null);
  }

  async function runAction(label: string, fn: () => Promise<unknown>) {
    setBusyAction(label);
    try {
      const payload = await fn();
      setLastResult({ title: label, payload });
      await loadOverview();
    } catch (err) {
      setLastResult({
        title: `${label} (Error)`,
        payload: { error: err instanceof Error ? err.message : String(err) },
      });
    } finally {
      setBusyAction(null);
    }
  }

  if (!authChecked) {
    return (
      <div className="py-20 text-center text-sm text-slate-500">
        Checking protected test-tools session...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto py-12">
        <form
          onSubmit={handleLogin}
          className="bg-white border border-slate-200 rounded-2xl p-8 shadow-sm space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Protected Test Tools</h1>
              <p className="text-xs text-slate-500">
                Guarded by Protection Proxy &amp; HTTP-only signed session
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600">
            Ordinary visitors cannot trigger payment webhooks or modify provider quotas. Enter the{' '}
            <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
              TEST_TOOLS_SECRET
            </code>{' '}
            passcode to unlock.
          </p>

          <div>
            <label htmlFor="passcode" className="block text-sm font-semibold text-slate-800 mb-1.5">
              Admin Passcode
            </label>
            <input
              id="passcode"
              type="password"
              required
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter passcode..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {authError && (
            <div role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">
              {authError}
            </div>
          )}

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-sm font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            Unlock Testing Panel
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Testing Panel
          </h1>
          <p className="text-sm text-slate-600">
            Run concurrency load tests, simulate HMAC webhooks, inspect idempotency logs, and retry failures.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadOverview()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Lead Generation & Concurrency */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Zap className="w-5 h-5 text-indigo-600" />
            Lead Generation &amp; Simultaneous Load Testing
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <label htmlFor="tt-service" className="block text-xs font-semibold text-slate-600 mb-1">
                Service Target
              </label>
              <select
                id="tt-service"
                value={selectedService}
                onChange={(e) => setSelectedService(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
              >
                <option value="">Mix (Service 1, 2, 3)</option>
                <option value="SERVICE_1">Service 1 Only</option>
                <option value="SERVICE_2">Service 2 Only</option>
                <option value="SERVICE_3">Service 3 Only</option>
              </select>
            </div>
            <div className="flex flex-col justify-end gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateEmailFailure}
                  onChange={(e) => setSimulateEmailFailure(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Simulate email failure
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={duplicateMobile}
                  onChange={(e) => setDuplicateMobile(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Use same mobile (duplicate race test)
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {[1, 10, 20].map((count) => (
              <button
                key={count}
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  runAction(`Generate ${count} Simultaneous Lead(s)`, async () => {
                    const res = await fetch('/api/test-tools/generate-leads', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        count,
                        serviceCode: selectedService || undefined,
                        simulateEmailFailure,
                        duplicateMobile,
                      }),
                    });
                    return res.json();
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Generate {count} Lead{count > 1 ? 's' : ''}
              </button>
            ))}
          </div>
        </section>

        {/* Webhook Simulation */}
        <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <CreditCard className="w-5 h-5 text-emerald-600" />
            Subscription &amp; Payment Webhook Simulator
          </div>

          <div>
            <label htmlFor="tt-provider" className="block text-xs font-semibold text-slate-600 mb-1">
              Target Provider
            </label>
            <select
              id="tt-provider"
              value={selectedProvider}
              onChange={(e) => setSelectedProvider(e.target.value)}
              className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {(overview?.providers ?? []).map((p) => (
                <option key={p.code} value={p.code}>
                  {p.code} — {p.name} (Remaining: {p.remainingQuota}/{p.monthlyQuota})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction(`Simulate Successful Payment (${selectedProvider})`, async () => {
                  const res = await fetch('/api/test-tools/simulate-webhook', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: 'success', providerCode: selectedProvider }),
                  });
                  return res.json();
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Successful Payment
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction(`Simulate Failed Payment (${selectedProvider})`, async () => {
                  const res = await fetch('/api/test-tools/simulate-webhook', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: 'failed', providerCode: selectedProvider }),
                  });
                  return res.json();
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Failed Payment
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction(`Trigger Duplicate Webhook (${selectedProvider})`, async () => {
                  const res = await fetch('/api/test-tools/simulate-webhook', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: 'duplicate', providerCode: selectedProvider }),
                  });
                  return res.json();
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Duplicate Webhook
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() =>
                runAction(`Test Invalid Webhook Signature (${selectedProvider})`, async () => {
                  const res = await fetch('/api/test-tools/simulate-webhook', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mode: 'invalid-signature', providerCode: selectedProvider }),
                  });
                  return res.json();
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Invalid Signature
            </button>
          </div>
        </section>
      </div>

      {/* Operation Result Console */}
      {lastResult && (
        <section className="bg-slate-900 text-slate-100 rounded-2xl p-5 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-indigo-300">
              Result: {lastResult.title}
            </h2>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Clear
            </button>
          </div>
          <pre className="text-xs font-mono overflow-auto max-h-72 bg-slate-950 rounded-xl p-4 border border-slate-800">
            {JSON.stringify(lastResult.payload, null, 2)}
          </pre>
        </section>
      )}

      {/* Provider Quotas + Toggle Active/Inactive */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <h2 className="font-bold text-slate-900 text-base">
          Provider Quotas &amp; Persisted Rotation Pointers
        </h2>
        <div className="flex flex-wrap gap-2 text-xs">
          {(overview?.rules ?? []).map((rule) => (
            <span
              key={rule.serviceCode}
              className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 font-mono text-slate-700"
            >
              {rule.serviceCode}: mandatory=[{rule.mandatoryProviderCodes.join(',')}] pool=[{rule.poolProviderCodes.join(',')}] ptr={rule.rotationPointer}
            </span>
          ))}
        </div>

        <div tabIndex={0} role="region" aria-label="Provider quotas table" className="table-wrapper">
          <table className="responsive-table">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th className="py-2.5 px-3">Code</th>
                <th className="py-2.5 px-3">Name</th>
                <th className="py-2.5 px-3">Services</th>
                <th className="py-2.5 px-3">Used / Quota</th>
                <th className="py-2.5 px-3">Remaining</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(overview?.providers ?? []).map((p) => (
                <tr key={p.code}>
                  <th className="py-2.5 px-3 font-mono font-bold text-slate-900">{p.code}</th>
                  <td data-label="Name" className="py-2.5 px-3">{p.name}</td>
                  <td data-label="Services" className="py-2.5 px-3 text-xs">{p.servicesOffered.join(', ')}</td>
                  <td data-label="Used/Quota" className="py-2.5 px-3 font-mono">{p.leadsReceivedCount} / {p.monthlyQuota}</td>
                  <td data-label="Remaining" className={`py-2.5 px-3 font-bold ${p.remainingQuota === 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {p.remainingQuota}
                  </td>
                  <td data-label="Status" className="py-2.5 px-3">
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${p.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                      {p.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td data-label="Action" className="py-2.5 px-3">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        runAction(`Toggle ${p.code} -> ${p.isActive ? 'Inactive' : 'Active'}`, async () => {
                          const res = await fetch(`/api/test-tools/providers/${p.code}`, {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ isActive: !p.isActive }),
                          });
                          return res.json();
                        })
                      }
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      {p.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending Allocations & Failed Notifications */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900 text-base">
              Pending Lead Allocations ({overview?.pendingLeads.length ?? 0})
            </h2>
            <button
              type="button"
              disabled={busyAction !== null || (overview?.pendingLeads.length ?? 0) === 0}
              onClick={() =>
                runAction('Retry All Pending Allocations', async () => {
                  const res = await fetch('/api/test-tools/retry', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ target: 'pending' }),
                  });
                  return res.json();
                })
              }
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              Retry Pending
            </button>
          </div>
          {(overview?.pendingLeads ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">No leads pending allocation.</p>
          ) : (
            <ul className="space-y-2.5">
              {overview?.pendingLeads.map((l) => (
                <li key={l.id} className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs space-y-1">
                  <div className="font-semibold text-amber-900">
                    {l.customerName} ({l.mobileNumber}) • {l.serviceCode}
                  </div>
                  <div className="text-amber-800">{l.pendingReason}</div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900 text-base">
              Failed Notifications ({overview?.failedNotifications.length ?? 0})
            </h2>
            <button
              type="button"
              disabled={busyAction !== null || (overview?.failedNotifications.length ?? 0) === 0}
              onClick={() =>
                runAction('Retry All Failed Notifications', async () => {
                  const res = await fetch('/api/test-tools/retry', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ target: 'notifications' }),
                  });
                  return res.json();
                })
              }
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
            >
              Retry Notifications
            </button>
          </div>
          {(overview?.failedNotifications ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">No failed notifications waiting for retry.</p>
          ) : (
            <ul className="space-y-2.5">
              {overview?.failedNotifications.map((n) => (
                <li key={n.id} className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs space-y-1">
                  <div className="font-semibold text-rose-900">
                    {n.providerCode} ({n.providerEmail}) • Attempts: {n.attempts}
                  </div>
                  <div className="text-rose-800">{n.lastError}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Payment Event Audit History */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <h2 className="font-bold text-slate-900 text-base">Payment Event Audit History</h2>
        <div tabIndex={0} role="region" aria-label="Payment event history" className="table-wrapper">
          <table className="responsive-table">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <th className="py-2.5 px-3">Event ID</th>
                <th className="py-2.5 px-3">Payment Ref</th>
                <th className="py-2.5 px-3">Provider</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Sig Valid</th>
                <th className="py-2.5 px-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(overview?.recentEvents ?? []).map((evt) => (
                <tr key={evt.eventId}>
                  <th className="py-2.5 px-3 font-mono text-xs">{evt.eventId}</th>
                  <td data-label="Payment Ref" className="py-2.5 px-3 font-mono text-xs">{evt.paymentRef}</td>
                  <td data-label="Provider" className="py-2.5 px-3">{evt.providerCode}</td>
                  <td data-label="Status" className="py-2.5 px-3">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        evt.status === 'PROCESSED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : evt.status === 'INVALID_SIGNATURE'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {evt.status}
                    </span>
                  </td>
                  <td data-label="Sig Valid" className="py-2.5 px-3 text-xs">
                    {evt.signatureValid ? 'Yes' : 'No'}
                  </td>
                  <td data-label="Reason" className="py-2.5 px-3 text-xs text-slate-600">
                    {evt.reason ?? '—'}
                  </td>
                </tr>
              ))}
              {(overview?.recentEvents ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sm text-slate-500">
                    No webhook events recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
