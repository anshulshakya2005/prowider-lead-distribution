import Link from 'next/link';
import { ArrowRight, CheckCircle2, Database, LayoutDashboard, Send, ShieldCheck, Zap } from 'lucide-react';

export default function HomePage() {
  const rules = [
    {
      service: 'Service 1',
      mandatory: 'Provider 1',
      pool: '2 rotated from Providers 2, 3, 4',
      total: '3 Providers / Lead',
    },
    {
      service: 'Service 2',
      mandatory: 'Provider 5',
      pool: '2 rotated from Providers 6, 7, 8',
      total: '3 Providers / Lead',
    },
    {
      service: 'Service 3',
      mandatory: 'Providers 1 & 4',
      pool: '1 rotated from Providers 2, 3, 5, 6, 7, 8',
      total: '3 Providers / Lead',
    },
  ];

  const patterns = [
    'Strategy',
    'Factory',
    'Decorator',
    'Command',
    'Adapter',
    'Composite',
    'Template Method',
    'Proxy',
    'Chain of Responsibility',
  ];

  return (
    <div className="space-y-10">
      <section className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 shadow-sm">
        <div className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold border border-indigo-200">
            <Zap className="w-3.5 h-3.5" />
            Real-time • MongoDB ACID Transactions • Idempotent Webhooks
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
            Prowider Lead Generation &amp; Automatic Distribution
          </h1>
          <p className="text-base text-slate-600 leading-relaxed">
            Submit customer service enquiries and watch them distribute atomically across eligible
            service providers according to persistent allocation rules, monthly lead quotas, and
            fair round-robin rotation — with zero duplicates and live dashboard updates.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/request-service"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition shadow-sm"
            >
              <Send className="w-4 h-4" />
              Submit Enquiry
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition"
            >
              <LayoutDashboard className="w-4 h-4" />
              Open Provider Dashboard
            </Link>
            <Link
              href="/test-tools"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              Protected Test Tools
            </Link>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {rules.map((r) => (
          <div key={r.service} className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-lg">{r.service}</h2>
              <span className="text-xs font-mono bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-md border border-emerald-200">
                {r.total}
              </span>
            </div>
            <div className="text-sm text-slate-600 space-y-1.5">
              <p>
                <span className="font-semibold text-slate-800">Mandatory:</span> {r.mandatory}
              </p>
              <p>
                <span className="font-semibold text-slate-800">Fair Rotation:</span> {r.pool}
              </p>
            </div>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-slate-900 font-bold text-base">
            <Database className="w-5 h-5 text-indigo-600" />
            Database &amp; Reliability Guarantees
          </div>
          <ul className="space-y-2.5 text-sm text-slate-600">
            {[
              'Unique compound index on (mobileNumber, serviceCode) prevents duplicate enquiries under race conditions.',
              'Unique compound index on (leadId, providerCode) guarantees zero duplicate provider assignments.',
              'Atomic conditional $inc updates enforce monthly quota <= 10 for every provider.',
              'Mandatory provider unavailability marks leads as PENDING_ALLOCATION with recorded reason (never silent fallback).',
              'HMAC-SHA256 webhook verification + unique eventId idempotency prevents duplicate quota resets.',
              'Decoupled notification dispatch with persistent retry log ensures email failures never lose leads.',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
          <h2 className="font-bold text-slate-900 text-base">
            Clean Architecture &amp; Design Patterns Implemented
          </h2>
          <p className="text-sm text-slate-600">
            Built following all five <strong>SOLID</strong> principles (SRP, OCP, LSP, ISP, DIP)
            and the <strong>Principle of Least Knowledge (Law of Demeter)</strong>.
          </p>
          <div className="flex flex-wrap gap-2">
            {patterns.map((pattern) => (
              <span
                key={pattern}
                className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold"
              >
                {pattern}
              </span>
            ))}
          </div>
          <p className="text-xs text-slate-500 pt-1">
            Tip: Open <strong>Provider Dashboard</strong> in one browser tab and{' '}
            <strong>Request Service</strong> in another to watch real-time lead distribution via SSE.
          </p>
        </div>
      </section>
    </div>
  );
}
