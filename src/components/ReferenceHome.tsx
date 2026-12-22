'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, BadgeIndianRupee, BookOpenText, Boxes, CalendarDays, ChartNoAxesCombined,
  CircleDollarSign, FileBarChart, FileText, Home, Package, PackagePlus, Plus, ReceiptText, RefreshCw, ShoppingCart, TrendingDown,
  TrendingUp, TriangleAlert, UserPlus, UsersRound, Wallet, type LucideIcon,
} from 'lucide-react';
import CounterpartyOverview from './CounterpartyOverview';
import DashboardTrend from './DashboardTrend';
import StatusBadge from './StatusBadge';
import { formatCurrency, formatDate, formatQuantity } from '@/lib/format';
import { multiplyMoney, sumMoney } from '@/lib/billing';
import { buildDashboardSeries, invoiceBalance } from '@/lib/dashboard';
import { buildCustomerSummary, buildSupplierSummary } from '@/lib/counterparty-dashboard';
import { inDateRange, localDate, type buildBusinessReport, type ReportDates } from '@/lib/business-report';
import { clearApiCache, getActiveBusinessId, getAllPages, getCurrentUser } from '@/lib/api';
import type { Business, BusinessDocument, Expense, Invoice, Item, Party, Supplier } from '@/types';

type Props = {
  invoices: Invoice[]; documents: BusinessDocument[]; expenses: Expense[]; items: Item[]; parties: Party[]; suppliers: Supplier[];
  report: ReturnType<typeof buildBusinessReport>; dates: ReportDates; range: string; from: string; to: string;
  onRange: (value: string) => void; onFrom: (value: string) => void; onTo: (value: string) => void;
  onRefresh: () => void; lowStockThreshold: number;
};

const expenseColors = ['#2348c8', '#f5b700', '#7c9cf0', '#0f1a3a'];

const PERIODS = [
  ['TODAY', 'Today'], ['WEEK', 'This week'], ['MONTH', 'This month'], ['YEAR', 'This year'], ['ALL', 'All time'], ['CUSTOM', 'Custom'],
] as const;

const QUICK_ACTIONS: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: '/invoices/new', label: 'New invoice', icon: ReceiptText },
  { href: '/sales/payment-in/new', label: 'Payment in', icon: BadgeIndianRupee },
  { href: '/purchases/bills/new', label: 'Purchase bill', icon: ShoppingCart },
  { href: '/purchases/expenses', label: 'Add expense', icon: Wallet },
  { href: '/parties/details?create=1', label: 'Add party', icon: UserPlus },
  { href: '/items?create=1', label: 'Add item', icon: PackagePlus },
];

/* Report card colours. Full class names, so Tailwind keeps them; the icon tile fills with the colour on hover. */
const TONES = {
  royal: { tile: 'bg-[#eef3ff] group-hover:bg-[#2348c8]', icon: 'text-[#2348c8] group-hover:text-white', solid: 'bg-[#2348c8]', border: 'hover:border-[#9fb0ee]' },
  violet: { tile: 'bg-[#efeafd] group-hover:bg-[#6d4fd1]', icon: 'text-[#6d4fd1] group-hover:text-white', solid: 'bg-[#6d4fd1]', border: 'hover:border-[#c7b9f3]' },
  gold: { tile: 'bg-[#fff4cc] group-hover:bg-[#f5b700]', icon: 'text-[#b78400] group-hover:text-[#0f1a3a]', solid: 'bg-[#f5b700]', border: 'hover:border-[#f1d27a]' },
  sky: { tile: 'bg-[#e3f2fb] group-hover:bg-[#0b7fc0]', icon: 'text-[#0b7fc0] group-hover:text-white', solid: 'bg-[#0b7fc0]', border: 'hover:border-[#9fd0ec]' },
  teal: { tile: 'bg-[#dff4f1] group-hover:bg-[#0f8f7e]', icon: 'text-[#0f8f7e] group-hover:text-white', solid: 'bg-[#0f8f7e]', border: 'hover:border-[#93d6cc]' },
  green: { tile: 'bg-[#e4f4ec] group-hover:bg-[#1d9a5f]', icon: 'text-[#1d9a5f] group-hover:text-white', solid: 'bg-[#1d9a5f]', border: 'hover:border-[#9fd8bb]' },
  red: { tile: 'bg-[#fdecec] group-hover:bg-[#d4373f]', icon: 'text-[#d4373f] group-hover:text-white', solid: 'bg-[#d4373f]', border: 'hover:border-[#f2a9ac]' },
} as const;

type ReportCard = {
  label: string; href: string; icon: LucideIcon; tone: keyof typeof TONES; description: string;
  value: string; caption: string; tag?: string; tagClass?: string; meter?: number;
};

/** Greeting, user's first name and the company the app is working in, for the page header. */
function useWelcome() {
  const [firstName, setFirstName] = useState('');
  const [company, setCompany] = useState<Business | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let active = true;
    setNow(new Date());
    void getCurrentUser().then((user) => { if (active) setFirstName(user?.name?.trim().split(/\s+/)[0] ?? ''); }).catch(() => undefined);
    void getAllPages<Business>('/businesses')
      .then(({ data }) => { if (active) setCompany(data.find(({ id }) => id === getActiveBusinessId()) ?? data[0] ?? null); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const hour = now?.getHours() ?? 12;
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const today = now ? new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(now) : '';
  return { greeting, firstName, company, today };
}

export default function ReferenceHome({ invoices, documents, expenses, items, parties, suppliers, report, dates, range, from, to, onRange, onFrom, onTo, onRefresh, lowStockThreshold }: Props) {
  const { greeting, firstName, company, today } = useWelcome();
  const points = useMemo(() => buildDashboardSeries(invoices, documents, dates), [invoices, documents, dates]);
  const customerSummary = useMemo(() => buildCustomerSummary(parties, invoices, dates), [parties, invoices, dates]);
  const supplierSummary = useMemo(() => buildSupplierSummary(suppliers, documents, dates), [suppliers, documents, dates]);
  const active = invoices.filter(invoice => !['DRAFT', 'CANCELLED'].includes(invoice.status));
  const periodInvoices = active.filter(invoice => inDateRange(invoice.issueDate, dates));
  const recent = [...periodInvoices].sort((a, b) => b.issueDate.localeCompare(a.issueDate) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, 6);
  const receivable = sumMoney(parties.map(party => Math.max(0, Number(party.balanceDue ?? 0))));
  const customersWithDues = parties.filter(party => Number(party.balanceDue) > 0).length;
  const low = items.filter(item => Number(item.stockQty) <= Number(item.lowStockThreshold ?? lowStockThreshold));
  const stockValue = sumMoney(items.map(item => multiplyMoney(item.stockQty, item.purchasePrice ?? 0)));
  const overdue = active.filter(invoice => invoice.dueDate && invoice.dueDate.slice(0, 10) < localDate() && invoiceBalance(invoice) > 0);
  const overdueAmount = sumMoney(overdue.map(invoiceBalance));
  const collectedRate = report.grossSales > 0 ? Math.max(0, Math.min(100, Math.round(report.collected / report.grossSales * 100))) : 0;
  const operating = sumMoney([report.expenses, report.productionCost]);

  const costs = new Map<string, number>();
  for (const expense of expenses.filter(expense => expense.status === 'ISSUED' && inDateRange(expense.expenseDate, dates))) {
    costs.set(expense.category || 'General', sumMoney([costs.get(expense.category || 'General') ?? 0, expense.total]));
  }
  if (report.productionCost > 0) costs.set('Production costs', sumMoney([costs.get('Production costs') ?? 0, report.productionCost]));
  const sorted = [...costs].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const expenseMix = sorted.length > 4 ? [...sorted.slice(0, 3), ['Other expenses', sumMoney(sorted.slice(3).map(([, value]) => value))] as [string, number]] : sorted;
  const totalCosts = sumMoney(expenseMix.map(([, value]) => value));
  const slices = expenseMix.reduce<Array<{ label: string; value: number; share: number; offset: number }>>((list, [label, value]) => {
    const previous = list[list.length - 1];
    const offset = previous ? previous.offset + previous.share : 0;
    return [...list, { label, value, share: totalCosts ? value / totalCosts * 100 : 0, offset }];
  }, []);

  // Live figures for the report cards: the same period as the rest of Home (the day book always shows today).
  const todayDates = { from: localDate(), to: localDate() };
  const liveDocuments = documents.filter(document => !['DRAFT', 'CANCELLED'].includes(document.status));
  const issuedExpenses = expenses.filter(expense => expense.status === 'ISSUED');
  const entriesIn = (period: ReportDates) => active.filter(invoice => inDateRange(invoice.issueDate, period)).length
    + liveDocuments.filter(document => inDateRange(document.issueDate, period)).length
    + issuedExpenses.filter(expense => inDateRange(expense.expenseDate, period)).length;
  const periodEntries = entriesIn(dates);
  const todayEntries = entriesIn(todayDates);
  const entries = (count: number) => `entr${count === 1 ? 'y' : 'ies'}`;
  const periodName = range === 'CUSTOM' ? 'Custom dates' : PERIODS.find(([value]) => value === range)?.[1] ?? 'This period';
  const reportCards: ReportCard[] = [
    { label: 'Sales report', href: '/reports?report=sale', icon: ChartNoAxesCombined, tone: 'royal', description: 'Invoices, returns and collections', value: formatCurrency(report.sales), caption: 'Net sales', tag: `${collectedRate}% collected`, tagClass: 'bg-[#eef3ff]', meter: collectedRate },
    { label: 'All transactions', href: '/reports?report=all', icon: ArrowLeftRight, tone: 'violet', description: 'Every sale, purchase and expense', value: periodEntries.toLocaleString('en-IN'), caption: `${entries(periodEntries)} in this period` },
    { label: 'Day book', href: '/reports?report=daybook', icon: BookOpenText, tone: 'gold', description: 'One day’s entries, in order', value: todayEntries.toLocaleString('en-IN'), caption: `${entries(todayEntries)} today` },
    { label: 'Party statement', href: '/reports?report=party', icon: UsersRound, tone: 'sky', description: 'Ledger and balance for one party', value: formatCurrency(receivable), caption: `To collect · ${customersWithDues} customer${customersWithDues === 1 ? '' : 's'}` },
    { label: 'Stock summary', href: '/reports?report=stock', icon: Boxes, tone: 'teal', description: 'Quantity and value of every item', value: formatCurrency(stockValue), caption: `${items.length.toLocaleString('en-IN')} item${items.length === 1 ? '' : 's'} · at purchase price`, tag: low.length ? `${low.length} low` : undefined, tagClass: 'bg-amber-50' },
    { label: 'Profit & loss', href: '/reports?report=profit', icon: report.profit < 0 ? TrendingDown : TrendingUp, tone: report.profit < 0 ? 'red' : 'green', description: 'Sales less purchases and costs', value: formatCurrency(report.profit), caption: report.profit < 0 ? 'Loss in this period' : 'Profit in this period', tag: report.profit < 0 ? 'Loss' : undefined, tagClass: 'bg-[#fdecec]' },
  ];

  const periodCaption = range === 'CUSTOM' ? '' : `${dates.from ? formatDate(dates.from + 'T12:00:00') : 'First recorded activity'} → ${formatDate((dates.to ?? localDate()) + 'T12:00:00')}`;

  return (
    <div className="mx-auto min-w-0 max-w-[1800px] space-y-5 p-4 sm:p-6 lg:p-7">
      {/* Welcome header with the period picker */}
      <header className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-5">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]"><Home aria-hidden="true" size={22} /></span>
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                {company && <span className="truncate font-semibold">{company.name}</span>}
                {company && <span className={`rounded-full px-2 py-0.5 text-caption font-bold uppercase ${company.gstRegistered ? 'bg-emerald-50' : 'bg-slate-100'}`}>{company.gstRegistered ? 'GST' : 'Non-GST'}</span>}
                {today && <span className="inline-flex items-center gap-1 text-xs"><CalendarDays aria-hidden="true" size={13} className="text-[#2348c8]" />{today}</span>}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => { clearApiCache(); onRefresh(); }} aria-label="Refresh home" className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white transition hover:border-[#2348c8] hover:bg-[#eef2ff]"><RefreshCw aria-hidden="true" size={16} className="text-[#2348c8]" /></button>
            <Link href="/invoices/new" className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"><Plus aria-hidden="true" size={16} /> Create invoice</Link>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-5" role="group" aria-label="Home period">
          {PERIODS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => onRange(value)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${range === value ? 'border-[#2348c8] bg-[#2348c8] text-white' : 'border-slate-200 bg-white hover:border-[#9fb0ee]'}`}>{label}</button>
          ))}
          {range === 'CUSTOM' ? (
            <span className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <label className="flex items-center gap-1.5">From<input aria-label="Home from date" type="date" className="input-field h-8 w-auto py-1" value={from} max={to} onChange={event => onFrom(event.target.value)} /></label>
              <label className="flex items-center gap-1.5">To<input aria-label="Home to date" type="date" className="input-field h-8 w-auto py-1" value={to} min={from} onChange={event => onTo(event.target.value)} /></label>
            </span>
          ) : <span className="ml-auto text-xs">{periodCaption}</span>}
        </div>
      </header>

      {/* Key figures */}
      <section aria-label="Business summary" className="grid grid-cols-1 gap-3 min-[520px]:grid-cols-2 xl:grid-cols-4">
        <Figure featured icon={ChartNoAxesCombined} label="Net sales" value={formatCurrency(report.sales)} note={`${periodInvoices.length} issued invoice${periodInvoices.length === 1 ? '' : 's'} in this period`} href="/invoices" />
        <Figure icon={ArrowDownLeft} tile="bg-emerald-50" iconClass="text-emerald-600" label="Receivables" value={formatCurrency(receivable)} note={`Current balance · ${customersWithDues} customer${customersWithDues === 1 ? '' : 's'}`} href="/parties/details" />
        <Figure icon={Wallet} tile="bg-amber-50" iconClass="text-amber-600" label="Supplier payables" value={formatCurrency(report.payable)} note="Outstanding bills in this period" href="/purchases/bills" />
        <Figure icon={CircleDollarSign} tile="bg-rose-50" iconClass="text-rose-600" label="Operating expenses" value={formatCurrency(operating)} note="General expenses + production costs" href="/purchases/expenses" />
      </section>

      {/* Trend and expense mix */}
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)]">
        <DashboardTrend points={points} />
        <Panel title="Expense breakdown" eyebrow="Where it goes" icon={CircleDollarSign} href="/purchases/expenses" linkLabel="All expenses">
          <div className="flex flex-col items-center gap-5 sm:flex-row xl:flex-col 2xl:flex-row">
            <div className="relative h-44 w-44 shrink-0">
              <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label={`Operating expenses ${formatCurrency(totalCosts)}; ${slices.map(({ label, value }) => `${label} ${formatCurrency(value)}`).join(', ') || 'no expenses in this period'}`}>
                <circle cx="100" cy="100" r="75" fill="none" stroke="#ebedf2" strokeWidth="22" />
                {slices.map(({ label, share, offset }, index) => {
                  const length = Math.max(0, share - (share === 100 ? 0 : 1.4));
                  return <circle key={label} cx="100" cy="100" r="75" fill="none" stroke={expenseColors[index]} strokeWidth="22" pathLength="100" strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={-offset} transform="rotate(-90 100 100)" />;
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-caption font-semibold uppercase tracking-wide">Total</span>
                <strong className="mt-0.5 max-w-[7.5rem] truncate text-base font-bold tabular-nums">{formatCurrency(totalCosts)}</strong>
              </div>
            </div>
            <ul className="w-full min-w-0 space-y-2">
              {slices.map(({ label, value, share }, index) => (
                <li key={label} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: expenseColors[index] }} /><span className="truncate font-semibold">{label}</span></span>
                  <span className="shrink-0 tabular-nums"><strong>{formatCurrency(value)}</strong> · {Math.round(share)}%</span>
                </li>
              ))}
              {!slices.length && <li className="rounded-xl border border-dashed border-slate-200 px-3 py-5 text-center text-xs">No recorded expenses for this period.</li>}
            </ul>
          </div>
          <div className="mt-5 rounded-xl border border-slate-200 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold"><span>Invoice collection</span><strong className="text-sm">{collectedRate}%</strong></div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#e6eaf7]" role="progressbar" aria-label="Invoice collection rate" aria-valuenow={collectedRate} aria-valuemin={0} aria-valuemax={100}><span className="block h-full rounded-full bg-[#2348c8]" style={{ width: `${collectedRate}%` }} /></div>
            <p className="mt-2 text-xs">{formatCurrency(report.collected)} collected against {formatCurrency(report.grossSales)} invoiced</p>
          </div>
        </Panel>
      </div>

      {/* Recent invoices and alerts */}
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.75fr)_minmax(320px,1fr)]">
        <Panel title="Recent invoices" eyebrow="Latest activity" icon={FileText} href="/invoices" linkLabel="View all" flush>
          {recent.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <caption className="sr-only">Recent issued invoices in the selected period</caption>
                <thead><tr className="bg-slate-50 text-left text-caption font-bold uppercase tracking-wide"><th className="px-5 py-2.5">Customer / Invoice</th><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5 text-right">Balance</th><th className="px-5 py-2.5">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {recent.map(invoice => (
                    <tr key={invoice.id} className="transition hover:bg-[#f6f8ff]">
                      <td className="px-5 py-3"><Link href={'/invoices/' + invoice.id} className="flex min-w-0 flex-col"><strong className="truncate font-semibold">{invoice.party.name}</strong><span className="text-xs">{invoice.invoiceNumber}</span></Link></td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs">{formatDate(invoice.issueDate)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{formatCurrency(invoice.grandTotal)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatCurrency(invoiceBalance(invoice))}</td>
                      <td className="px-5 py-3"><StatusBadge status={invoice.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef2ff]"><FileText aria-hidden="true" size={22} className="text-[#2348c8]" /></span>
              <strong className="text-sm">No invoices in this period</strong>
              <span className="text-xs">Create an invoice or choose a different period.</span>
              <Link href="/invoices/new" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline">Create an invoice <ArrowRight aria-hidden="true" size={13} /></Link>
            </div>
          )}
        </Panel>

        <Panel title="Needs your attention" eyebrow="Alerts" icon={TriangleAlert}>
          <div className="space-y-2.5">
            <AlertRow href="/invoices?status=overdue" icon={FileText} tile={overdue.length ? 'bg-rose-50' : 'bg-slate-50'} iconClass={overdue.length ? 'text-rose-600' : 'text-slate-500'} title={`${overdue.length} overdue invoice${overdue.length === 1 ? '' : 's'}`} detail={overdue.length ? `${formatCurrency(overdueAmount)} awaiting payment` : 'Every invoice is within its due date'} />
            <AlertRow href="/reports?report=low-stock" icon={Package} tile={low.length ? 'bg-amber-50' : 'bg-slate-50'} iconClass={low.length ? 'text-amber-600' : 'text-slate-500'} title={`${low.length} low-stock item${low.length === 1 ? '' : 's'}`} detail={low.length ? low.slice(0, 2).map(item => `${item.name} (${formatQuantity(item.stockQty)})`).join(', ') : 'Stock levels are above your thresholds'} />
            <AlertRow href="/parties/details" icon={ArrowDownLeft} tile={customersWithDues ? 'bg-emerald-50' : 'bg-slate-50'} iconClass={customersWithDues ? 'text-emerald-600' : 'text-slate-500'} title={`${customersWithDues} customer${customersWithDues === 1 ? '' : 's'} with dues`} detail={`${formatCurrency(receivable)} to collect`} />
          </div>
          <div className="mt-4 rounded-xl bg-slate-50 p-3.5">
            <p className="text-caption font-bold uppercase tracking-wide">Current inventory value</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{formatCurrency(stockValue)}</p>
            <p className="text-xs">{items.length.toLocaleString('en-IN')} items · at recorded purchase prices</p>
          </div>
        </Panel>
      </div>

      <CounterpartyOverview customers={customerSummary} suppliers={supplierSummary} />

      <ReportShortcuts cards={reportCards} periodName={periodName} />

      {/* Quick actions: last on the page */}
      <nav aria-label="Quick actions" className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 xl:grid-cols-6">
        {QUICK_ACTIONS.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-[#9fb0ee] hover:shadow-md">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] transition group-hover:bg-[#2348c8]"><Icon aria-hidden="true" size={18} className="text-[#2348c8] group-hover:text-white" /></span>
            <span className="min-w-0 truncate text-sm font-semibold">{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** "Go a little deeper": one card per report, each with its own colour, what it covers and a live figure. */
function ReportShortcuts({ cards, periodName }: { cards: ReportCard[]; periodName: string }) {
  return (
    <section aria-labelledby="home-reports-heading" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2348c8] text-white"><FileBarChart aria-hidden="true" size={17} /></span>
        <div className="min-w-0"><p className="text-caption font-bold uppercase tracking-[0.14em]">Go a little deeper</p><h2 id="home-reports-heading" className="truncate text-base font-bold">Your business reports</h2></div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-slate-100 px-3 text-xs font-semibold"><CalendarDays aria-hidden="true" size={13} className="text-[#2348c8]" />{periodName}</span>
          <Link href="/reports" className="group inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-xs font-semibold transition hover:border-[#2348c8] hover:bg-[#eef3ff]">All reports<ArrowRight aria-hidden="true" size={14} className="text-[#2348c8] transition-transform group-hover:translate-x-0.5" /></Link>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 p-4 min-[560px]:grid-cols-2 sm:p-5 xl:grid-cols-3">
        {cards.map(({ label, href, icon: Icon, tone, description, value, caption, tag, tagClass, meter }) => {
          const colours = TONES[tone];
          return (
            <Link key={href} href={href} className={`group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(15,26,58,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2348c8] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${colours.border}`}>
              <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100 motion-reduce:transition-none ${colours.solid}`} />
              <span className="flex items-start gap-3">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${colours.tile}`}><Icon aria-hidden="true" size={20} className={`transition-colors ${colours.icon}`} /></span>
                <span className="min-w-0 flex-1 pt-0.5"><strong className="block truncate text-sm font-bold">{label}</strong><small className="mt-0.5 line-clamp-2 text-xs">{description}</small></span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 transition group-hover:border-transparent group-hover:bg-[#eef3ff]"><ArrowUpRight aria-hidden="true" size={15} className="text-[#2348c8] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span>
              </span>
              <span className="mt-4 flex items-end justify-between gap-3 border-t border-dashed border-slate-200 pt-3">
                <span className="min-w-0"><strong className="block truncate text-lg font-bold tabular-nums">{value}</strong><small className="block truncate text-xs">{caption}</small></span>
                {tag && <span className={`shrink-0 rounded-full px-2 py-0.5 text-caption font-bold ${tagClass ?? 'bg-slate-100'}`}>{tag}</span>}
              </span>
              {meter !== undefined && <span aria-hidden="true" className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-[#e6eaf7]"><span className={`block h-full rounded-full ${colours.solid}`} style={{ width: `${meter}%` }} /></span>}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Figure({ icon: Icon, label, value, note, href, featured, tile = 'bg-[#eef2ff]', iconClass = 'text-[#2348c8]' }: { icon: LucideIcon; label: string; value: string; note: string; href: string; featured?: boolean; tile?: string; iconClass?: string }) {
  return (
    <Link href={href} className={`group relative flex min-w-0 flex-col rounded-2xl border p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:p-5 ${featured ? 'border-[#2348c8] bg-[#2348c8] text-white' : 'border-slate-200 bg-white hover:border-[#9fb0ee]'}`}>
      <span className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wide">{label}</span>
        <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${featured ? 'bg-white/15' : tile}`}><Icon aria-hidden="true" size={19} className={featured ? 'text-white' : iconClass} /></span>
      </span>
      <strong className="mt-3 truncate text-2xl font-bold tracking-tight tabular-nums">{value}</strong>
      <span className="mt-1 flex items-center justify-between gap-2 text-xs"><span className="truncate">{note}</span><ArrowUpRight aria-hidden="true" size={16} className={`shrink-0 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${featured ? 'text-white' : 'text-[#2348c8]'}`} /></span>
    </Link>
  );
}

function Panel({ title, eyebrow, icon: Icon, href, linkLabel, flush, children }: { title: string; eyebrow: string; icon: LucideIcon; href?: string; linkLabel?: string; flush?: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2348c8] text-white"><Icon aria-hidden="true" size={17} /></span>
        <div className="min-w-0"><p className="text-caption font-bold uppercase tracking-[0.14em]">{eyebrow}</p><h2 className="truncate text-base font-bold">{title}</h2></div>
        {href && <Link href={href} className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-semibold hover:underline">{linkLabel}<ArrowRight aria-hidden="true" size={14} /></Link>}
      </div>
      <div className={flush ? '' : 'p-5'}>{children}</div>
    </section>
  );
}

function AlertRow({ href, icon: Icon, tile, iconClass, title, detail }: { href: string; icon: LucideIcon; tile: string; iconClass: string; title: string; detail: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-xl border border-slate-200 p-3 transition hover:border-[#9fb0ee] hover:bg-[#f6f8ff]">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tile}`}><Icon aria-hidden="true" size={18} className={iconClass} /></span>
      <span className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold">{title}</strong><small className="block truncate text-xs">{detail}</small></span>
      <ArrowUpRight aria-hidden="true" size={16} className="shrink-0 text-[#2348c8]" />
    </Link>
  );
}
