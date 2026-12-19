"use client";
import { softTile, TILE_CARD } from '@/lib/uiTone';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { BadgePercent, CircleDollarSign, HandCoins, Loader2, Paperclip, Plus, ReceiptText, Search, Users, X, type LucideIcon } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import RowActions from "@/components/RowActions";
import { EmptyState, ErrorState, LoadingState } from "@/components/ContentState";
import { toast } from "@/components/ToastProvider";
import PaymentOutForm from "@/components/purchases/PaymentOutForm";
import { api, getAllPages, getApiError, getCurrentUser } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/format";
import type { BusinessDocument, PaymentOutReceipt } from "@/types";
import { usePageState } from '@/lib/navigation';

type FormState = { receipt?: PaymentOutReceipt; supplierId?: string; billId?: string } | null;

/*
 * Solid colours only: the app theme turns gradients in the main area white, and keeps text white only on
 * the filled backgrounds it lists (icon tiles carry `text-white` themselves). Everything sits inside one
 * wrapper so the old `main > .mb-4.grid` route rules in reference.css don't reach the cards.
 */

/** Payment-Out: money paid to suppliers, and the purchase bills each payment settled. */
export default function PaymentOutRegister() {
  const [rows, setRows] = useState<PaymentOutReceipt[]>([]);
  const [query, setQuery] = usePageState('PaymentOutRegister.query', "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [supplier, setSupplier] = useState("ALL");
  const [form, setForm] = useState<FormState>(null);
  const [voiding, setVoiding] = useState<PaymentOutReceipt | null>(null);
  const [deleting, setDeleting] = useState<PaymentOutReceipt | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [restoringId, setRestoringId] = useState("");
  const [showVoided, setShowVoided] = useState(true);
  // Deleting is permanent, so only owners get it; everyone else can void instead.
  const [canDelete, setCanDelete] = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const { data } = await getAllPages<PaymentOutReceipt>("/payment-out");
      setRows(data);
    } catch (loadError) {
      setError(getApiError(loadError, "Could not load payment-out records."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void getCurrentUser().then((current) => setCanDelete(current?.role === "OWNER" || current?.role === "SUPER_ADMIN")).catch(() => undefined);
  }, [load]);

  // "Make payment" on Purchase Bills links here with ?billId=<bill>.
  const requestedBillId = useRef(typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("billId") : null);
  useEffect(() => {
    const billId = requestedBillId.current;
    if (!billId) return;
    requestedBillId.current = null;
    api.get<BusinessDocument>(`/documents/${billId}`)
      .then(({ data }) => {
        if (data.supplierId) setForm({ supplierId: data.supplierId, billId });
        else toast.error("This bill has no supplier, so a payment can't be recorded against it.");
      })
      .catch((billError) => toast.error(getApiError(billError, "Could not open that bill.")));
  }, []);

  const activeRows = useMemo(() => rows.filter((row) => !row.voidedAt), [rows]);
  const voidedCount = rows.length - activeRows.length;
  const supplierList = useMemo(() => {
    const map = new Map<string, { count: number; paid: number }>();
    for (const r of rows) {
      const n = r.supplier?.name || "Not assigned";
      const entry = map.get(n) ?? { count: 0, paid: 0 };
      entry.count += 1;
      if (!r.voidedAt) entry.paid += r.paid;
      map.set(n, entry);
    }
    return [...map.entries()].map(([name, entry]) => ({ name, ...entry })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const visible = showVoided ? rows : activeRows;
    return visible
      .filter((row) => {
        const matchSupplier = supplier === "ALL" || (row.supplier?.name || "Not assigned") === supplier;
        const matchQuery = !term || [row.receiptNumber, row.supplier?.name, row.reference, ...row.paymentTypes, ...row.bills.flatMap((bill) => [bill.documentNumber, bill.referenceNumber])].some((value) => value?.toLowerCase().includes(term));
        return matchSupplier && matchQuery;
      })
      .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());
  }, [activeRows, query, rows, showVoided, supplier]);
  const totals = useMemo(() => ({
    paid: activeRows.reduce((sum, row) => sum + row.paid, 0),
    discount: activeRows.reduce((sum, row) => sum + row.discount, 0),
    suppliers: new Set(activeRows.map((row) => row.supplierId ?? row.supplier?.name ?? "")).size,
  }), [activeRows]);
  const shownPaid = useMemo(() => filtered.reduce((sum, row) => sum + (row.voidedAt ? 0 : row.paid), 0), [filtered]);

  const restore = useCallback(async (receipt: PaymentOutReceipt) => {
    setRestoringId(receipt.id);
    try {
      await api.post(`/payment-out/${receipt.id}/restore`);
      toast.success("Payment restored", { description: `${receipt.receiptNumber} is applied to its bills again.` });
      await load({ quiet: true });
    } catch (restoreError) {
      toast.error(getApiError(restoreError, "Could not restore payment."));
    } finally {
      setRestoringId("");
    }
  }, [load]);

  async function remove() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await api.delete(`/payment-out/${deleting.id}`);
      toast.success("Payment deleted", { description: `${deleting.receiptNumber} was removed permanently.` });
      setDeleting(null);
      await load({ quiet: true });
    } catch (deleteError) {
      toast.error(getApiError(deleteError, "Could not delete payment."));
    } finally {
      setDeleteBusy(false);
    }
  }

  const supplierButton = (name: string, count: number, paid: number | null, active: boolean, onClick: () => void) => (
    <button
      key={name}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${active ? "bg-[#eef3ff] font-bold shadow-[inset_3px_0_0_#f5b700]" : "hover:bg-white"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        {paid !== null && <span className="block truncate text-micro opacity-80">{formatCurrency(paid)} paid</span>}
      </span>
      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-micro font-bold ${active ? "bg-white" : "bg-slate-200"}`}>{count}</span>
    </button>
  );

  const actionsFor = (row: PaymentOutReceipt) => {
    const voided = Boolean(row.voidedAt);
    if (restoringId === row.id) {
      return (
        <span className="inline-flex h-8 w-8 items-center justify-center" role="status" aria-label="Restoring payment">
          <Loader2 size={16} className="animate-spin" />
        </span>
      );
    }
    return (
      <RowActions label={`Actions for ${row.receiptNumber}`} actions={[
        { label: voided ? "View details" : "View / Edit details", icon: voided ? "view" : "edit", onClick: () => setForm({ receipt: row }) },
        Boolean(row.supplierId) && !voided && { label: "New payment to this party", icon: "payment", onClick: () => setForm({ supplierId: row.supplierId ?? undefined }) },
        ...row.bills.slice(0, 3).map((bill) => ({ label: `Open bill ${bill.referenceNumber || bill.documentNumber}`, icon: "view" as const, href: `/documents/${bill.id}` })),
        voided
          ? { label: "Restore payment", icon: "restore", onClick: () => void restore(row) }
          : { label: "Void payment", icon: "cancel", danger: true, onClick: () => setVoiding(row) },
        canDelete && { label: "Delete permanently", icon: "delete", danger: true, onClick: () => setDeleting(row) },
      ]} />
    );
  };

  return (
    <div className="min-w-0">
      {/* Header */}
      <section className="mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><HandCoins size={24} /></span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">Payment-Out</h1>
            <p className="mt-0.5 text-xs">Money paid to suppliers, and the purchase bills each payment settled.</p>
          </div>
        </div>
        <button type="button" onClick={() => setForm({})} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700">
          <Plus aria-hidden="true" size={16} /> Add Payment-Out
        </button>
      </section>

      {/* Figures */}
      <section className="mb-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4" aria-label="Payment-Out summary">
        <Figure icon={ReceiptText} label="Payments" value={activeRows.length.toLocaleString("en-IN")} tile="bg-blue-600" />
        <Figure icon={CircleDollarSign} label="Total paid" value={formatCurrency(totals.paid)} tile="bg-red-600" />
        <Figure icon={BadgePercent} label="Discount received" value={formatCurrency(totals.discount)} tile="bg-emerald-600" />
        <Figure icon={Users} label="Suppliers paid" value={totals.suppliers.toLocaleString("en-IN")} tile="bg-violet-600" />
      </section>

      {/* Register */}
      <section className="flex min-h-[420px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <aside className="hidden w-52 shrink-0 flex-col border-r border-slate-200 bg-slate-50 xl:flex" aria-label="Filter by supplier">
          <p className="border-b border-slate-200 px-3.5 py-3 text-micro font-extrabold uppercase tracking-[0.08em]">Suppliers</p>
          <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
            {supplierButton("All suppliers", rows.length, null, supplier === "ALL", () => setSupplier("ALL"))}
            {supplierList.map((s) => supplierButton(s.name, s.count, s.paid, supplier === s.name, () => setSupplier(s.name === supplier ? "ALL" : s.name)))}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-extrabold">Payment Out register</h2>
              <p className="text-caption">{filtered.length} of {rows.length} payments{supplier !== "ALL" ? ` · ${supplier}` : ""} · newest first</p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
              <select aria-label="Supplier" value={supplier} onChange={(event) => setSupplier(event.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs xl:hidden">
                <option value="ALL">All suppliers ({rows.length})</option>
                {supplierList.map((s) => <option key={s.name} value={s.name}>{s.name} ({s.count})</option>)}
              </select>
              {voidedCount > 0 && (
                <label className="inline-flex shrink-0 items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={showVoided} onChange={(event) => setShowVoided(event.target.checked)} />
                  Show voided ({voidedCount})
                </label>
              )}
              <label className="relative w-full sm:w-72">
                <span className="sr-only">Search payment out</span>
                <Search aria-hidden="true" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Receipt, party, bill, reference..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                {query && (
                  <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full hover:bg-slate-100">
                    <X aria-hidden="true" size={13} />
                  </button>
                )}
              </label>
            </div>
          </div>

          {loading ? (
            <LoadingState label="Loading payments..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void load()} />
          ) : filtered.length === 0 ? (
            <div className="py-4">
              <EmptyState
                icon={CircleDollarSign}
                title="No outgoing payments"
                description={query || supplier !== "ALL" ? "Try a different search or supplier." : "Record a payment to a supplier to settle their purchase bills."}
              />
              {!query && supplier === "ALL" && (
                <div className="flex justify-center pb-4">
                  <button type="button" onClick={() => setForm({})} className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white"><Plus aria-hidden="true" size={16} /> Add Payment-Out</button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Wide screens: a fixed-width table that always fits, so there is no side scroll. */}
              <div className="hidden flex-1 lg:block">
                <table className="w-full table-fixed text-left text-xs">
                  <colgroup>
                    <col className="w-[17%]" />
                    <col className="w-[27%]" />
                    <col className="w-[24%]" />
                    <col className="w-[16%]" />
                    <col className="w-[11%]" />
                    <col className="w-12" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-micro font-extrabold uppercase tracking-[0.08em]">
                      <th className="px-4 py-2.5">Receipt</th>
                      <th className="px-3 py-2.5">Party &amp; payment</th>
                      <th className="px-3 py-2.5">Bills settled</th>
                      <th className="px-3 py-2.5 text-right">Amount</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((row) => {
                      const voided = Boolean(row.voidedAt);
                      return (
                        <tr key={row.id} className={`border-b border-slate-100 align-top transition ${voided ? "opacity-60" : "hover:bg-blue-50/60"}`}>
                          <td className="px-4 py-3">
                            <button type="button" onClick={() => setForm({ receipt: row })} className="block max-w-full truncate font-bold hover:underline">{row.receiptNumber}</button>
                            <span className="block truncate text-caption">{formatDate(row.paidAt)}</span>
                          </td>
                          <td className="px-3 py-3" title={row.supplier?.name}>
                            <div className="flex min-w-0 items-start gap-2.5">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white" aria-hidden="true">{(row.supplier?.name || "?").charAt(0).toUpperCase()}</span>
                              <span className="min-w-0">
                                <strong className="block truncate font-bold">{row.supplier?.name || "Not assigned"}</strong>
                                <PaymentMeta row={row} />
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3"><BillLinks row={row} /></td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            <span className={`block truncate font-bold ${voided ? "line-through" : ""}`}>{formatCurrency(row.paid)}</span>
                            {row.discount > 0 && <span className="block truncate text-caption">+ {formatCurrency(row.discount)} disc.</span>}
                          </td>
                          <td className="px-3 py-3"><StatusPill row={row} /></td>
                          <td className="px-1 py-2 text-center">{actionsFor(row)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Narrow screens: one card per payment. */}
              <ul className="flex-1 divide-y divide-slate-100 lg:hidden">
                {filtered.map((row) => {
                  const voided = Boolean(row.voidedAt);
                  return (
                    <li key={row.id} className={`flex gap-3 px-4 py-3 ${voided ? "opacity-60" : ""}`}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white" aria-hidden="true">{(row.supplier?.name || "?").charAt(0).toUpperCase()}</span>
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <strong className="block truncate text-sm font-bold">{row.supplier?.name || "Not assigned"}</strong>
                            <button type="button" onClick={() => setForm({ receipt: row })} className="font-semibold hover:underline">{row.receiptNumber}</button>
                            <span className="text-caption"> · {formatDate(row.paidAt)}</span>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className={`block font-extrabold tabular-nums ${voided ? "line-through" : ""}`}>{formatCurrency(row.paid)}</span>
                            {row.discount > 0 && <span className="block text-caption">+ {formatCurrency(row.discount)} disc.</span>}
                          </div>
                        </div>
                        <PaymentMeta row={row} />
                        <div className="mt-1.5 flex items-end justify-between gap-2">
                          <div className="min-w-0 flex-1"><BillLinks row={row} /></div>
                          <div className="flex shrink-0 items-center gap-1"><StatusPill row={row} />{actionsFor(row)}</div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                <span>{filtered.length} {filtered.length === 1 ? "payment" : "payments"} shown{voidedCount > 0 && showVoided ? " · voided payments not counted" : ""}</span>
                <span>Paid: <strong className="text-sm font-extrabold">{formatCurrency(shownPaid)}</strong></span>
              </div>
            </>
          )}
        </div>
      </section>

      {form && (
        <PaymentOutForm
          receipt={form.receipt}
          initialSupplierId={form.supplierId}
          initialBillId={form.billId}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            void load({ quiet: true });
          }}
        />
      )}
      {voiding && (
        <VoidPaymentModal
          receipt={voiding}
          onClose={() => setVoiding(null)}
          onVoided={(receipt) => {
            setVoiding(null);
            toast.warning("Payment voided", {
              description: `${receipt.receiptNumber} no longer counts against its bills.`,
              duration: 10000,
              action: { label: "Undo", onClick: () => void restore(receipt) },
            });
            void load({ quiet: true });
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete payment permanently?"
          message={`${deleting.receiptNumber} (${formatCurrency(deleting.total)}) to ${deleting.supplier?.name || "the supplier"} will be removed${deleting.voidedAt ? "" : " and its amount added back to the bills it settled"}. This can't be undone. Use Void instead if you may need it again.`}
          confirmLabel="Delete permanently"
          busy={deleteBusy}
          onCancel={() => setDeleting(null)}
          onConfirm={() => void remove()}
        />
      )}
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

function VoidPaymentModal({ receipt, onClose, onVoided }: { receipt: PaymentOutReceipt; onClose: () => void; onVoided: (receipt: PaymentOutReceipt) => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await api.post(`/payment-out/${receipt.id}/void`, { reason: reason.trim() || undefined });
      onVoided(receipt);
    } catch (voidError) {
      setError(getApiError(voidError, "Could not void payment."));
      setSaving(false);
    }
  }
  return (
    <Modal title="Void payment?" onClose={onClose} size="sm">
      <div className="space-y-4">
        {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
        <p className="text-sm text-slate-600">
          <strong>{receipt.receiptNumber}</strong> ({formatCurrency(receipt.total)}) to {receipt.supplier?.name || "the supplier"} will stop counting against{" "}
          {receipt.bills.length === 1 ? "its bill" : `its ${receipt.bills.length} bills`}. The record is kept and you can restore it at any time.
        </p>
        <label className="block">
          <span className="label">Reason (optional)</span>
          <input autoFocus maxLength={500} className="input-field" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Wrong party, duplicate entry..." />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onClose}>Keep payment</button>
          <button type="button" disabled={saving} onClick={() => void confirm()} className="inline-flex min-w-24 items-center justify-center gap-2 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-60">
            {saving ? "Voiding..." : "Void payment"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function StatusPill({ row }: { row: PaymentOutReceipt }) {
  return row.voidedAt ? (
    <span title={row.voidReason ? `Reason: ${row.voidReason}` : undefined} className="inline-block rounded-full bg-slate-200 px-2 py-1 text-micro font-bold">Voided</span>
  ) : (
    <span className="inline-block rounded-full bg-emerald-100 px-2 py-1 text-micro font-bold">Paid</span>
  );
}

/** Payment type, reference and attachments, on one short line under the party name. */
function PaymentMeta({ row }: { row: PaymentOutReceipt }) {
  const type = row.paymentTypes.join(", ") || "Discount only";
  return (
    <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-caption" title={type}>
      <span className="max-w-full truncate rounded bg-slate-100 px-1.5 py-0.5 font-semibold">{type}</span>
      {row.reference && <span className="max-w-full truncate">Ref: {row.reference}</span>}
      {row.attachmentCount > 0 && (
        <span className="inline-flex items-center gap-0.5" title={`${row.attachmentCount} attachment${row.attachmentCount === 1 ? "" : "s"}`}>
          <Paperclip aria-hidden="true" size={11} />{row.attachmentCount}
        </span>
      )}
    </span>
  );
}

function BillLinks({ row }: { row: PaymentOutReceipt }) {
  if (!row.bills.length) return <span>—</span>;
  return (
    <span className="block min-w-0">
      {row.bills.slice(0, 2).map((bill) => (
        <Link key={bill.id} href={`/documents/${bill.id}`} className="block truncate hover:underline" title={`${bill.referenceNumber || bill.documentNumber} · ${formatCurrency(bill.settled)}`}>
          {bill.referenceNumber || bill.documentNumber} · {formatCurrency(bill.settled)}
        </Link>
      ))}
      {row.bills.length > 2 && <span className="text-caption">+{row.bills.length - 2} more</span>}
    </span>
  );
}
