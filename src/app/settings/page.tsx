'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight, BadgeCheck, Building2, ChevronRight, KeyRound, LayoutGrid, MessageCircle, MessageSquare, Package, Percent, Printer, Repeat,
  Search, Settings, ShieldCheck, SlidersHorizontal, UserCog, Users, Users2, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { HeroLink, PremiumHero, premiumKit } from '@/components/premium/PremiumKit';
import { getActiveBusinessId, getAllPages } from '@/lib/api';
import { usePreferences } from '@/lib/useGeneralPreferences';
import type { Business } from '@/types';
import styles from '../sales/SalesOverview.module.css';
import own from './SettingsPage.module.css';

type Group = 'Preferences' | 'Workspace' | 'Access';
type SettingsEntry = { href: string; icon: LucideIcon; title: string; description: string; group: Group; summary?: string };

const GROUPS: Array<{ key: Group; blurb: string; icon: LucideIcon }> = [
  { key: 'Preferences', blurb: 'How billing, printing, tax and stock behave for the active company. Saved automatically.', icon: SlidersHorizontal },
  { key: 'Workspace', blurb: 'Your business details, firms, party groups and invoice delivery.', icon: Building2 },
  { key: 'Access', blurb: 'Who can use the app, passcodes and account protection.', icon: ShieldCheck },
];

const TAX_TYPES: Record<string, string> = { 'igst-cgst-sgst': 'IGST / CGST + SGST', igst: 'IGST only', 'cgst-sgst': 'CGST + SGST only' };
const onOff = (value: boolean) => (value ? 'on' : 'off');

/** The text with every match of the search term marked. */
function highlight(text: string, term: string): ReactNode {
  if (!term) return text;
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at} className={own.hit}>{text.slice(at, at + term.length)}</mark>);
    from = at + term.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

export default function SettingsPage() {
  const [query, setQuery] = useState('');
  const [company, setCompany] = useState<Business | null>(null);
  const general = usePreferences('general');
  const transaction = usePreferences('transaction');
  const print = usePreferences('printRegular');
  const taxes = usePreferences('taxes');
  const message = usePreferences('message');
  const party = usePreferences('party');
  const item = usePreferences('item');

  useEffect(() => {
    let active = true;
    void getAllPages<Business>('/businesses')
      .then(({ data }) => { if (active) setCompany(data.find(({ id }) => id === getActiveBusinessId()) ?? data[0] ?? null); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  // Each preference card shows what is set right now, so most changes can be checked without opening the page.
  const settings: SettingsEntry[] = [
    { href: '/settings/general', icon: SlidersHorizontal, title: 'General', description: 'Business behaviour, number precision, date format and language.', group: 'Preferences', summary: `Date ${general.dateFormat.toUpperCase()} · ${general.amountDecimals} amount decimals` },
    { href: '/settings/transaction', icon: Repeat, title: 'Transactions', description: 'Invoice behaviour, stock rules, numbering and timestamps.', group: 'Preferences', summary: `Prefix ${transaction.invoicePrefix || 'none'} · Round off ${onOff(transaction.autoRoundOff)}` },
    { href: '/settings/print', icon: Printer, title: 'Print & thermal', description: 'Invoice layouts, company header, logo, columns, totals, QR and receipts.', group: 'Preferences', summary: `${print.template.charAt(0).toUpperCase()}${print.template.slice(1)} layout · ${print.companyLogo ? 'Logo added' : 'No logo'}` },
    { href: '/settings/taxes-gst', icon: Percent, title: 'Taxes & GST', description: 'GST visibility, breakup, rounding, composition, TCS and TDS.', group: 'Preferences', summary: `${TAX_TYPES[taxes.taxType] ?? taxes.taxType} · Composition ${onOff(taxes.compositionScheme)}` },
    { href: '/settings/transaction-message', icon: MessageSquare, title: 'Transaction messages', description: 'Invoice, quotation, payment reminder and auto-share templates.', group: 'Preferences', summary: `Auto-share on save ${onOff(message.autoShareOnSave)}` },
    { href: '/settings/party', icon: Users, title: 'Party defaults', description: 'Opening balances, categories, reminders, credit terms and GSTIN on print.', group: 'Preferences', summary: `${party.defaultPaymentTermDays}-day credit · Reminders ${onOff(party.paymentReminders)}` },
    { href: '/settings/item', icon: Package, title: 'Item & inventory', description: 'Categories, batches, serial numbers, units, pricing and stock alerts.', group: 'Preferences', summary: item.lowStockAlert ? `Low stock alert at ${item.lowStockThreshold}` : 'Low stock alert off' },
    { href: '/profile', icon: Building2, title: 'Business profile', description: 'Legal name, GST registration, contact details and address.', group: 'Workspace' },
    { href: '/businesses', icon: LayoutGrid, title: 'Multi firm', description: 'Add companies and branches, and switch the active company.', group: 'Workspace' },
    { href: '/parties/groups', icon: Users2, title: 'Party groups', description: 'Create groups, assign parties and manage membership.', group: 'Workspace' },
    { href: '/parties/details', icon: MessageCircle, title: 'Invoice delivery', description: 'Email, WhatsApp consent and automatic delivery for each party.', group: 'Workspace' },
    { href: '/settings/passcode', icon: KeyRound, title: 'Add & edit passcode', description: 'Ask for a passcode before additions, edits and deletions are saved.', group: 'Access' },
    { href: '/settings/team', icon: UserCog, title: 'Team & permissions', description: 'Invite members and control billing access by role.', group: 'Access' },
    { href: '/settings/security', icon: ShieldCheck, title: 'Security & MFA', description: 'Authenticator setup, recovery codes, sessions and account protection.', group: 'Access' },
  ];

  const term = query.trim().toLowerCase();
  const filtered = term ? settings.filter((entry) => `${entry.title} ${entry.description} ${entry.group} ${entry.summary ?? ''}`.toLowerCase().includes(term)) : settings;
  const gstOn = Boolean(company?.gstRegistered && company?.gstin);

  return (
    <div className={`${styles.page} ${premiumKit}`}>
      <div className={styles.content}>
        <PremiumHero
          icon={Settings}
          eyebrow={`Settings apply to ${company?.legalName || company?.name || 'the active company'}`}
          title="Settings"
          subtitle="Every setting in one place. Preferences save automatically for the active company."
          actions={
            <>
              <HeroLink href="/profile" icon={Building2} label="Business profile" />
              <HeroLink href="/businesses" icon={ArrowLeftRight} label="Switch company" />
            </>
          }
          facts={[
            ...(company ? [{ icon: BadgeCheck, label: gstOn ? `GSTIN ${company.gstin}` : 'Not GST registered' }] : []),
            { icon: LayoutGrid, label: 'Settings', value: settings.length },
            { icon: SlidersHorizontal, label: 'Sections', value: GROUPS.length },
            { icon: Repeat, label: 'Invoice prefix', value: transaction.invoicePrefix || 'none' },
          ]}
        >
          <div className={own.heroSearch}>
            {/* bg-white turns the field's text back to black inside the band (text-black.css). */}
            <label className={`bg-white ${own.search}`}>
              <span className="sr-only">Search settings</span>
              <Search size={17} aria-hidden="true" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings, e.g. logo, GST, prefix" />
              {query && (
                <button type="button" className={own.clearSearch} onClick={() => setQuery('')} aria-label="Clear search"><X size={14} aria-hidden="true" /></button>
              )}
            </label>
            <p className={own.searchNote} aria-live="polite">
              {term ? `${filtered.length} of ${settings.length} settings match` : `${settings.length} settings in ${GROUPS.length} sections`}
            </p>
          </div>
        </PremiumHero>

        <div className={own.layout}>
          {/* Section index */}
          <nav aria-label="Settings sections" className={`${styles.panel} ${own.index}`}>
            <p className={own.indexTitle}>Sections</p>
            {GROUPS.map(({ key, icon: Icon }) => {
              const count = filtered.filter((entry) => entry.group === key).length;
              return (
                <a key={key} href={`#settings-${key.toLowerCase()}`} className={`${own.indexLink} ${own.toned}`} data-group={key} aria-disabled={!count || undefined} tabIndex={count ? undefined : -1}>
                  <span className={own.groupIcon} aria-hidden="true"><Icon size={15} /></span>
                  <span>{key}</span>
                  <b>{count}</b>
                </a>
              );
            })}
          </nav>

          {/* Settings */}
          <div className={own.sections}>
            {GROUPS.map(({ key, blurb, icon: Icon }) => {
              const entries = filtered.filter((entry) => entry.group === key);
              if (!entries.length) return null;
              const headingId = `settings-${key.toLowerCase()}-heading`;
              return (
                <section key={key} id={`settings-${key.toLowerCase()}`} className={`${styles.panel} ${own.toned}`} data-group={key} aria-labelledby={headingId}>
                  <header className={styles.panelHead}>
                    <span className={own.groupHead}>
                      <span className={own.groupIcon} aria-hidden="true"><Icon size={15} /></span>
                      <span className={own.groupHeadText}>
                        <h2 id={headingId}>{key} <span className={styles.count}>{entries.length}</span></h2>
                        <p>{blurb}</p>
                      </span>
                    </span>
                  </header>
                  <div className={own.grid}>
                    {entries.map(({ href, icon: EntryIcon, title, description, summary }) => (
                      <Link key={href} href={href} className={own.card}>
                        <span className={own.cardIcon} aria-hidden="true"><EntryIcon size={18} /></span>
                        <span className={own.cardText}>
                          <strong>{highlight(title, term)}</strong>
                          <span>{highlight(description, term)}</span>
                          {summary && <span className={own.summary}>{highlight(summary, term)}</span>}
                        </span>
                        <ChevronRight size={17} aria-hidden="true" className={own.arrow} />
                      </Link>
                    ))}
                  </div>
                </section>
              );
            })}

            {!filtered.length && (
              <section className={`${styles.panel} ${own.noResults}`} role="status">
                <Search size={24} aria-hidden="true" />
                <p>No setting matches “{query.trim()}”</p>
                <button type="button" onClick={() => setQuery('')}>Clear search</button>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
