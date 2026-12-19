'use client';
import { softTile, TILE_CARD } from '@/lib/uiTone';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CalendarDays, Check, Copy, X, Eye, EyeOff, FileSpreadsheet, Landmark, Loader2, Pencil, Plus,
  Printer, Repeat, Search, Star, Trash2, WalletCards, type LucideIcon,
} from 'lucide-react';
import ConfirmDialog from '../ConfirmDialog';
import Modal from '../Modal';
import { MenuButton, Popover } from '../PopoverMenu';
import RowActions from '../RowActions';
import { EmptyState, ErrorState, LoadingState } from '../ContentState';
import { toast } from '../ToastProvider';
import { api, getAllPages, getApiError, getCurrentUser } from '@/lib/api';
import { localDate } from '@/lib/business-report';
import { sumMoney } from '@/lib/billing';
import { compareCashTransactions } from '@/lib/cash-ledger';
import { formatCurrency, formatDate } from '@/lib/format';
import { printTableNear } from '@/lib/printSheet';
import { usePageState } from '@/lib/navigation';
import { dayInRange, PERIOD_OPTIONS, periodRange, type Period } from '@/lib/periods';
import { transactionDate, transactionType, useBankTransactionActions, type BankTransaction } from './BankTransactionActions';

/*
 * Solid colours only: the app theme turns gradients in the main area white and forces text black, except on
 * the filled backgrounds it lists (the royal `bg-[#2348c8]` used here is one of them). Colour is carried by
 * backgrounds and icons, not text.
 */

type Account = {
  id: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  upiId?: string;
  branch?: string;
  accountType?: string;
  primary?: boolean;
  openingBalance?: number | string;
  balance: number;
};
type Flow = 'ALL' | 'IN' | 'OUT';
type Move = 'deposit' | 'withdraw' | 'transfer';

const ACCOUNT_TYPES: Record<string, string> = { CURRENT: 'Current', SAVINGS: 'Savings', CASH_CREDIT: 'Cash credit', OVERDRAFT: 'Overdraft' };
const last4 = (number: string) => number.slice(-4);
const masked = (number: string) => `•••• ${last4(number)}`;

/** Banks: every bank account with its balance, the selected account's details and its transactions. */
export default function BankAccountsWorkspace({ onAdd, onEdit, onDeleted, version }: {
  onAdd?: () => void;
  onEdit?: (id: string) => void;
  /** An account was deleted or made primary: the page reloads its own copy of the accounts. */
  onDeleted?: () => void;
  /** Changes when the page saves an account, so the list reloads. */
  version?: string;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = usePageState('BankAccounts.selected', '');
  const [accountQuery, setAccountQuery] = useState('');
  const [canWrite, setCanWrite] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  /** Account being made primary (the change-primary button shows a spinner meanwhile). */
  const [makingPrimary, setMakingPrimary] = useState('');

  const [entries, setEntries] = useState<BankTransaction[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = usePageState('BankAccounts.search', '');
  const [flow, setFlow] = useState<Flow>('ALL');
  const [period, setPeriod] = usePageState<Period>('BankAccounts.period', 'ALL');
  const [from, setFrom] = usePageState('BankAccounts.from', '');
  const [to, setTo] = usePageState('BankAccounts.to', '');

  // Fill in a preset's dates in the browser (the server's "today" can be another day than the user's).
  useEffect(() => {
    if (period === 'ALL' || period === 'CUSTOM' || from || to) return;
    const range = periodRange(period);
    setFrom(range.from);
    setTo(range.to);
  }, [period, from, to, setFrom, setTo]);

  function choosePeriod(next: Period) {
    setPeriod(next);
    if (next === 'CUSTOM') return;
    const range = periodRange(next);
    setFrom(range.from);
    setTo(range.to);
  }
  const periodLabel = period === 'ALL'
    ? 'All time'
    : period === 'CUSTOM'
      ? [from && formatDate(from), to && formatDate(to)].filter(Boolean).join(' – ') || 'Custom'
      : PERIOD_OPTIONS.find(([value]) => value === period)?.[1] ?? '';

  const [showNumber, setShowNumber] = useState(false);
  const [move, setMove] = useState<Move | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setAccounts((await getAllPages<Account>('/accounts')).data);
    } catch (loadError) {
      setError(getApiError(loadError, 'Could not load bank accounts.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAccounts(); }, [loadAccounts, version]);
  useEffect(() => {
    void getCurrentUser().then((user) => {
      const role = user?.role ?? '';
      setCanWrite(['SUPER_ADMIN', 'OWNER', 'ACCOUNTANT'].includes(role));
      setIsOwner(['SUPER_ADMIN', 'OWNER'].includes(role));
    }).catch(() => undefined);
  }, []);

  const account = accounts.find(({ id }) => id === selected) ?? accounts.find(({ primary }) => primary) ?? accounts[0];
  const activeId = account?.id ?? '';

  useEffect(() => {
    if (!activeId) { setEntries([]); return; }
    let active = true;
    setDetailLoading(true);
    setDetailError('');
    void (async () => {
      try {
        const all: BankTransaction[] = [];
        for (let offset = 0; ; offset += 100) {
          const { data } = await api.get<{ rows: BankTransaction[]; balance: number }>(`/accounts/${activeId}/transactions`, { params: { limit: 100, offset } });
          if (!Array.isArray(data.rows)) throw new Error('Invalid account response');
          all.push(...data.rows);
          if (data.rows.length < 100) break;
        }
        if (active) setEntries(all);
      } catch (loadError) {
        if (active) setDetailError(getApiError(loadError, 'Could not load transactions.'));
      } finally {
        if (active) setDetailLoading(false);
      }
    })();
    return () => { active = false; };
  }, [activeId, reloadKey]);

  /** After a transaction changes: balances and the transaction list both move. */
  const refresh = useCallback(() => { void loadAccounts(); setReloadKey((key) => key + 1); }, [loadAccounts]);
  const { actionsFor, dialogs } = useBankTransactionActions({ canWrite, isOwner, onChanged: refresh });

  const totalBalance = sumMoney(accounts.map(({ balance }) => Number(balance) || 0));
  const primary = accounts.find(({ primary: isPrimary }) => isPrimary);
  const shownAccounts = useMemo(() => {
    const term = accountQuery.trim().toLowerCase();
    return accounts.filter((entry) => !term || [entry.bankName, entry.accountHolder, entry.accountNumber, entry.ifsc, entry.branch].some((value) => value?.toLowerCase().includes(term)));
  }, [accounts, accountQuery]);

  const moneyIn = sumMoney(entries.filter((row) => Number(row.amount) > 0).map((row) => Number(row.amount)));
  const moneyOut = sumMoney(entries.filter((row) => Number(row.amount) < 0).map((row) => -Number(row.amount)));
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return entries
      .filter((row) => {
        const amount = Number(row.amount);
        return (flow === 'ALL' || (flow === 'IN' ? amount > 0 : amount < 0))
          && dayInRange(transactionDate(row).slice(0, 10), from, to)
          && (!term || [transactionType(row), row.name, row.number, row.reference, formatDate(transactionDate(row)), String(Math.abs(amount))].some((value) => value?.toLowerCase().includes(term)));
      })
      .sort((a, b) => compareCashTransactions(a, b, true));
  }, [entries, search, flow, from, to]);

  function exportCsv() {
    if (!account) return;
    const table = [['Date', 'Name', 'Type', 'Money in', 'Money out'], ...rows.map((row) => {
      const amount = Number(row.amount);
      return [formatDate(transactionDate(row)), row.name, transactionType(row), amount > 0 ? amount.toFixed(2) : '', amount < 0 ? (-amount).toFixed(2) : ''];
    })];
    const data = table.map((line) => line.map((value) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`﻿${data}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${account.bankName} ${last4(account.accountNumber)} transactions.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** The server keeps one primary account per branch: saving this one as primary clears the others. */
  async function makePrimary(target: Account) {
    if (makingPrimary || target.primary) return;
    setMakingPrimary(target.id);
    try {
      await api.patch(`/accounts/${target.id}`, {
        accountHolder: target.accountHolder,
        bankName: target.bankName,
        accountNumber: target.accountNumber,
        ifsc: target.ifsc,
        branch: target.branch ?? '',
        accountType: target.accountType || 'CURRENT',
        upiId: target.upiId ?? '',
        openingBalance: Number(target.openingBalance ?? 0),
        primary: true,
      });
      toast.success('Primary account changed', { description: `${target.bankName} · ${last4(target.accountNumber)}` });
      onDeleted?.();
      await loadAccounts();
    } catch (saveError) {
      toast.error(getApiError(saveError, 'Could not change the primary account.'));
    } finally {
      setMakingPrimary('');
    }
  }

  async function removeBank() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await api.delete(`/accounts/${deleting.id}`);
      toast.success('Bank account removed', { description: deleting.bankName });
      setDeleting(null);
      setSelected('');
      onDeleted?.();
      await loadAccounts();
    } catch (deleteError) {
      toast.error(getApiError(deleteError, 'Could not remove this bank account.'));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="min-w-0 space-y-4">
      {/* Header */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Landmark size={24} /></span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">Bank Accounts</h1>
            <p className="mt-0.5 text-xs">Balances, account details and every deposit, withdrawal and payment through your banks.</p>
          </div>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!account} onClick={() => setMove('deposit')} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold transition hover:bg-slate-50 disabled:opacity-50">
              <ArrowLeftRight aria-hidden="true" size={16} className="text-[#2348c8]" /> Deposit / Withdraw
            </button>
            <button type="button" onClick={onAdd} className="btn-primary inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-bold">
              <Plus aria-hidden="true" size={16} /> Add Bank
            </button>
          </div>
        )}
      </section>

      {loading && !accounts.length ? <section className="card"><LoadingState label="Loading bank accounts..." /></section>
        : error ? <section className="card"><ErrorState message={error} onRetry={() => void loadAccounts()} /></section>
        : !accounts.length ? (
          <section className="rounded-2xl border border-slate-200 bg-white py-6 shadow-sm">
            <EmptyState icon={Landmark} title="No bank accounts yet" description="Add the bank accounts you receive and make payments through, to track their balances here." />
            {canWrite && <div className="flex justify-center pb-2"><button type="button" onClick={onAdd} className="btn-primary inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-bold"><Plus aria-hidden="true" size={16} /> Add Bank</button></div>}
          </section>
        ) : (
          <>
            {/* Summary */}
            <section className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3" aria-label="Bank summary">
              <Figure icon={WalletCards} label="Total bank balance" value={formatCurrency(totalBalance)} tile="bg-emerald-600" />
              <Figure icon={Landmark} label="Bank accounts" value={accounts.length.toLocaleString('en-IN')} tile="bg-[#2348c8]" />
              <Figure
                icon={Star}
                label="Primary account"
                value={primary ? `${primary.bankName} · ${last4(primary.accountNumber)}` : 'Not set'}
                tile="bg-amber-500"
                action={canWrite && accounts.length > 0 && (
                  <Popover
                    label="Change primary account"
                    align="right"
                    trigger={() => (
                      <span title="Change primary account" className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-white hover:bg-amber-100">
                        {makingPrimary ? <Loader2 size={14} className="animate-spin text-amber-600" /> : <Repeat size={14} className="text-amber-600" />}
                      </span>
                    )}
                  >
                    {(close) => (
                      <div role="menu" className="w-64 py-1">
                        <p className="px-3 pb-1 pt-1.5 text-micro font-bold uppercase tracking-wider">Make primary</p>
                        {accounts.map((entry) => (
                          <MenuButton
                            key={entry.id}
                            icon={entry.primary ? <Check size={15} className="text-emerald-600" /> : <Star size={15} className="text-amber-500" />}
                            onClick={() => { close(); void makePrimary(entry); }}
                          >
                            <span className="min-w-0 flex-1 truncate">{entry.bankName} · {last4(entry.accountNumber)}</span>
                          </MenuButton>
                        ))}
                      </div>
                    )}
                  </Popover>
                )}
              />
            </section>

            {/* Accounts */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-sm font-extrabold">Your accounts</h2>
                {accounts.length > 4 && (
                  <label className="relative w-full sm:w-64">
                    <span className="sr-only">Search bank accounts</span>
                    <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type="search" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Search bank, holder or number" value={accountQuery} onChange={(event) => setAccountQuery(event.target.value)} />
                  </label>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" role="listbox" aria-label="Bank accounts">
                {shownAccounts.map((entry) => {
                  const isActive = entry.id === activeId;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => setSelected(entry.id)}
                      className={`min-w-0 rounded-xl border p-3.5 text-left transition ${isActive ? 'border-[#2348c8] bg-blue-50 ring-2 ring-[#2348c8]/30' : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'}`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2348c8] text-sm font-bold text-white" aria-hidden="true">{entry.bankName.charAt(0).toUpperCase()}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <strong className="truncate text-sm">{entry.bankName}</strong>
                            {entry.primary && <Star size={12} className="shrink-0 fill-amber-400 text-amber-500" aria-label="Primary account" />}
                          </span>
                          <span className="block truncate font-mono text-caption">{masked(entry.accountNumber)}{entry.accountType ? ` · ${ACCOUNT_TYPES[entry.accountType] ?? entry.accountType}` : ''}</span>
                        </span>
                      </span>
                      <span className="mt-3 flex items-end justify-between gap-2">
                        <span className="text-micro font-bold uppercase tracking-wider">Balance</span>
                        <span className="flex items-center gap-1.5">
                          <span className={`h-2 w-2 rounded-full ${entry.balance < 0 ? 'bg-rose-500' : 'bg-emerald-500'}`} aria-hidden="true" />
                          <strong className="text-base tabular-nums">{formatCurrency(entry.balance)}</strong>
                        </span>
                      </span>
                    </button>
                  );
                })}
                {canWrite && !accountQuery && (
                  <button type="button" onClick={onAdd} className="flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 text-sm font-bold transition hover:border-blue-400 hover:bg-blue-50">
                    <Plus size={18} aria-hidden="true" className="text-[#2348c8]" /> Add bank account
                  </button>
                )}
                {!shownAccounts.length && <p className="col-span-full py-4 text-center text-sm">No bank accounts match your search.</p>}
              </div>
            </section>

            {account && (
              <>
                {/* Selected account */}
                <section className="grid gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
                  <div className="relative overflow-hidden rounded-2xl bg-[#2348c8] p-5 text-white shadow-sm">
                    <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full border-[28px] border-white/10" aria-hidden="true" />
                    <div className="relative flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-lg font-extrabold text-white">{account.bankName}</p>
                        <p className="truncate text-xs text-white">{[account.accountHolder, account.accountType && `${ACCOUNT_TYPES[account.accountType] ?? account.accountType} account`].filter(Boolean).join(' · ')}</p>
                      </div>
                      {account.primary && <span className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 text-micro font-bold text-white">Primary</span>}
                    </div>
                    <div className="relative mt-6 flex items-center gap-2">
                      <span className="font-mono text-lg tracking-[0.18em] text-white">{showNumber ? account.accountNumber : `•••• •••• ${last4(account.accountNumber)}`}</span>
                      <button type="button" onClick={() => setShowNumber(!showNumber)} aria-label={showNumber ? 'Hide account number' : 'Show account number'} className="rounded p-1 text-white hover:bg-white/15">{showNumber ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                      <CopyButton value={account.accountNumber} label="account number" light />
                    </div>
                    <div className="relative mt-5 flex items-end justify-between gap-3">
                      <div>
                        <p className="text-micro font-bold uppercase tracking-wider text-white">Current balance</p>
                        <p className="text-2xl font-extrabold tabular-nums text-white">{formatCurrency(account.balance)}</p>
                      </div>
                      <Landmark size={28} className="text-white/60" aria-hidden="true" />
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-extrabold">Account details</h2>
                      <div className="flex flex-wrap items-center gap-2">
                        {canWrite && (
                          <>
                            <button type="button" onClick={() => onEdit?.(account.id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold hover:bg-slate-50"><Pencil size={14} aria-hidden="true" className="text-[#2348c8]" /> Edit</button>
                            <button type="button" onClick={() => setMove('deposit')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold hover:bg-slate-50"><ArrowLeftRight size={14} aria-hidden="true" className="text-[#2348c8]" /> Deposit / Withdraw</button>
                          </>
                        )}
                        {isOwner && <button type="button" onClick={() => setDeleting(account)} aria-label={`Delete ${account.bankName}`} title="Delete bank" className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 hover:border-rose-200 hover:bg-rose-50"><Trash2 size={14} className="text-rose-600" /></button>}
                      </div>
                    </div>
                    <dl className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                      <Detail label="IFSC code" copy={account.ifsc}><span className="font-mono">{account.ifsc || '—'}</span></Detail>
                      <Detail label="Branch">{account.branch || '—'}</Detail>
                      <Detail label="UPI ID" copy={account.upiId}>{account.upiId || '—'}</Detail>
                      <Detail label="Account holder">{account.accountHolder || '—'}</Detail>
                    </dl>
                    <div className="mt-auto grid grid-cols-2 gap-2.5 pt-3">
                      <FlowStat icon={ArrowDownLeft} label="Money in" value={moneyIn} tone="in" />
                      <FlowStat icon={ArrowUpRight} label="Money out" value={moneyOut} tone="out" />
                    </div>
                  </div>
                </section>

                {/* Transactions */}
                <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <h2 className="text-sm font-extrabold">Transactions</h2>
                      <p className="text-caption">{rows.length} of {entries.length} · {account.bankName} {masked(account.accountNumber)} · {periodLabel} · newest first</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Show transactions">
                        {([['ALL', 'All'], ['IN', 'Money in'], ['OUT', 'Money out']] as const).map(([value, label]) => (
                          <button key={value} type="button" aria-pressed={flow === value} onClick={() => setFlow(value)} className={`h-8 rounded-md px-3 text-xs font-bold transition ${flow === value ? 'bg-[#2348c8] text-white' : 'hover:bg-slate-100'}`}>{label}</button>
                        ))}
                      </div>
                      <label className="relative w-full sm:w-56">
                        <span className="sr-only">Search transactions</span>
                        <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input type="search" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Search name, type or amount" value={search} onChange={(event) => setSearch(event.target.value)} />
                      </label>
                      <button type="button" onClick={exportCsv} aria-label="Export CSV" title="Export CSV" className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100"><FileSpreadsheet size={16} className="text-emerald-600" /></button>
                      <button type="button" onClick={(event) => void printTableNear(event.currentTarget, 'Bank Transactions', [['Account', `${account.bankName} ${masked(account.accountNumber)}`], ['Period', periodLabel]])} aria-label="Print transactions" title="Print" className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100"><Printer size={16} className="text-slate-600" /></button>
                    </div>
                  </div>

                  {/* Date range */}
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5">
                    <span className="inline-flex items-center gap-2 text-xs font-bold">
                      <CalendarDays size={16} className="text-[#2348c8]" aria-hidden="true" /> Date range
                    </span>
                    <div className="flex h-9 items-stretch overflow-hidden rounded-lg border border-slate-200 text-xs">
                      <label className="flex items-center bg-slate-100 px-2.5 font-bold">
                        <span className="sr-only">Period</span>
                        <select value={period} onChange={(event) => choosePeriod(event.target.value as Period)} className="bg-transparent font-bold outline-none">
                          {PERIOD_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      <span className="flex items-center bg-slate-50 px-2 font-semibold">Between</span>
                      <input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(event) => { setPeriod('CUSTOM'); setFrom(event.target.value); }} className="w-[8.5rem] px-2 outline-none" />
                      <span className="flex items-center px-1">to</span>
                      <input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(event) => { setPeriod('CUSTOM'); setTo(event.target.value); }} className="w-[8.5rem] px-2 outline-none" />
                    </div>
                    {period !== 'ALL' && (
                      <button type="button" onClick={() => choosePeriod('ALL')} className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold hover:bg-blue-50">
                        <X size={13} aria-hidden="true" className="text-[#2348c8]" /> Clear dates
                      </button>
                    )}
                    <span className="ml-auto text-xs">Showing <strong>{periodLabel}</strong></span>
                  </div>

                  {detailLoading ? <LoadingState label="Loading transactions..." />
                    : detailError ? <ErrorState message={detailError} onRetry={() => setReloadKey((key) => key + 1)} />
                    : !rows.length ? (
                      <p className="p-10 text-center text-sm">{!entries.length ? 'No transactions in this account yet.' : period !== 'ALL' ? `No transactions for ${periodLabel}. Try another date range.` : 'No transactions match your search or filter.'}</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[720px] text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-100 text-micro font-extrabold uppercase tracking-[0.08em]">
                              <th className="whitespace-nowrap px-4 py-2.5">Date</th>
                              <th className="px-3 py-2.5">Name</th>
                              <th className="px-3 py-2.5">Type</th>
                              <th className="px-3 py-2.5 text-right">Money in</th>
                              <th className="px-3 py-2.5 text-right">Money out</th>
                              <th className="w-12"><span className="sr-only">Actions</span></th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row) => {
                              const amount = Number(row.amount);
                              return (
                                <tr key={row.id} className="border-b border-slate-100 transition hover:bg-blue-50/60">
                                  <td className="whitespace-nowrap px-4 py-3">{formatDate(transactionDate(row))}</td>
                                  <td className="max-w-72 px-3 py-3">
                                    <span className="flex min-w-0 items-center gap-2.5">
                                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${amount < 0 ? 'bg-rose-50' : 'bg-emerald-50'}`} aria-hidden="true">
                                        {amount < 0 ? <ArrowUpRight size={14} className="text-rose-600" /> : <ArrowDownLeft size={14} className="text-emerald-600" />}
                                      </span>
                                      <span className="min-w-0">
                                        <strong className="block truncate font-bold">{row.name || '—'}</strong>
                                        {(row.number || row.reference) && <span className="block truncate text-caption">{[row.number, row.reference].filter(Boolean).join(' · ')}</span>}
                                      </span>
                                    </span>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-3"><span className="rounded-full bg-slate-100 px-2 py-1 text-micro font-bold">{transactionType(row)}</span></td>
                                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{amount > 0 ? formatCurrency(amount) : ''}</td>
                                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{amount < 0 ? formatCurrency(-amount) : ''}</td>
                                  <td className="px-1 text-center"><RowActions label={`Actions for ${transactionType(row)} ${row.name || 'transaction'}`} actions={actionsFor(row)} /></td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-slate-50 font-extrabold">
                              <td className="px-4 py-2.5" colSpan={3}>Total shown</td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatCurrency(sumMoney(rows.filter((row) => Number(row.amount) > 0).map((row) => Number(row.amount))))}</td>
                              <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatCurrency(sumMoney(rows.filter((row) => Number(row.amount) < 0).map((row) => -Number(row.amount))))}</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                </section>
              </>
            )}
          </>
        )}

      {move && account && <MoveMoneyDialog initial={move} account={account} accounts={accounts} onClose={() => setMove(null)} onSaved={() => { setMove(null); refresh(); }} />}
      {dialogs}
      {deleting && (
        <ConfirmDialog
          title="Delete this bank account?"
          message={`${deleting.bankName} ending in ${last4(deleting.accountNumber)} will be removed. A bank that already has transactions is kept for your records and cannot be deleted.`}
          confirmLabel="Delete bank"
          busy={deleteBusy}
          onCancel={() => { if (!deleteBusy) setDeleting(null); }}
          onConfirm={() => void removeBank()}
        />
      )}
    </div>
  );
}

function Figure({ icon: Icon, label, value, tile, action }: { icon: LucideIcon; label: string; value: string; tile: string; action?: ReactNode }) {
  return (
    <article className={`relative flex min-w-0 items-center gap-3 rounded-2xl border p-4 shadow-sm ${action ? 'pr-12' : ''} ${TILE_CARD}`}>
      {action && <div className="absolute right-3 top-3">{action}</div>}
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${softTile(tile)}`} aria-hidden="true"><Icon size={20} /></span>
      <div className="min-w-0">
        <p className="truncate text-caption font-bold uppercase tracking-wider">{label}</p>
        <p className="mt-0.5 truncate text-xl font-extrabold">{value}</p>
      </div>
    </article>
  );
}

function Detail({ label, copy, children }: { label: string; copy?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
      <dt className="text-micro font-bold uppercase tracking-wider">{label}</dt>
      <dd className="mt-0.5 flex min-w-0 items-center gap-1 text-sm font-semibold"><span className="truncate">{children}</span>{copy && <CopyButton value={copy} label={label} />}</dd>
    </div>
  );
}

function FlowStat({ icon: Icon, label, value, tone }: { icon: LucideIcon; label: string; value: number; tone: 'in' | 'out' }) {
  return (
    <div className={`flex min-w-0 items-center gap-2.5 rounded-xl border px-3 py-2.5 ${tone === 'in' ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone === 'in' ? 'bg-emerald-600' : 'bg-rose-600'}`} aria-hidden="true"><Icon size={16} className="text-white" /></span>
      <div className="min-w-0">
        <p className="text-micro font-bold uppercase tracking-wider">{label}</p>
        <p className="truncate text-base font-extrabold tabular-nums">{formatCurrency(value)}</p>
      </div>
    </div>
  );
}

function CopyButton({ value, label, light = false }: { value: string; label: string; light?: boolean }) {
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      className={`shrink-0 rounded p-1 ${light ? 'text-white hover:bg-white/15' : 'text-slate-400 hover:bg-slate-200 hover:text-[#2348c8]'}`}
      onClick={() => void navigator.clipboard?.writeText(value).then(() => toast.success(`Copied ${label}`), () => toast.error(`Could not copy the ${label}.`))}
    >
      <Copy size={14} />
    </button>
  );
}

/**
 * Deposit (cash into this bank), Withdraw (this bank to cash) or Transfer (this bank to another bank).
 * All three are one /accounts/transfers entry; an empty account id means Cash In Hand.
 */
function MoveMoneyDialog({ initial, account, accounts, onClose, onSaved }: { initial: Move; account: Account; accounts: Account[]; onClose: () => void; onSaved: () => void }) {
  const others = accounts.filter(({ id }) => id !== account.id);
  const [kind, setKind] = useState<Move>(initial);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localDate);
  const [toAccountId, setToAccountId] = useState(others[0]?.id ?? '');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(crypto.randomUUID());

  const value = Number(amount);
  const target = others.find(({ id }) => id === toAccountId);
  const summary = kind === 'deposit' ? `Cash In Hand → ${account.bankName}` : kind === 'withdraw' ? `${account.bankName} → Cash In Hand` : `${account.bankName} → ${target?.bankName ?? 'another bank'}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!(value > 0)) return setError('Enter an amount more than zero.');
    if (kind === 'transfer' && !target) return setError('Choose the bank to transfer to.');
    setSaving(true);
    setError('');
    try {
      await api.post('/accounts/transfers', {
        requestId: requestId.current,
        amount: Math.round(value * 100) / 100,
        date,
        fromAccountId: kind === 'deposit' ? undefined : account.id,
        toAccountId: kind === 'deposit' ? account.id : kind === 'transfer' ? toAccountId : undefined,
        notes: notes.trim() || undefined,
      });
      toast.success(kind === 'deposit' ? 'Deposit saved' : kind === 'withdraw' ? 'Withdrawal saved' : 'Transfer saved', { description: `${summary} · ${formatCurrency(value)}` });
      onSaved();
    } catch (saveError) {
      setError(getApiError(saveError, 'Could not save.'));
    } finally {
      setSaving(false);
    }
  }

  const tabs: Array<[Move, string, LucideIcon]> = [['deposit', 'Deposit', ArrowDownLeft], ['withdraw', 'Withdraw', ArrowUpRight], ...(others.length ? [['transfer', 'Transfer', ArrowLeftRight] as [Move, string, LucideIcon]] : [])];

  return (
    <Modal title="Deposit / Withdraw" onClose={() => { if (!saving) onClose(); }} size="lg">
      <form onSubmit={submit} className="space-y-5">
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} role="group" aria-label="What are you doing?">
          {tabs.map(([value, label, Icon]) => (
            <button key={value} type="button" aria-pressed={kind === value} onClick={() => { setKind(value); setError(''); }} className={`flex h-11 items-center justify-center gap-2 rounded-xl border text-sm font-bold transition ${kind === value ? 'border-[#2348c8] bg-[#2348c8] text-white' : 'border-slate-200 hover:bg-slate-50'}`}>
              <Icon size={16} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
        <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm font-semibold">{summary}</p>
        <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
          <label className="block"><span className="label">Amount *</span><input className="input-field" type="number" min="0" step="0.01" required autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
          <label className="block"><span className="label">Date *</span><input className="input-field" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
          {kind === 'transfer' && (
            <label className="block sm:col-span-2"><span className="label">To bank *</span>
              <select className="input-field" required value={toAccountId} onChange={(event) => setToAccountId(event.target.value)}>
                {others.map((entry) => <option key={entry.id} value={entry.id}>{entry.bankName} · {last4(entry.accountNumber)}</option>)}
              </select>
            </label>
          )}
          <label className="block sm:col-span-2"><span className="label">Description</span><input className="input-field" maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="e.g. Cash deposited at branch" /></label>
        </fieldset>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
        <footer className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" disabled={saving} className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary min-w-24">{saving ? 'Saving...' : 'Save'}</button>
        </footer>
      </form>
    </Modal>
  );
}
