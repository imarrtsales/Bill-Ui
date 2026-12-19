'use client';

import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowDownLeft,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  ContactRound,
  FileSpreadsheet,
  FolderPlus,
  IndianRupee,
  Landmark,
  Mail,
  MapPin,
  MessageSquareText,
  Pencil,
  Phone,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  UserRound,
  Users,
  WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import RowActions, { type RowAction } from '@/components/RowActions';
import { ErrorState, LoadingState } from '@/components/ContentState';
import WhatsAppIcon from '@/components/icons/WhatsAppIcon';
import { formatCurrency, formatDate } from '@/lib/format';
import { usePageState } from '@/lib/navigation';
import { printTableNear } from '@/lib/printSheet';
import type { Party, PartyLedger, PartyTransaction } from '@/types';
import styles from './PartyDetailsView.module.css';

type Tone = 'brand' | 'receive' | 'pay' | 'muted' | 'danger';
type TypeFilter = 'ALL' | PartyTransaction['type'];

const GST_TYPE_LABELS: Record<NonNullable<Party['gstType']>, string> = {
  REGISTERED_REGULAR: 'Registered - Regular',
  REGISTERED_COMPOSITION: 'Registered - Composition',
  UNREGISTERED: 'Unregistered business',
  CONSUMER: 'Consumer',
  OVERSEAS: 'Overseas',
  SEZ: 'Special Economic Zone (SEZ)',
};

const TYPE_META: Record<PartyTransaction['type'], { label: string; plural: string; tone: Tone; icon: LucideIcon }> = {
  SALE_INVOICE: { label: 'Sale Invoice', plural: 'Sales', tone: 'brand', icon: ReceiptText },
  PAYMENT_IN: { label: 'Payment In', plural: 'Payments', tone: 'receive', icon: ArrowDownLeft },
  CREDIT_NOTE: { label: 'Credit Note', plural: 'Credit notes', tone: 'pay', icon: RotateCcw },
  OPENING_BALANCE: { label: 'Opening Balance', plural: 'Opening', tone: 'muted', icon: Landmark },
};
const TYPE_ORDER: PartyTransaction['type'][] = ['SALE_INVOICE', 'PAYMENT_IN', 'CREDIT_NOTE', 'OPENING_BALANCE'];

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('') || '?';

/** Whether a dropdown section is unfolded. Closed by default; the user's choice is remembered on this device. */
function useStoredToggle(storageKey: string) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(storageKey) === '1');
    } catch {
      /* Storage unavailable: stay closed. */
    }
  }, [storageKey]);
  const update = useCallback(
    (next: boolean) => {
      setOpen(next);
      try {
        localStorage.setItem(storageKey, next ? '1' : '0');
      } catch {
        /* Storage unavailable: the choice lasts for this page only. */
      }
    },
    [storageKey],
  );
  return [open, update] as const;
}

function balanceState(value: number): { label: string; tone: Tone } {
  if (value > 0) return { label: 'To receive', tone: 'receive' };
  if (value < 0) return { label: 'To pay', tone: 'pay' };
  return { label: 'Settled', tone: 'muted' };
}

/** Uses the document's own status when the ledger sends one; the running account balance is only a fallback. */
function transactionStatus(transaction: PartyTransaction): { label: string; tone: Tone } {
  if (transaction.status === 'CANCELLED') return { label: 'Cancelled', tone: 'danger' };
  if (transaction.type === 'PAYMENT_IN') return { label: 'Received', tone: 'receive' };
  if (transaction.type === 'OPENING_BALANCE') return { label: 'Opening', tone: 'muted' };
  switch (transaction.status) {
    case 'PAID':
      return { label: 'Paid', tone: 'receive' };
    case 'PARTIALLY_PAID':
      return { label: 'Partly paid', tone: 'pay' };
    case 'UNPAID':
      return { label: 'Unpaid', tone: 'pay' };
    case 'DRAFT':
      return { label: 'Draft', tone: 'muted' };
  }
  if (transaction.type === 'CREDIT_NOTE') return { label: 'Issued', tone: 'brand' };
  return Number(transaction.balance) ? { label: 'Unpaid', tone: 'pay' } : { label: 'Paid', tone: 'receive' };
}

function transactionHref(transaction: PartyTransaction) {
  if (transaction.invoiceId) return `/invoices/${transaction.invoiceId}`;
  if (transaction.type === 'CREDIT_NOTE') return `/documents/${transaction.id}`;
  return undefined;
}

export type PartyDetailsViewProps = {
  /** Parties after search and group filter. */
  parties: Party[];
  selectedId: string;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (id: string) => void;
  loading: boolean;
  error: string;
  onRetry: () => void;

  showGroups: boolean;
  groupFilter: string;
  groupOptions: Array<[string, string]>;
  onGroupFilter: (value: string) => void;
  groupLabel: (party: Party | null) => string | undefined;

  party: Party | null;
  ledger: PartyLedger | null;
  detailLoading: boolean;
  detailError: string;
  onRetryDetail: () => void;

  canDelete: boolean;
  deleting: boolean;
  hasWhatsApp: boolean;
  onAddParty: () => void;
  onAddGroup: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddSale: () => void;
  onWhatsApp: () => void;
  onEmail: () => void;
  onSms: () => void;
  onExport: () => void;
  transactionActions: (transaction: PartyTransaction) => Array<RowAction | false | undefined>;
  transactionLabel: (transaction: PartyTransaction) => string;
};

export default function PartyDetailsView(props: PartyDetailsViewProps) {
  const { parties, party, ledger } = props;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Party Details"
        action={
          <div className={styles.headerActions}>
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
              onClick={props.onAddGroup}
            >
              <FolderPlus size={16} /> Add Party Group
            </button>
            <button
              type="button"
              className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
              onClick={props.onAddParty}
            >
              <Plus size={16} /> Add Party
            </button>
          </div>
        }
      />

      <div className={styles.workspace}>
        {/* ============================== PARTY LIST ============================== */}
        <aside className={styles.list} aria-label="Parties">
          <div className={styles.listTools}>
            <label className={styles.search}>
              <Search size={16} aria-hidden="true" />
              <input
                value={props.search}
                onChange={(event) => props.onSearch(event.target.value)}
                placeholder="Search parties"
                aria-label="Search parties"
              />
            </label>
            {props.showGroups && (
              <select
                aria-label="Filter by party group"
                className={styles.select}
                value={props.groupFilter}
                onChange={(event) => props.onGroupFilter(event.target.value)}
              >
                <option value="">All groups</option>
                <option value="ungrouped">No group</option>
                {props.groupFilter &&
                  props.groupFilter !== 'ungrouped' &&
                  !props.groupOptions.some(([id]) => id === props.groupFilter) && (
                    <option value={props.groupFilter}>Selected group (no parties)</option>
                  )}
                {props.groupOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className={styles.listRows}>
            {props.loading ? (
              <LoadingState label="Loading parties..." />
            ) : props.error ? (
              <ErrorState message={props.error} onRetry={props.onRetry} />
            ) : parties.length ? (
              <ul>
                {parties.map((entry) => {
                  const balance = Number(entry.balanceDue ?? 0);
                  const state = balanceState(balance);
                  const selected = entry.id === props.selectedId;
                  const meta = [entry.code, props.showGroups ? props.groupLabel(entry) : undefined]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className={styles.row}
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => props.onSelect(entry.id)}
                      >
                        <span className={styles.rowAvatar} aria-hidden="true">
                          {initials(entry.name)}
                        </span>
                        <span className={styles.rowText}>
                          <span className={styles.rowName}>{entry.name}</span>
                          {meta && <span className={styles.rowMeta}>{meta}</span>}
                        </span>
                        <span className={styles.rowAmount}>
                          <span>{formatCurrency(Math.abs(balance))}</span>
                          <small>
                            <i data-tone={state.tone} aria-hidden="true" />
                            {state.label}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className={styles.listEmpty}>
                <span className={styles.emptyIcon}>
                  <Users size={20} aria-hidden="true" />
                </span>
                <p>{props.search || props.groupFilter ? 'No matching parties' : 'No parties yet'}</p>
                <small>
                  {props.search || props.groupFilter
                    ? 'Try a different search or group.'
                    : 'Add your first customer to start billing.'}
                </small>
                {!props.search && !props.groupFilter && (
                  <button
                    type="button"
                    className="btn-primary mt-3 inline-flex items-center gap-2"
                    onClick={props.onAddParty}
                  >
                    <Plus size={15} /> Add Party
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* ============================== DETAILS ============================== */}
        <section className={styles.detail} aria-label="Party details">
          {props.detailLoading && !party ? (
            <div className={styles.panel}>
              <LoadingState label="Loading party details..." />
            </div>
          ) : props.detailError ? (
            <div className={styles.panel}>
              <ErrorState message={props.detailError} onRetry={props.onRetryDetail} />
            </div>
          ) : party ? (
            <PartyDetail {...props} party={party} ledger={ledger} />
          ) : (
            <div className={`${styles.panel} ${styles.placeholder}`}>
              <span className={styles.emptyIcon}>
                <UserRound size={22} aria-hidden="true" />
              </span>
              <p>Select a party</p>
              <small>Choose a customer from the list to see their profile, balance and transactions.</small>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ========================================================================== */
/* DETAIL                                                                     */
/* ========================================================================== */

function PartyDetail(props: PartyDetailsViewProps & { party: Party }) {
  const { party, ledger } = props;
  const [query, setQuery] = usePageState('PartyDetails.transactionSearch', '');
  const [showFacts, setShowFacts] = useStoredToggle('partyDetails.contactOpen');
  const [showSummary, setShowSummary] = useStoredToggle('partyDetails.summaryOpen');
  const factsId = useId();
  const summaryId = useId();
  const [typeFilter, setTypeFilter] = usePageState<TypeFilter>('PartyDetails.transactionType', 'ALL');

  const transactions = useMemo(() => ledger?.transactions ?? [], [ledger]);
  const counts = useMemo(() => {
    const result = new Map<PartyTransaction['type'], number>();
    for (const entry of transactions) result.set(entry.type, (result.get(entry.type) ?? 0) + 1);
    return result;
  }, [transactions]);
  const activeType = typeFilter !== 'ALL' && !counts.get(typeFilter) ? 'ALL' : typeFilter;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return transactions.filter((entry) => {
      if (activeType !== 'ALL' && entry.type !== activeType) return false;
      if (!needle) return true;
      return [
        entry.number,
        TYPE_META[entry.type]?.label,
        formatDate(entry.date),
        formatCurrency(Math.abs(Number(entry.amount))),
        transactionStatus(entry).label,
      ].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [transactions, activeType, query]);

  const summary = ledger?.summary;
  const balance = Number(summary?.balanceDue ?? party.balanceDue ?? 0);
  const billed = Number(summary?.totalBilled ?? party.totalBilled ?? 0);
  const received = Number(summary?.totalReceived ?? party.totalReceived ?? 0);
  const creditLimit = Number(summary?.creditLimit ?? party.creditLimit ?? 0);
  const creditAvailable = Number(summary?.creditAvailable ?? party.creditAvailable ?? 0);
  const collected = billed > 0 ? Math.min(100, Math.max(0, (received / billed) * 100)) : 0;
  const creditUsed =
    creditLimit > 0 ? Math.min(100, Math.max(0, ((creditLimit - creditAvailable) / creditLimit) * 100)) : 0;
  const state = balanceState(balance);
  const registered = Boolean(party.gstin);
  const group = props.showGroups ? props.groupLabel(party) : undefined;
  const whatsapp = party.whatsappNumber && party.whatsappNumber !== party.phone ? party.whatsappNumber : undefined;

  return (
    <div className={styles.detailScroll}>
      {/* ------------------------------ PROFILE ------------------------------ */}
      <article className={`${styles.panel} ${styles.profile}`}>
        <div className={styles.profileTop}>
          <div className={styles.identity}>
            <span className={`${styles.avatar} bg-[#2348c8]`} aria-hidden="true">
              {initials(party.name)}
            </span>
            <div className={styles.identityText}>
              <div className={styles.nameRow}>
                <h2>{party.name}</h2>
                <button
                  type="button"
                  className={styles.miniButton}
                  onClick={props.onEdit}
                  aria-label="Edit party"
                  title="Edit party"
                >
                  <Pencil size={14} />
                </button>
                {props.canDelete && (
                  <button
                    type="button"
                    className={styles.miniButton}
                    data-tone="danger"
                    disabled={props.deleting}
                    onClick={props.onDelete}
                    aria-label="Delete party"
                    title="Delete party"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <div className={styles.badges}>
                {party.code && (
                  <span className={styles.badge} data-kind="code">
                    {party.code}
                  </span>
                )}
                {group && (
                  <span className={styles.badge} data-tone="brand">
                    <Users size={12} aria-hidden="true" /> {group}
                  </span>
                )}
                <span className={styles.badge} data-tone={registered ? 'receive' : 'muted'}>
                  {registered ? (
                    <BadgeCheck size={12} aria-hidden="true" />
                  ) : (
                    <ShieldCheck size={12} aria-hidden="true" />
                  )}
                  {registered ? 'GST Registered' : 'Unregistered'}
                </span>
                {party.createdAt && (
                  <span className={styles.badge} data-tone="muted">
                    <CalendarDays size={12} aria-hidden="true" /> Since {formatDate(party.createdAt)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className={styles.profileActions}>
            <div className={styles.contactButtons}>
              <button
                type="button"
                className={styles.contactButton}
                data-tone="whatsapp"
                disabled={!props.hasWhatsApp}
                onClick={props.onWhatsApp}
                aria-label="Message on WhatsApp"
                title="WhatsApp"
              >
                <WhatsAppIcon size={17} />
              </button>
              <button
                type="button"
                className={styles.contactButton}
                data-tone="brand"
                disabled={!party.phone}
                onClick={props.onSms}
                aria-label="Send SMS"
                title="SMS"
              >
                <MessageSquareText size={17} />
              </button>
              <button
                type="button"
                className={styles.contactButton}
                data-tone="email"
                disabled={!party.email}
                onClick={props.onEmail}
                aria-label="Send email"
                title="Email"
              >
                <Mail size={17} />
              </button>
            </div>
          </div>
        </div>

        <div className={styles.toggleRow}>
          <button
            type="button"
            className={styles.factsToggle}
            aria-expanded={showFacts}
            aria-controls={factsId}
            onClick={() => setShowFacts(!showFacts)}
          >
            <span className={styles.factsToggleIcon} aria-hidden="true">
              <ContactRound size={15} />
            </span>
            <span className={styles.factsToggleText}>Contact details</span>
            <span className={styles.factsToggleAction} aria-hidden="true">
              <ChevronDown size={15} />
            </span>
          </button>
          <button
            type="button"
            className={styles.factsToggle}
            aria-expanded={showSummary}
            aria-controls={summaryId}
            onClick={() => setShowSummary(!showSummary)}
          >
            <span className={styles.factsToggleIcon} aria-hidden="true">
              <WalletCards size={15} />
            </span>
            <span className={styles.factsToggleText}>Account summary</span>
            <span className={styles.factsToggleAction} aria-hidden="true">
              <ChevronDown size={15} />
            </span>
          </button>
        </div>

        <div className={styles.factsPanel} data-open={showFacts || undefined} inert={!showFacts}>
          <dl className={styles.facts} id={factsId}>
            <Fact
              icon={Phone}
              label="Phone"
              value={party.phone}
              href={party.phone ? `tel:${party.phone}` : undefined}
            />
            {whatsapp && <Fact icon={MessageSquareText} label="WhatsApp" value={whatsapp} />}
            <Fact
              icon={Mail}
              label="Email"
              value={party.email}
              href={party.email ? `mailto:${party.email}` : undefined}
            />
            <Fact
              icon={BadgeCheck}
              label="GSTIN"
              value={party.gstin}
              note={party.gstType ? GST_TYPE_LABELS[party.gstType] : undefined}
              mono
            />
            <Fact icon={UserRound} label="Billing Name" value={party.billingName} />
            <Fact icon={MapPin} label="Billing Address" value={party.billingAddr} wrap />
            {party.shippingAddr && party.shippingAddr !== party.billingAddr && (
              <Fact icon={Truck} label="Shipping Address" value={party.shippingAddr} wrap />
            )}
          </dl>
        </div>

        <div className={styles.factsPanel} data-open={showSummary || undefined} inert={!showSummary}>
          <div className={styles.metricsWrap} id={summaryId}>
            <div className={styles.metrics}>
              <Metric
                icon={WalletCards}
                tone={state.tone}
                label={balance < 0 ? 'Balance to pay' : 'Balance due'}
                value={formatCurrency(Math.abs(balance))}
                note={balance === 0 ? 'Account is settled' : state.label}
                featured
              />
              <Metric
                icon={ReceiptText}
                tone="brand"
                label="Total Sales"
                value={formatCurrency(billed)}
                note="Billed to this party"
              />
              <Metric
                icon={IndianRupee}
                tone="receive"
                label="Received"
                value={formatCurrency(received)}
                note={billed > 0 ? `${Math.round(collected)}% collected` : 'No sales yet'}
              >
                {billed > 0 && (
                  <Meter tone="receive" share={collected} label={`${Math.round(collected)}% of sales collected`} />
                )}
              </Metric>
              <Metric
                icon={ShieldCheck}
                tone={creditLimit > 0 && creditAvailable <= 0 ? 'danger' : 'brand'}
                label="Credit Available"
                value={creditLimit > 0 ? formatCurrency(creditAvailable) : 'No limit'}
                note={creditLimit > 0 ? `of ${formatCurrency(creditLimit)} limit` : 'Credit limit not set'}
              >
                {creditLimit > 0 && (
                  <Meter
                    tone={creditUsed >= 90 ? 'danger' : 'pay'}
                    share={creditUsed}
                    label={`${Math.round(creditUsed)}% of credit limit used`}
                  />
                )}
              </Metric>
            </div>
          </div>
        </div>
      </article>

      {/* ------------------------------ TRANSACTIONS ------------------------------ */}
      <article className={`${styles.panel} ${styles.transactions}`}>
        <header className={styles.txHeader}>
          <div className={styles.txTitle}>
            <h3>Transactions</h3>
            <span className={styles.count}>{transactions.length}</span>
          </div>
          <div className={styles.txTools}>
            <label className={`${styles.search} ${styles.txSearch}`}>
              <Search size={15} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search transactions"
                aria-label="Search transactions"
              />
            </label>
            <button
              type="button"
              className={styles.toolButton}
              onClick={(event) =>
                void printTableNear(event.currentTarget, 'Party Statement', [
                  ['Party', party.name],
                  ['Phone', party.phone],
                  ['GSTIN', party.gstin],
                ])
              }
              aria-label="Print statement"
              title="Print statement"
            >
              <Printer size={16} />
            </button>
            <button
              type="button"
              className={styles.toolButton}
              data-tone="receive"
              disabled={!transactions.length}
              onClick={props.onExport}
              aria-label="Export to Excel (CSV)"
              title="Export to Excel (CSV)"
            >
              <FileSpreadsheet size={16} />
            </button>
          </div>
        </header>

        {transactions.length > 0 && (
          <div className={styles.chips} role="group" aria-label="Filter by type">
            <button type="button" aria-pressed={activeType === 'ALL'} onClick={() => setTypeFilter('ALL')}>
              All <span>{transactions.length}</span>
            </button>
            {TYPE_ORDER.filter((type) => counts.get(type)).map((type) => (
              <button key={type} type="button" aria-pressed={activeType === type} onClick={() => setTypeFilter(type)}>
                <i data-tone={TYPE_META[type].tone} aria-hidden="true" />
                {TYPE_META[type].plural} <span>{counts.get(type)}</span>
              </button>
            ))}
          </div>
        )}

        <div className={styles.txScroll}>
          {visible.length ? (
            <table className={styles.table}>
              <caption className="sr-only">Transactions for {party.name}</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Number</th>
                  <th scope="col">Type</th>
                  <th scope="col" className={styles.num}>
                    Amount
                  </th>
                  <th scope="col" className={styles.num}>
                    Balance
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col" className={styles.actionsCol}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((entry) => {
                  const meta = TYPE_META[entry.type] ?? {
                    label: entry.type.replaceAll('_', ' '),
                    tone: 'muted' as Tone,
                    icon: ReceiptText,
                  };
                  const status = transactionStatus(entry);
                  const href = transactionHref(entry);
                  const TypeIcon = meta.icon;
                  return (
                    <tr key={`${entry.type}-${entry.id}`} data-cancelled={entry.status === 'CANCELLED' || undefined}>
                      <td className={styles.date}>{formatDate(entry.date)}</td>
                      <td className={styles.number}>{href ? <Link href={href}>{entry.number}</Link> : entry.number}</td>
                      <td className={styles.typeCell}>
                        <span className={styles.type}>
                          <span className={styles.typeIcon} data-tone={meta.tone} aria-hidden="true">
                            <TypeIcon size={13} />
                          </span>
                          {meta.label}
                        </span>
                      </td>
                      <td className={`${styles.num} ${styles.amountCell}`} data-label="Amount">
                        {formatCurrency(Math.abs(Number(entry.amount)))}
                      </td>
                      <td className={`${styles.num} ${styles.balance}`} data-label="Balance">
                        {formatCurrency(Number(entry.balance))}
                      </td>
                      <td className={styles.statusCell}>
                        <span className={styles.status} data-tone={status.tone}>
                          {status.label}
                        </span>
                      </td>
                      <td className={styles.actionsCol}>
                        <div className="reference-row-actions flex justify-end">
                          <RowActions
                            label={`Actions for ${props.transactionLabel(entry)} ${entry.number}`}
                            actions={props.transactionActions(entry)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className={styles.txEmpty}>
              <span className={styles.emptyIcon}>
                <ReceiptText size={20} aria-hidden="true" />
              </span>
              <p>{transactions.length ? 'No matching transactions' : 'No transactions yet'}</p>
              <small>
                {transactions.length
                  ? 'Try a different search or type.'
                  : 'Invoices, payments and credit notes for this party will appear here.'}
              </small>
              {!transactions.length && (
                <button
                  type="button"
                  className="btn-primary mt-3 inline-flex items-center gap-2"
                  onClick={props.onAddSale}
                >
                  <Plus size={15} /> Add Sale
                </button>
              )}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}

/* ========================================================================== */
/* PIECES                                                                     */
/* ========================================================================== */

function Fact({
  icon: Icon,
  label,
  value,
  note,
  href,
  wrap,
  mono,
}: {
  icon: LucideIcon;
  label: string;
  value?: string | null;
  note?: string;
  href?: string;
  /** Multi-line values (addresses) wrap; everything else stays on one line with the full text on hover. */
  wrap?: boolean;
  mono?: boolean;
}) {
  return (
    <div className={styles.fact}>
      <span className={styles.factIcon} aria-hidden="true">
        <Icon size={15} />
      </span>
      <div className={styles.factText}>
        <dt>{label}</dt>
        <dd
          data-mono={(mono && value) || undefined}
          data-wrap={wrap || undefined}
          title={!wrap && value ? value : undefined}
        >
          {value ? href ? <a href={href}>{value}</a> : value : <span className={styles.missing}>Not added</span>}
        </dd>
        {note && value && <dd className={styles.factNote}>{note}</dd>}
      </div>
    </div>
  );
}

function Metric({
  icon: Icon,
  tone,
  label,
  value,
  note,
  featured,
  children,
}: {
  icon: LucideIcon;
  tone: Tone;
  label: string;
  value: string;
  note: string;
  featured?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={styles.metric} data-featured={featured || undefined} data-tone={tone}>
      <div className={styles.metricHead}>
        <span className={styles.metricIcon} data-tone={tone} aria-hidden="true">
          <Icon size={16} />
        </span>
        <span>{label}</span>
      </div>
      <strong className={styles.metricValue} title={value}>
        {value}
      </strong>
      <small className={styles.metricNote}>{note}</small>
      {children}
    </div>
  );
}

function Meter({ tone, share, label }: { tone: Tone; share: number; label: string }) {
  return (
    <span className={styles.meter} data-tone={tone} role="img" aria-label={label} title={label}>
      <span style={{ width: `${share > 0 ? Math.max(share, 2) : 0}%` }} />
    </span>
  );
}
