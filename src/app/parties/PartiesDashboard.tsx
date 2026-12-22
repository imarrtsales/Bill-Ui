'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, CheckCircle2, ChevronRight, FolderOpen, FolderPlus, Plus, RefreshCw, Scale, UserRoundX, Users } from 'lucide-react';
import { clearApiCache, getAllPages, getApiError, getCached } from '@/lib/api';
import { subtractMoney } from '@/lib/billing';
import { formatCurrency } from '@/lib/format';
import { buildPartyOverview } from '@/lib/party-dashboard';
import type { Party, PartyGroup } from '@/types';
import { HeroButton, PremiumHero, StatCard, StatGrid, TilePanel, premiumKit } from '@/components/premium/PremiumKit';
import { ErrorState, LoadingState } from '@/components/ContentState';
import AddPartyGroupModal from '@/components/parties/AddPartyGroupModal';
import shared from '../sales/SalesOverview.module.css';
import styles from './PartiesDashboard.module.css';

type BalanceView = 'receive' | 'pay';
type Tone = 'brand' | 'receive' | 'pay' | 'muted';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const shareOf = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const shareLabel = (share: number) => (share > 0 && share < 1 ? '<1%' : `${Math.round(share)}%`);
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || '?';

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
  const settled = parties.length - overview.receivableCount - overview.payableCount;

  const pages = [
    { href: '/parties/details', label: 'Party Details', icon: Users, tone: 'royal', stat: show(overview.partyCount), note: overview.partyCount === 1 ? 'party' : 'parties', description: 'Every party with contact details, balances and transactions.' },
    { href: '/parties/groups', label: 'Party Groups', icon: FolderOpen, tone: 'green', stat: loading || groupError ? '—' : overview.groupCount, note: overview.groupCount === 1 ? 'group' : 'groups', description: 'Create groups, assign parties and manage membership.' },
    { href: '/parties/details?group=ungrouped', label: 'Without a group', icon: UserRoundX, tone: 'gold', stat: show(overview.ungroupedCount), note: overview.ungroupedCount === 1 ? 'party to sort' : 'parties to sort', description: 'Parties that are not in any group yet.' },
  ] as const;

  return <div className={`${shared.page} ${styles.dashboard} ${premiumKit}`}>
    <div className={shared.content}>
      <PremiumHero
        icon={Users}
        eyebrow="Parties overview"
        title="Parties dashboard"
        subtitle="Balances and groups across all your parties."
        actions={<>
          <HeroButton icon={RefreshCw} label="Refresh parties dashboard" iconOnly spin={loading} disabled={loading} onClick={() => { clearApiCache(); void load(); }} />
          <HeroButton icon={FolderPlus} label="Add Party Group" onClick={() => setAddingGroup(true)} />
          <Link className="btn-primary inline-flex items-center gap-2 whitespace-nowrap" href="/parties/details?create=1"><Plus size={16} aria-hidden="true" /> Add Party</Link>
        </>}
        facts={ready ? [
          { icon: ArrowDownLeft, label: 'To receive from', value: plural(overview.receivableCount, 'party', 'parties') },
          { icon: ArrowUpRight, label: 'To pay', value: plural(overview.payableCount, 'party', 'parties') },
          { icon: CheckCircle2, label: 'Settled', value: settled },
          { icon: FolderOpen, label: 'Groups', value: groupError ? '—' : overview.groupCount },
        ] : undefined}
      />

      <StatGrid label="Party overview">
        <StatCard tone="royal" icon={Users} label="Total parties" metric="parties" value={show(overview.partyCount)} note={ready ? `${overview.ungroupedCount} without a group · ${settled} settled` : 'Loading parties'} />
        <StatCard tone="green" icon={ArrowDownLeft} label="To receive" metric="receive" value={show(formatCurrency(overview.receivable))} note={ready ? `From ${plural(overview.receivableCount, 'party', 'parties')}` : 'Outstanding party balances'} />
        <StatCard tone="gold" icon={ArrowUpRight} label="To pay" metric="pay" value={show(formatCurrency(overview.payable))} note={ready ? (overview.payableCount ? `To ${plural(overview.payableCount, 'party', 'parties')}` : 'Nothing to pay') : 'Payable party balances'} />
        <StatCard
          tone="violet"
          icon={Scale}
          label="Net balance"
          metric="net"
          value={show(formatCurrency(Math.abs(net)))}
          note={ready ? (net >= 0 ? 'Net amount to receive' : 'Net amount to pay') : 'Receivable minus payable'}
          extra={ready && grossBalance > 0 ? <div className={styles.split}>
            <div className={styles.splitBar} role="img" aria-label={`To receive ${shareLabel(receiveShare)}, to pay ${shareLabel(100 - receiveShare)} of all open balances`}>
              {overview.receivable > 0 && <span data-tone="receive" style={{ flexGrow: overview.receivable }} title={`To receive: ${formatCurrency(overview.receivable)} (${shareLabel(receiveShare)})`} />}
              {overview.payable > 0 && <span data-tone="pay" style={{ flexGrow: overview.payable }} title={`To pay: ${formatCurrency(overview.payable)} (${shareLabel(100 - receiveShare)})`} />}
            </div>
            <div className={styles.splitLegend}><span data-tone="receive">Receive {shareLabel(receiveShare)}</span><span data-tone="pay">Pay {shareLabel(100 - receiveShare)}</span></div>
          </div> : undefined}
        />
      </StatGrid>

      <TilePanel id="party-pages" title="Party pages" subtitle="Open a page to see or manage your parties" label="Party pages" items={pages.map(({ href, label, icon, tone, stat, note, description }) => ({ key: href, href, tone, icon, title: label, stat, note, description }))} />

      <div className={`${shared.analysisGrid} ${styles.main}`}>
        <section className={`${shared.panel} ${styles.balancePanel}`} aria-labelledby="party-balances-heading">
          <header className={`${shared.panelHead} ${styles.wrapHead}`}>
            <span className={styles.panelTitle}><h2 id="party-balances-heading">Outstanding balances</h2><p>Top parties by open balance</p></span>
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
                return <li key={party.id}><Link href={'/parties/' + party.id} className={styles.balanceRow} data-tone={view}>
                  <span className={styles.avatar} data-tone={view} aria-hidden="true">{initials(party.name)}</span>
                  <span className={styles.partyCell}><b>{party.name}</b><small>{[party.code, party.group || 'No group'].filter(Boolean).join(' · ')}</small></span>
                  <span className={styles.phoneCell}>{party.phone || '—'}</span>
                  <span className={styles.shareCell}><Meter tone={view} share={share} title={`${shareLabel(share)} of total ${directionLabel}`} /><small>{shareLabel(share)}</small></span>
                  <strong className={styles.amount}>{formatCurrency(amount)}</strong>
                  <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />
                </Link></li>;
              })}
            </ul>
          </> : <div className={styles.empty}><p>{parties.length ? `No parties with a balance ${directionLabel}.` : 'No parties yet. Add your first party to get started.'}</p>{!parties.length && <Link className={styles.textButton} href="/parties/details?create=1">Add Party <Plus size={14} aria-hidden="true" /></Link>}</div>}
          <footer className={styles.panelFooter}><Link href="/parties/details" className={styles.textButton}>View all parties <ArrowRight size={14} aria-hidden="true" /></Link></footer>
        </section>

        <section className={`${shared.panel} ${styles.groupPanel}`} aria-labelledby="party-groups-heading">
          <header className={`${shared.panelHead} ${styles.wrapHead}`}>
            <span className={styles.panelTitle}><h2 id="party-groups-heading">Party groups{!loading && !groupError && <span className={shared.count}>{overview.groupCount}</span>}</h2><p>How your parties are organised</p></span>
            <Link href="/parties/groups" className={shared.textLink}>Manage <ArrowRight size={14} aria-hidden="true" /></Link>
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
          </ul> : <div className={styles.empty}><p>No party groups yet.</p><button type="button" className={styles.textButton} onClick={() => setAddingGroup(true)}>Add Party Group <Plus size={14} aria-hidden="true" /></button></div>}
          {!loading && !groupError && !partyError && overview.groups.length > visibleGroups.length && <footer className={styles.panelFooter}><Link href="/parties/groups" className={styles.textButton}>View all {overview.groupCount} groups <ArrowRight size={14} aria-hidden="true" /></Link></footer>}
        </section>
      </div>
    </div>
    {addingGroup && <AddPartyGroupModal onClose={() => setAddingGroup(false)} onSaved={() => { setAddingGroup(false); void load(); }} />}
  </div>;
}
