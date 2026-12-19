"use client";
import { softTile, TILE_CARD } from '@/lib/uiTone';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDownUp,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  FileText,
  Filter,
  FolderOpen,
  IndianRupee,
  MinusCircle,
  Plus,
  PlusCircle,
  ReceiptText,
  Search,
  ShoppingCart,
  Truck,
  X,
  type LucideIcon,
} from "lucide-react";

import StatusBadge from "@/components/StatusBadge";
import RowActions from "@/components/RowActions";
import { toast } from "@/components/ToastProvider";
import { useTransactionActions } from "@/components/transactionActions";
import DocumentConversionDialog from "@/components/documents/DocumentConversionDialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ContentState";
import { conversionOptions, conversionReversal, type ConversionRecord } from "@/lib/document-conversion";
import { api, getAllPages, getApiError } from "@/lib/api";
import { sumMoney } from "@/lib/billing";
import { DOCUMENT_CONFIG, DOCUMENT_STATUS_OPTIONS, DOCUMENT_TYPES } from "@/lib/documents";
import { formatCurrency, formatDate } from "@/lib/format";
import type { BusinessDocument, BusinessDocumentStatus, BusinessDocumentType } from "@/types";

type DateFilter = "ALL" | "30_DAYS" | "THIS_YEAR";
type SortOption = "NEWEST" | "OLDEST" | "VALUE_HIGH" | "VALUE_LOW";

const TYPE_ICONS: Record<BusinessDocumentType, LucideIcon> = {
  QUOTATION: FileText,
  SALES_ORDER: FileText,
  PROFORMA_INVOICE: ReceiptText,
  PURCHASE_INVOICE: ShoppingCart,
  DELIVERY_CHALLAN: Truck,
  CREDIT_NOTE: MinusCircle,
  DEBIT_NOTE: PlusCircle,
};

/*
 * Colours are solid on purpose: the app theme (reference.css) turns gradients inside the main area
 * white, and text-black.css keeps text white only on the filled backgrounds it lists.
 */

/**
 * Business Documents: every quotation, order, proforma, purchase invoice, challan and credit/debit note
 * in one register. A category card opens that type's own register page, "New Document" opens a create
 * page, and a document number opens the document.
 */
export default function DocumentsPage() {
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [status, setStatus] = useState<"ALL" | BusinessDocumentStatus>("ALL");
  const [query, setQuery] = useState("");
  const [dateFilter, setDateFilter] = useState<DateFilter>("ALL");
  const [sort, setSort] = useState<SortOption>("NEWEST");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCreateMenu, setShowCreateMenu] = useState(false);
  const createMenuRef = useRef<HTMLDivElement>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await getAllPages<BusinessDocument>("/documents");
      setDocuments(data);
    } catch (loadError: unknown) {
      setError(getApiError(loadError, "Could not load business documents."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  const { actionsFor, dialogs } = useTransactionActions(() => void loadDocuments());
  const [workflow, setWorkflow] = useState<{ record: ConversionRecord; action: "convert" | "reverse" } | null>(null);

  async function openPdf(document: BusinessDocument) {
    const tab = window.open("about:blank", "_blank");
    if (!tab) return toast.error("Allow pop-ups to view this PDF.");
    tab.opener = null;
    try {
      const { data } = await api.get<Blob>(`/documents/${document.id}/pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      tab.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (pdfError) {
      tab.close();
      toast.error(getApiError(pdfError, "Could not open PDF."));
    }
  }

  useEffect(() => {
    if (!showCreateMenu) return;
    const close = (event: MouseEvent) => { if (!createMenuRef.current?.contains(event.target as Node)) setShowCreateMenu(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setShowCreateMenu(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [showCreateMenu]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    const now = new Date();
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(now.getDate() - 30);
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    return documents
      .filter((document) => {
        if (status !== "ALL" && document.status !== status) return false;
        const issuedAt = new Date(document.issueDate);
        if (dateFilter === "30_DAYS" && issuedAt < thirtyDaysAgo) return false;
        if (dateFilter === "THIS_YEAR" && issuedAt < startOfYear) return false;
        if (!term) return true;
        return [document.documentNumber, document.party?.name, document.supplier?.name, document.referenceNumber, DOCUMENT_CONFIG[document.type].label]
          .some((value) => value?.toLowerCase().includes(term));
      })
      .sort((a, b) => {
        if (sort === "OLDEST") return new Date(a.issueDate).getTime() - new Date(b.issueDate).getTime();
        if (sort === "VALUE_HIGH") return Number(b.grandTotal) - Number(a.grandTotal);
        if (sort === "VALUE_LOW") return Number(a.grandTotal) - Number(b.grandTotal);
        return new Date(b.issueDate).getTime() - new Date(a.issueDate).getTime();
      });
  }, [documents, status, dateFilter, query, sort]);

  const summary = useMemo(() => ({
    total: documents.length,
    drafts: documents.filter((document) => document.status === "DRAFT").length,
    accepted: documents.filter((document) => document.status === "ACCEPTED").length,
    value: sumMoney(documents.map((document) => Number(document.grandTotal) || 0)),
  }), [documents]);

  const counts = useMemo(() => {
    const result = Object.fromEntries(DOCUMENT_TYPES.map((type) => [type, 0])) as Record<BusinessDocumentType, number>;
    for (const document of documents) result[document.type] += 1;
    return result;
  }, [documents]);

  const hasFilters = status !== "ALL" || dateFilter !== "ALL" || query.trim().length > 0;
  function clearFilters() {
    setStatus("ALL");
    setDateFilter("ALL");
    setQuery("");
  }

  return (
    <>
      {/* ── Header ─────────────────────────────────────────────── */}
      <section className="relative z-20 mb-4 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true">
            <FolderOpen size={24} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">Business Documents</h1>
            <p className="mt-0.5 text-xs">Quotations, orders, proforma, purchases, challans and notes in one register.</p>
          </div>
        </div>

        <div ref={createMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setShowCreateMenu((current) => !current)}
            aria-haspopup="menu"
            aria-controls="new-document-menu"
            aria-expanded={showCreateMenu}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Plus size={16} aria-hidden="true" /> New Document <ChevronDown size={15} aria-hidden="true" className={`transition ${showCreateMenu ? "rotate-180" : ""}`} />
          </button>
          {showCreateMenu && (
            <div id="new-document-menu" role="menu" aria-label="New document types" className="absolute right-0 top-full z-30 mt-2 max-h-[min(30rem,calc(100dvh-12rem))] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-[0_20px_50px_rgba(15,23,42,0.15)]">
              <p className="px-2.5 pb-1.5 pt-1 text-caption font-bold uppercase tracking-wider">Choose document type</p>
              {DOCUMENT_TYPES.map((documentType) => {
                const config = DOCUMENT_CONFIG[documentType];
                const Icon = TYPE_ICONS[documentType];
                return (
                  <Link key={documentType} role="menuitem" href={config.createPath} onClick={() => setShowCreateMenu(false)} className="flex items-center gap-3 rounded-xl px-2.5 py-2 transition hover:bg-slate-50">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${config.soft} ${config.accent}`} aria-hidden="true"><Icon size={16} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold">{config.label}</span>
                      <span className="block truncate text-caption">{config.description}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ── Summary ────────────────────────────────────────────── */}
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <SummaryCard label="Total documents" value={summary.total.toLocaleString("en-IN")} icon={FileText} tile="bg-blue-600" />
        <SummaryCard
          label="Drafts"
          value={summary.drafts.toLocaleString("en-IN")}
          icon={ReceiptText}
          tile="bg-amber-500"
          active={status === "DRAFT"}
          onClick={() => setStatus(status === "DRAFT" ? "ALL" : "DRAFT")}
        />
        <SummaryCard
          label="Accepted"
          value={summary.accepted.toLocaleString("en-IN")}
          icon={CheckCircle2}
          tile="bg-emerald-600"
          active={status === "ACCEPTED"}
          onClick={() => setStatus(status === "ACCEPTED" ? "ALL" : "ACCEPTED")}
        />
        <SummaryCard label="Document value" value={formatCurrency(summary.value)} icon={IndianRupee} tile="bg-violet-600" />
      </div>

      {/* ── Categories: each opens its own register page ───────── */}
      <section className="mb-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-extrabold">Document categories</h2>
          <p className="text-caption">Open a category&apos;s register</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">
          {DOCUMENT_TYPES.map((documentType) => {
            const config = DOCUMENT_CONFIG[documentType];
            const Icon = TYPE_ICONS[documentType];
            return (
              <Link
                key={documentType}
                href={config.registerPath}
                className={`group flex min-w-0 flex-col rounded-xl border bg-white p-3 transition hover:-translate-y-0.5 hover:shadow-md ${config.border}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${config.soft} ${config.accent}`} aria-hidden="true"><Icon size={17} /></span>
                  <span className="text-xl font-extrabold">{counts[documentType]}</span>
                </span>
                <span className="mt-2.5 truncate text-xs font-bold">{config.plural}</span>
                <span className="mt-0.5 inline-flex items-center gap-1 text-caption">
                  Open register <ArrowRight size={12} aria-hidden="true" className={`transition group-hover:translate-x-0.5 ${config.accent}`} />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* ── Register ───────────────────────────────────────────── */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="mr-auto min-w-0">
            <h2 className="truncate text-sm font-extrabold">Document register</h2>
            <p className="text-caption">{filtered.length} of {documents.length} records</p>
          </div>
          <label className="relative w-full sm:w-64">
            <span className="sr-only">Search documents</span>
            <Search size={13} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Number, party, reference..." className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
          </label>
          <FilterSelect label="Filter by status" icon={Filter} value={status} onChange={(value) => setStatus(value as typeof status)} options={[["ALL", "All statuses"], ...DOCUMENT_STATUS_OPTIONS.map(({ value, label }) => [value, label] as [string, string])]} />
          <FilterSelect label="Filter by date" icon={CalendarDays} value={dateFilter} onChange={(value) => setDateFilter(value as DateFilter)} options={[["ALL", "Any date"], ["30_DAYS", "Last 30 days"], ["THIS_YEAR", "This year"]]} />
          <FilterSelect label="Sort documents" icon={ArrowDownUp} value={sort} onChange={(value) => setSort(value as SortOption)} options={[["NEWEST", "Newest first"], ["OLDEST", "Oldest first"], ["VALUE_HIGH", "Value: high to low"], ["VALUE_LOW", "Value: low to high"]]} />
          {hasFilters && (
            <button type="button" onClick={clearFilters} className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-bold text-blue-600 hover:bg-blue-50">
              <X size={13} aria-hidden="true" /> Clear
            </button>
          )}
        </div>

        {loading ? (
          <LoadingState label="Loading documents..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadDocuments} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No documents found"
            description={documents.length ? "Try changing your filters or search." : "Create a quotation, purchase invoice, challan, or adjustment note."}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-xs">
              <caption className="sr-only">Business document register</caption>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-left text-micro font-extrabold uppercase tracking-[0.08em]">
                  <th className="px-4 py-2.5">Document</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Party / Supplier</th>
                  <th className="px-3 py-2.5">Issue date</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="w-12"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((businessDocument) => {
                  const config = DOCUMENT_CONFIG[businessDocument.type];
                  const Icon = TYPE_ICONS[businessDocument.type];
                  const name = businessDocument.party?.name || businessDocument.supplier?.name;
                  return (
                    <tr key={businessDocument.id} className="border-b border-slate-100 transition hover:bg-blue-50/60">
                      <td className="px-4 py-3">
                        <Link href={`/documents/${businessDocument.id}`} className="font-extrabold text-blue-700 hover:underline">{businessDocument.documentNumber}</Link>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-micro font-bold ${config.soft}`}>
                          <Icon size={12} aria-hidden="true" className={config.accent} /> {config.label}
                        </span>
                      </td>
                      <td className="max-w-[16rem] px-3 py-3">
                        <p className="truncate font-bold" title={name || undefined}>{name || "—"}</p>
                        <p className="mt-0.5 text-micro">{businessDocument.supplier ? "Supplier" : businessDocument.party ? "Party" : "Not assigned"}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">{formatDate(businessDocument.issueDate)}</td>
                      <td className="px-3 py-3"><StatusBadge status={businessDocument.status} /></td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-extrabold">{formatCurrency(businessDocument.grandTotal)}</td>
                      <td className="px-1 text-center">
                        <RowActions
                          label={`Actions for ${businessDocument.documentNumber}`}
                          actions={actionsFor(businessDocument, {
                            onPrint: () => void openPdf(businessDocument),
                            onConvert: conversionOptions(businessDocument).length ? () => setWorkflow({ record: businessDocument, action: "convert" }) : undefined,
                            onReverse: conversionReversal(businessDocument) ? () => setWorkflow({ record: businessDocument, action: "reverse" }) : undefined,
                            reverseLabel: conversionReversal(businessDocument)?.label,
                          })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-micro">
            <span>Showing <strong>{filtered.length}</strong> records{hasFilters ? " (filtered)" : ""}</span>
            <span>Total <strong>{formatCurrency(sumMoney(filtered.map((document) => Number(document.grandTotal) || 0)))}</strong></span>
          </div>
        )}
      </section>

      {workflow && (
        <DocumentConversionDialog record={workflow.record} action={workflow.action} onClose={() => setWorkflow(null)} onUpdated={() => void loadDocuments()} />
      )}
      {dialogs}
    </>
  );
}

function SummaryCard({ label, value, icon: Icon, tile, active, onClick }: {
  label: string;
  value: string;
  icon: LucideIcon;
  tile: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${softTile(tile)}`} aria-hidden="true"><Icon size={20} /></span>
      <span className="min-w-0">
        <span className="block text-caption font-bold uppercase tracking-wider">{label}</span>
        <span className="mt-0.5 block truncate text-xl font-extrabold">{value}</span>
        {onClick && <span className="block text-micro">{active ? "Showing only these · click to clear" : "Click to filter"}</span>}
      </span>
    </>
  );
  const className = `flex min-w-0 items-center gap-3 rounded-2xl border p-4 text-left shadow-sm ${TILE_CARD} ${active ? "ring-2 ring-slate-500 ring-offset-1" : ""}`;
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={`${className} transition hover:shadow-md`}>{body}</button>
  ) : (
    <div className={className}>{body}</div>
  );
}

function FilterSelect({ label, icon: Icon, value, onChange, options }: { label: string; icon: LucideIcon; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <Icon size={12} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} className="h-9 appearance-none rounded-lg border border-slate-200 bg-white pl-7 pr-7 text-xs font-semibold outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
        {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
      </select>
      <ChevronDown size={12} aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
    </label>
  );
}
