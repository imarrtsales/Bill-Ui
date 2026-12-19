'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Wand2 } from 'lucide-react';
import AccountSelect from '@/components/accounting/AccountSelect';
import { toast } from '@/components/ToastProvider';
import { api, getApiError } from '@/lib/api';
import { scaled, subtractMoney, sumMoney, unscaled } from '@/lib/billing';
import { formatCurrency, formatDate } from '@/lib/format';
import { invoiceOutstanding } from '@/lib/outstanding';
import { localPaymentDateTime, paymentDateToIso } from '@/lib/payment-date';
import type { Invoice } from '@/types';

const money = (text: string) => {
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;
};
const twoDecimals = (text: string) => !text || /^\d+(\.\d{0,2})?$/.test(text);

/** Spreads `total` over the invoices oldest first: each one is cleared before the next gets anything. */
function allocate(invoices: Invoice[], total: number): Record<string, string> {
  let left = scaled(total);
  const result: Record<string, string> = {};
  for (const invoice of invoices) {
    const due = scaled(invoiceOutstanding(invoice));
    const take = left > due ? due : left;
    result[invoice.id] = take > 0n ? unscaled(take).toFixed(2) : '';
    left -= take;
  }
  return result;
}

/**
 * Payment received from one customer, adjusted against their unpaid invoices. The amount received is
 * spread over the invoices oldest first, and each invoice's share can be changed or ticked on and off.
 * Saving records one payment per invoice (the API keeps payments per invoice), all with the same date,
 * method, reference and account.
 */
export default function PartyPaymentInForm({ partyName, invoices, onSaved, onSavingChange }: {
  partyName: string;
  invoices: Invoice[];
  onSaved: () => void;
  onSavingChange?: (saving: boolean) => void;
}) {
  const ordered = useMemo(
    () => [...invoices].sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.invoiceNumber.localeCompare(b.invoiceNumber, undefined, { numeric: true })),
    [invoices],
  );
  const totalDue = sumMoney(ordered.map(invoiceOutstanding));

  const [amount, setAmount] = useState('');
  const [shares, setShares] = useState<Record<string, string>>({});
  const [method, setMethod] = useState('cash');
  const [accountId, setAccountId] = useState('');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(localPaymentDateTime);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Invoices already saved in this form, so a retry after a failure does not record them twice.
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const requestIds = useRef<Record<string, string>>({});

  const open = ordered.filter(({ id }) => !saved[id]);
  const adjusted = sumMoney(open.map(({ id }) => money(shares[id] ?? '')));
  const received = money(amount);
  const unadjusted = subtractMoney(received, adjusted);
  const adjustedCount = open.filter(({ id }) => money(shares[id] ?? '') > 0).length;

  function changeAmount(text: string) {
    if (!twoDecimals(text)) return;
    setAmount(text);
    setShares(allocate(open, money(text)));
  }

  function changeShare(id: string, text: string) {
    if (!twoDecimals(text)) return;
    const next = { ...shares, [id]: text };
    setShares(next);
    setAmount(sumMoney(open.map((invoice) => money(next[invoice.id] ?? ''))).toFixed(2));
  }

  function toggle(invoice: Invoice, on: boolean) {
    changeShare(invoice.id, on ? invoiceOutstanding(invoice).toFixed(2) : '');
  }

  function payAll() {
    changeAmount(sumMoney(open.map(invoiceOutstanding)).toFixed(2));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const lines = open.map((invoice) => ({ invoice, value: money(shares[invoice.id] ?? '') })).filter(({ value }) => value > 0);
    const over = lines.find(({ invoice, value }) => value > invoiceOutstanding(invoice) + 0.000001);
    let timestamp: string;
    try {
      if (!lines.length) throw new Error('Enter the amount received, or tick the invoices it pays.');
      if (over) throw new Error(`${over.invoice.invoiceNumber} has only ${formatCurrency(invoiceOutstanding(over.invoice))} due.`);
      if (unadjusted > 0) throw new Error(`${formatCurrency(unadjusted)} is not adjusted against any invoice. Lower the amount or adjust it to an invoice.`);
      timestamp = paymentDateToIso(paidAt);
    } catch (validationError) {
      setError((validationError as Error).message);
      return;
    }

    setSaving(true);
    onSavingChange?.(true);
    setError('');
    let done = 0;
    for (const { invoice, value } of lines) {
      requestIds.current[invoice.id] ??= crypto.randomUUID();
      try {
        await api.post(`/invoices/${invoice.id}/payments`, {
          amount: value, method, accountId: accountId || undefined,
          reference: reference.trim() || undefined, paidAt: timestamp, requestId: requestIds.current[invoice.id],
        });
        done += 1;
        setSaved((current) => ({ ...current, [invoice.id]: true }));
      } catch (saveError) {
        const message = getApiError(saveError, 'Could not record payment.');
        setError(`${done ? `${done} of ${lines.length} invoices saved. ` : ''}${invoice.invoiceNumber}: ${message}`);
        toast.error(message);
        setSaving(false);
        onSavingChange?.(false);
        return;
      }
    }
    toast.success('Payment received', {
      description: `${formatCurrency(sumMoney(lines.map(({ value }) => value)))} from ${partyName}, adjusted against ${lines.length} ${lines.length === 1 ? 'invoice' : 'invoices'}.`,
    });
    setSaving(false);
    onSavingChange?.(false);
    onSaved();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-3 gap-2 text-center">
        <Figure label="Total due" value={formatCurrency(totalDue)} tone="text-amber-700" />
        <Figure label="Unpaid invoices" value={String(ordered.length)} tone="text-slate-900" />
        <Figure label="Due after this payment" value={formatCurrency(Math.max(0, subtractMoney(totalDue, adjusted)))} tone="text-slate-900" />
      </div>

      <fieldset disabled={saving} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Amount received *</span>
            <span className="flex gap-2">
              <input aria-label="Amount received" inputMode="decimal" className="input-field" placeholder="0.00" value={amount} onChange={(event) => changeAmount(event.target.value.replace(/[^\d.]/g, ''))} />
              <button type="button" onClick={payAll} className="btn-secondary inline-flex shrink-0 items-center gap-1.5 text-xs" title="Receive the full amount due">
                <Wand2 size={14} aria-hidden="true" /> Full due
              </button>
            </span>
          </label>
          <label className="block">
            <span className="label">Payment date and time *</span>
            <input aria-label="Payment date and time" required type="datetime-local" className="input-field" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} />
          </label>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-xs font-bold text-slate-800">Adjust against {partyName}&apos;s invoices</p>
            <p className="text-caption text-slate-500">Oldest first · edit any amount</p>
          </div>
          <div className="max-h-[55vh] overflow-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="sticky top-0 bg-white text-left text-caption uppercase tracking-wider text-slate-400 shadow-[0_1px_0_#e2e8f0]">
                <tr>
                  <th className="w-8 px-3 py-2"><span className="sr-only">Adjust</span></th>
                  <th className="px-2 py-2">Invoice</th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2 text-right">Bill amount</th>
                  <th className="px-2 py-2 text-right">Due</th>
                  <th className="px-2 py-2 text-right">Adjust now</th>
                  <th className="px-3 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ordered.map((invoice) => {
                  const due = invoiceOutstanding(invoice);
                  const isSaved = Boolean(saved[invoice.id]);
                  const share = money(shares[invoice.id] ?? '');
                  const balance = Math.max(0, subtractMoney(due, isSaved ? due : share));
                  return (
                    <tr key={invoice.id} className={isSaved ? 'bg-emerald-50/60' : share > 0 ? 'bg-blue-50/50' : ''}>
                      <td className="px-3 py-2">
                        {isSaved ? <CheckCircle2 size={16} className="text-emerald-600" aria-label="Saved" /> : (
                          <input type="checkbox" aria-label={`Adjust ${invoice.invoiceNumber}`} checked={share > 0} onChange={(event) => toggle(invoice, event.target.checked)} className="h-4 w-4 accent-blue-600" />
                        )}
                      </td>
                      <td className="px-2 py-2 font-bold text-slate-800">{invoice.invoiceNumber}</td>
                      <td className="px-2 py-2 text-slate-600">{formatDate(invoice.issueDate)}</td>
                      <td className="px-2 py-2 text-right text-slate-600">{formatCurrency(invoice.grandTotal)}</td>
                      <td className="px-2 py-2 text-right font-semibold text-amber-700">{formatCurrency(due)}</td>
                      <td className="px-2 py-1.5 text-right">
                        {isSaved ? <span className="font-bold text-emerald-700">Saved</span> : (
                          <input
                            aria-label={`Amount adjusted to ${invoice.invoiceNumber}`}
                            inputMode="decimal"
                            placeholder="0.00"
                            value={shares[invoice.id] ?? ''}
                            onChange={(event) => changeShare(invoice.id, event.target.value.replace(/[^\d.]/g, ''))}
                            aria-invalid={share > due}
                            className={`h-8 w-28 rounded-md border px-2 text-right font-semibold outline-none focus:border-blue-500 ${share > due ? 'border-red-400 text-red-700' : 'border-slate-200'}`}
                          />
                        )}
                      </td>
                      <td className={`px-3 py-2 text-right font-semibold ${balance === 0 ? 'text-emerald-700' : 'text-slate-700'}`}>{balance === 0 ? 'Paid' : formatCurrency(balance)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span>Received <strong className="text-slate-900">{formatCurrency(received)}</strong></span>
            <span>Adjusted <strong className="text-blue-700">{formatCurrency(adjusted)}</strong> in {adjustedCount} {adjustedCount === 1 ? 'invoice' : 'invoices'}</span>
            <span className={unadjusted > 0 ? 'font-bold text-red-600' : 'text-slate-500'}>Unadjusted {formatCurrency(Math.max(0, unadjusted))}</span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Payment method *</span>
            <select aria-label="Payment method" className="input-field" value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="other">Other</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Reference / transaction ID</span>
            <input className="input-field" maxLength={191} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="UTR or cheque number" />
          </label>
        </div>
        <AccountSelect value={accountId} onChange={setAccountId} />
        <button type="submit" disabled={saving || adjusted <= 0} className="btn-primary inline-flex items-center gap-2">
          {saving && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
          {saving ? 'Saving...' : `Save payment${adjusted > 0 ? ` · ${formatCurrency(adjusted)}` : ''}`}
        </button>
      </fieldset>
    </form>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-2 py-2.5">
      <p className="text-caption font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`mt-0.5 text-sm font-extrabold ${tone}`}>{value}</p>
    </div>
  );
}
