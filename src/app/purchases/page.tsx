'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Clock3,
  BarChart3,
  CircleAlert,
  CircleDollarSign,
  ClipboardList,
  Loader2,
  Plus,
  ReceiptIndianRupee,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { HeroButton, HeroLink, PremiumHero, StatCard, StatGrid, StatMeter, StatPill, TilePanel, premiumKit, type PremiumTone } from '@/components/premium/PremiumKit';
import { formatCompact, monthlySeries, percentChange, type ChartPoint, type RecordRow } from '@/components/workspace/WorkspaceKit';
import { clearApiCache, getAllPages, getApiError, onWorkspaceChanged } from '@/lib/api';
import { subtractMoney, sumMoney } from '@/lib/billing';
import { formatCurrency, formatDate } from '@/lib/format';
import type { BusinessDocument, Expense, ProductionOrder, PurchaseOrder } from '@/types';
import styles from '../sales/SalesOverview.module.css';
import own from './PurchaseOverview.module.css';

const DAY = 86_400_000;
const DUE_SOON_DAYS = 14;
const number = (value: unknown) => Number(value) || 0;
const OPEN_PURCHASE_ORDERS = ['DRAFT', 'SENT', 'CONFIRMED', 'PARTIALLY_RECEIVED'];
const sameMonth = (raw: string | undefined, offset: number) => {
  if (!raw) return false;
  const date = new Date(raw);
  const target = new Date();
  target.setMonth(target.getMonth() - offset, 1);
  return date.getFullYear() === target.getFullYear() && date.getMonth() === target.getMonth();
};
const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today.getTime();
};
/** Whole days from today to a date: negative when it has passed. */
const daysFromToday = (raw: string) => {
  const date = new Date(raw);
  date.setHours(0, 0, 0, 0);
  return Math.round((date.getTime() - startOfToday()) / DAY);
};

type Register = { key: string; href: string; label: string; description: string; icon: LucideIcon; tone: PremiumTone };
const REGISTERS: Register[] = [
  { key: 'bills', href: '/purchases/bills', label: 'Purchase Bills', description: 'Supplier bills and what is still owed on them.', icon: ReceiptText, tone: 'royal' },
  { key: 'payments', href: '/purchases/payment-out', label: 'Payment-Out', description: 'Payments made to suppliers against bills.', icon: CircleDollarSign, tone: 'green' },
  { key: 'expenses', href: '/purchases/expenses', label: 'Expenses', description: 'General business expenses and production costs.', icon: ReceiptIndianRupee, tone: 'gold' },
  { key: 'orders', href: '/purchases/orders', label: 'Purchase Orders', description: 'Orders placed with suppliers before the bill arrives.', icon: ClipboardList, tone: 'cyan' },
  { key: 'returns', href: '/purchases/returns', label: 'Purchase Return / Dr. Note', description: 'Goods sent back and debit notes raised on suppliers.', icon: RotateCcw, tone: 'violet' },
];

/** Purchase & expense centre: what was bought and spent, what is still owed to suppliers, and where to go next. */
export default function PurchasesPage() {
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expensesMissing, setExpensesMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestController = useRef<AbortController | null>(null);

  const loadData = useCallback(async () => {
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setLoading(true);
    setError('');
    try {
      const { signal } = controller;
      const [documentResponse, orderResponse, purchaseOrderResponse, expenseResponse] = await Promise.all([
        getAllPages<BusinessDocument>('/documents', { signal }),
        getAllPages<ProductionOrder>('/production-orders', { signal }),
        getAllPages<PurchaseOrder>('/purchase-orders', { signal }),
        // General expenses only add to the figures: if they fail, the rest of the page still shows.
        getAllPages<Expense>('/expenses', { signal }).catch(() => null),
      ]);
      if (signal.aborted) return;
      setDocuments(documentResponse.data);
      setOrders(orderResponse.data);
      setPurchaseOrders(purchaseOrderResponse.data);
      setExpenses(expenseResponse?.data ?? []);
      setExpensesMissing(expenseResponse === null);
    } catch (loadError: unknown) {
      if (controller.signal.aborted) return;
      setError(getApiError(loadError, 'Could not load purchase workspace.'));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const unsubscribe = onWorkspaceChanged(() => {
      setDocuments([]); setOrders([]); setPurchaseOrders([]); setExpenses([]);
      void loadData();
    });
    return () => { unsubscribe(); requestController.current?.abort(); };
  }, [loadData]);

  const refresh = () => {
    clearApiCache();
    void loadData();
  };

  const view = useMemo(() => {
    const live = documents.filter(({ type, status }) => type === 'PURCHASE_INVOICE' && status !== 'CANCELLED');
    const drafts = live.filter(({ status }) => status === 'DRAFT');
    const bills = live.filter(({ status }) => status !== 'DRAFT');
    const dueOf = (bill: BusinessDocument) => Math.max(0, subtractMoney(number(bill.grandTotal), number(bill.paidAmount)));
    const purchases = sumMoney(bills.map((bill) => number(bill.grandTotal)));
    const paid = sumMoney(bills.map((bill) => number(bill.paidAmount)));
    const payable = sumMoney(bills.map(dueOf));
    const monthPurchases = sumMoney(bills.filter(({ issueDate }) => sameMonth(issueDate, 0)).map((bill) => number(bill.grandTotal)));
    const lastMonthPurchases = sumMoney(bills.filter(({ issueDate }) => sameMonth(issueDate, 1)).map((bill) => number(bill.grandTotal)));

    // Unpaid bills, most urgent first: overdue, then by due date, then those with no due date.
    const unpaid = bills
      .filter((bill) => dueOf(bill) > 0)
      .map((bill) => ({ bill, days: bill.dueDate ? daysFromToday(bill.dueDate) : null }))
      .sort((a, b) => (a.days ?? Number.MAX_SAFE_INTEGER) - (b.days ?? Number.MAX_SAFE_INTEGER));
    const overdue = unpaid.filter(({ days }) => days !== null && days < 0);
    const dueSoon = unpaid.filter(({ days }) => days !== null && days >= 0 && days <= DUE_SOON_DAYS);

    const generalExpenses = expenses.filter(({ status }) => status !== 'CANCELLED');
    const costs = orders.flatMap((order) => order.costs ?? []);
    const generalTotal = sumMoney(generalExpenses.map((expense) => number(expense.total)));
    const productionTotal = sumMoney(costs.map((cost) => number(cost.amount)));

    const categories = new Map<string, { name: string; total: number; count: number }>();
    for (const expense of generalExpenses) {
      const name = expense.category?.trim() || 'Uncategorised';
      const entry = categories.get(name.toLowerCase()) ?? { name, total: 0, count: 0 };
      entry.total += number(expense.total);
      entry.count += 1;
      categories.set(name.toLowerCase(), entry);
    }
    if (costs.length) categories.set('#production-costs', { name: 'Production materials', total: productionTotal, count: costs.length });

    const suppliers = new Map<string, { name: string; billed: number; due: number; count: number }>();
    for (const bill of bills) {
      const key = bill.supplier?.id ?? bill.supplierId ?? bill.supplier?.name ?? 'unknown';
      const entry = suppliers.get(key) ?? { name: bill.supplier?.name ?? 'Unknown supplier', billed: 0, due: 0, count: 0 };
      entry.billed += number(bill.grandTotal);
      entry.due += dueOf(bill);
      entry.count += 1;
      suppliers.set(key, entry);
    }

    const debitNotes = documents.filter(({ type, status }) => type === 'DEBIT_NOTE' && status !== 'CANCELLED');
    const openOrders = purchaseOrders.filter(({ status }) => OPEN_PURCHASE_ORDERS.includes(status));

    return {
      dueOf,
      billCount: bills.length,
      draftCount: drafts.length,
      purchases,
      paid,
      payable,
      paidRate: purchases ? Math.min(100, Math.round((paid / purchases) * 100)) : 0,
      monthPurchases,
      purchaseChange: percentChange(monthPurchases, lastMonthPurchases),
      unpaid,
      overdue,
      overdueAmount: sumMoney(overdue.map(({ bill }) => dueOf(bill))),
      dueSoonAmount: sumMoney(dueSoon.map(({ bill }) => dueOf(bill))),
      expenses: generalTotal + productionTotal,
      monthExpenses: sumMoney(generalExpenses.filter(({ expenseDate }) => sameMonth(expenseDate, 0)).map((expense) => number(expense.total))),
      hasProductionCosts: costs.length > 0,
      billTrend: monthlySeries(bills, (bill) => bill.issueDate, (bill) => number(bill.grandTotal)),
      expenseTrend: monthlySeries(generalExpenses, (expense) => expense.expenseDate, (expense) => number(expense.total)),
      categories: [...categories.values()].sort((a, b) => b.total - a.total).slice(0, 6),
      topSuppliers: [...suppliers.values()].sort((a, b) => b.billed - a.billed).slice(0, 5),
      recent: [...live].sort((a, b) => new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime()).slice(0, 6),
      debitNotes: debitNotes.length,
      debitValue: sumMoney(debitNotes.map((note) => number(note.grandTotal))),
      openOrders: openOrders.length,
      openOrderValue: sumMoney(openOrders.map((order) => number(order.grandTotal))),
    };
  }, [documents, expenses, orders, purchaseOrders]);

  const stats: Record<string, { stat: string; label: string }> = {
    bills: { stat: String(view.billCount), label: view.draftCount ? `bills · ${view.draftCount} draft` : 'bills' },
    payments: { stat: formatCompact(view.paid), label: 'paid' },
    expenses: { stat: formatCompact(view.expenses), label: 'recorded' },
    orders: { stat: String(view.openOrders), label: view.openOrders ? `open · ${formatCompact(view.openOrderValue)}` : 'open' },
    returns: { stat: String(view.debitNotes), label: view.debitNotes ? `${view.debitNotes === 1 ? 'note' : 'notes'} · ${formatCompact(view.debitValue)}` : 'notes' },
  };

  const recentRows: RecordRow[] = view.recent.map((bill) => {
    const due = view.dueOf(bill);
    const badge: RecordRow['badge'] = bill.status === 'DRAFT' ? { label: 'Draft', tone: 'slate' }
      : due === 0 ? { label: 'Paid', tone: 'emerald' }
      : number(bill.paidAmount) > 0 ? { label: 'Part paid', tone: 'amber' }
      : { label: 'Unpaid', tone: 'red' };
    return {
      id: bill.id,
      href: `/documents/${bill.id}`,
      title: bill.documentNumber,
      subtitle: `${bill.supplier?.name ?? 'Unknown supplier'} · ${formatDate(bill.issueDate)}`,
      value: formatCurrency(bill.grandTotal),
      badge,
    };
  });

  const dueRows: RecordRow[] = view.unpaid.slice(0, 6).map(({ bill, days }) => {
    const badge: RecordRow['badge'] = days === null ? { label: 'No due date', tone: 'slate' }
      : days < 0 ? { label: `${-days}d overdue`, tone: 'red' }
      : days === 0 ? { label: 'Due today', tone: 'amber' }
      : days <= DUE_SOON_DAYS ? { label: `Due in ${days}d`, tone: 'amber' }
      : { label: `Due in ${days}d`, tone: 'slate' };
    return {
      id: bill.id,
      href: `/documents/${bill.id}`,
      title: bill.supplier?.name ?? 'Unknown supplier',
      subtitle: `${bill.documentNumber}${bill.dueDate ? ` · due ${formatDate(bill.dueDate)}` : ''}`,
      value: formatCurrency(view.dueOf(bill)),
      badge,
    };
  });

  const maxSupplier = Math.max(...view.topSuppliers.map(({ billed }) => billed), 1);
  const maxCategory = Math.max(...view.categories.map(({ total }) => total), 1);
  const categoryTotal = view.categories.reduce((sum, { total }) => sum + total, 0);

  return (
    <div className={`${styles.page} ${premiumKit}`}>
      <div className={styles.content}>
        <PremiumHero
          icon={ShoppingCart}
          eyebrow="Purchase overview"
          title="Purchase & expense centre"
          subtitle="Bills, payments, expenses and orders at a glance."
          actions={
            <>
              <HeroButton icon={RefreshCw} label="Refresh purchase overview" iconOnly spin={loading} disabled={loading} onClick={refresh} />
              <HeroLink href="/purchases/orders/new" icon={ClipboardList} label="Purchase order" />
              <Link href="/purchases/bills/new" className="btn-primary inline-flex items-center gap-2 whitespace-nowrap">
                <Plus size={16} aria-hidden="true" /> New purchase bill
              </Link>
            </>
          }
          facts={loading || error ? undefined : [
            { icon: CalendarDays, label: 'Bought this month', value: formatCurrency(view.monthPurchases) },
            { icon: Wallet, label: 'Bills paid', value: `${view.paidRate}%` },
            { icon: CircleAlert, label: 'Overdue', value: view.overdue.length ? `${view.overdue.length} · ${formatCompact(view.overdueAmount)}` : 'None' },
            { icon: ClipboardList, label: 'Open orders', value: view.openOrders },
          ]}
        />
        {loading ? (
          <div className={styles.state} role="status">
            <Loader2 size={24} className="animate-spin" aria-hidden="true" />
            <p>Loading your purchases and expenses...</p>
          </div>
        ) : error ? (
          <div className={`${styles.state} ${styles.error}`} role="alert">
            <CircleAlert size={24} aria-hidden="true" />
            <p>Could not load purchases</p>
            <small>{error}</small>
            <button type="button" className="btn-secondary inline-flex items-center gap-2" onClick={refresh}>
              <RefreshCw size={15} aria-hidden="true" /> Retry
            </button>
          </div>
        ) : (
          <>
            <StatGrid label="Purchase summary">
              <StatCard
                tone="royal"
                icon={ShoppingCart}
                label="Total purchases"
                metric="purchases"
                value={formatCurrency(view.purchases)}
                note={
                  <>
                    {formatCurrency(view.monthPurchases)} this month
                    {view.purchaseChange !== null && (
                      // Spending more than last month is an up arrow, less is a down arrow.
                      <StatPill title="Change compared with last month">
                        {view.purchaseChange > 0 ? <ArrowUpRight size={12} aria-hidden="true" /> : <ArrowDownRight size={12} aria-hidden="true" />}
                        {Math.abs(view.purchaseChange).toFixed(0)}%
                        <span className={styles.srOnly}>{view.purchaseChange > 0 ? ' more' : ' less'} than last month</span>
                      </StatPill>
                    )}
                  </>
                }
              />
              <StatCard
                tone="green"
                icon={Wallet}
                label="Paid to suppliers"
                metric="paid"
                value={formatCurrency(view.paid)}
                note={`${view.paidRate}% of bills paid`}
                extra={<StatMeter percent={view.paidRate} label={`${view.paidRate}% of bills paid`} />}
              />
              <StatCard
                tone="red"
                icon={Clock3}
                label="Payable to suppliers"
                metric="payable"
                value={formatCurrency(view.payable)}
                note={view.overdue.length > 0 ? (
                  <a href="#purchase-due" className={styles.overdueLink}>{view.overdue.length} overdue · {formatCurrency(view.overdueAmount)}</a>
                ) : view.unpaid.length > 0 ? `${view.unpaid.length} unpaid bill${view.unpaid.length === 1 ? '' : 's'} · nothing overdue` : 'All bills paid'}
              />
              <StatCard
                tone="gold"
                icon={ReceiptIndianRupee}
                label="Expenses"
                metric="expenses"
                value={formatCurrency(view.expenses)}
                note={expensesMissing ? 'Production costs only: general expenses did not load' : `${formatCurrency(view.monthExpenses)} this month`}
              />
            </StatGrid>

            <TilePanel
              id="purchase-registers"
              title="Purchase registers"
              subtitle="Open a register to see or add its entries"
              label="Purchase registers"
              items={REGISTERS.map(({ key, href, label, description, icon, tone }) => ({ key, href, tone, icon, title: label, stat: stats[key].stat, note: stats[key].label, description }))}
            />

            <div className={`${styles.analysisGrid} ${own.analysis}`}>
              <Panel title="Spending trend" href="/purchases/bills" action="All bills" id="purchase-trend">
                <SpendingChart bills={view.billTrend} expenses={view.expenseTrend} productionLeftOut={view.hasProductionCosts} />
              </Panel>
              <Panel title="Payments due" count={view.unpaid.length} id="purchase-due">
                {view.overdue.length > 0 ? (
                  <p className={styles.attentionSummary}>
                    <span>Overdue · {view.overdue.length} bill{view.overdue.length === 1 ? '' : 's'}</span>
                    <strong>{formatCurrency(view.overdueAmount)}</strong>
                  </p>
                ) : view.dueSoonAmount > 0 ? (
                  <p className={`${styles.attentionSummary} ${own.dueSoon}`}>
                    <span>Due in the next {DUE_SOON_DAYS} days</span>
                    <strong>{formatCurrency(view.dueSoonAmount)}</strong>
                  </p>
                ) : null}
                <Records rows={dueRows} empty="Nothing owed to suppliers. All bills are paid." />
                {view.unpaid.length > dueRows.length && (
                  <div className={own.panelFoot}>
                    <Link href="/purchases/bills" className={styles.textLink}>
                      All {view.unpaid.length} unpaid bills <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </Panel>
            </div>

            <div className={styles.activityGrid}>
              <Panel title="Recent purchase bills" href="/purchases/bills" id="recent-bills">
                <Records rows={recentRows} empty="No purchase bills yet. Use “New purchase bill” to add one." />
              </Panel>
              <Panel title="Top suppliers" href="/purchases/suppliers" action="Suppliers" id="top-suppliers">
                {view.topSuppliers.length ? (
                  <ol className={styles.customers}>
                    {view.topSuppliers.map((supplier, index) => (
                      <li key={`${supplier.name}-${index}`}>
                        <span className={styles.rank}>{index + 1}</span>
                        <span className={styles.customerText}>
                          <strong>{supplier.name}</strong>
                          <small>
                            {supplier.count} bill{supplier.count === 1 ? '' : 's'} · {supplier.due > 0 ? `${formatCurrency(supplier.due)} due` : 'settled'}
                          </small>
                          <span className={styles.customerTrack}><span style={{ width: `${(supplier.billed / maxSupplier) * 100}%` }} /></span>
                        </span>
                        <b>{formatCurrency(supplier.billed)}</b>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={styles.empty}>Suppliers appear here once you record purchase bills.</p>
                )}
              </Panel>
              <Panel title="Expenses by category" href="/purchases/expenses" action="Expenses" id="expense-categories" className={styles.attentionPanel}>
                {expensesMissing && <p className={own.warning}>General expenses could not be loaded. Showing production costs only.</p>}
                {view.categories.length ? (
                  <ol className={styles.customers}>
                    {view.categories.map((category, index) => (
                      <li key={`${category.name}-${index}`}>
                        <span className={styles.rank}>{index + 1}</span>
                        <span className={styles.customerText}>
                          <strong>{category.name}</strong>
                          <small>
                            {category.count} entr{category.count === 1 ? 'y' : 'ies'} · {categoryTotal ? Math.round((category.total / categoryTotal) * 100) : 0}% of spend
                          </small>
                          <span className={styles.customerTrack}><span style={{ width: `${(category.total / maxCategory) * 100}%` }} /></span>
                        </span>
                        <b>{formatCurrency(category.total)}</b>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={styles.empty}>No expenses recorded yet.</p>
                )}
              </Panel>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Panel({ title, count, href, action, children, className = '', id }: { title: string; count?: ReactNode; href?: string; action?: string; children: ReactNode; className?: string; id: string }) {
  const headingId = `${id}-heading`;
  return (
    <section className={`${styles.panel} ${className}`} id={id} aria-labelledby={headingId}>
      <header className={styles.panelHead}>
        <h2 id={headingId}>
          {title}
          {count !== undefined && <span className={styles.count}>{count}</span>}
        </h2>
        {href && (
          <Link href={href} className={styles.textLink}>
            {action || 'View all'} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function Records({ rows, empty }: { rows: RecordRow[]; empty: string }) {
  if (!rows.length) return <p className={styles.empty}>{empty}</p>;
  return (
    <ul className={styles.records}>
      {rows.map((row) => (
        <li key={row.id}>
          <Link href={row.href}>
            <span className={styles.recordLabel}>
              <strong>{row.title}</strong>
              <small>{row.subtitle}</small>
            </span>
            <span className={styles.recordValue}>
              <strong>{row.value}</strong>
              {row.badge && <span data-tone={row.badge.tone} className={styles.badge}>{row.badge.label}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Monthly columns of purchase bills with general expenses stacked on top; the current month is in the strong colours. */
function SpendingChart({ bills, expenses, productionLeftOut }: { bills: ChartPoint[]; expenses: ChartPoint[]; productionLeftOut: boolean }) {
  const months = bills.map((point, index) => ({ label: point.label, bills: point.value, expenses: expenses[index]?.value ?? 0 }));
  const totals = months.map((month) => month.bills + month.expenses);
  const max = Math.max(...totals, 0);
  const billTotal = months.reduce((sum, month) => sum + month.bills, 0);
  const expenseTotal = months.reduce((sum, month) => sum + month.expenses, 0);
  return (
    <div className={styles.chartBody}>
      <p className={styles.chartTotal}>
        <span>Spent in the last 6 months</span>
        <strong>{formatCurrency(billTotal + expenseTotal)}</strong>
      </p>
      <ul className={own.legend}>
        <li><span className={own.swatch} style={{ background: '#2348c8' }} aria-hidden="true" />Purchase bills <b>{formatCurrency(billTotal)}</b></li>
        <li><span className={own.swatch} style={{ background: '#f5b700' }} aria-hidden="true" />Expenses <b>{formatCurrency(expenseTotal)}</b></li>
      </ul>
      {max > 0 ? (
        <div className={styles.chart} role="group" aria-label="Monthly purchases and expenses">
          <div className={styles.chartAxis} aria-hidden="true">
            <span>{formatCompact(max)}</span>
            <span>{formatCompact(max / 2)}</span>
            <span>₹0</span>
          </div>
          <div className={styles.plot}>
            <div className={styles.gridLines} aria-hidden="true"><i /><i /><i /></div>
            <div className={styles.columns}>
              {months.map((month, index) => {
                const total = totals[index];
                return (
                  <div className={styles.column} key={`${month.label}-${index}`}>
                    <div className={`${styles.barArea} ${own.hoverable}`}>
                      <button
                        type="button"
                        className={styles.barButton}
                        aria-label={`${month.label}: ${formatCurrency(month.bills)} in bills, ${formatCurrency(month.expenses)} in expenses`}
                        data-current={index === months.length - 1 || undefined}
                      >
                        <span className={own.stack} style={{ height: `${(total / max) * 100}%` }}>
                          {month.expenses > 0 && <span className={own.expensePart} style={{ flexGrow: month.expenses }} />}
                          {month.bills > 0 && <span className={own.billPart} style={{ flexGrow: month.bills }} />}
                        </span>
                      </button>
                      <span className={styles.chartTooltip}>
                        {month.label} · {formatCurrency(total)}
                      </span>
                    </div>
                    <span className={styles.month}>{month.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.chartEmpty}>
          <BarChart3 size={28} strokeWidth={1.5} aria-hidden="true" />
          <p>No purchases or expenses in the last 6 months.</p>
        </div>
      )}
      {productionLeftOut && <p className={own.note}>Production material costs carry no date, so they are counted under Expenses but not in this chart.</p>}
      <details className={styles.chartDetails}>
        <summary>Monthly figures <ArrowRight size={13} aria-hidden="true" /></summary>
        <table>
          <caption className={styles.srOnly}>Purchases and expenses by month</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Bills</th>
              <th scope="col">Expenses</th>
            </tr>
          </thead>
          <tbody>
            {months.map((month, index) => (
              <tr key={`${month.label}-${index}`}>
                <th scope="row">{month.label}</th>
                <td>{formatCurrency(month.bills)}</td>
                <td>{formatCurrency(month.expenses)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
