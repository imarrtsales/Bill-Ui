'use client';

import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';

/**
 * Shown when a screen crashes while rendering. The sidebar and top bar stay
 * usable, so the user can retry or move to another screen without reloading.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center px-5">
      <div className="card max-w-md p-6 text-center">
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-600">
          <AlertTriangle aria-hidden="true" size={20} />
        </span>
        <h1 className="text-base font-bold">This screen could not be shown</h1>
        <p className="mt-1 text-sm leading-6 text-slate-600">
          Something went wrong while loading this page. No data was changed. Try again, or go back to the dashboard.
        </p>
        {error.digest && <p className="mt-2 text-xs text-slate-500">Reference: {error.digest}</p>}
        <div className="mt-4 flex justify-center gap-2">
          <button type="button" onClick={reset} className="btn-primary inline-flex items-center gap-2">
            <RefreshCw aria-hidden="true" size={14} /> Try again
          </button>
          <Link href="/dashboard" className="btn-secondary">
            Go to dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
