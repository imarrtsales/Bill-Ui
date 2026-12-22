'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3, BookOpen, Boxes, Clock3, Contact, FileSpreadsheet, Hash, ListChecks, PackageX, Percent, Printer,
  Receipt, Scale, Search, ShoppingBag, ShoppingCart, TrendingUp, Users, UsersRound, Wallet, type LucideIcon,
} from 'lucide-react';
import ReferencePosition from './ReferencePosition';
import ConfirmDialog from './ConfirmDialog';
import RowActions, { type RowAction } from './RowActions';
import { toast } from './ToastProvider';
import { useTransactionActions } from './transactionActions';
import styles from './ReferenceReports.module.css';
import TransactionReport, { TRANSACTION_REPORT_PRESETS } from './reports/TransactionReport';
import { summarizeGst, type GstAmounts } from './reports/gstSummary';
import TypedDateInput from './TypedDateInput';
import { ErrorState, LoadingState } from './ContentState';
import { usePreferences } from '@/lib/useGeneralPreferences';
import { api, getActiveBusinessId, getAllPages, getApiError, getCurrentUser } from '@/lib/api';
import { printSheet } from '@/lib/printSheet';
import { askPartyPasscode, passcodeHeaders } from '@/lib/partyPasscode';
import { formatCurrency, formatDate } from '@/lib/format';
import { buildBusinessReport, inDateRange, localDate, reportDates } from '@/lib/business-report';
import { computeBilling, multiplyMoney, subtractMoney, sumMoney } from '@/lib/billing';
import { invoiceOutstanding } from '@/lib/outstanding';
import { downloadCsv } from '@/lib/export';
import type { Business, BusinessDocument, Expense, Invoice, Item, Party, ProductionOrder } from '@/types';

/*
 * Solid colours only: the app theme turns gradients in the main area white and forces text black, except on
 * the filled backgrounds it lists (the royal `bg-[#2348c8]` used here is one of them). Colour is carried by
 * backgrounds and icons, not text.
 */

type ReportInfo = { key: string; label: string; icon: LucideIcon; hint: string };

const GROUPS: Array<{ title: string; items: ReportInfo[] }> = [
  {
    title: 'Transactions',
    items: [
      { key: 'sale', label: 'Sale', icon: ShoppingBag, hint: 'Every sale in the period, with what was received.' },
      { key: 'purchase', label: 'Purchase', icon: ShoppingCart, hint: 'Every purchase bill in the period, with what was paid.' },
      { key: 'daybook', label: 'Day book', icon: BookOpen, hint: 'Everything recorded on a day.' },
      { key: 'all', label: 'All transactions', icon: ListChecks, hint: 'Sales, purchases, payments, expenses and more.' },
      { key: 'profit', label: 'Profit and loss', icon: TrendingUp, hint: 'Sales less purchases, production costs and expenses.' },
      { key: 'bill-profit', label: 'Bill wise profit', icon: Receipt, hint: 'Estimated margin on each sale invoice.' },
      { key: 'aging', label: 'Sale aging', icon: Clock3, hint: 'Unpaid sale invoices and how long they are overdue.' },
      { key: 'balance-sheet', label: 'Balance sheet', icon: Scale, hint: 'What the business owns and what it owes.' },
    ],
  },
  {
    title: 'Parties',
    items: [
      { key: 'party', label: 'Party statement', icon: Contact, hint: 'Billed, received and balance for each party.' },
      { key: 'parties', label: 'All parties', icon: Users, hint: 'Every party with its contact details and balance.' },
      { key: 'party-groups', label: 'Party groups', icon: UsersRound, hint: 'Totals for each party group.' },
      { key: 'party-sales', label: 'Sale purchase by party', icon: Wallet, hint: 'How much each party was billed and has paid.' },
    ],
  },
  {
    title: 'GST',
    items: [
      { key: 'gst', label: 'GST summary (GSTR-3B)', icon: Percent, hint: 'Output tax, input tax credit and net GST payable.' },
      { key: 'hsn', label: 'Sale summary by HSN', icon: Hash, hint: 'Sales grouped by HSN / SAC code.' },
    ],
  },
  {
    title: 'Items & stock',
    items: [
      { key: 'stock', label: 'Stock summary', icon: Boxes, hint: 'Stock in hand and its value at purchase price.' },
      { key: 'low-stock', label: 'Low stock items', icon: PackageX, hint: 'Items at or below the low stock level.' },
    ],
  },
];
const REPORTS = GROUPS.flatMap((group) => group.items);
const ALL_TRANSACTIONS = GROUPS[0].items[3];

const RANGES: Array<[string, string]> = [['MONTH', 'This month'], ['YEAR', 'This year'], ['30D', 'Last 30 days'], ['ALL', 'All time'], ['CUSTOM', 'Custom']];
/** Reports whose figures depend on the date range; the others are as of today. */
const DATED = ['profit', 'bill-profit', 'gst', 'hsn'];
const SEARCHABLE = ['aging', 'party', 'parties', 'party-groups', 'party-sales', 'stock', 'low-stock'];
const GROUP_FILTERED = ['party', 'parties', 'party-sales'];

type Tone = 'blue' | 'emerald' | 'orange' | 'rose' | 'amber';
type Tile = { label: string; value: string; tone: Tone };
/** `record` / `party`: the invoice or party behind the row, for its View / Edit / Delete menu. */
type Row = { key: string; cells: Array<string | number>; link?: { col: number; href: string }; strong?: boolean; record?: Invoice; party?: Party; group?: { id: string | null; name: string }; item?: Item };
type Table = { headers: string[]; right: number[]; rows: Row[]; tiles: Tile[]; note?: string };

const TONES: Record<Tone, { card: string; tile: string }> = {
  blue: { card: 'border-[#e4e9f2] bg-white', tile: 'bg-[#2348c8]' },
  emerald: { card: 'border-[#e4e9f2] bg-white', tile: 'bg-emerald-600' },
  orange: { card: 'border-[#e4e9f2] bg-white', tile: 'bg-orange-500' },
  rose: { card: 'border-[#e4e9f2] bg-white', tile: 'bg-rose-600' },
  amber: { card: 'border-[#e4e9f2] bg-white', tile: 'bg-amber-500' },
};
const count = (value: number) => value.toLocaleString('en-IN');
const live = (status: string) => !['DRAFT', 'CANCELLED'].includes(status);

/** Reports: a picker of every report, and the chosen report with its filters, totals and table. */
export default function ReferenceReports({ invoices, documents, items, parties, expenses, orders, loading, error, onRetry }: {
  invoices: Invoice[];
  documents: BusinessDocument[];
  items: Item[];
  parties: Party[];
  expenses: Expense[];
  orders: ProductionOrder[];
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const itemPreferences = usePreferences('item');
  const [selected, setSelected] = useState('all');
  const [finder, setFinder] = useState('');
  const [range, setRange] = useState('MONTH');
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [to, setTo] = useState(localDate);
  const [query, setQuery] = useState('');
  const [partyGroup, setPartyGroup] = useState('');

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('report');
    if (requested) setSelected(requested);
  }, []);

  // An unknown ?report= falls back to All transactions.
  const info = REPORTS.find(({ key }) => key === selected) ?? ALL_TRANSACTIONS;
  const dates = useMemo(() => (range === 'CUSTOM' ? { from, to } : reportDates(range)), [range, from, to]);
  const partyGroupOptions = useMemo(() => [...new Set(parties.map((party) => party.group).filter((group): group is string => Boolean(group)))].sort(), [parties]);

  // The GST summary needs the company's own state/GSTIN to split CGST+SGST from IGST.
  const [seller, setSeller] = useState<Business | null>(null);
  useEffect(() => {
    if (selected !== 'gst' || seller) return;
    let active = true;
    void getAllPages<Business>('/businesses').then(({ data }) => {
      if (active) setSeller(data.find((business) => business.id === getActiveBusinessId()) ?? data[0] ?? null);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selected, seller]);

  const business = useMemo(() => buildBusinessReport({ invoices, documents, orders, expenses }, dates), [invoices, documents, orders, expenses, dates]);

  // View / Edit / Delete on invoice rows (Bill wise profit, Sale aging), with the same rules and confirmation as the registers.
  // Only those three are kept, so the Print handler the hook asks for is never shown.
  const { actionsFor, dialogs } = useTransactionActions(onRetry);
  const commonActions = (invoice: Invoice) => actionsFor(invoice, { includeView: true, onPrint: () => undefined }).filter((action) => action && ['View', 'Edit', 'Delete'].includes(action.label));

  // View / Edit / Delete on party rows (Party statement, All parties, Sale purchase by party), with the Parties page's rules: Edit opens the party and
  // asks for the edit passcode there; Delete is for owners and admins and asks for the delete passcode.
  const [canDeleteParty, setCanDeleteParty] = useState(false);
  const [deletingParty, setDeletingParty] = useState<Party | null>(null);
  const [partyDeleteBusy, setPartyDeleteBusy] = useState(false);
  const [partyDeleteError, setPartyDeleteError] = useState('');
  useEffect(() => {
    void getCurrentUser().then((user) => setCanDeleteParty(user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN')).catch(() => undefined);
  }, []);
  const partyActions = (party: Party): RowAction[] => [
    { label: 'View', icon: 'view', href: `/parties/${party.id}` },
    { label: 'Edit', icon: 'edit', href: `/parties/${party.id}?edit=1` },
    ...(canDeleteParty ? [{ label: 'Delete', icon: 'delete', danger: true, onClick: () => { setPartyDeleteError(''); setDeletingParty(party); } } as RowAction] : []),
  ];
  async function deleteParty() {
    if (!deletingParty || partyDeleteBusy) return;
    setPartyDeleteBusy(true);
    setPartyDeleteError('');
    try {
      const passcode = await askPartyPasscode('delete-party');
      if (!passcode) return;
      await api.delete(`/parties/${deletingParty.id}`, passcodeHeaders(passcode));
      toast.danger('Party deleted', { description: deletingParty.name });
      setDeletingParty(null);
      onRetry();
    } catch (deleteError) {
      setPartyDeleteError(getApiError(deleteError, 'Could not delete this party. A party with invoices or payments cannot be deleted.'));
    } finally {
      setPartyDeleteBusy(false);
    }
  }

  // View / Edit / Delete on Party groups rows. View lists the group's parties, Edit opens the group's form on the Party groups page, and Delete
  // (owners and admins) only works on an empty group, as on that page. The "No group" row can only be viewed.
  const [deletingGroup, setDeletingGroup] = useState<{ id: string; name: string } | null>(null);
  const [groupDeleteBusy, setGroupDeleteBusy] = useState(false);
  const [groupDeleteError, setGroupDeleteError] = useState('');
  const groupActions = (group: { id: string | null; name: string }): RowAction[] => [
    { label: 'View', icon: 'view', href: `/parties/details?group=${encodeURIComponent(group.id ?? (group.name === 'No group' ? 'ungrouped' : group.name))}` },
    ...(group.id ? [{ label: 'Edit', icon: 'edit', href: `/parties/groups?edit=${group.id}` } as RowAction] : []),
    ...(group.id && canDeleteParty ? [{ label: 'Delete', icon: 'delete', danger: true, onClick: () => { setGroupDeleteError(''); setDeletingGroup({ id: group.id as string, name: group.name }); } } as RowAction] : []),
  ];
  async function deleteGroup() {
    if (!deletingGroup || groupDeleteBusy) return;
    setGroupDeleteBusy(true);
    setGroupDeleteError('');
    try {
      await api.delete(`/party-groups/${deletingGroup.id}`);
      toast.danger('Party group deleted', { description: deletingGroup.name });
      setDeletingGroup(null);
      onRetry();
    } catch (deleteError) {
      setGroupDeleteError(getApiError(deleteError, 'Could not delete this group. Move its parties to another group first.'));
    } finally {
      setGroupDeleteBusy(false);
    }
  }

  // View / Edit / Delete on Stock summary and Low stock rows, with the Items page's rules: Edit opens the item's form there; Delete is for
  // owners and admins.
  const [deletingItem, setDeletingItem] = useState<Item | null>(null);
  const [itemDeleteBusy, setItemDeleteBusy] = useState(false);
  const [itemDeleteError, setItemDeleteError] = useState('');
  const itemActions = (item: Item): RowAction[] => [
    { label: 'View', icon: 'view', href: `/items/${item.id}` },
    { label: 'Edit', icon: 'edit', href: `/items/${item.id}?edit=1` },
    ...(canDeleteParty ? [{ label: 'Delete', icon: 'delete', danger: true, onClick: () => { setItemDeleteError(''); setDeletingItem(item); } } as RowAction] : []),
  ];
  async function deleteItem() {
    if (!deletingItem || itemDeleteBusy) return;
    setItemDeleteBusy(true);
    setItemDeleteError('');
    try {
      await api.delete(`/items/${deletingItem.id}`);
      toast.danger('Item deleted', { description: deletingItem.name });
      setDeletingItem(null);
      onRetry();
    } catch (deleteError) {
      setItemDeleteError(getApiError(deleteError, 'Could not delete this item. An item used in bills cannot be deleted.'));
    } finally {
      setItemDeleteBusy(false);
    }
  }

  const table = useMemo<Table | null>(() => {
    const term = query.trim().toLowerCase();
    const matches = (...values: Array<string | null | undefined>) => !term || values.some((value) => value?.toLowerCase().includes(term));

    if (selected === 'profit') {
      const costs = sumMoney([business.purchases, business.productionCost, business.expenses]);
      return {
        headers: ['Particulars', 'Amount'],
        right: [1],
        rows: [
          { key: 'sales', cells: ['Sales (net of returns)', formatCurrency(business.sales)] },
          { key: 'purchases', cells: ['Purchases (net of returns)', formatCurrency(business.purchases)] },
          { key: 'production', cells: ['Production costs', formatCurrency(business.productionCost)] },
          { key: 'expenses', cells: ['General expenses', formatCurrency(business.expenses)] },
          { key: 'profit', cells: ['Sales less recorded costs', formatCurrency(business.profit)], strong: true },
        ],
        tiles: [
          { label: 'Sales', value: formatCurrency(business.sales), tone: 'emerald' },
          { label: 'Purchases & costs', value: formatCurrency(costs), tone: 'orange' },
          { label: 'Sales less costs', value: formatCurrency(business.profit), tone: business.profit < 0 ? 'rose' : 'blue' },
        ],
        note: 'Purchase basis: sales less recorded purchases and costs. This is not an inventory cost-of-goods-sold statement.',
      };
    }

    if (selected === 'bill-profit') {
      const lines = invoices.filter((invoice) => live(invoice.status) && inDateRange(invoice.issueDate, dates)).map((invoice) => {
        const cost = sumMoney((invoice.items ?? []).map((line) => multiplyMoney(line.quantity, items.find((item) => item.id === line.itemId)?.purchasePrice ?? 0)));
        return { invoice, cost, margin: subtractMoney(invoice.subTotal, cost) };
      });
      const sales = sumMoney(lines.map(({ invoice }) => Number(invoice.subTotal)));
      const cost = sumMoney(lines.map((line) => line.cost));
      return {
        headers: ['Date', 'Invoice no.', 'Party', 'Sale amount', 'Estimated item cost', 'Estimated margin'],
        right: [3, 4, 5],
        rows: lines.map(({ invoice, cost: lineCost, margin }) => ({
          key: invoice.id,
          cells: [formatDate(invoice.issueDate), invoice.invoiceNumber, invoice.party.name, formatCurrency(invoice.subTotal), formatCurrency(lineCost), formatCurrency(margin)],
          link: { col: 1, href: `/invoices/${invoice.id}` },
          record: invoice,
        })),
        tiles: [
          { label: 'Invoices', value: count(lines.length), tone: 'blue' },
          { label: 'Sales', value: formatCurrency(sales), tone: 'emerald' },
          { label: 'Estimated cost', value: formatCurrency(cost), tone: 'orange' },
          { label: 'Estimated margin', value: formatCurrency(subtractMoney(sales, cost)), tone: 'amber' },
        ],
        note: 'Estimated using current item purchase prices. Historical cost snapshots are not available.',
      };
    }

    if (selected === 'aging') {
      const now = Date.now();
      const lines = invoices.filter((invoice) => invoiceOutstanding(invoice) > 0 && live(invoice.status) && matches(invoice.party.name)).map((invoice) => ({
        invoice,
        due: invoiceOutstanding(invoice),
        days: invoice.dueDate ? Math.max(0, Math.floor((now - new Date(invoice.dueDate).getTime()) / 86400000)) : 0,
      }));
      return {
        headers: ['Party', 'Invoice no.', 'Due date', 'Days overdue', 'Balance'],
        right: [3, 4],
        rows: lines.map(({ invoice, due, days }) => ({
          key: invoice.id,
          cells: [invoice.party.name, invoice.invoiceNumber, invoice.dueDate ? formatDate(invoice.dueDate) : 'No due date', days, formatCurrency(due)],
          link: { col: 1, href: `/invoices/${invoice.id}` },
          record: invoice,
        })),
        tiles: [
          { label: 'Unpaid invoices', value: count(lines.length), tone: 'blue' },
          { label: 'Total due', value: formatCurrency(sumMoney(lines.map(({ due }) => due))), tone: 'amber' },
          { label: 'Overdue', value: formatCurrency(sumMoney(lines.filter(({ days }) => days > 0).map(({ due }) => due))), tone: 'rose' },
        ],
      };
    }

    if (GROUP_FILTERED.includes(selected)) {
      const list = parties.filter((party) => (!partyGroup || party.group === partyGroup) && matches(party.name, party.group, party.phone));
      // Party statement leaves out the GSTIN column; All parties and Sale purchase by party keep it.
      const withGstin = selected !== 'party';
      return {
        headers: ['Party', 'Party group', 'Phone', ...(withGstin ? ['GSTIN'] : []), 'Total billed', 'Total received', 'Balance'],
        right: withGstin ? [4, 5, 6] : [3, 4, 5],
        rows: list.map((party) => ({
          key: party.id,
          cells: [party.name, party.group ?? 'No group', party.phone ?? '', ...(withGstin ? [party.gstin ?? ''] : []), formatCurrency(party.totalBilled ?? 0), formatCurrency(party.totalReceived ?? 0), formatCurrency(party.balanceDue ?? 0)],
          link: { col: 0, href: `/parties/${party.id}` },
          party,
        })),
        tiles: [
          { label: 'Parties', value: count(list.length), tone: 'blue' },
          { label: 'Total billed', value: formatCurrency(sumMoney(list.map((party) => party.totalBilled ?? 0))), tone: 'emerald' },
          { label: 'Total received', value: formatCurrency(sumMoney(list.map((party) => party.totalReceived ?? 0))), tone: 'orange' },
          { label: 'Balance due', value: formatCurrency(sumMoney(list.map((party) => party.balanceDue ?? 0))), tone: 'amber' },
        ],
      };
    }

    if (selected === 'party-groups') {
      const grouped = new Map<string, Party[]>();
      for (const party of parties) {
        const name = party.group || 'No group';
        grouped.set(name, [...(grouped.get(name) ?? []), party]);
      }
      const list = [...grouped].filter(([name]) => matches(name));
      return {
        headers: ['Party group', 'Parties', 'Total billed', 'Total received', 'Balance'],
        right: [1, 2, 3, 4],
        rows: list.map(([name, members]) => ({
          key: name,
          group: { id: members.find((party) => party.groupId)?.groupId ?? null, name },
          cells: [name, members.length, formatCurrency(sumMoney(members.map((party) => party.totalBilled ?? 0))), formatCurrency(sumMoney(members.map((party) => party.totalReceived ?? 0))), formatCurrency(sumMoney(members.map((party) => party.balanceDue ?? 0)))],
        })),
        tiles: [
          { label: 'Groups', value: count(list.length), tone: 'blue' },
          { label: 'Parties', value: count(list.reduce((sum, [, members]) => sum + members.length, 0)), tone: 'emerald' },
          { label: 'Balance due', value: formatCurrency(sumMoney(list.flatMap(([, members]) => members.map((party) => party.balanceDue ?? 0)))), tone: 'amber' },
        ],
      };
    }

    if (selected === 'gst') {
      const summary = summarizeGst(invoices.filter((invoice) => inDateRange(invoice.issueDate, dates)), documents.filter((document) => inDateRange(document.issueDate, dates)), seller);
      const tax = (amounts: GstAmounts) => sumMoney([amounts.cgst, amounts.sgst, amounts.igst]);
      const row = (key: string, label: string, rate: string, amounts: GstAmounts, strong = false): Row => ({
        key,
        cells: [label, rate, formatCurrency(amounts.taxable), formatCurrency(amounts.cgst), formatCurrency(amounts.sgst), formatCurrency(amounts.igst), formatCurrency(tax(amounts))],
        strong,
      });
      return {
        headers: ['Section', 'GST rate', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Total tax'],
        right: [2, 3, 4, 5, 6],
        rows: [
          ...summary.rows.map((line, index) => row(`r${index}`, line.section === 'Outward' ? 'Outward supplies (sales less returns)' : 'Inward supplies (purchases less returns)', `${line.rate}%`, line)),
          row('output', 'Total output tax', '', summary.output, true),
          row('input', 'Total input tax credit', '', summary.input, true),
          row('net', 'Net GST payable', '', summary.net, true),
        ],
        tiles: [
          { label: 'Output tax', value: formatCurrency(tax(summary.output)), tone: 'orange' },
          { label: 'Input tax credit', value: formatCurrency(tax(summary.input)), tone: 'emerald' },
          { label: 'Net GST payable', value: formatCurrency(tax(summary.net)), tone: 'rose' },
        ],
      };
    }

    if (selected === 'hsn') {
      const grouped = new Map<string, { q: number; net: number; tax: number; total: number }>();
      for (const invoice of invoices.filter((entry) => live(entry.status) && inDateRange(entry.issueDate, dates))) {
        for (const line of invoice.items ?? []) {
          const hsn = line.hsnSac || items.find((item) => item.id === line.itemId)?.hsnSac || 'Not specified';
          // Same decimal-safe line maths as the invoice itself, so the summary matches saved and printed totals.
          const billing = computeBilling([{ quantity: Number(line.quantity), unitPrice: Number(line.unitPrice), taxRate: Number(line.taxRate), taxInclusive: Boolean(line.taxInclusive) }]);
          const value = grouped.get(hsn) ?? { q: 0, net: 0, tax: 0, total: 0 };
          value.q = sumMoney([value.q, Number(line.quantity)]);
          value.net = sumMoney([value.net, billing.subTotal]);
          value.tax = sumMoney([value.tax, billing.taxTotal]);
          value.total = sumMoney([value.total, billing.grandTotal]);
          grouped.set(hsn, value);
        }
      }
      const list = [...grouped];
      return {
        headers: ['HSN / SAC', 'Quantity', 'Taxable amount', 'GST', 'Total'],
        right: [1, 2, 3, 4],
        rows: list.map(([hsn, value]) => ({ key: hsn, cells: [hsn, value.q, formatCurrency(value.net), formatCurrency(value.tax), formatCurrency(value.total)] })),
        tiles: [
          { label: 'HSN / SAC codes', value: count(list.length), tone: 'blue' },
          { label: 'Taxable amount', value: formatCurrency(sumMoney(list.map(([, value]) => value.net))), tone: 'emerald' },
          { label: 'GST', value: formatCurrency(sumMoney(list.map(([, value]) => value.tax))), tone: 'orange' },
        ],
      };
    }

    if (selected === 'stock' || selected === 'low-stock') {
      const threshold = itemPreferences.lowStockThreshold;
      const list = items.filter((item) => (selected !== 'low-stock' || Number(item.stockQty) <= threshold) && matches(item.name));
      return {
        headers: ['Item', 'HSN', 'Unit', 'Stock quantity', 'Purchase price', 'Stock value'],
        right: [3, 4, 5],
        rows: list.map((item) => ({
          key: item.id,
          cells: [item.name, item.hsnSac ?? '', item.unit, item.stockQty, formatCurrency(item.purchasePrice ?? 0), formatCurrency(multiplyMoney(item.stockQty, item.purchasePrice ?? 0))],
          link: { col: 0, href: `/items/${item.id}` },
          item,
        })),
        tiles: [
          { label: 'Items', value: count(list.length), tone: 'blue' },
          { label: 'Stock value', value: formatCurrency(sumMoney(list.map((item) => multiplyMoney(item.stockQty, item.purchasePrice ?? 0)))), tone: 'emerald' },
          { label: `At or below ${threshold}`, value: count(list.filter((item) => Number(item.stockQty) <= threshold).length), tone: 'rose' },
        ],
        note: selected === 'low-stock' ? `Items with ${threshold} or fewer in stock. Change the level in Settings → Item.` : undefined,
      };
    }

    return null;
  }, [selected, query, partyGroup, dates, business, invoices, documents, items, parties, seller, itemPreferences.lowStockThreshold]);
  const withActions = Boolean(table?.rows.some((row) => row.record || row.party || row.group || row.item));

  function choose(key: string) {
    setSelected(key);
    setQuery('');
    window.history.replaceState(null, '', `/reports?report=${key}`);
  }

  const term = finder.trim().toLowerCase();
  const groups = GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => !term || item.label.toLowerCase().includes(term) || item.hint.toLowerCase().includes(term)) })).filter((group) => group.items.length);
  const Icon = info.icon;
  const preset = TRANSACTION_REPORT_PRESETS[info.key];
  const dated = DATED.includes(info.key);
  const searchable = SEARCHABLE.includes(info.key);
  const grouped = GROUP_FILTERED.includes(info.key);
  const rangeLabel = range === 'CUSTOM' ? `${formatDate(dates.from ?? '')} – ${formatDate(dates.to ?? '')}` : RANGES.find(([value]) => value === range)?.[1];

  // Print only the report, with the same business header as a printed invoice (logo, name, address, phone, email and GSTIN, following
  // Settings → Print), in a hidden frame so the menu, sidebar and filter bar never reach the paper.
  async function printReport() {
    if (!table) { window.print(); return; }
    const period = dated ? `${rangeLabel ?? ''}${dates.from || dates.to ? ` (${formatDate(dates.from ?? '')} – ${formatDate(dates.to ?? '')})` : ''}` : `As of ${formatDate(new Date().toISOString())}`;
    await printSheet({
      title: info.label,
      details: [['Period', period], ['Party group', grouped ? partyGroup : ''], ['Search', searchable ? query.trim() : '']],
      tiles: table.tiles,
      headers: table.headers,
      rows: table.rows.map((row) => ({ cells: row.cells, strong: row.strong })),
      right: table.right,
      note: table.note,
    });
  }

  return (
    <div className={`min-w-0 space-y-4 ${styles.reports}`}>
      {/* Header */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm print:hidden sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><BarChart3 size={24} /></span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">Reports</h1>
            <p className="mt-0.5 text-xs">Sales, purchases, profit, parties, GST and stock: pick a report to view, export or print.</p>
          </div>
        </div>
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Find a report</span>
          <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input type="search" className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Find a report" value={finder} onChange={(event) => setFinder(event.target.value)} />
        </label>
      </section>

      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)] 3xl:grid-cols-[270px_minmax(0,1fr)]">
        {/* Report picker */}
        <nav aria-label="Reports" className="min-w-0 self-start rounded-2xl border border-slate-200 bg-white p-2 shadow-sm print:hidden lg:sticky lg:top-4">
          {groups.map((group) => (
            <section key={group.title} className="mb-1 last:mb-0">
              <h2 className="px-2.5 pb-1 pt-2.5 text-micro font-extrabold uppercase tracking-[0.12em]">{group.title}</h2>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">
                {group.items.map((item) => {
                  const ItemIcon = item.icon;
                  const active = item.key === info.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => choose(item.key)}
                      className={`flex min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition ${active ? 'bg-[#eef3ff] font-bold shadow-[inset_3px_0_0_#f5b700]' : 'font-semibold hover:bg-slate-100'}`}
                    >
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-white' : 'bg-slate-100'}`} aria-hidden="true">
                        <ItemIcon size={15} className="text-[#2348c8]" />
                      </span>
                      <span className="line-clamp-2 min-w-0 leading-snug [overflow-wrap:anywhere]">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
          {!groups.length && <p className="px-3 py-6 text-center text-sm">No report matches “{finder}”.</p>}
        </nav>

        {/* Report */}
        <div className="min-w-0 space-y-4">
          {preset ? (
            <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <TransactionReport key={info.key} preset={info.key} />
            </section>
          ) : (
            <>
              <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50" aria-hidden="true"><Icon size={20} className="text-[#2348c8]" /></span>
                    <div className="min-w-0">
                      <h2 className="truncate text-lg font-extrabold">{info.label}</h2>
                      <p className="text-xs">{info.hint}{dated && rangeLabel ? ` · ${rangeLabel}` : !dated ? ' · As of today' : ''}</p>
                    </div>
                  </div>
                  <div className="flex gap-2 print:hidden">
                    {table && (
                      <button type="button" onClick={() => downloadCsv(info.label, [table.headers, ...table.rows.map((row) => row.cells)])} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold hover:bg-slate-50">
                        <FileSpreadsheet size={15} aria-hidden="true" className="text-emerald-600" /> Export
                      </button>
                    )}
                    <button type="button" onClick={() => void printReport()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold hover:bg-slate-50">
                      <Printer size={15} aria-hidden="true" className="text-slate-600" /> Print
                    </button>
                  </div>
                </div>

                {(dated || searchable || grouped) && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 print:hidden">
                    {dated && (
                      <>
                        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="Report period">
                          {RANGES.map(([value, label]) => (
                            <button key={value} type="button" aria-pressed={range === value} onClick={() => { if (value === 'CUSTOM') { setFrom(dates.from ?? from); setTo(dates.to ?? to); } setRange(value); }} className={`h-8 rounded-md px-3 text-xs font-bold transition ${range === value ? 'bg-[#2348c8] text-white' : 'hover:bg-slate-100'}`}>{label}</button>
                          ))}
                        </div>
                        <span className="text-xs font-semibold">Between</span>
                        <TypedDateInput aria-label="Report from date" className="h-9 w-32 rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-blue-400" value={dates.from || from} onChange={(value) => { setRange('CUSTOM'); setFrom(value); setTo(dates.to || to); }} />
                        <span className="text-xs font-semibold">to</span>
                        <TypedDateInput aria-label="Report to date" className="h-9 w-32 rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-blue-400" value={dates.to || to} onChange={(value) => { setRange('CUSTOM'); setTo(value); setFrom(dates.from || from); }} />
                      </>
                    )}
                    {grouped && (
                      <select aria-label="Party group" value={partyGroup} onChange={(event) => setPartyGroup(event.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold outline-none focus:border-blue-400">
                        <option value="">All party groups</option>
                        {partyGroupOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                      </select>
                    )}
                    {searchable && (
                      <label className="relative ml-auto w-full sm:w-64">
                        <span className="sr-only">Search this report</span>
                        <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input type="search" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
                      </label>
                    )}
                  </div>
                )}
              </section>

              {info.key === 'balance-sheet' ? (
                <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <ReferencePosition items={items} parties={parties} documents={documents} />
                </section>
              ) : loading ? <section className="card"><LoadingState label="Preparing report..." /></section>
                : error ? <section className="card"><ErrorState message={error} onRetry={onRetry} /></section>
                : table && (
                  <>
                    {table.tiles.length > 0 && (
                      <section className={`grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 ${table.tiles.length > 3 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`} aria-label={`${info.label} totals`}>
                        {table.tiles.map((tile) => (
                          <article key={tile.label} className={`flex min-w-0 items-center gap-3 rounded-2xl border p-4 shadow-sm ${TONES[tile.tone].card}`}>
                            <span className={`h-10 w-1.5 shrink-0 rounded-full ${TONES[tile.tone].tile}`} aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="truncate text-caption font-bold uppercase tracking-wider">{tile.label}</p>
                              <p className="mt-0.5 truncate text-xl font-extrabold tabular-nums">{tile.value}</p>
                            </div>
                          </article>
                        ))}
                      </section>
                    )}

                    {table.note && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs">{table.note}</p>}

                    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                        <h3 className="text-sm font-extrabold">{info.label}</h3>
                        <span className="text-caption">{count(table.rows.length)} {table.rows.length === 1 ? 'row' : 'rows'}</span>
                      </div>
                      {table.rows.length ? (
                        <div className="overflow-x-hidden" /* Fits the width: headers and text wrap instead of scrolling sideways; amounts stay on one line. */>
                          <table className={`w-full text-left text-xs ${table.headers.length > 2 ? styles.detailTable : ''}`}>
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-100 text-micro font-extrabold uppercase tracking-[0.08em]">
                                {table.headers.map((header, index) => <th key={header} className={`px-2.5 py-2.5 align-bottom leading-snug ${table.right.includes(index) ? 'text-right' : ''}`}>{header}</th>)}
                                {withActions && <th className="w-10 px-1 py-2.5"><span className="sr-only">Actions</span></th>}
                              </tr>
                            </thead>
                            <tbody>
                              {table.rows.map((row) => (
                                <tr key={row.key} className={`border-b border-slate-100 transition ${row.strong ? 'bg-slate-50 font-extrabold' : 'hover:bg-blue-50/60'}`}>
                                  {row.cells.map((cell, index) => (
                                    <td key={index} data-label={table.headers[index]} className={`px-2.5 py-3 ${table.right.includes(index) ? 'whitespace-nowrap text-right tabular-nums' : 'break-words [overflow-wrap:anywhere]'} ${index === 0 ? 'font-semibold' : ''}`}>
                                      {row.link?.col === index ? <Link href={row.link.href} className="font-bold hover:underline">{String(cell)}</Link> : String(cell ?? '')}
                                    </td>
                                  ))}
                                  {withActions && (
                                    <td data-label="Actions" className="px-1 text-center">
                                      {row.record && <RowActions label={`Actions for ${row.record.invoiceNumber}`} actions={commonActions(row.record)} />}
                                      {row.party && <RowActions label={`Actions for ${row.party.name}`} actions={partyActions(row.party)} />}
                                      {row.group && <RowActions label={`Actions for ${row.group.name}`} actions={groupActions(row.group)} />}
                                      {row.item && <RowActions label={`Actions for ${row.item.name}`} actions={itemActions(row.item)} />}
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="p-10 text-center text-sm">{query ? 'Nothing matches your search.' : dated ? 'No records in the selected period.' : 'Nothing to show yet.'}</p>
                      )}
                    </section>
                  </>
                )}
            </>
          )}
        </div>
      </div>
      {dialogs}
      {deletingParty && (
        <ConfirmDialog
          title="Delete this party?"
          message={`${deletingParty.name} will be removed. A party with invoices or payments cannot be deleted.`}
          confirmLabel="Delete party"
          error={partyDeleteError}
          busy={partyDeleteBusy}
          onCancel={() => { if (!partyDeleteBusy) setDeletingParty(null); }}
          onConfirm={() => void deleteParty()}
        />
      )}
      {deletingGroup && (
        <ConfirmDialog
          title="Delete this party group?"
          message={`${deletingGroup.name} will be removed. A group that still has parties must be emptied first.`}
          confirmLabel="Delete group"
          error={groupDeleteError}
          busy={groupDeleteBusy}
          onCancel={() => { if (!groupDeleteBusy) setDeletingGroup(null); }}
          onConfirm={() => void deleteGroup()}
        />
      )}
      {deletingItem && (
        <ConfirmDialog
          title="Delete this item?"
          message={`${deletingItem.name} will be removed. An item used in bills cannot be deleted.`}
          confirmLabel="Delete item"
          error={itemDeleteError}
          busy={itemDeleteBusy}
          onCancel={() => { if (!itemDeleteBusy) setDeletingItem(null); }}
          onConfirm={() => void deleteItem()}
        />
      )}
    </div>
  );
}
