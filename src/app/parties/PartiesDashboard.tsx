'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronRight, FolderOpen, FolderPlus, Plus, RefreshCw, Scale, Users } from 'lucide-react';
import { clearApiCache, getAllPages, getApiError, getCached } from '@/lib/api';
import { subtractMoney } from '@/lib/billing';
import { formatCurrency } from '@/lib/format';
import { buildPartyOverview } from '@/lib/party-dashboard';
import type { Party, PartyGroup } from '@/types';
import PageHeader from '@/components/PageHeader';
import { ErrorState, LoadingState } from '@/components/ContentState';
import AddPartyGroupModal from '@/components/parties/AddPartyGroupModal';
import styles from './PartiesDashboard.module.css';

type BalanceView = 'receive' | 'pay';
type Tone = 'brand' | 'receive' | 'pay' | 'muted';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const shareOf = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const shareLabel = (share: number) => (share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`);
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || '?';

function Metric({ tone, icon, label, value, note, children }: { tone: Tone; icon: ReactNode; label: string; value: ReactNode; note: ReactNode; children?: ReactNode }) {
  return <article className={styles.metric}>
    <div className={styles.metricHead}><span className={styles.metricIcon} data-tone={tone}>{icon}</span><p>{label}</p></div>
    <strong className={styles.metricValue}>{value}</strong>
    <small className={styles.metricNote}>{note}</small>
    {children}
  </article>;
}

function Meter({ tone, share, title }: { tone: Tone; share: number; title: string }) {
  return <span className={styles.meter} data-tone={tone} title={title}><span style={{ width: `${share > 0 ? Math.max(share, 2) : 0}%` }} /></span>;
}

export default function PartiesDashboard() {
  const [parties, setParties] = useState<Party[]>([]);
  const [groups, setGroups] = useState<PartyGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [partyError, setPartyError] = useState('');
  const [groupError, setGroupError] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);
  const [view, setView] = useState<BalanceView>('receive');
  const generation = useRef(0);

  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setPartyError(''); setGroupError('');
    const [partyResult, groupResult] = await Promise.allSettled([getAllPages<Party>('/parties'), getCached<PartyGroup[]>('/party-groups')]);
    if (request !== generation.current) return;
    if (partyResult.status === 'fulfilled') setParties(partyResult.value.data);
    else { setParties([]); setPartyError(getApiError(partyResult.reason, 'Could not load party details.')); }
    if (groupResult.status === 'fulfilled') setGroups(groupResult.value.data);
    else { setGroups([]); setGroupError(getApiError(groupResult.reason, 'Could not load party groups.')); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); return () => { generation.current += 1; }; }, [load]);

  const overview = useMemo(() => buildPartyOverview(parties, groups), [parties, groups]);
  const ready = !loading && !partyError;
  const show = (value: ReactNode) => (ready ? value : '—');
  const net = subtractMoney(overview.receivable, overview.payable);
  const grossBalance = overview.receivable + overview.payable;
  const receiveShare = shareOf(overview.receivable, grossBalance);
  const rows = view === 'receive' ? overview.outstanding : overview.payables;
  const rowTotal = view === 'receive' ? overview.receivable : overview.payable;
  const directionLabel = view === 'receive' ? 'to receive' : 'to pay';
  const visibleGroups = overview.groups.slice(0, 5);

  return <div className={styles.dashboard}>
    <PageHeader title="Parties dashboard" action={<div className={styles.actions}>
      <button type="button" className="btn-secondary inline-flex items-center gap-2 whitespace-nowrap" onClick={() => setAddingGroup(true)}><FolderPlus size={16} /> Add Party Group</button>
      <Link className="btn-primary inline-flex items-center gap-2 whitespace-nowrap" href="/parties/details?create=1"><Plus size={16} /> Add Party</Link>
    </div>} />

    <div className={styles.content}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarText}><h2>Overview</h2><p>Balances and groups across all your parties.</p></div>
        <nav className={styles.toolbarLinks} aria-label="Party pages">
          <Link href="/parties/details"><Users size={15} /> Party Details</Link>
          <Link href="/parties/groups"><FolderOpen size={15} /> Party Groups</Link>
          <button type="button" disabled={loading} onClick={() => { clearApiCache(); void load(); }}><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button>
        </nav>
      </div>

      <section className={styles.metrics} aria-label="Party overview">
        <Metric tone="brand" icon={<Users size={18} />} label="Total parties" value={show(overview.partyCount)} note={ready ? `${overview.ungroupedCount} without a group` : 'Loading parties'} />
        <Metric tone="receive" icon={<ArrowDownLeft size={18} />} label="To receive" value={show(formatCurrency(overview.receivable))} note={ready ? `From ${plural(overview.receivableCount, 'party', 'parties')}` : 'Outstanding party balances'} />
        <Metric tone="pay" icon={<ArrowUpRight size={18} />} label="To pay" value={show(formatCurrency(overview.payable))} note={ready ? `To ${plural(overview.payableCount, 'party', 'parties')}` : 'Payable party balances'} />
        <Metric tone="brand" icon={<Scale size={18} />} label="Net balance" value={show(formatCurrency(Math.abs(net)))} note={ready ? (net >= 0 ? 'Net amount to receive' : 'Net amount to pay') : 'Receivable minus payable'}>
          {ready && grossBalance > 0 && <div className={styles.split}>
            <div className={styles.splitBar} role="img" aria-label={`To receive ${shareLabel(receiveShare)}, to pay ${shareLabel(100 - receiveShare)} of all open balances`}>
              {overview.receivable > 0 && <span data-tone="receive" style={{ flexGrow: overview.receivable }} title={`To receive: ${formatCurrency(overview.receivable)} (${shareLabel(receiveShare)})`} />}
              {overview.payable > 0 && <span data-tone="pay" style={{ flexGrow: overview.payable }} title={`To pay: ${formatCurrency(overview.payable)} (${shareLabel(100 - receiveShare)})`} />}
            </div>
            <div className={styles.splitLegend}><span data-tone="receive">Receive {shareLabel(receiveShare)}</span><span data-tone="pay">Pay {shareLabel(100 - receiveShare)}</span></div>
          </div>}
        </Metric>
      </section>

      <div className={styles.main}>
        <section className={styles.panel} aria-labelledby="party-balances-heading">
          <header className={styles.panelHeader}>
            <div className={styles.panelTitle}><h2 id="party-balances-heading">Outstanding balances</h2><p>Top parties by open balance</p></div>
            <div className={styles.segmented} role="group" aria-label="Balance direction">
              <button type="button" aria-pressed={view === 'receive'} onClick={() => setView('receive')}>To receive{ready && <span>{overview.receivableCount}</span>}</button>
              <button type="button" aria-pressed={view === 'pay'} onClick={() => setView('pay')}>To pay{ready && <span>{overview.payableCount}</span>}</button>
            </div>
          </header>
          {loading ? <LoadingState label="Loading party balances..." /> : partyError ? <ErrorState message={partyError} onRetry={() => void load()} /> : rows.length ? <>
            <div className={styles.tableHead} aria-hidden="true"><span /><span>Party</span><span className={styles.phoneCell}>Phone</span><span className={styles.shareCell}>Share</span><span className={styles.amountHead}>Balance</span><span /></div>
            <ul className={styles.balanceRows}>
              {rows.map((party) => {
                const amount = Math.abs(Number(party.balanceDue) || 0);
                const share = shareOf(amount, rowTotal);
                return <li key={party.id}><Link href={'/parties/' + party.id} className={styles.balanceRow}>
                  <span className={styles.avatar} data-tone={view} aria-hidden="true">{initials(party.name)}</span>
                  <span className={styles.partyCell}><b>{party.name}</b><small>{[party.code, party.group || 'No group'].filter(Boolean).join(' · ')}</small></span>
                  <span className={styles.phoneCell}>{party.phone || '—'}</span>
                  <span className={styles.shareCell}><Meter tone={view} share={share} title={`${shareLabel(share)} of total ${directionLabel}`} /><small>{shareLabel(share)}</small></span>
                  <strong className={styles.amount}>{formatCurrency(amount)}</strong>
                  <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />
                </Link></li>;
              })}
            </ul>
          </> : <div className={styles.empty}><p>{parties.length ? `No parties with a balance ${directionLabel}.` : 'No parties yet. Add your first party to get started.'}</p>{!parties.length && <Link className={styles.textButton} href="/parties/details?create=1">Add Party <Plus size={14} /></Link>}</div>}
          <footer className={styles.panelFooter}><Link href="/parties/details">View all parties <ArrowRight size={14} /></Link></footer>
        </section>

        <section className={styles.panel} aria-labelledby="party-groups-heading">
          <header className={styles.panelHeader}>
            <div className={styles.panelTitle}><h2 id="party-groups-heading">Party groups{!loading && !groupError && <span className={styles.count}>{overview.groupCount}</span>}</h2><p>How your parties are organised</p></div>
            <Link href="/parties/groups" className={styles.headerLink}>Manage <ArrowRight size={14} /></Link>
          </header>
          {loading ? <LoadingState label="Loading party groups..." /> : groupError || partyError ? <ErrorState message={groupError || partyError} onRetry={() => void load()} /> : overview.groups.length || overview.ungroupedCount ? <ul className={styles.groupRows}>
            {visibleGroups.map((group) => {
              const share = shareOf(group.count, overview.partyCount);
              return <li key={group.id}><Link href={'/parties/details?group=' + encodeURIComponent(group.id)} className={styles.groupRow}>
                <span className={styles.groupMarker} aria-hidden="true"><FolderOpen size={16} /></span>
                <span className={styles.groupInfo}><span className={styles.groupLine}><b>{group.name}{group.code && <small> · {group.code}</small>}</b><small>{plural(group.count, 'party', 'parties')}</small></span><Meter tone="brand" share={share} title={`${shareLabel(share)} of all parties`} /></span>
                <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />
              </Link></li>;
            })}
            {overview.ungroupedCount > 0 && <li><Link href="/parties/details?group=ungrouped" className={styles.groupRow}>
              <span className={styles.groupMarker} data-tone="muted" aria-hidden="true"><Users size={16} /></span>
              <span className={styles.groupInfo}><span className={styles.groupLine}><b>Without a group</b><small>{plural(overview.ungroupedCount, 'party', 'parties')}</small></span><Meter tone="muted" share={shareOf(overview.ungroupedCount, overview.partyCount)} title={`${shareLabel(shareOf(overview.ungroupedCount, overview.partyCount))} of all parties`} /></span>
              <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />
            </Link></li>}
          </ul> : <div className={styles.empty}><p>No party groups yet.</p><button type="button" className={styles.textButton} onClick={() => setAddingGroup(true)}>Add Party Group <Plus size={14} /></button></div>}
          {!loading && !groupError && !partyError && overview.groups.length > visibleGroups.length && <footer className={styles.panelFooter}><Link href="/parties/groups">View all {overview.groupCount} groups <ArrowRight size={14} /></Link></footer>}
        </section>
      </div>
    </div>
    {addingGroup && <AddPartyGroupModal onClose={() => setAddingGroup(false)} onSaved={() => { setAddingGroup(false); void load(); }} />}
  </div>;
}
