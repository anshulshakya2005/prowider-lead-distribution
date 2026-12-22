'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Clock, Send } from 'lucide-react';

interface SubmitResponse {
  ok: boolean;
  code?: string;
  message: string;
  lead?: {
    id: string;
    customerName: string;
    mobileNumber: string;
    city: string;
    serviceCode: string;
    status: 'ASSIGNED' | 'PENDING_ALLOCATION';
    pendingReason: string | null;
    assignedProviderCodes: string[];
  };
  notificationSummary?: {
    sent: number;
    failed: number;
  };
}

export default function RequestServicePage() {
  const formRef = useRef<HTMLFormElement>(null);
  const announcerRef = useRef<HTMLDivElement>(null);

  const [customerName, setCustomerName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [city, setCity] = useState('');
  const [serviceCode, setServiceCode] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SubmitResponse | null>(null);

  // Modern Web Guidance: Synchronize aria-invalid & aria-describedby with :user-invalid
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    let announceTimer: ReturnType<typeof setTimeout> | undefined;

    const linkError = (el: HTMLElement, shown: boolean) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    };

    const announceError = (el: HTMLElement) => {
      const errorId = el.dataset.error;
      const errNode = errorId ? document.getElementById(errorId) : null;
      if (!errNode || !announcerRef.current) return;
      clearTimeout(announceTimer);
      announcerRef.current.textContent = '';
      announceTimer = setTimeout(() => {
        if (announcerRef.current) {
          announcerRef.current.textContent = errNode.textContent?.trim() || '';
        }
      }, 450);
    };

    const syncAria = (el: EventTarget | null, shouldAnnounce = false) => {
      if (!(el instanceof HTMLElement) || !el.matches('input, select, textarea')) return;
      let isInvalid = false;
      try {
        isInvalid = el.matches(':user-invalid');
      } catch {
        isInvalid = el.classList.contains('user-invalid-fallback');
      }

      if (isInvalid) {
        if (shouldAnnounce && !announced.has(el)) {
          announceError(el);
          announced.add(el);
        }
        el.setAttribute('aria-invalid', 'true');
        linkError(el, true);
        flagged.add(el);
      } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
        el.setAttribute('aria-invalid', 'false');
        linkError(el, false);
        flagged.delete(el);
        announced.delete(el);
      }
    };

    form.querySelectorAll('input, select, textarea').forEach((el) => {
      el.setAttribute('aria-invalid', 'false');
    });

    const onBlur = (e: FocusEvent) => syncAria(e.target, true);
    const onInput = (e: Event) => syncAria(e.target, false);
    const onChange = (e: Event) => syncAria(e.target, true);
    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) announced.add(e.target);
      syncAria(e.target, false);
    };

    form.addEventListener('blur', onBlur, true);
    form.addEventListener('input', onInput);
    form.addEventListener('change', onChange, true);
    form.addEventListener('invalid', onInvalid, true);

    return () => {
      clearTimeout(announceTimer);
      form.removeEventListener('blur', onBlur, true);
      form.removeEventListener('input', onInput);
      form.removeEventListener('change', onChange, true);
      form.removeEventListener('invalid', onInvalid, true);
    };
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setResult(null);

    const form = formRef.current;
    if (form && !form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(':invalid');
      firstInvalid?.focus();
      form.reportValidity();
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          mobileNumber,
          city,
          serviceCode,
          description,
        }),
      });
      const data = (await res.json()) as SubmitResponse;
      setResult(data);

      if (res.ok && data.ok) {
        setCustomerName('');
        setMobileNumber('');
        setCity('');
        setServiceCode('');
        setDescription('');
        form?.reset();
      }
    } catch {
      setResult({
        ok: false,
        code: 'NETWORK_ERROR',
        message: 'Could not reach the server. Please check your connection and try again.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Request a Service
        </h1>
        <p className="text-sm text-slate-600">
          Submit your requirement below. Eligible providers receive your enquiry automatically in
          real time. Each mobile number can submit one enquiry per service type.
        </p>
      </div>

      {/* Single polite live region for deferred form validation announcements */}
      <div ref={announcerRef} aria-live="polite" className="visually-hidden" />

      {result && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl border p-4 text-sm space-y-2 ${
            result.ok && result.lead?.status === 'ASSIGNED'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : result.ok && result.lead?.status === 'PENDING_ALLOCATION'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2.5 font-semibold">
            {result.ok && result.lead?.status === 'ASSIGNED' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : result.ok && result.lead?.status === 'PENDING_ALLOCATION' ? (
              <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{result.message}</span>
          </div>
          {result.lead && (
            <div className="pl-7 text-xs space-y-1 opacity-90">
              <p>
                Lead ID: <code className="font-mono font-semibold">{result.lead.id}</code> • Status:{' '}
                <strong>{result.lead.status}</strong>
              </p>
              {result.lead.assignedProviderCodes.length > 0 && (
                <p>
                  Assigned Providers:{' '}
                  <strong className="font-mono">
                    {result.lead.assignedProviderCodes.join(', ')}
                  </strong>
                </p>
              )}
              {result.notificationSummary && (
                <p>
                  Notifications: {result.notificationSummary.sent} sent,{' '}
                  {result.notificationSummary.failed} failed
                </p>
              )}
              <div className="pt-1">
                <Link href="/dashboard" className="underline font-semibold">
                  View live on Provider Dashboard →
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5"
      >
        <div>
          <label htmlFor="customerName" className="block text-sm font-semibold text-slate-800">
            Customer Name
          </label>
          <span id="customerName-hint" className="block text-xs text-slate-500 mt-0.5 mb-1.5">
            Enter your full name (2–100 characters)
          </span>
          <input
            id="customerName"
            name="customerName"
            type="text"
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            aria-describedby="customerName-hint"
            data-error="customerName-error"
            placeholder="e.g. Aarav Sharma"
            className="mwg-control w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
          <div id="customerName-error" className="field-error-msg">
            <span role="img" aria-label="Error">!</span>
            <span>Please enter your name (at least 2 characters).</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="mobileNumber" className="block text-sm font-semibold text-slate-800">
              Mobile Number
            </label>
            <span id="mobileNumber-hint" className="block text-xs text-slate-500 mt-0.5 mb-1.5">
              10-digit mobile number (e.g. 9999999999)
            </span>
            <input
              id="mobileNumber"
              name="mobileNumber"
              type="tel"
              required
              pattern="[0-9+\-\s]{10,15}"
              autoComplete="tel"
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              aria-describedby="mobileNumber-hint"
              data-error="mobileNumber-error"
              placeholder="9999999999"
              className="mwg-control w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
            <div id="mobileNumber-error" className="field-error-msg">
              <span role="img" aria-label="Error">!</span>
              <span>Enter a valid 10-digit mobile number.</span>
            </div>
          </div>

          <div>
            <label htmlFor="city" className="block text-sm font-semibold text-slate-800">
              City
            </label>
            <span id="city-hint" className="block text-xs text-slate-500 mt-0.5 mb-1.5">
              City where you need the service
            </span>
            <input
              id="city"
              name="city"
              type="text"
              required
              minLength={2}
              maxLength={80}
              autoComplete="address-level2"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              aria-describedby="city-hint"
              data-error="city-error"
              placeholder="e.g. Mumbai"
              className="mwg-control w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
            <div id="city-error" className="field-error-msg">
              <span role="img" aria-label="Error">!</span>
              <span>Please enter a valid city name.</span>
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="serviceCode" className="block text-sm font-semibold text-slate-800">
            Service Type
          </label>
          <span id="serviceCode-hint" className="block text-xs text-slate-500 mt-0.5 mb-1.5">
            Select the service you are enquiring about
          </span>
          <select
            id="serviceCode"
            name="serviceCode"
            required
            value={serviceCode}
            onChange={(e) => setServiceCode(e.target.value)}
            aria-describedby="serviceCode-hint"
            data-error="serviceCode-error"
            className="mwg-control w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          >
            <option value="" disabled>
              Select a service...
            </option>
            <option value="SERVICE_1">Service 1 (P1 mandatory + 2 rotated from P2, P3, P4)</option>
            <option value="SERVICE_2">Service 2 (P5 mandatory + 2 rotated from P6, P7, P8)</option>
            <option value="SERVICE_3">Service 3 (P1 &amp; P4 mandatory + 1 rotated from others)</option>
          </select>
          <div id="serviceCode-error" className="field-error-msg">
            <span role="img" aria-label="Error">!</span>
            <span>Please select a service type.</span>
          </div>
        </div>

        <div>
          <label htmlFor="description" className="block text-sm font-semibold text-slate-800">
            Description of the Requirement
          </label>
          <span id="description-hint" className="block text-xs text-slate-500 mt-0.5 mb-1.5">
            Briefly describe your requirement (5–1000 characters)
          </span>
          <textarea
            id="description"
            name="description"
            required
            rows={4}
            minLength={5}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            aria-describedby="description-hint"
            data-error="description-error"
            placeholder="Describe what you need, timeline, and any specific requirements..."
            className="mwg-control w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
          />
          <div id="description-error" className="field-error-msg">
            <span role="img" aria-label="Error">!</span>
            <span>Please enter at least 5 characters describing your requirement.</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 transition shadow-sm cursor-pointer"
        >
          <Send className="w-4 h-4" />
          {submitting ? 'Submitting & Distributing...' : 'Submit Service Enquiry'}
        </button>
      </form>
    </div>
  );
}
