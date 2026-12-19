'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleDollarSign, Search, Users, X } from 'lucide-react';
import { ErrorState, LoadingState } from '@/components/ContentState';
import PartyPaymentInForm from './PartyPaymentInForm';
import { getAllPages, getApiError } from '@/lib/api';
import { sumMoney } from '@/lib/billing';
import { formatCurrency } from '@/lib/format';
import { invoiceOutstanding } from '@/lib/outstanding';
import type { Invoice } from '@/types';

type PartyDue = { id: string; name: string; phone?: string; due: number; count: number };

/**
 * Full-page "Record Payment Received": customers with something due on the left, and the chosen
 * customer's unpaid invoices with the payment form on the right.
 */
export default function PaymentInCreatePage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [partyId, setPartyId] = useState('');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await getAllPages<Invoice>('/invoices');
      setInvoices(data.filter((invoice) => !['PAID', 'CANCELLED', 'DRAFT'].includes(invoice.status) && invoiceOutstanding(invoice) > 0));
    } catch (loadError) {
      setError(getApiError(loadError, 'Could not load unpaid invoices.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const parties = useMemo(() => {
    const byParty = new Map<string, PartyDue>();
    for (const invoice of invoices) {
      const entry = byParty.get(invoice.party.id) ?? { id: invoice.party.id, name: invoice.party.name, phone: invoice.party.phone, due: 0, count: 0 };
      entry.due = sumMoney([entry.due, invoiceOutstanding(invoice)]);
      entry.count += 1;
      byParty.set(invoice.party.id, entry);
    }
    return [...byParty.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [invoices]);

  const term = query.trim().toLowerCase();
  const shown = term ? parties.filter((party) => [party.name, party.phone].some((field) => field?.toLowerCase().includes(term))) : parties;
  const party = parties.find(({ id }) => id === partyId);
  const partyInvoices = useMemo(() => invoices.filter((invoice) => invoice.party.id === partyId), [invoices, partyId]);
  const totalDue = sumMoney(parties.map(({ due }) => due));

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3 rounded-2xl bg-emerald-600 px-5 py-4 text-white shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/20" aria-hidden="true">
            <CircleDollarSign size={24} />
          </span>
          <h1 className="truncate text-lg font-extrabold">Record Payment Received</h1>
        </div>
        <Link
          href="/sales/payment-in"
          aria-label="Close"
          aria-disabled={saving}
          onClick={(event) => { if (saving) event.preventDefault(); }}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 transition hover:bg-white/25"
        >
          <X size={18} aria-hidden="true" />
        </Link>
      </header>

      {loading ? (
        <div className="card"><LoadingState label="Loading unpaid invoices..." /></div>
      ) : error ? (
        <div className="card"><ErrorState message={error} onRetry={() => void load()} /></div>
      ) : !parties.length ? (
        <div className="card p-8 text-center text-sm text-slate-600">No customer has an unpaid invoice right now.</div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="card overflow-hidden lg:sticky lg:top-4">
            <div className="border-b border-slate-100 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500"><Users size={14} aria-hidden="true" /> Customers with dues</p>
                <span className="text-xs font-bold text-amber-700">{formatCurrency(totalDue)}</span>
              </div>
              <label className="relative block">
                <span className="sr-only">Search customers</span>
                <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or phone" className="input-field w-full !pl-9" />
              </label>
            </div>
            <div className="max-h-[calc(100vh-16rem)] overflow-y-auto p-1.5" role="listbox" aria-label="Customers">
              {shown.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-slate-500">No matching customer.</p>
              ) : shown.map((entry) => {
                const active = entry.id === partyId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={saving}
                    onClick={() => setPartyId(entry.id)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${active ? 'bg-emerald-600 text-white shadow-sm' : 'hover:bg-slate-50'}`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${active ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'}`} aria-hidden="true">
                      {entry.name.charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{entry.name}</span>
                      <span className={`block text-xs ${active ? 'text-emerald-50' : 'text-slate-500'}`}>{entry.count} unpaid {entry.count === 1 ? 'invoice' : 'invoices'}</span>
                    </span>
                    <span className={`shrink-0 text-sm font-extrabold ${active ? 'text-white' : 'text-amber-700'}`}>{formatCurrency(entry.due)}</span>
                  </button>
                );
              })}
            </div>
          </aside>

          <section className="card p-4 sm:p-5">
            {party ? (
              <>
                <div className="mb-4 flex items-center gap-3 border-b border-slate-100 pb-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-base font-bold text-white" aria-hidden="true">{party.name.charAt(0).toUpperCase()}</span>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-extrabold text-slate-900">{party.name}</h2>
                    {party.phone && <p className="text-xs text-slate-500">{party.phone}</p>}
                  </div>
                </div>
                <PartyPaymentInForm
                  key={party.id}
                  partyName={party.name}
                  invoices={partyInvoices}
                  onSavingChange={setSaving}
                  onSaved={() => router.push('/sales/payment-in')}
                />
              </>
            ) : (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600" aria-hidden="true"><Users size={26} /></span>
                <p className="text-sm font-bold text-slate-800">Select a customer</p>
                <p className="max-w-sm text-xs text-slate-500">Their unpaid invoices will show here, so you can adjust the payment against them.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
