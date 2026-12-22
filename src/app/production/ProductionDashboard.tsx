'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Boxes,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Clock,
  Columns3,
  Factory,
  FileText,
  IndianRupee,
  KanbanSquare,
  LayoutDashboard,
  List,
  PackageCheck,
  PieChart,
  Search,
  TrendingUp,
  Truck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import StatusBadge from '@/components/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/format';
import { buildProductionInsights, currentProcess, daysUntilDue, PROCESS_COLUMNS, type ProcessColumn, type ProductionInsights } from '@/lib/production-dashboard';
import { usePageState } from '@/lib/navigation';
import type { ProductionOrder } from '@/types';
import { processLabel, processShortLabel, STAGE_META } from './productionMeta';
import theme from './ProductionTheme.module.css';

export type ProductionView = 'dashboard' | 'board' | 'list';

const VIEWS: Array<{ id: ProductionView; label: string; icon: LucideIcon }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'board', label: 'Board', icon: KanbanSquare },
  { id: 'list', label: 'Orders', icon: List },
];

const pcs = (value: number) => `${value.toLocaleString('en-IN')} pcs`;

function processIcon(process: ProcessColumn | 'CANCELLED'): LucideIcon {
  if (process === 'DRAFT') return FileText;
  if (process === 'CANCELLED') return Ban;
  if (process === 'DELIVERED') return Truck;
  return STAGE_META[process].icon;
}

/* -------------------------------------------------------------------------- */
/* View switcher                                                              */
/* -------------------------------------------------------------------------- */

export function ProductionViewTabs({ view, onChange }: { view: ProductionView; onChange: (view: ProductionView) => void }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div role="tablist" aria-label="Production views" className="inline-flex w-full rounded-xl border border-slate-200 bg-white p-1 shadow-sm sm:w-auto">
        {VIEWS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => onChange(id)}
            className={clsx(
              theme.tab,
              'inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition sm:flex-none',
              view === id && 'bg-[#2348c8] text-white shadow-sm',
            )}
          >
            <Icon aria-hidden="true" size={14} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                  */
/* -------------------------------------------------------------------------- */

export function ProductionDashboard({ orders, onOpenOrder, onShowProcess, onShowAll }: { orders: ProductionOrder[]; onOpenOrder: (id: string) => void; onShowProcess: (process: ProcessColumn) => void; onShowAll: () => void }) {
  const insights = useMemo(() => buildProductionInsights(orders), [orders]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiTile index={0} icon={TrendingUp} tone="blue" label="Active orders" value={String(insights.activeOrders)} hint={`${insights.draftOrders} drafts · ${insights.deliveredOrders} delivered`} />
        <KpiTile index={1} icon={Boxes} tone="violet" label="Pieces in production" value={insights.activePieces.toLocaleString('en-IN')} hint="Across active orders" />
        <KpiTile index={2} icon={ClipboardList} tone="slate" label="Order value" value={formatCurrency(insights.revenue)} hint="Confirmed orders" />
        <KpiTile index={3} icon={IndianRupee} tone="amber" label="Making cost" value={formatCurrency(insights.makingCost)} hint="Process + material" />
        <KpiTile index={4} icon={CircleDollarSign} tone={insights.profit < 0 ? 'red' : 'emerald'} label="Projected profit" value={formatCurrency(insights.profit)} hint={`${insights.marginPercent}% margin`} />
        <KpiTile index={5} icon={AlertTriangle} tone={insights.overdue.length ? 'red' : 'slate'} label="Overdue" value={String(insights.overdue.length)} hint={`${insights.dueSoon.length} due in 7 days`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel index={6} className="lg:col-span-2" icon={Factory} title="Production pipeline" subtitle="Where every order is right now. Select a stage to see its orders.">
          <PipelineChart insights={insights} onShowProcess={onShowProcess} />
        </Panel>
        <Panel index={7} icon={CalendarClock} title="Needs attention" subtitle="Overdue and due within 7 days">
          <AttentionList insights={insights} onOpenOrder={onOpenOrder} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel index={8} icon={PieChart} title="Profit and cost">
          <CostSplit insights={insights} />
        </Panel>
        <Panel index={9} icon={PackageCheck} title="Stage yield" subtitle="Completed vs planned pieces">
          <StageYield insights={insights} />
        </Panel>
        <Panel index={10} icon={Users} title="Top customers" subtitle="By pieces ordered">
          <TopCustomers insights={insights} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel index={11} icon={ClipboardList} title="Order status">
          <StatusMix insights={insights} />
        </Panel>
        <Panel index={12} className="lg:col-span-2" icon={Clock} title="Recent orders" action={<button type="button" onClick={onShowAll} className="inline-flex items-center gap-1 text-xs font-bold text-[#2348c8] hover:underline">View all <ArrowRight aria-hidden="true" size={13} /></button>}>
          <RecentOrders orders={insights.recent} onOpenOrder={onOpenOrder} />
        </Panel>
      </div>
    </div>
  );
}

const KPI_TONES: Record<string, string> = {
  blue: 'bg-blue-50 text-[#2348c8]',
  violet: 'bg-violet-50 text-violet-600',
  amber: 'bg-amber-50 text-amber-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  red: 'bg-red-50 text-red-600',
  slate: 'bg-slate-100 text-slate-600',
};

/** The hover accent of each KPI tone (top bar and corner glow). */
const KPI_ACCENTS: Record<string, string> = {
  blue: '#2348c8',
  violet: '#7c3aed',
  amber: '#d97706',
  emerald: '#059669',
  red: '#dc2626',
  slate: '#64748b',
};

function KpiTile({ index, icon: Icon, label, value, hint, tone }: { index: number; icon: LucideIcon; label: string; value: string; hint: string; tone: string }) {
  return (
    <article style={{ '--tile-accent': KPI_ACCENTS[tone], '--i': index } as React.CSSProperties} className={clsx(theme.tile, theme.rise, 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm')}>
      <div className="flex items-center gap-2.5">
        <span className={clsx(theme.tileIcon, 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', KPI_TONES[tone])}><Icon aria-hidden="true" size={17} /></span>
        <span className="min-w-0 truncate text-xs font-bold">{label}</span>
      </div>
      <p className={clsx(theme.tileValue, 'mt-3 truncate text-xl font-extrabold tracking-tight')}>{value}</p>
      <p className="mt-0.5 truncate text-xs">{hint}</p>
    </article>
  );
}

function Panel({ index = 0, icon: Icon, title, subtitle, action, className, children }: { index?: number; icon: LucideIcon; title: string; subtitle?: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section style={{ '--i': index } as React.CSSProperties} className={clsx(theme.panel, theme.rise, 'min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm', className)}>
      <header className={clsx(theme.panelHeader, 'flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5')}>
        <div className="flex min-w-0 items-start gap-2.5">
          <span className={clsx(theme.panelIcon, 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#2348c8]')}><Icon aria-hidden="true" size={15} /></span>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs">{subtitle}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500">{children}</p>;
}

function PipelineChart({ insights, onShowProcess }: { insights: ProductionInsights; onShowProcess: (process: ProcessColumn) => void }) {
  const max = Math.max(1, ...insights.pipeline.map(({ pieces }) => pieces));
  return (
    <ol className="space-y-1">
      {insights.pipeline.map(({ process, orders, pieces }) => {
        const Icon = processIcon(process);
        return (
          <li key={process}>
            <button
              type="button"
              onClick={() => onShowProcess(process)}
              disabled={orders === 0}
              aria-label={`${processLabel(process)}: ${orders} orders, ${pcs(pieces)}`}
              className={clsx(theme.pipelineRow, theme.sweep, 'group grid w-full grid-cols-[minmax(0,8.5rem)_1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-[#f4f7ff] disabled:cursor-default disabled:hover:bg-transparent sm:grid-cols-[minmax(0,11rem)_1fr_auto]')}
            >
              <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-700">
                <Icon aria-hidden="true" size={14} className="shrink-0 text-slate-400" />
                <span className="truncate">{processLabel(process)}</span>
              </span>
              <span className="relative h-3 overflow-hidden rounded-full bg-slate-100">
                {pieces > 0 && <span className={clsx(theme.fill, 'absolute inset-y-0 left-0 rounded-full')} style={{ width: `${Math.max(2, (pieces / max) * 100)}%` }} />}
              </span>
              <span className="min-w-[6.5rem] text-right text-xs tabular-nums text-slate-500">
                <strong className="font-extrabold text-slate-900">{orders}</strong> {orders === 1 ? 'order' : 'orders'} · {pieces.toLocaleString('en-IN')}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function CostSplit({ insights }: { insights: ProductionInsights }) {
  const costTotal = insights.processCost + insights.materialCost;
  const materialShare = costTotal > 0 ? (insights.materialCost / costTotal) * 100 : 0;
  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Projected profit</p>
        <p className={clsx('mt-1 text-2xl font-extrabold tracking-tight', insights.profit < 0 ? 'text-red-600' : 'text-slate-950')}>{formatCurrency(insights.profit)}</p>
        <p className="mt-0.5 text-xs text-slate-500">{insights.marginPercent}% margin on {formatCurrency(insights.revenue)} order value</p>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-700">Making cost</span>
          <span className="font-extrabold text-slate-950">{formatCurrency(costTotal)}</span>
        </div>
        {costTotal > 0 ? (
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`Material ${formatCurrency(insights.materialCost)}, process ${formatCurrency(insights.processCost)}`}>
            {insights.materialCost > 0 && <span title={`Material: ${formatCurrency(insights.materialCost)}`} className="h-full bg-[#2348c8]" style={{ width: `${materialShare}%` }} />}
            {insights.processCost > 0 && <span title={`Process: ${formatCurrency(insights.processCost)}`} className="h-full bg-[#9fb0ee]" style={{ width: `${100 - materialShare}%` }} />}
          </div>
        ) : <div className="h-3 rounded-full bg-slate-100" />}
        <dl className="mt-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2"><dt className="flex items-center gap-2 text-slate-600"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-[#2348c8]" />Material</dt><dd className="font-bold text-slate-900">{formatCurrency(insights.materialCost)}</dd></div>
          <div className="flex items-center justify-between gap-2"><dt className="flex items-center gap-2 text-slate-600"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-[#9fb0ee]" />Process / job work</dt><dd className="font-bold text-slate-900">{formatCurrency(insights.processCost)}</dd></div>
        </dl>
      </div>
    </div>
  );
}

function AttentionList({ insights, onOpenOrder }: { insights: ProductionInsights; onOpenOrder: (id: string) => void }) {
  const entries = [...insights.overdue, ...insights.dueSoon].slice(0, 6);
  if (entries.length === 0) return <EmptyNote>Nothing overdue or due this week.</EmptyNote>;
  return (
    <ul className="space-y-2">
      {entries.map(({ order, days }) => {
        const late = days < 0;
        return (
          <li key={order.id}>
            <button type="button" onClick={() => onOpenOrder(order.id)} className={clsx(theme.card, 'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left', late ? 'border-red-100 bg-red-50/60 hover:border-red-200' : 'border-amber-100 bg-amber-50/60 hover:border-amber-200')}>
              <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', late ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-700')}>
                {late ? <AlertTriangle aria-hidden="true" size={15} /> : <Clock aria-hidden="true" size={15} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-extrabold text-slate-900">{order.orderNumber}</span>
                <span className="block truncate text-xs text-slate-500">{order.party.name} · {processShortLabel(currentProcess(order))}</span>
              </span>
              <span className={clsx('shrink-0 text-right text-xs font-bold', late ? 'text-red-700' : 'text-amber-800')}>
                {late ? `${-days}d late` : days === 0 ? 'Due today' : `In ${days}d`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function StageYield({ insights }: { insights: ProductionInsights }) {
  if (insights.stageYield.length === 0) return <EmptyNote>Stage quantities appear once orders move into production.</EmptyNote>;
  return (
    <ul className="space-y-3">
      {insights.stageYield.map(({ type, planned, completed, rejected, percent }) => (
        <li key={type} className={theme.sweep} title={`${STAGE_META[type].label}: ${completed.toLocaleString('en-IN')} of ${planned.toLocaleString('en-IN')} completed, ${rejected.toLocaleString('en-IN')} rejected`}>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-slate-700">{STAGE_META[type].shortLabel}</span>
            <span className="shrink-0 tabular-nums text-slate-500"><strong className="text-slate-900">{percent}%</strong> · {completed.toLocaleString('en-IN')}/{planned.toLocaleString('en-IN')}{rejected > 0 && <span className="text-red-600"> · {rejected} rej</span>}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={clsx(theme.fill, 'relative h-full rounded-full')} style={{ width: `${percent}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

function TopCustomers({ insights }: { insights: ProductionInsights }) {
  if (insights.topCustomers.length === 0) return <EmptyNote>No customer orders yet.</EmptyNote>;
  const max = Math.max(1, ...insights.topCustomers.map(({ pieces }) => pieces));
  return (
    <ol className="space-y-3">
      {insights.topCustomers.map((customer, index) => (
        <li key={customer.id} className={theme.sweep} title={`${customer.name}: ${customer.orders} orders, ${pcs(customer.pieces)}, ${formatCurrency(customer.revenue)}`}>
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-caption font-bold text-slate-500">{index + 1}</span><span className="truncate font-semibold text-slate-800">{customer.name}</span></span>
            <span className="shrink-0 tabular-nums text-slate-500"><strong className="text-slate-900">{customer.pieces.toLocaleString('en-IN')}</strong> pcs · {customer.orders}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={clsx(theme.fill, 'relative h-full rounded-full')} style={{ width: `${Math.max(2, (customer.pieces / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ol>
  );
}

function StatusMix({ insights }: { insights: ProductionInsights }) {
  if (insights.statusCounts.length === 0) return <EmptyNote>No orders yet.</EmptyNote>;
  const max = Math.max(1, ...insights.statusCounts.map(({ count }) => count));
  return (
    <ul className="space-y-2.5">
      {insights.statusCounts.map(({ status, count }) => (
        <li key={status} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-3">
          <span><StatusBadge status={status} /></span>
          <span className="h-2 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-slate-500" style={{ width: `${(count / max) * 100}%` }} /></span>
          <span className="text-right text-xs font-extrabold tabular-nums text-slate-900">{count}</span>
        </li>
      ))}
    </ul>
  );
}

function RecentOrders({ orders, onOpenOrder }: { orders: ProductionOrder[]; onOpenOrder: (id: string) => void }) {
  if (orders.length === 0) return <EmptyNote>No orders yet.</EmptyNote>;
  return (
    <div className="-m-4 overflow-x-auto sm:-m-5">
      <table className="w-full min-w-[640px] text-left text-xs">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50 text-caption font-bold uppercase tracking-wider text-slate-400">
            <th className="px-4 py-2.5 sm:px-5">Order</th>
            <th className="px-3 py-2.5">Customer</th>
            <th className="px-3 py-2.5">Process</th>
            <th className="px-3 py-2.5 text-right">Pieces</th>
            <th className="px-3 py-2.5">Progress</th>
            <th className="px-4 py-2.5 text-right sm:px-5">Delivery</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id} onClick={() => onOpenOrder(order.id)} className={clsx(theme.sweep, 'cursor-pointer border-b border-slate-100 transition last:border-0 hover:bg-blue-50/40')}>
              <td className="px-4 py-3 sm:px-5">
                <button type="button" onClick={(event) => { event.stopPropagation(); onOpenOrder(order.id); }} className="font-extrabold text-slate-950 hover:underline">{order.orderNumber}</button>
                <span className="block truncate text-xs text-slate-500">{order.styleName}</span>
              </td>
              <td className="max-w-32 truncate px-3 py-3 font-semibold text-slate-700 2xl:max-w-40" title={order.party.name}>{order.party.name}</td>
              <td className="px-3 py-3"><StatusBadge status={order.status} /><span className="mt-1 block whitespace-nowrap text-slate-500 2xl:ml-2 2xl:mt-0 2xl:inline">{processShortLabel(currentProcess(order))}</span></td>
              <td className="px-3 py-3 text-right font-bold tabular-nums text-slate-900">{order.orderedQty.toLocaleString('en-IN')}</td>
              <td className="px-3 py-3">
                <span className="flex items-center gap-2"><span className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100 2xl:w-20"><span className={clsx(theme.fill, 'relative block h-full rounded-full')} style={{ width: `${Math.min(order.summary.progressPercent, 100)}%` }} /></span><span className="font-semibold tabular-nums text-slate-600">{order.summary.progressPercent}%</span></span>
              </td>
              <td className="px-4 py-3 text-right font-semibold text-slate-600 sm:px-5">{order.dueDate ? formatDate(order.dueDate) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Board (kanban by current process)                                          */
/* -------------------------------------------------------------------------- */

export function ProductionBoard({ orders, onOpenOrder }: { orders: ProductionOrder[]; onOpenOrder: (id: string) => void }) {
  const [query, setQuery] = usePageState('ProductionBoard.query', '');
  const [showEmpty, setShowEmpty] = usePageState('ProductionBoard.showEmpty', false);
  const [showCancelled, setShowCancelled] = usePageState('ProductionBoard.showCancelled', false);
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  const term = query.trim().toLowerCase();
  const searched = useMemo(() => orders.filter((order) => !term || [order.orderNumber, order.styleName, order.party?.name, order.supplier?.name].some((value) => value?.toLowerCase().includes(term))), [orders, term]);
  const columns = useMemo(() => {
    const all: Array<{ process: BoardColumn; orders: ProductionOrder[] }> = PROCESS_COLUMNS.map((process) => ({ process, orders: sortByDue(searched.filter((order) => currentProcess(order) === process)) }));
    all.push({ process: 'CANCELLED', orders: sortByDue(searched.filter((order) => order.status === 'CANCELLED')) });
    return all;
  }, [searched]);
  const cancelledCount = columns[columns.length - 1].orders.length;
  const visible = columns.filter(({ process, orders: list }) => (process === 'CANCELLED' ? showCancelled : showEmpty || list.length > 0));
  const onBoard = columns.filter(({ process }) => process !== 'CANCELLED').reduce((total, column) => total + column.orders.length, 0);
  const late = searched.filter((order) => order.status !== 'CANCELLED' && (daysUntilDue(order) ?? 0) < 0).length;
  const pill = (active: boolean) => clsx('inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition', active ? 'border-[#2348c8] bg-[#2348c8] text-white' : 'border-[#e4e9f2] bg-white hover:border-[#2348c8] hover:bg-[#eef3ff]');

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener('scroll', measure, { passive: true });
    return () => { observer.disconnect(); el.removeEventListener('scroll', measure); };
  }, [measure, visible.length]);

  /** One column to the left or right. */
  function scrollColumns(direction: 1 | -1) {
    const el = scroller.current;
    const column = el?.querySelector<HTMLElement>('[data-column]');
    if (!el || !column) return;
    el.scrollBy({ left: direction * (column.offsetWidth + 12), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  /** The stage strip jumps to a column (showing it first if it is an empty, hidden one). */
  function jumpTo(process: BoardColumn) {
    const empty = columns.find((column) => column.process === process)?.orders.length === 0;
    if (process === 'CANCELLED') setShowCancelled(true);
    else if (empty) setShowEmpty(true);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = scroller.current?.querySelector<HTMLElement>(`[data-column="${process}"]`);
      if (!target || !scroller.current) return;
      scroller.current.scrollTo({ left: target.offsetLeft - scroller.current.offsetLeft - 4, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      target.focus({ preventScroll: true });
    }));
  }

  return (
    <section className="min-w-0 space-y-4" aria-labelledby="board-heading">
      <div className="overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm">
        <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 id="board-heading" className="text-base font-extrabold">Production board</h2>
            <p className="mt-0.5 text-xs">Each column is the stage an order is in now · {onBoard} {onBoard === 1 ? 'order' : 'orders'}{late > 0 && <> · <strong>{late} late</strong></>}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="relative w-full sm:w-72">
              <span className="sr-only">Find an order on the board</span>
              <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search order, style or customer" className="h-9 w-full rounded-lg border border-[#d5dcea] bg-white pl-9 pr-9 text-sm outline-none transition focus:border-[#2348c8] focus:ring-2 focus:ring-[#2348c8]/15" />
              {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full hover:bg-slate-100"><X aria-hidden="true" size={14} /></button>}
            </label>
            <div className="flex gap-2">
              <button type="button" aria-pressed={showEmpty} onClick={() => setShowEmpty(!showEmpty)} className={pill(showEmpty)}><Columns3 aria-hidden="true" size={14} />Empty stages</button>
              <button type="button" aria-pressed={showCancelled} onClick={() => setShowCancelled(!showCancelled)} className={pill(showCancelled)}><Ban aria-hidden="true" size={14} />Cancelled <span className="tabular-nums">{cancelledCount}</span></button>
            </div>
          </div>
        </div>

        {/* Stage strip: the whole pipeline at a glance; each step jumps to its column. */}
        <nav aria-label="Jump to a stage" className="overflow-x-auto border-t border-[#e4e9f2] bg-[#f8faff] px-3 py-3">
          <ol className="flex min-w-max items-center gap-1">
            {columns.filter(({ process }) => process !== 'CANCELLED').map(({ process, orders: list }, index) => {
              const Icon = processIcon(process);
              return (
                <li key={process} className="flex items-center gap-1">
                  {index > 0 && <ChevronRight aria-hidden="true" size={13} className="text-[#b6c1d8]" />}
                  <button type="button" onClick={() => jumpTo(process)} aria-label={`${processLabel(process)}: ${list.length} ${list.length === 1 ? 'order' : 'orders'}`} className={clsx('inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition hover:border-[#2348c8] hover:bg-[#eef3ff]', list.length ? 'border-[#c9d3e8] bg-white' : 'border-transparent opacity-60')}>
                    <Icon aria-hidden="true" size={13} className="text-[#2348c8]" />
                    {processShortLabel(process)}
                    <span className={clsx('min-w-5 rounded-full px-1.5 text-center tabular-nums', list.length ? 'bg-[#2348c8] text-white' : 'bg-[#e4e9f2]')}>{list.length}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#c9d3e8] bg-white px-5 py-12 text-center">
          <p className="text-sm font-bold">{term ? 'No orders match your search' : 'No orders on the board'}</p>
          {term && <button type="button" onClick={() => setQuery('')} className="mt-2 text-xs font-bold text-[#2348c8] hover:underline">Clear search</button>}
        </div>
      ) : (
        <div className="relative">
        {edges.left && <button type="button" onClick={() => scrollColumns(-1)} aria-label="Scroll the board left" className="absolute left-1 top-6 z-10 hidden h-10 w-10 items-center justify-center rounded-full border border-[#d5dcea] bg-white shadow-lg transition hover:border-[#2348c8] hover:bg-[#eef3ff] sm:flex"><ChevronLeft aria-hidden="true" size={18} className="text-[#2348c8]" /></button>}
        {edges.right && <button type="button" onClick={() => scrollColumns(1)} aria-label="Scroll the board right" className="absolute right-1 top-6 z-10 hidden h-10 w-10 items-center justify-center rounded-full border border-[#d5dcea] bg-white shadow-lg transition hover:border-[#2348c8] hover:bg-[#eef3ff] sm:flex"><ChevronRight aria-hidden="true" size={18} className="text-[#2348c8]" /></button>}
        <div ref={scroller} className="-mx-1 snap-x overflow-x-auto px-1 pb-3">
          <div className="flex w-full min-w-max items-start gap-3">
            {visible.map(({ process, orders: list }) => {
              const Icon = processIcon(process);
              const pieces = list.reduce((total, order) => total + order.orderedQty, 0);
              const value = list.reduce((total, order) => total + Number(order.summary.revenue || 0), 0);
              return (
                <section key={process} data-column={process} tabIndex={-1} aria-label={`${processLabel(process)}: ${list.length} ${list.length === 1 ? 'order' : 'orders'}`} className={clsx(theme.column, 'flex w-[84vw] min-w-0 shrink-0 snap-start flex-col sm:w-auto sm:min-w-[16.5rem] sm:max-w-[24rem] sm:grow sm:basis-0 overflow-hidden rounded-2xl border bg-[#f4f6fb] outline-none focus-visible:ring-2 focus-visible:ring-[#2348c8]', list.length ? 'border-[#e4e9f2]' : 'border-dashed border-[#d5dcea]')}>
                  <header className={clsx('border-b border-[#e4e9f2] bg-white px-3.5 py-3', COLUMN_ACCENT[process])}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true" className={clsx(theme.columnIcon, 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', columnTone(process))}><Icon size={15} /></span>
                        <span className="truncate text-sm font-extrabold">{processLabel(process)}</span>
                      </span>
                      <span className="shrink-0 rounded-full bg-[#eef3ff] px-2.5 py-0.5 text-xs font-extrabold tabular-nums">{list.length}</span>
                    </div>
                    <p className="mt-1.5 text-caption tabular-nums">{list.length ? `${pcs(pieces)} · ${formatCurrency(value)}` : 'No orders here now'}</p>
                  </header>
                  <div className="flex max-h-[64vh] flex-col gap-2 overflow-y-auto p-2.5">
                    {list.length === 0 ? <p className="py-6 text-center text-xs">Nothing at this stage</p> : list.map((order) => <BoardCard key={order.id} order={order} process={process} onOpen={() => onOpenOrder(order.id)} />)}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
        </div>
      )}
    </section>
  );
}

type BoardColumn = ProcessColumn | 'CANCELLED';

/** Late orders first, then the nearest delivery date; orders without a date last. */
function sortByDue(list: ProductionOrder[]) {
  const due = (order: ProductionOrder) => (order.dueDate ? new Date(order.dueDate).getTime() : Number.POSITIVE_INFINITY);
  return [...list].sort((a, b) => due(a) - due(b));
}

/** A coloured line along the top of each column header, in the stage's own colour. */
const COLUMN_ACCENT: Record<BoardColumn, string> = {
  DRAFT: 'shadow-[inset_0_3px_0_#94a3b8]',
  MASTER: 'shadow-[inset_0_3px_0_#64748b]',
  FABRIC_PURCHASE: 'shadow-[inset_0_3px_0_#4f46e5]',
  WASHING_COMPACTING: 'shadow-[inset_0_3px_0_#0891b2]',
  CUTTING: 'shadow-[inset_0_3px_0_#2348c8]',
  PRINT_EMBROIDERY: 'shadow-[inset_0_3px_0_#7c3aed]',
  STITCHING: 'shadow-[inset_0_3px_0_#f5b700]',
  PACKING: 'shadow-[inset_0_3px_0_#059669]',
  FINAL: 'shadow-[inset_0_3px_0_#0d9488]',
  DELIVERED: 'shadow-[inset_0_3px_0_#16a34a]',
  CANCELLED: 'shadow-[inset_0_3px_0_#dc2626]',
};

function columnTone(process: BoardColumn) {
  if (process === 'DRAFT') return 'bg-slate-100 text-slate-600';
  if (process === 'DELIVERED') return 'bg-emerald-50 text-emerald-600';
  if (process === 'CANCELLED') return 'bg-red-50 text-red-600';
  return STAGE_META[process].accent;
}

/** What the order is doing in this column: pieces through the current stage, or why it is waiting. */
function stageNote(order: ProductionOrder, process: BoardColumn) {
  if (process === 'DRAFT') return { text: 'Waiting for confirmation', ratio: null };
  if (process === 'CANCELLED') return { text: 'Cancelled', ratio: null };
  if (process === 'DELIVERED') {
    const good = order.stages.find((stage) => stage.type === 'FINAL')?.completedQty ?? 0;
    return { text: `${order.status === 'COMPLETED' ? 'Completed' : 'Dispatched'} · ${pcs(good)} good`, ratio: null };
  }
  const stage = order.stages.find((entry) => entry.type === process);
  if (!stage) return { text: '', ratio: null };
  if (order.status === 'READY') return { text: `Ready to dispatch · ${pcs(stage.completedQty)}`, ratio: 1 };
  if (!stage.issuedQty) return { text: 'Waiting to start', ratio: 0 };
  const done = stage.completedQty + stage.rejectedQty;
  return { text: `${done.toLocaleString('en-IN')} of ${pcs(stage.issuedQty)} done${stage.rejectedQty ? ` · ${stage.rejectedQty} rejected` : ''}`, ratio: Math.min(1, done / stage.issuedQty) };
}

function BoardCard({ order, process, onOpen }: { order: ProductionOrder; process: BoardColumn; onOpen: () => void }) {
  const days = order.status === 'CANCELLED' ? undefined : daysUntilDue(order);
  const late = days !== undefined && days < 0;
  const soon = days !== undefined && days >= 0 && days <= 7;
  const note = stageNote(order, process);
  return (
    <button type="button" onClick={onOpen} className={clsx(theme.card, theme.sweep, 'group w-full rounded-xl border bg-white p-3 text-left shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2348c8]', late ? 'border-red-200 shadow-[inset_3px_0_0_#dc2626]' : 'border-[#e4e9f2]', order.status === 'CANCELLED' && 'opacity-75')}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-extrabold group-hover:underline">{order.orderNumber}</p>
        {(late || soon) && <span className={clsx('shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-caption font-bold', late ? 'bg-red-50' : 'bg-amber-50')}>{late ? `${-(days ?? 0)}d late` : days === 0 ? 'Due today' : `In ${days}d`}</span>}
      </div>
      <p className="mt-0.5 truncate text-xs" title={order.styleName}>{order.styleName}</p>
      <p className="mt-1.5 truncate text-xs font-bold" title={order.party.name}>{order.party.name}</p>
      {note.text && (
        <div className="mt-2.5">
          <p className="truncate text-caption font-semibold" title={note.text}>{note.text}</p>
          {note.ratio !== null && <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#e4e9f2]"><span className={clsx(theme.fill, 'relative block h-full rounded-full')} style={{ width: `${Math.round(note.ratio * 100)}%` }} /></span>}
        </div>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#eef1f6] pt-2 text-caption">
        <span className="inline-flex items-center gap-1 font-semibold">
          {late ? <AlertTriangle aria-hidden="true" size={11} className="text-red-600" /> : <CalendarClock aria-hidden="true" size={11} className="text-[#2348c8]" />}
          {order.dueDate ? formatDate(order.dueDate) : 'No date'}
        </span>
        <span className="inline-flex items-center gap-1 font-bold tabular-nums">{pcs(order.orderedQty)} · {order.summary.progressPercent}%<ArrowRight aria-hidden="true" size={12} className={theme.cardArrow} /></span>
      </div>
    </button>
  );
}
