'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  Building2, ChevronRight, KeyRound, LayoutGrid, MessageCircle, MessageSquare, Package, Percent, Printer, Repeat, Search, Settings,
  ShieldCheck, SlidersHorizontal, UserCog, Users, Users2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getActiveBusinessId, getAllPages } from '@/lib/api';
import { usePreferences } from '@/lib/useGeneralPreferences';
import type { Business } from '@/types';

type Group = 'Preferences' | 'Workspace' | 'Access';
type SettingsEntry = { href: string; icon: LucideIcon; title: string; description: string; group: Group; summary?: string };

const GROUPS: Array<{ key: Group; blurb: string; icon: LucideIcon; tile: string; bar: string; hover: string; chip: string }> = [
  { key: 'Preferences', blurb: 'How billing, printing, tax and stock behave for the active company. Saved automatically.', icon: SlidersHorizontal, tile: 'bg-blue-50 text-[#2348c8]', bar: 'bg-[#2348c8]', hover: 'hover:border-blue-300', chip: 'bg-blue-50 text-[#2348c8]' },
  { key: 'Workspace', blurb: 'Your business details, firms, party groups and invoice delivery.', icon: Building2, tile: 'bg-violet-50 text-violet-700', bar: 'bg-violet-600', hover: 'hover:border-violet-300', chip: 'bg-violet-50 text-violet-700' },
  { key: 'Access', blurb: 'Who can use the app, passcodes and account protection.', icon: ShieldCheck, tile: 'bg-emerald-50 text-emerald-700', bar: 'bg-emerald-600', hover: 'hover:border-emerald-300', chip: 'bg-emerald-50 text-emerald-700' },
];

const TAX_TYPES: Record<string, string> = { 'igst-cgst-sgst': 'IGST / CGST + SGST', igst: 'IGST only', 'cgst-sgst': 'CGST + SGST only' };
const onOff = (value: boolean) => (value ? 'on' : 'off');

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

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-[1fr_360px] lg:items-center">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Settings size={22} /></span>
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Settings</h1>
              <p className="mt-1 max-w-2xl text-xs leading-5">Every setting in one place. Preferences save automatically for the active company.</p>
            </div>
          </div>
          <label className="relative block">
            <span className="sr-only">Search settings</span>
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Search settings, e.g. logo, GST, prefix" />
          </label>
        </div>

        {/* Active company */}
        <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700" aria-hidden="true"><Building2 size={17} /></span>
            <div className="min-w-0">
              <p className="text-caption font-bold uppercase tracking-wide">Settings apply to</p>
              <p className="truncate text-sm font-extrabold">{company?.legalName || company?.name || 'Active company'}</p>
            </div>
            {company && (
              <span className="hidden rounded-full border border-slate-200 bg-white px-2.5 py-1 text-caption font-bold sm:inline">
                {company.gstRegistered && company.gstin ? `GSTIN ${company.gstin}` : 'Not GST registered'}
              </span>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <Link href="/profile" className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold hover:bg-slate-100">Business profile</Link>
            <Link href="/businesses" className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold hover:bg-slate-100">Switch company</Link>
          </div>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Section index */}
        <nav aria-label="Settings sections" className="self-start rounded-2xl border border-slate-200 bg-white p-2 shadow-sm lg:sticky lg:top-4">
          <p className="px-2.5 pb-1.5 pt-1 text-caption font-extrabold uppercase tracking-wider">Sections</p>
          {GROUPS.map(({ key, icon: Icon, tile }) => {
            const count = filtered.filter((entry) => entry.group === key).length;
            return (
              <a key={key} href={`#settings-${key.toLowerCase()}`} className={clsx('flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-semibold transition hover:bg-slate-100', !count && 'pointer-events-none opacity-40')}>
                <span className={clsx('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', tile)} aria-hidden="true"><Icon size={15} /></span>
                <span className="min-w-0 flex-1 truncate">{key}</span>
                <span className="text-xs font-bold tabular-nums">{count}</span>
              </a>
            );
          })}
        </nav>

        {/* Settings */}
        <div className="min-w-0 space-y-5">
          {GROUPS.map(({ key, blurb, tile, bar, hover, chip }) => {
            const entries = filtered.filter((entry) => entry.group === key);
            if (!entries.length) return null;
            return (
              <section key={key} id={`settings-${key.toLowerCase()}`} className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3.5">
                  <span className={clsx('h-6 w-1.5 shrink-0 rounded-full', bar)} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-extrabold">{key}</h2>
                    <p className="text-xs">{blurb}</p>
                  </div>
                  <span className={clsx('shrink-0 rounded-full px-2.5 py-1 text-caption font-bold', chip)}>{entries.length}</span>
                </div>
                <div className="grid gap-3 p-4 md:grid-cols-2">
                  {entries.map(({ href, icon: Icon, title, description, summary }) => (
                    <Link key={href} href={href} className={clsx('group flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-4 transition hover:shadow-md', hover)}>
                      <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', tile)} aria-hidden="true"><Icon size={19} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-extrabold">{title}</span>
                        <span className="mt-0.5 block text-xs leading-5">{description}</span>
                        {summary && <span className="mt-2 inline-block rounded-md bg-slate-100 px-2 py-0.5 text-caption font-bold">{summary}</span>}
                      </span>
                      <ChevronRight size={17} aria-hidden="true" className="mt-1 shrink-0 text-slate-400 transition group-hover:translate-x-0.5" />
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}

          {!filtered.length && (
            <div className="rounded-2xl border border-slate-200 bg-white px-5 py-14 text-center shadow-sm">
              <Search size={24} aria-hidden="true" className="mx-auto text-slate-400" />
              <p className="mt-3 text-sm font-bold">No setting matches “{query.trim()}”</p>
              <button type="button" onClick={() => setQuery('')} className="mt-2 text-xs font-bold text-[#2348c8]">Clear search</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
