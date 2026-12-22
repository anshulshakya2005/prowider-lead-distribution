'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Layers, LayoutDashboard, Send, ShieldCheck } from 'lucide-react';

const NAV_ITEMS = [
  { href: '/request-service', label: 'Request Service', icon: Send },
  { href: '/dashboard', label: 'Provider Dashboard', icon: LayoutDashboard },
  { href: '/test-tools', label: 'Test Tools', icon: ShieldCheck },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-2.5 group shrink-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm group-hover:bg-indigo-700 transition">
            <Layers className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <span className="font-bold text-slate-900 text-base tracking-tight block">Prowider</span>
            <span className="text-[11px] text-slate-500 block">Lead Distribution</span>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="flex items-center gap-1 sm:gap-2 overflow-x-auto">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname?.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition ${
                  active
                    ? 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
