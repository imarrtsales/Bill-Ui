'use client';
import { softTile, TILE_CARD } from '@/lib/uiTone';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, FileText, IndianRupee, Phone, Plus, Search, TriangleAlert, Truck, Users, X, type LucideIcon } from 'lucide-react';
import ConfirmDialog from '@/components/ConfirmDialog';
import Modal from '@/components/Modal';
import RowActions from '@/components/RowActions';
import PaymentOutForm from '@/components/purchases/PaymentOutForm';
import { EmptyState, ErrorState, LoadingState } from '@/components/ContentState';
import { toast } from '@/components/ToastProvider';
import { api, getAllPages, getApiError, getCurrentUser } from '@/lib/api';
import { buildSupplierSummary, type CounterpartyRow } from '@/lib/counterparty-dashboard';
import { formatCurrency } from '@/lib/format';
import type { BusinessDocument, Party, Supplier } from '@/types';
import { usePageState } from '@/lib/navigation';
import { readReturnTo, returnUrl } from '@/lib/returnTo';

/*
 * Solid colours only: the app theme turns gradients in the main area white, and keeps text white only on
 * the filled backgrounds it lists (icon tiles carry `text-white` themselves).
 */

const normalName = (value?: string | null) => (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const phoneKey = (value?: string | null) => (value ?? '').replace(/\D/g, '').slice(-10);

/**
 * Suppliers and customers are the same people (parties), but they are stored as separate records with their
 * own ids. Finds the party a supplier belongs to: same GSTIN, else same phone (last 10 digits), else same name.
 */
function matchParty(supplier: Supplier, parties: Party[]): Party | undefined {
  const gstin = supplier.gstin?.trim().toUpperCase();
  const phone = phoneKey(supplier.phone);
  const name = normalName(supplier.name);
  return (gstin ? parties.find((party) => party.gstin?.trim().toUpperCase() === gstin) : undefined)
    ?? (phone.length === 10 ? parties.find((party) => phoneKey(party.phone) === phone || phoneKey(party.whatsappNumber) === phone) : undefined)
    ?? parties.find((party) => normalName(party.name) === name || (!!party.billingName && normalName(party.billingName) === name));
}

/** One line of the list: a supplier (with its party, if one matches) or a party that is not a supplier yet. */
type Row = { key: string; name: string; supplier?: Supplier; party?: Party; stats?: CounterpartyRow };

/** Suppliers: who you buy from, what you have bought and what you still owe them. */
export default function SupplierRegister() {
  const router = useRouter();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [bills, setBills] = useState<BusinessDocument[]>([]);
  const [billsUnavailable, setBillsUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = usePageState('SupplierRegister.query', '');
  const [editing, setEditing] = useState<Supplier | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  /** Supplier being paid in the Payment-Out form (balance due, payment types, bills to settle). */
  const [paying, setPaying] = useState<Supplier | null>(null);
  /** Party being saved as a supplier (from Pay / Add as supplier on a customer-only row). */
  const [converting, setConverting] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [canDelete, setCanDelete] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [supplierResult, billResult, partyResult] = await Promise.allSettled([
      getAllPages<Supplier>('/suppliers'),
      getAllPages<BusinessDocument>('/documents', { params: { type: 'PURCHASE_INVOICE' } }),
      getAllPages<Party>('/parties'),
    ]);
    if (supplierResult.status === 'rejected') {
      setError(getApiError(supplierResult.reason, 'Could not load suppliers.'));
    } else {
      setSuppliers(supplierResult.value.data);
    }
    setBills(billResult.status === 'fulfilled' ? billResult.value.data : []);
    setBillsUnavailable(billResult.status === 'rejected');
    setParties(partyResult.status === 'fulfilled' ? partyResult.value.data : []);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('create') === '1') setEditing(null);
    void getCurrentUser().then((user) => setCanDelete(user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN')).catch(() => setCanDelete(false));
  }, []);

  const summary = useMemo(() => buildSupplierSummary(suppliers, bills), [suppliers, bills]);

  /**
   * Customers and suppliers are the same people, so the list shows every supplier and also every party
   * that is not a supplier yet (marked "Customer"). Each supplier is paired with its party when one matches.
   */
  const allRows = useMemo<Row[]>(() => {
    const partyOf = new Map<string, Party>();
    for (const supplier of suppliers) {
      const party = matchParty(supplier, parties);
      if (party) partyOf.set(supplier.id, party);
    }
    const paired = new Set([...partyOf.values()].map(({ id }) => id));
    return [
      ...suppliers.map((supplier) => ({ key: `s:${supplier.id}`, name: supplier.name, supplier, party: partyOf.get(supplier.id), stats: summary.byId.get(supplier.id) })),
      ...parties.filter(({ id }) => !paired.has(id)).map((party) => ({ key: `p:${party.id}`, name: party.name, party })),
    ];
  }, [suppliers, parties, summary]);
  const customerOnlyCount = allRows.filter((row) => !row.supplier).length;

  const rows = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allRows
      .filter(({ supplier, party }) => !term || [
        supplier?.name, supplier?.contactName, supplier?.phone, supplier?.email, supplier?.notes,
        party?.name, party?.billingName, party?.code, party?.group, party?.phone, party?.email,
      ].some((value) => value?.toLowerCase().includes(term)))
      .sort((a, b) => (b.stats?.outstanding ?? 0) - (a.stats?.outstanding ?? 0) || a.name.localeCompare(b.name));
  }, [allRows, query]);

  /** The customer (party) window for a row; with no matching party, the party list searched by its name. */
  function partyHref(row: Row) {
    return row.party ? `/parties/${row.party.id}` : `/parties/details?search=${encodeURIComponent(row.name)}`;
  }

  /**
   * Payment-Out needs a supplier record, so paying a party that is only a customer first saves it as a
   * supplier (same name, phone, email, GSTIN and address), then opens the payment form.
   */
  async function pay(row: Row) {
    if (row.supplier) return setPaying(row.supplier);
    if (!row.party || converting) return;
    setConverting(row.party.id);
    try {
      setPaying(await addAsSupplier(row.party));
    } catch {
      /* addAsSupplier already showed the error. */
    } finally {
      setConverting('');
    }
  }

  async function addAsSupplier(party: Party) {
    try {
      const payload = {
        name: party.name.trim(),
        phone: party.phone?.trim() || undefined,
        email: party.email?.trim().toLowerCase() || undefined,
        gstin: party.gstin?.trim().toUpperCase() || undefined,
        address: party.billingAddr?.trim() || undefined,
      };
      const { data } = await api.post<Supplier>('/suppliers', payload);
      setSuppliers((current) => [...current, data]);
      toast.success('Added as supplier', { description: data.name });
      return data;
    } catch (addError) {
      toast.error(getApiError(addError, `Could not add ${party.name} as a supplier.`));
      throw addError;
    }
  }

  function saved(supplier: Supplier, created: boolean) {
    setSuppliers((current) => created ? [...current, supplier] : current.map((entry) => entry.id === supplier.id ? { ...entry, ...supplier } : entry));
    (created ? toast.success : toast.warning)(created ? 'Supplier added' : 'Supplier updated', { description: supplier.name });
    setEditing(undefined);
    if (created) finishAdding(supplier);
  }

  // Opened from another form's "New supplier" (?create=1&returnTo=…): after saving or cancelling, go back there.
  const returnTo = useRef<string | null>(null);
  useEffect(() => { returnTo.current = readReturnTo(); }, []);
  function finishAdding(supplier?: Supplier) {
    const back = returnTo.current;
    if (!back) return;
    returnTo.current = null;
    router.push(returnUrl(back, 'supplierId', supplier?.id));
  }

  async function confirmDelete() {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api.delete(`/suppliers/${deleting.id}`);
      setSuppliers((current) => current.filter((entry) => entry.id !== deleting.id));
      toast.danger('Supplier deleted', { description: deleting.name });
      setDeleting(null);
    } catch (deleteFailure) {
      setDeleteError(getApiError(deleteFailure, 'Could not delete this supplier. Suppliers with bills or orders cannot be deleted.'));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="min-w-0">
      {/* Header */}
      <section className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Truck size={24} /></span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">Suppliers</h1>
            <p className="mt-0.5 text-xs">Everyone you buy fabric, materials and job work from, with what you owe them, plus all your parties.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/purchases/bills/new" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold transition hover:bg-slate-50">
            <FileText aria-hidden="true" size={16} className="text-orange-600" /> New purchase bill
          </Link>
          <button type="button" onClick={() => setEditing(null)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700">
            <Plus aria-hidden="true" size={16} /> Add supplier
          </button>
        </div>
      </section>

      {loading ? <section className="card"><LoadingState label="Loading suppliers..." /></section> : error ? <section className="card"><ErrorState message={error} onRetry={load} /></section> : (
        <>
          <section className="mb-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4" aria-label="Supplier summary">
            <Figure icon={Users} label="Suppliers & parties" value={allRows.length.toLocaleString('en-IN')} tile="bg-blue-600" />
            <Figure icon={FileText} label="Total purchases" value={formatCurrency(summary.periodAmount)} tile="bg-orange-500" />
            <Figure icon={IndianRupee} label="Payable" value={formatCurrency(summary.outstanding)} tile="bg-red-600" />
            <Figure icon={TriangleAlert} label="Suppliers with dues" value={summary.withDues.toLocaleString('en-IN')} tile="bg-amber-500" />
          </section>

          {billsUnavailable && <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs">Purchase bills could not be loaded, so purchase and due amounts show as zero. <button type="button" className="font-bold underline" onClick={() => void load()}>Retry</button></p>}

          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-extrabold">Supplier list</h2>
                <p className="text-caption">{rows.length} of {allRows.length} · {suppliers.length} {suppliers.length === 1 ? 'supplier' : 'suppliers'}{customerOnlyCount > 0 && `, ${customerOnlyCount} ${customerOnlyCount === 1 ? 'customer' : 'customers'}`} · most due first</p>
              </div>
              <label className="relative w-full sm:w-72">
                <span className="sr-only">Search suppliers</span>
                <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input type="search" className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Search name, contact or phone" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
            </div>

            {allRows.length === 0 ? (
              <div className="py-4">
                <EmptyState icon={Building2} title="No suppliers yet" description="Add your fabric, accessory and job-work suppliers to track purchases and dues." />
                <div className="flex justify-center pb-4">
                  <button type="button" onClick={() => setEditing(null)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white"><Plus aria-hidden="true" size={16} /> Add supplier</button>
                </div>
              </div>
            ) : rows.length === 0 ? (
              <p className="p-8 text-center text-sm">No suppliers match your search.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-micro font-extrabold uppercase tracking-[0.08em]">
                      <th className="px-4 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5">Phone</th>
                      <th className="px-3 py-2.5 text-right">Bills</th>
                      <th className="px-3 py-2.5 text-right">Purchases</th>
                      <th className="px-3 py-2.5 text-right">Due</th>
                      <th className="w-12"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const { supplier, party, stats } = row;
                      const due = stats?.outstanding ?? 0;
                      const phone = supplier?.phone || party?.phone;
                      const details = supplier ? [supplier.contactName, supplier.notes] : [party?.code, party?.group];
                      const busy = !supplier && converting === party?.id;
                      return (
                        <tr key={row.key} className="cursor-pointer border-b border-slate-100 transition hover:bg-blue-50/60" onClick={(event) => { if (!(event.target as HTMLElement).closest('a, button')) router.push(partyHref(row)); }}>
                          <td className="max-w-72 px-4 py-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${supplier ? 'bg-orange-500' : 'bg-blue-600'}`} aria-hidden="true">{row.name.charAt(0).toUpperCase()}</span>
                              <span className="min-w-0">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <Link href={partyHref(row)} className="truncate font-bold hover:text-blue-700 hover:underline" title="Open in customer window">{row.name}</Link>
                                  {!supplier && <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-micro font-bold">Customer</span>}
                                </span>
                                <span className="block truncate text-caption">{details.filter(Boolean).join(' · ') || '—'}</span>
                              </span>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            {phone ? <a href={`tel:${phone}`} className="inline-flex items-center gap-1.5 hover:underline"><Phone size={12} aria-hidden="true" className="text-blue-600" />{phone}</a> : '—'}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{stats?.count ?? 0}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{formatCurrency(stats?.periodAmount ?? 0)}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right">
                            <span className="inline-flex items-center gap-2">
                              {due > 0
                                ? <span className="rounded-full bg-amber-100 px-2 py-1 font-bold tabular-nums">{formatCurrency(due)}</span>
                                : <span className="rounded-full bg-emerald-100 px-2 py-1 text-micro font-bold">No dues</span>}
                              {/* Always shown: the Payment-Out form loads the supplier's open bills and payable balance itself. */}
                              <button type="button" disabled={busy} onClick={() => void pay(row)} title={supplier ? `Make payment to ${row.name}` : `Add ${row.name} as a supplier and make a payment`} className="inline-flex h-7 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-micro font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60">
                                <IndianRupee size={12} aria-hidden="true" /> {busy ? 'Adding...' : 'Pay'}
                              </button>
                            </span>
                          </td>
                          <td className="px-1 text-center" onClick={(event) => event.stopPropagation()}>
                            <RowActions label={`Actions for ${row.name}`} actions={supplier ? [
                              { label: 'Open customer window', icon: <Users size={15} />, href: partyHref(row) },
                              { label: 'Make payment', icon: 'payment', onClick: () => setPaying(supplier) },
                              { label: 'Edit supplier', icon: 'edit', onClick: () => setEditing(supplier) },
                              { label: 'New purchase bill', icon: <FileText size={15} />, href: '/purchases/bills/new' },
                              canDelete && { label: 'Delete', icon: 'delete', danger: true, onClick: () => { setDeleteError(''); setDeleting(supplier); } },
                            ] : [
                              { label: 'Open customer window', icon: <Users size={15} />, href: partyHref(row) },
                              { label: 'Make payment', icon: 'payment', onClick: () => void pay(row) },
                              { label: 'Add as supplier', icon: <Plus size={15} />, onClick: () => { if (party && !converting) { setConverting(party.id); void addAsSupplier(party).catch(() => undefined).finally(() => setConverting('')); } } },
                            ]} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {paying && <PaymentOutForm initialSupplierId={paying.id} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); void load(); }} />}
      {editing !== undefined && <SupplierFormModal supplier={editing} onClose={() => { const adding = editing === null; setEditing(undefined); if (adding) finishAdding(); }} onSaved={saved} />}
      {deleting && <ConfirmDialog title="Delete supplier?" message={`${deleting.name} will be removed from your supplier list.`} error={deleteError} busy={deleteBusy} onCancel={() => setDeleting(null)} onConfirm={() => void confirmDelete()} />}
    </div>
  );
}

function Figure({ icon: Icon, label, value, tile }: { icon: LucideIcon; label: string; value: string; tile: string }) {
  return (
    <article className={`flex min-w-0 items-center gap-3 rounded-2xl border p-4 shadow-sm ${TILE_CARD}`}>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${softTile(tile)}`} aria-hidden="true"><Icon size={20} /></span>
      <div className="min-w-0">
        <p className="truncate text-caption font-bold uppercase tracking-wider">{label}</p>
        <p className="mt-0.5 truncate text-xl font-extrabold">{value}</p>
      </div>
    </article>
  );
}

/** Add / edit supplier. GSTIN is not asked for; when editing, a GSTIN already saved is left as it is. */
export function SupplierFormModal({ supplier, onClose, onSaved }: { supplier: Supplier | null; onClose: () => void; onSaved: (supplier: Supplier, created: boolean) => void }) {
  const [form, setForm] = useState({ name: supplier?.name ?? '', contactName: supplier?.contactName ?? '', phone: supplier?.phone ?? '', email: supplier?.email ?? '', address: supplier?.address ?? '', notes: supplier?.notes ?? '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) { setError('Enter the supplier name.'); return; }
    setSaving(true);
    setError('');
    // When editing, send empty strings so cleared fields are cleared; when creating, omit empty fields.
    const value = (text: string) => text.trim() || (supplier ? '' : undefined);
    const payload = { name: form.name.trim(), contactName: value(form.contactName), phone: value(form.phone), email: form.email.trim().toLowerCase() || undefined, address: value(form.address), notes: value(form.notes) };
    try {
      const { data } = supplier ? await api.patch<Supplier>(`/suppliers/${supplier.id}`, payload) : await api.post<Supplier>('/suppliers', payload);
      onSaved(data, !supplier);
    } catch (saveError) {
      setError(getApiError(saveError, 'Could not save supplier.'));
    } finally {
      setSaving(false);
    }
  }

  const field = (label: string, key: keyof typeof form, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block"><span className="label">{label}</span><input className="input-field" value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} {...props} /></label>
  );

  return (
    <Modal title={supplier ? 'Edit supplier' : 'Add supplier'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3.5">
        {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700"><X aria-hidden="true" size={14} className="mt-0.5 shrink-0" />{error}</div>}
        {field('Supplier / unit name *', 'name', { required: true, autoFocus: true, maxLength: 150 })}
        <div className="grid gap-3 sm:grid-cols-2">{field('Contact person', 'contactName', { maxLength: 150 })}{field('Phone', 'phone', { type: 'tel', maxLength: 20 })}</div>
        {field('Email', 'email', { type: 'email' })}
        <label className="block"><span className="label">Address</span><textarea rows={2} className="input-field resize-none" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} /></label>
        <label className="block"><span className="label">What they supply</span><textarea rows={2} className="input-field resize-none" placeholder="e.g. Fabric, stitching job work, printing…" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
        <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={onClose} className="btn-secondary">Cancel</button><button type="submit" disabled={saving} className="btn-primary min-w-28">{saving ? 'Saving...' : supplier ? 'Save changes' : 'Save supplier'}</button></div>
      </form>
    </Modal>
  );
}
