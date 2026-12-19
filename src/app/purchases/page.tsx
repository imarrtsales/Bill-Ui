'use client';
import { softTile, TILE_CARD } from '@/lib/uiTone';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CircleDollarSign, ClipboardList, Clock3, Plus, ReceiptIndianRupee, ReceiptText, RotateCcw, ShoppingCart, Wallet, type LucideIcon } from 'lucide-react';
import { ErrorState, LoadingState } from '@/components/ContentState';
import { getAllPages, getApiError } from '@/lib/api';
import { subtractMoney, sumMoney } from '@/lib/billing';
import { formatCurrency, formatDate } from '@/lib/format';
import type { BusinessDocument, ProductionOrder, PurchaseOrder } from '@/types';

const number = (value: unknown) => Number(value) || 0;
const OPEN_PURCHASE_ORDERS = ['DRAFT', 'SENT', 'CONFIRMED', 'PARTIALLY_RECEIVED'];

/*
 * Solid colours only: the app theme turns gradients in the main area white, and keeps text white only on
 * the filled backgrounds it lists (icon tiles carry `text-white` themselves).
 */
type Register = { key: string; href: string; label: string; icon: LucideIcon; tile: string };
const REGISTERS: Register[] = [
  { key: 'bills', href: '/purchases/bills', label: 'Purchase Bills', icon: ReceiptText, tile: 'bg-orange-500' },
  { key: 'payments', href: '/purchases/payment-out', label: 'Payment-Out', icon: CircleDollarSign, tile: 'bg-emerald-600' },
  { key: 'expenses', href: '/purchases/expenses', label: 'Expenses', icon: ReceiptIndianRupee, tile: 'bg-violet-600' },
  { key: 'orders', href: '/purchases/orders', label: 'Purchase Orders', icon: ClipboardList, tile: 'bg-cyan-600' },
  { key: 'returns', href: '/purchases/returns', label: 'Purchase Return / Dr. Note', icon: RotateCcw, tile: 'bg-amber-500' },
];

/** Purchase & expense centre: the key purchase figures, shortcuts to each register, and the latest bills. */
export default function PurchasesPage() {
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [documentResponse, orderResponse, purchaseOrderResponse] = await Promise.all([
        getAllPages<BusinessDocument>('/documents'),
        getAllPages<ProductionOrder>('/production-orders'),
        getAllPages<PurchaseOrder>('/purchase-orders'),
      ]);
      setDocuments(documentResponse.data);
      setOrders(orderResponse.data);
      setPurchaseOrders(purchaseOrderResponse.data);
    } catch (loadError: unknown) { setError(getApiError(loadError, 'Could not load purchase workspace.')); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const view = useMemo(() => {
    const bills = documents.filter(({ type, status }) => type === 'PURCHASE_INVOICE' && status !== 'CANCELLED');
    const issued = bills.filter(({ status }) => status !== 'DRAFT');
    const dueOf = (bill: BusinessDocument) => Math.max(0, subtractMoney(number(bill.grandTotal), number(bill.paidAmount)));
    const costs = orders.flatMap((order) => order.costs);
    const expensesPaid = sumMoney(costs.map((cost) => number(cost.paidAmount)));
    const debitNotes = documents.filter(({ type, status }) => type === 'DEBIT_NOTE' && status !== 'CANCELLED');
    const openOrders = purchaseOrders.filter(({ status }) => OPEN_PURCHASE_ORDERS.includes(status));
    return {
      bills,
      dueOf,
      purchaseValue: sumMoney(bills.map((bill) => number(bill.grandTotal))),
      payable: sumMoney(issued.map(dueOf)),
      unpaidCount: issued.filter((bill) => dueOf(bill) > 0).length,
      expenses: sumMoney(costs.map((cost) => number(cost.amount))),
      paymentsMade: sumMoney([...issued.map((bill) => number(bill.paidAmount)), expensesPaid]),
      debitNotes: debitNotes.length,
      openOrders: openOrders.length,
      recent: [...bills].sort((a, b) => new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime()).slice(0, 8),
    };
  }, [documents, orders, purchaseOrders]);

  const registerCounts: Record<string, string> = {
    bills: `${view.bills.length} bills`,
    payments: formatCurrency(view.paymentsMade),
    expenses: formatCurrency(view.expenses),
    orders: `${view.openOrders} open`,
    returns: `${view.debitNotes} notes`,
  };

  return (
    <>
      {/* Header */}
      <section className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><ShoppingCart size={24} /></span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">Purchase &amp; expense centre</h1>
            <p className="mt-0.5 text-xs">Bills, payments, expenses and orders at a glance.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/purchases/orders" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold transition hover:bg-slate-50">
            <ClipboardList size={16} aria-hidden="true" className="text-cyan-600" /> Purchase order
          </Link>
          <Link href="/purchases/bills/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700">
            <Plus size={16} aria-hidden="true" /> New purchase bill
          </Link>
        </div>
      </section>

      {loading ? (
        <section className="card"><LoadingState label="Preparing purchase workspace..." /></section>
      ) : error ? (
        <section className="card"><ErrorState message={error} onRetry={loadData} /></section>
      ) : (
        <>
          {/* Key figures */}
          <section className="mb-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4" aria-label="Purchase summary">
            <Figure icon={ShoppingCart} label="Purchase value" value={formatCurrency(view.purchaseValue)} detail={`${view.bills.length} bills`} tile="bg-orange-500" />
            <Figure icon={Clock3} label="Payable to suppliers" value={formatCurrency(view.payable)} detail={`${view.unpaidCount} unpaid bills`} tile="bg-red-600" />
            <Figure icon={ReceiptIndianRupee} label="Expenses" value={formatCurrency(view.expenses)} detail="Recorded costs" tile="bg-violet-600" />
            <Figure icon={Wallet} label="Payments made" value={formatCurrency(view.paymentsMade)} detail="Bills and expenses paid" tile="bg-emerald-600" />
          </section>

          {/* Registers */}
          <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-extrabold">Registers</h2>
            <div className="grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-2 lg:grid-cols-5">
              {REGISTERS.map(({ key, href, label, icon: Icon, tile }) => (
                <Link key={key} href={href} className="group flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${softTile(tile)}`} aria-hidden="true"><Icon size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold">{label}</span>
                    <span className="block truncate text-caption">{registerCounts[key]}</span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
                </Link>
              ))}
            </div>
          </section>

          {/* Recent bills */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h2 className="text-sm font-extrabold">Recent purchase bills</h2>
              <Link href="/purchases/bills" className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline">View all <ArrowRight size={13} aria-hidden="true" /></Link>
            </div>
            {view.recent.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm">No purchase bills yet. Use “New purchase bill” to add one.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-left text-micro font-extrabold uppercase tracking-[0.08em]">
                      <th className="px-4 py-2.5">Bill no.</th>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Amount</th>
                      <th className="px-4 py-2.5 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.recent.map((bill) => {
                      const due = view.dueOf(bill);
                      const state = bill.status === 'DRAFT' ? ['Draft', 'bg-slate-100'] : due === 0 ? ['Paid', 'bg-emerald-100'] : number(bill.paidAmount) > 0 ? ['Part paid', 'bg-amber-100'] : ['Unpaid', 'bg-red-100'];
                      return (
                        <tr key={bill.id} className="border-b border-slate-100 transition hover:bg-blue-50/60">
                          <td className="px-4 py-3"><Link href={`/documents/${bill.id}`} className="font-extrabold text-blue-700 hover:underline">{bill.documentNumber}</Link></td>
                          <td className="max-w-[16rem] truncate px-3 py-3 font-semibold">{bill.supplier?.name ?? 'Unknown supplier'}</td>
                          <td className="whitespace-nowrap px-3 py-3">{formatDate(bill.issueDate)}</td>
                          <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-micro font-bold ${state[1]}`}>{state[0]}</span></td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-extrabold">{formatCurrency(bill.grandTotal)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">{bill.status === 'DRAFT' ? '—' : formatCurrency(due)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

function Figure({ icon: Icon, label, value, detail, tile }: { icon: LucideIcon; label: string; value: string; detail: string; tile: string }) {
  return (
    <div className={`flex min-w-0 items-center gap-3 rounded-2xl border p-4 shadow-sm ${TILE_CARD}`}>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${softTile(tile)}`} aria-hidden="true"><Icon size={20} /></span>
      <div className="min-w-0">
        <p className="text-caption font-bold uppercase tracking-wider">{label}</p>
        <p className="mt-0.5 truncate text-xl font-extrabold">{value}</p>
        <p className="truncate text-micro">{detail}</p>
      </div>
    </div>
  );
}
