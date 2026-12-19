'use client';

import Link from 'next/link';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CircleAlert,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import PageHeader from '@/components/PageHeader';
import { formatCurrency } from '@/lib/format';
import {
  formatCompact,
  type ChartPoint,
  type RecordRow,
  type StatusSegment,
  type Tone,
} from '@/components/workspace/WorkspaceKit';
import styles from './SalesOverview.module.css';
import { clearApiCache } from '@/lib/api';

type Props = {
  loading: boolean;
  error: string;
  onRefresh: () => void;
  summary: {
    sales: number;
    received: number;
    outstanding: number;
    monthSales: number;
    salesChange: number | null;
    collectionRate: number;
    overdueAmount: number;
    quotationValue: number;
    openOrders: number;
  };
  estimateCount: number;
  overdueCount: number;
  trend: ChartPoint[];
  status: StatusSegment[];
  customers: Array<{ name: string; billed: number; due: number; count: number }>;
  recent: RecordRow[];
  overdue: RecordRow[];
  registers: Array<{
    href: string;
    label: string;
    description: string;
    icon: LucideIcon;
    tone: Tone;
    stat: string;
    statLabel: string;
  }>;
};

const STATUS_COLOURS: Record<StatusSegment['tone'], string> = {
  emerald: '#1d9a5f',
  amber: '#f5b700',
  red: '#d4373f',
  slate: '#cfd6e3',
  blue: '#2348c8',
};

function Panel({
  title,
  count,
  href,
  action,
  children,
  className = '',
  id,
}: {
  title: string;
  count?: ReactNode;
  href?: string;
  action?: string;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const headingId = `${id ?? title.toLowerCase().replace(/[^a-z]+/g, '-')}-heading`;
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
              {row.badge && (
                <span data-tone={row.badge.tone} className={styles.badge}>
                  {row.badge.label}
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SalesChart({ points }: { points: ChartPoint[] }) {
  const max = Math.max(...points.map(({ value }) => value), 0);
  const total = points.reduce((sum, point) => sum + point.value, 0);
  return (
    <div className={styles.chartBody}>
      <p className={styles.chartTotal}>
        <span>Invoiced in the last 6 months</span>
        <strong>{formatCurrency(total)}</strong>
      </p>
      {max > 0 ? (
        <div className={styles.chart} role="group" aria-label="Monthly invoiced sales">
          <div className={styles.chartAxis} aria-hidden="true">
            <span>{formatCompact(max)}</span>
            <span>{formatCompact(max / 2)}</span>
            <span>₹0</span>
          </div>
          <div className={styles.plot}>
            <div className={styles.gridLines} aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <div className={styles.columns}>
              {points.map((point, index) => (
                <div className={styles.column} key={`${point.label}-${index}`}>
                  <div className={styles.barArea}>
                    <button
                      type="button"
                      className={styles.barButton}
                      aria-label={`${point.label}: ${formatCurrency(point.value)}`}
                      data-current={index === points.length - 1 || undefined}
                    >
                      <span className={styles.bar} style={{ height: `${Math.max(0, point.value / max) * 100}%` }} />
                    </button>
                    <span className={styles.chartTooltip}>
                      {point.label} · {formatCurrency(point.value)}
                    </span>
                  </div>
                  <span className={styles.month}>{point.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.chartEmpty}>
          <BarChart3 size={28} strokeWidth={1.5} aria-hidden="true" />
          <p>No sales recorded in the last 6 months.</p>
        </div>
      )}
      <details className={styles.chartDetails}>
        <summary>
          Monthly figures <ArrowRight size={13} aria-hidden="true" />
        </summary>
        <table>
          <caption className={styles.srOnly}>Invoiced sales by month</caption>
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Sales</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point, index) => (
              <tr key={`${point.label}-${index}`}>
                <th scope="row">{point.label}</th>
                <td>{formatCurrency(point.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function InvoiceStatus({ segments }: { segments: StatusSegment[] }) {
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);
  let start = 0;
  const stops = segments.map((segment) => {
    const end = start + (total ? (segment.count / total) * 100 : 0);
    const stop = `${STATUS_COLOURS[segment.tone]} ${start}% ${end}%`;
    start = end;
    return stop;
  });
  return (
    <div className={styles.statusBody}>
      <div
        className={styles.donut}
        style={{ background: total ? `conic-gradient(${stops.join(',')})` : '#eef1f6' }}
        role="img"
        aria-label={total ? segments.map(({ label, count }) => `${label}: ${count}`).join(', ') : 'No invoices yet'}
      >
        <div>
          <strong>{total}</strong>
          <span>Invoices</span>
        </div>
      </div>
      <ul className={styles.statusLegend}>
        {segments.map(({ label, count, amount, tone }) => (
          <li key={label}>
            <span className={styles.statusDot} style={{ backgroundColor: STATUS_COLOURS[tone] }} />
            <span>{label}</span>
            <strong>{count}</strong>
            <small>{amount || '—'}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SalesOverview({
  loading,
  error,
  onRefresh,
  summary,
  estimateCount,
  overdueCount,
  trend,
  status,
  customers,
  recent,
  overdue,
  registers,
}: Props) {
  const maxCustomer = Math.max(...customers.map(({ billed }) => billed), 1);
  const refresh = () => {
    clearApiCache();
    onRefresh();
  };

  return (
    <div className={styles.page}>
      <PageHeader
        title="Sales"
        action={
          <span className={styles.headerActions}>
            <button
              type="button"
              className={styles.iconButton}
              disabled={loading}
              onClick={refresh}
              aria-label="Refresh sales overview"
              title="Refresh"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
            </button>
            <Link
              href="/sales/quotations/new"
              className="btn-secondary inline-flex items-center gap-2 whitespace-nowrap"
            >
              <FileText size={15} aria-hidden="true" /> Estimate
            </Link>
            <Link href="/invoices/new" className="btn-primary inline-flex items-center gap-2 whitespace-nowrap">
              <Plus size={16} aria-hidden="true" /> New Invoice
            </Link>
          </span>
        }
      />

      <div className={styles.content}>
        {loading ? (
          <div className={styles.state} role="status">
            <Loader2 size={24} className="animate-spin" aria-hidden="true" />
            <p>Loading your sales overview...</p>
          </div>
        ) : error ? (
          <div className={`${styles.state} ${styles.error}`} role="alert">
            <CircleAlert size={24} aria-hidden="true" />
            <p>Could not load sales</p>
            <small>{error}</small>
            <button type="button" className="btn-secondary inline-flex items-center gap-2" onClick={refresh}>
              <RefreshCw size={15} aria-hidden="true" /> Retry
            </button>
          </div>
        ) : (
          <>
            <dl className={styles.figures} aria-label="Sales summary">
              <div>
                <dt>Total sales</dt>
                <dd data-sales-metric="sales">{formatCurrency(summary.sales)}</dd>
                <small>
                  {formatCurrency(summary.monthSales)} this month
                  {summary.salesChange !== null && (
                    <span
                      className={styles.change}
                      data-negative={summary.salesChange < 0 || undefined}
                      title="Change compared with last month"
                    >
                      {summary.salesChange < 0 ? (
                        <ArrowDownRight size={12} aria-hidden="true" />
                      ) : (
                        <ArrowUpRight size={12} aria-hidden="true" />
                      )}
                      {Math.abs(summary.salesChange).toFixed(0)}%
                      <span className={styles.srOnly}>
                        {summary.salesChange < 0 ? ' decrease' : ' increase'} compared with last month
                      </span>
                    </span>
                  )}
                </small>
              </div>
              <div>
                <dt>Received</dt>
                <dd data-sales-metric="received">{formatCurrency(summary.received)}</dd>
                <small>{summary.collectionRate}% of sales collected</small>
                <span className={styles.track} role="img" aria-label={`${summary.collectionRate}% collection rate`}>
                  <span style={{ width: `${summary.collectionRate}%` }} />
                </span>
              </div>
              <div>
                <dt>Outstanding</dt>
                <dd data-sales-metric="outstanding">{formatCurrency(summary.outstanding)}</dd>
                <small>
                  {overdueCount > 0 ? (
                    <a href="#sales-attention" className={styles.overdueLink}>
                      {overdueCount} overdue · {formatCurrency(summary.overdueAmount)}
                    </a>
                  ) : (
                    'Nothing overdue'
                  )}
                </small>
              </div>
              <div>
                <dt>Open estimates</dt>
                <dd data-sales-metric="estimates">{estimateCount}</dd>
                <small>
                  {formatCurrency(summary.quotationValue)} quoted · {summary.openOrders} open orders
                </small>
              </div>
            </dl>

            <Panel title="Sales registers" count={registers.length} id="sales-registers">
              <nav className={styles.registers} aria-label="Sales registers">
                {registers.map(({ href, label, description, icon: Icon, tone, stat, statLabel }) => (
                  <Link key={href} href={href} className={styles.register} data-tone={tone} title={description}>
                    <span className={styles.registerIcon}>
                      <Icon size={17} aria-hidden="true" />
                    </span>
                    <span className={styles.registerText}>
                      <strong>{label}</strong>
                      <small>
                        <b>{stat}</b> {statLabel}
                      </small>
                    </span>
                    <ArrowRight size={14} className={styles.registerArrow} aria-hidden="true" />
                  </Link>
                ))}
              </nav>
            </Panel>

            <div className={styles.analysisGrid}>
              <Panel title="Sales trend" href="/invoices" action="All invoices" id="sales-trend">
                <SalesChart points={trend} />
              </Panel>
              <Panel title="Invoice status" id="invoice-status">
                <InvoiceStatus segments={status} />
              </Panel>
            </div>

            <div className={styles.activityGrid}>
              <Panel title="Top customers" href="/parties/details" action="Parties" id="top-customers">
                {customers.length ? (
                  <ol className={styles.customers}>
                    {customers.map((customer, index) => (
                      <li key={`${customer.name}-${index}`}>
                        <span className={styles.rank}>{index + 1}</span>
                        <span className={styles.customerText}>
                          <strong>{customer.name}</strong>
                          <small>
                            {customer.count} invoice{customer.count === 1 ? '' : 's'} · {formatCurrency(customer.due)}{' '}
                            due
                          </small>
                          <span className={styles.customerTrack}>
                            <span style={{ width: `${Math.max(0, (customer.billed / maxCustomer) * 100)}%` }} />
                          </span>
                        </span>
                        <b>{formatCurrency(customer.billed)}</b>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className={styles.empty}>Customers appear here once you create invoices.</p>
                )}
              </Panel>
              <Panel title="Recent invoices" href="/invoices" id="recent-invoices">
                <Records rows={recent} empty="No invoices yet." />
              </Panel>
              <Panel
                title="Needs attention"
                count={overdueCount}
                id="sales-attention"
                className={styles.attentionPanel}
              >
                {overdueCount > 0 && (
                  <p className={styles.attentionSummary}>
                    <span>Overdue balance</span>
                    <strong>{formatCurrency(summary.overdueAmount)}</strong>
                  </p>
                )}
                <Records rows={overdue} empty="No overdue payments. You’re all caught up." />
              </Panel>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
