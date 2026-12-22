'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  MailCheck,
  MailWarning,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';

interface ProviderLead {
  id: string;
  customerName: string;
  mobileNumber: string;
  city: string;
  serviceCode: 'SERVICE_1' | 'SERVICE_2' | 'SERVICE_3';
  description: string;
  assignmentType: 'MANDATORY' | 'ROTATED';
  assignedAt: string;
  notificationStatus: string | null;
}

interface ProviderSection {
  code: string;
  name: string;
  email: string;
  servicesOffered: string[];
  monthlyQuota: number;
  leadsReceivedCount: number;
  remainingQuota: number;
  isActive: boolean;
  subscriptionStatus: string;
  leads: ProviderLead[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  };
}

interface DashboardResponse {
  ok: boolean;
  providers: ProviderSection[];
  summary: {
    totalProviders: number;
    activeProviders: number;
    pendingAllocationsCount: number;
    failedNotificationsCount: number;
    totalLeadsAllocated: number;
  };
  generatedAt: string;
}

function formatService(code: string) {
  return code.replace('_', ' ');
}

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('');
  const [page, setPage] = useState(1);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string>('');

  const fetchDashboard = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '5',
      });
      if (search.trim()) qs.set('search', search.trim());
      if (serviceFilter) qs.set('serviceCode', serviceFilter);

      const res = await fetch(`/api/dashboard?${qs.toString()}`, { cache: 'no-store' });
      const json = (await res.json()) as DashboardResponse & { message?: string };
      if (!res.ok || !json.ok) {
        setError(json.message ?? 'Failed to load dashboard.');
        return;
      }
      setError(null);
      setData(json);
      setLastUpdatedLabel(new Date().toLocaleTimeString());
    } catch {
      setError('Unable to fetch dashboard data from server.');
    } finally {
      setLoading(false);
    }
  }, [page, search, serviceFilter]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  // Feature 4: Automatic real-time updates via Server-Sent Events (SSE) + polling fallback
  useEffect(() => {
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/events');
      es.addEventListener('connected', () => setSseConnected(true));
      es.addEventListener('domain', () => {
        fetchDashboard();
      });
      es.onerror = () => {
        setSseConnected(false);
      };
    } catch {
      setSseConnected(false);
    }

    // Fallback poll ensures updates even behind buffering proxies / serverless resets
    const interval = setInterval(() => {
      fetchDashboard();
    }, 5000);

    return () => {
      clearInterval(interval);
      es?.close();
    };
  }, [fetchDashboard]);

  const maxTotalPages = data
    ? Math.max(1, ...data.providers.map((p) => p.pagination.totalPages))
    : 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Provider Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            Live view of all 8 service providers, monthly quotas, and automatically distributed leads.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
              sseConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            {sseConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            {sseConnected ? 'Live SSE Active' : 'Polling Fallback'}
          </span>
          {lastUpdatedLabel && (
            <span className="text-xs text-slate-500">Updated {lastUpdatedLabel}</span>
          )}
          <button
            type="button"
            onClick={() => fetchDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {data && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">Active Providers</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {data.summary.activeProviders} / {data.summary.totalProviders}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">Total Assignments</div>
            <div className="mt-1 text-2xl font-bold text-indigo-600">
              {data.summary.totalLeadsAllocated}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">Pending Allocations</div>
            <div className={`mt-1 text-2xl font-bold ${data.summary.pendingAllocationsCount > 0 ? 'text-amber-600' : 'text-slate-900'}`}>
              {data.summary.pendingAllocationsCount}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">Failed Notifications</div>
            <div className={`mt-1 text-2xl font-bold ${data.summary.failedNotificationsCount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
              {data.summary.failedNotificationsCount}
            </div>
          </div>
        </section>
      )}

      {/* Search, Service Filter, Pagination controls */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search customer, mobile, city, or description..."
              aria-label="Search leads across all providers"
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <select
            value={serviceFilter}
            onChange={(e) => {
              setServiceFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter leads by service type"
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">All Services</option>
            <option value="SERVICE_1">Service 1</option>
            <option value="SERVICE_2">Service 2</option>
            <option value="SERVICE_3">Service 3</option>
          </select>
        </div>

        <div className="flex items-center gap-2 justify-end">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Prev
          </button>
          <span className="text-xs font-medium text-slate-600">
            Page {page} / {maxTotalPages}
          </span>
          <button
            type="button"
            disabled={page >= maxTotalPages}
            onClick={() => setPage((p) => p + 1)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center py-20 text-slate-500 gap-2 text-sm">
          <Activity className="w-4 h-4 animate-pulse" />
          Loading provider dashboards from MongoDB...
        </div>
      ) : (
        <div className="space-y-6">
          {data?.providers.map((provider) => {
            const pct = provider.monthlyQuota > 0
              ? Math.min(100, Math.round((provider.leadsReceivedCount / provider.monthlyQuota) * 100))
              : 100;

            return (
              <section
                key={provider.code}
                className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden"
              >
                <div className="p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono text-xs font-bold bg-slate-900 text-white px-2 py-0.5 rounded-md">
                        {provider.code}
                      </span>
                      <h2 className="text-lg font-bold text-slate-900">{provider.name}</h2>
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                          provider.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {provider.isActive ? 'Active' : 'Inactive'}
                      </span>
                      <span className="text-xs text-slate-500">
                        Subscription: <strong>{provider.subscriptionStatus}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600">
                      <span>Services offered:</span>
                      {provider.servicesOffered.map((svc) => (
                        <span
                          key={svc}
                          className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium"
                        >
                          {formatService(svc)}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-5 sm:gap-7">
                    <div className="text-center">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                        Quota
                      </div>
                      <div className="text-xl font-bold text-slate-900">{provider.monthlyQuota}</div>
                    </div>
                    <div className="text-center">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                        Received
                      </div>
                      <div className="text-xl font-bold text-indigo-600">
                        {provider.leadsReceivedCount}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                        Remaining
                      </div>
                      <div
                        className={`text-xl font-bold ${
                          provider.remainingQuota === 0 ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {provider.remainingQuota}
                      </div>
                    </div>
                    <div className="hidden sm:block w-28">
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            pct >= 100 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-indigo-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-slate-500 text-right mt-1">{pct}% used</div>
                    </div>
                  </div>
                </div>

                {provider.leads.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500 text-center">
                    No matching leads received by {provider.name} yet.
                  </div>
                ) : (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label={`${provider.name} received leads`}
                    className="table-wrapper"
                  >
                    <table className="responsive-table">
                      <thead>
                        <tr className="text-left text-xs uppercase tracking-wider text-slate-500 border-b border-slate-200">
                          <th className="py-3 px-4 font-semibold">Customer</th>
                          <th className="py-3 px-4 font-semibold">Mobile</th>
                          <th className="py-3 px-4 font-semibold">City</th>
                          <th className="py-3 px-4 font-semibold">Service</th>
                          <th className="py-3 px-4 font-semibold">Description</th>
                          <th className="py-3 px-4 font-semibold">Type</th>
                          <th className="py-3 px-4 font-semibold">Email</th>
                          <th className="py-3 px-4 font-semibold">Received</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {provider.leads.map((lead) => (
                          <tr key={`${provider.code}-${lead.id}`} className="hover:bg-slate-50/70">
                            <th className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                              {lead.customerName}
                            </th>
                            <td data-label="Mobile" className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                              {lead.mobileNumber}
                            </td>
                            <td data-label="City" className="py-3 px-4 text-slate-700 whitespace-nowrap">
                              {lead.city}
                            </td>
                            <td data-label="Service" className="py-3 px-4 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-xs font-medium">
                                {formatService(lead.serviceCode)}
                              </span>
                            </td>
                            <td data-label="Description" className="py-3 px-4 text-slate-600 max-w-xs truncate" title={lead.description}>
                              {lead.description}
                            </td>
                            <td data-label="Type" className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                                  lead.assignmentType === 'MANDATORY'
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                    : 'bg-sky-50 text-sky-700 border border-sky-200'
                                }`}
                              >
                                {lead.assignmentType}
                              </span>
                            </td>
                            <td data-label="Email" className="py-3 px-4 whitespace-nowrap">
                              {lead.notificationStatus === 'FAILED' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                                  <MailWarning className="w-3.5 h-3.5" /> Failed
                                </span>
                              ) : lead.notificationStatus === 'SENT' ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                  <MailCheck className="w-3.5 h-3.5" /> Sent
                                </span>
                              ) : (
                                <span className="text-xs text-slate-400">Pending</span>
                              )}
                            </td>
                            <td data-label="Received" className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                              {formatDate(lead.assignedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
