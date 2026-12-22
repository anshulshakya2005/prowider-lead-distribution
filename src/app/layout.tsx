import type { Metadata } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';

export const metadata: Metadata = {
  title: 'Prowider — Lead Generation & Automatic Distribution System',
  description:
    'Automated, concurrency-safe lead distribution platform with real-time dashboards, webhook idempotency, and SOLID + GoF architecture.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <Navbar />
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {children}
        </main>
        <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500">
          Prowider Lead Distribution System • Next.js + MongoDB • SOLID, Law of Demeter &amp; 9 GoF Patterns
        </footer>
      </body>
    </html>
  );
}
