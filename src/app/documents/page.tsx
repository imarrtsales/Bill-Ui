"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDownUp,
  Ban,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  FilePen,
  FileText,
  Filter,
  FolderOpen,
  IndianRupee,
  LayoutGrid,
  MinusCircle,
  Plus,
  PlusCircle,
  ReceiptText,
  RefreshCw,
  Repeat,
  Search,
  ShoppingCart,
  Truck,
  X,
  type LucideIcon,
} from "lucide-react";

import { HeroButton, PremiumHero, StatCard, StatGrid, StatPill, TilePanel, premiumKit, type PremiumTone } from "@/components/premium/PremiumKit";
import StatusBadge from "@/components/StatusBadge";
import RowActions from "@/components/RowActions";
import { toast } from "@/components/ToastProvider";
import { useTransactionActions } from "@/components/transactionActions";
import DocumentConversionDialog from "@/components/documents/DocumentConversionDialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ContentState";
import { formatCompact } from "@/components/workspace/WorkspaceKit";
import { conversionOptions, conversionReversal, type ConversionRecord } from "@/lib/document-conversion";
import { api, clearApiCache, getAllPages, getApiError } from "@/lib/api";
import { sumMoney } from "@/lib/billing";
import { DOCUMENT_CONFIG, DOCUMENT_STATUS_OPTIONS, DOCUMENT_TYPES } from "@/lib/documents";
import { formatCurrency, formatDate } from "@/lib/format";
import type { BusinessDocument, BusinessDocumentStatus, BusinessDocumentType } from "@/types";
import styles from "../sales/SalesOverview.module.css";
import own from "./DocumentsPage.module.css";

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

/** Each document type keeps one colour across its tile, menu entry and chips. */
const TYPE_TONES: Record<BusinessDocumentType, PremiumTone> = {
  QUOTATION: "violet",
  SALES_ORDER: "royal",
  PROFORMA_INVOICE: "cyan",
  PURCHASE_INVOICE: "gold",
  DELIVERY_CHALLAN: "slate",
  CREDIT_NOTE: "green",
  DEBIT_NOTE: "red",
};

/** Cancelled and rejected documents are listed but not counted in any value. */
const isLive = (document: BusinessDocument) => document.status !== "CANCELLED" && document.status !== "REJECTED";
const valueOf = (list: BusinessDocument[]) => sumMoney(list.map((document) => Number(document.grandTotal) || 0));
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en-IN")} ${count === 1 ? one : many}`;

/**
 * Business Documents: every quotation, order, proforma, purchase invoice, challan and credit/debit note
 * in one register. A category card opens that type's own register page, "New Document" opens a create
 * page, and a document number opens the document.
 */
export default function DocumentsPage() {
  const [documents, setDocuments] = useState<BusinessDocument[]>([]);
  const [status, setStatus] = useState<"ALL" | BusinessDocumentStatus>("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | BusinessDocumentType>("ALL");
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
        if (typeFilter !== "ALL" && document.type !== typeFilter) return false;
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
  }, [documents, status, typeFilter, dateFilter, query, sort]);

  const summary = useMemo(() => {
    const now = new Date();
    const drafts = documents.filter((document) => document.status === "DRAFT");
    const accepted = documents.filter((document) => document.status === "ACCEPTED");
    return {
      total: documents.length,
      thisMonth: documents.filter(({ issueDate }) => {
        const date = new Date(issueDate);
        return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
      }).length,
      drafts: drafts.length,
      draftValue: valueOf(drafts),
      accepted: accepted.length,
      acceptedValue: valueOf(accepted),
      value: valueOf(documents.filter(isLive)),
      left: documents.filter((document) => !isLive(document)).length,
      converted: documents.filter((document) => document.status === "CONVERTED").length,
    };
  }, [documents]);

  const byType = useMemo(() => {
    const result = Object.fromEntries(DOCUMENT_TYPES.map((type) => [type, { count: 0, value: 0 }])) as Record<BusinessDocumentType, { count: number; value: number }>;
    for (const document of documents) {
      result[document.type].count += 1;
      if (isLive(document)) result[document.type].value += Number(document.grandTotal) || 0;
    }
    return result;
  }, [documents]);

  const hasFilters = status !== "ALL" || typeFilter !== "ALL" || dateFilter !== "ALL" || query.trim().length > 0;
  function clearFilters() {
    setStatus("ALL");
    setTypeFilter("ALL");
    setDateFilter("ALL");
    setQuery("");
  }
  const refresh = () => {
    clearApiCache();
    void loadDocuments();
  };
  const ready = !loading && !error;
  const show = (value: string) => (ready ? value : "—");

  const actionsOf = (businessDocument: BusinessDocument) => (
    <RowActions
      label={`Actions for ${businessDocument.documentNumber}`}
      actions={actionsFor(businessDocument, {
        onPrint: () => void openPdf(businessDocument),
        onConvert: conversionOptions(businessDocument).length ? () => setWorkflow({ record: businessDocument, action: "convert" }) : undefined,
        onReverse: conversionReversal(businessDocument) ? () => setWorkflow({ record: businessDocument, action: "reverse" }) : undefined,
        reverseLabel: conversionReversal(businessDocument)?.label,
      })}
    />
  );

  return (
    <div className={`${styles.page} ${premiumKit}`}>
      <div className={styles.content}>
        <PremiumHero
          icon={FolderOpen}
          eyebrow="Document register"
          title="Business Documents"
          subtitle="Quotations, orders, proforma, purchases, challans and notes in one register."
          actions={
            <>
              <HeroButton icon={RefreshCw} label="Refresh documents" iconOnly spin={loading} disabled={loading} onClick={refresh} />
              <div ref={createMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setShowCreateMenu((current) => !current)}
                  aria-haspopup="menu"
                  aria-controls="new-document-menu"
                  aria-expanded={showCreateMenu}
                  className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Plus size={16} aria-hidden="true" /> New Document <ChevronDown size={15} aria-hidden="true" className={own.chevron} data-open={showCreateMenu || undefined} />
                </button>
                {showCreateMenu && (
                  <div id="new-document-menu" role="menu" aria-label="New document types" className={own.menu}>
                    <p className={own.menuTitle}>Choose document type</p>
                    {DOCUMENT_TYPES.map((documentType) => {
                      const config = DOCUMENT_CONFIG[documentType];
                      const Icon = TYPE_ICONS[documentType];
                      return (
                        <Link key={documentType} role="menuitem" href={config.createPath} onClick={() => setShowCreateMenu(false)} className={own.menuItem} data-tone={TYPE_TONES[documentType]}>
                          <span className={own.menuIcon} aria-hidden="true"><Icon size={16} /></span>
                          <span className={own.menuText}>
                            <strong>{config.label}</strong>
                            <small>{config.description}</small>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          }
          facts={ready ? [
            { icon: CalendarDays, label: 'This month', value: plural(summary.thisMonth, 'document', 'documents') },
            { icon: Repeat, label: 'Converted', value: summary.converted },
            { icon: FileText, label: 'Types in use', value: `${DOCUMENT_TYPES.filter((type) => byType[type].count > 0).length} of ${DOCUMENT_TYPES.length}` },
            { icon: Ban, label: 'Cancelled or rejected', value: summary.left },
          ] : undefined}
        />

        {/* Figures: Drafts and Accepted also filter the register below. */}
        <StatGrid label="Document summary">
          <StatCard tone="royal" icon={FileText} label="Total documents" metric="total" value={show(summary.total.toLocaleString("en-IN"))} note={ready ? `${plural(summary.thisMonth, "document", "documents")} this month` : "Loading documents"} />
          <StatCard tone="green" icon={IndianRupee} label="Document value" metric="value" value={show(formatCurrency(summary.value))} note={summary.left ? `${summary.left.toLocaleString("en-IN")} cancelled or rejected left out` : "Across every document type"} />
          <StatCard
            tone="gold"
            icon={FilePen}
            label="Drafts"
            metric="drafts"
            value={show(summary.drafts.toLocaleString("en-IN"))}
            onToggle={() => setStatus(status === "DRAFT" ? "ALL" : "DRAFT")}
            active={status === "DRAFT"}
            toggleTitle={status === "DRAFT" ? "Show all documents" : "Show only drafts"}
            note={status === "DRAFT" ? <StatPill><Filter size={11} aria-hidden="true" /> Filtering the register · click to clear</StatPill> : `${formatCurrency(summary.draftValue)} not issued yet`}
          />
          <StatCard
            tone="violet"
            icon={CheckCircle2}
            label="Accepted"
            metric="accepted"
            value={show(summary.accepted.toLocaleString("en-IN"))}
            onToggle={() => setStatus(status === "ACCEPTED" ? "ALL" : "ACCEPTED")}
            active={status === "ACCEPTED"}
            toggleTitle={status === "ACCEPTED" ? "Show all documents" : "Show only accepted documents"}
            note={status === "ACCEPTED" ? <StatPill><Filter size={11} aria-hidden="true" /> Filtering the register · click to clear</StatPill> : `${formatCurrency(summary.acceptedValue)} accepted`}
          />
        </StatGrid>

        {/* Categories: each opens its own register page. */}
        <TilePanel
          id="document-categories"
          title="Document categories"
          subtitle="Open a category's own register"
          label="Document registers"
          items={DOCUMENT_TYPES.map((documentType) => {
            const config = DOCUMENT_CONFIG[documentType];
            const { count, value } = byType[documentType];
            return {
              key: documentType,
              href: config.registerPath,
              tone: TYPE_TONES[documentType],
              icon: TYPE_ICONS[documentType],
              title: config.plural,
              stat: ready ? count : "—",
              note: count === 1 ? "document" : "documents",
              detail: ready && value > 0 ? `${formatCompact(value)} value` : undefined,
              description: config.description,
            };
          })}
        />

        {/* Register */}
        <section className={`${styles.panel} ${own.register}`} aria-labelledby="document-register-heading">
          <header className={styles.panelHead}>
            <h2 id="document-register-heading">
              Document register
              {ready && <span className={styles.count}>{hasFilters ? `${filtered.length} of ${documents.length}` : documents.length}</span>}
            </h2>
          </header>
          <div className={own.toolbar}>
            <label className={own.search}>
              <span className="sr-only">Search documents</span>
              <Search size={14} aria-hidden="true" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Number, party, reference..." />
            </label>
            <FilterSelect label="Filter by status" icon={Filter} value={status} onChange={(value) => setStatus(value as typeof status)} options={[["ALL", "All statuses"], ...DOCUMENT_STATUS_OPTIONS.map(({ value, label }) => [value, label] as [string, string])]} />
            <FilterSelect label="Filter by date" icon={CalendarDays} value={dateFilter} onChange={(value) => setDateFilter(value as DateFilter)} options={[["ALL", "Any date"], ["30_DAYS", "Last 30 days"], ["THIS_YEAR", "This year"]]} />
            <FilterSelect label="Sort documents" icon={ArrowDownUp} value={sort} onChange={(value) => setSort(value as SortOption)} options={[["NEWEST", "Newest first"], ["OLDEST", "Oldest first"], ["VALUE_HIGH", "Value: high to low"], ["VALUE_LOW", "Value: low to high"]]} />
            {hasFilters && (
              <button type="button" onClick={clearFilters} className={own.clear}>
                <X size={13} aria-hidden="true" /> Clear filters
              </button>
            )}
          </div>
          <div className={own.chips} role="group" aria-label="Filter by document type">
            <button type="button" className={own.chip} aria-pressed={typeFilter === "ALL"} onClick={() => setTypeFilter("ALL")}>
              <LayoutGrid size={13} aria-hidden="true" /> All types <b>{documents.length}</b>
            </button>
            {DOCUMENT_TYPES.filter((documentType) => byType[documentType].count > 0 || typeFilter === documentType).map((documentType) => {
              const Icon = TYPE_ICONS[documentType];
              return (
                <button key={documentType} type="button" className={own.chip} aria-pressed={typeFilter === documentType} onClick={() => setTypeFilter(typeFilter === documentType ? "ALL" : documentType)}>
                  <Icon size={13} aria-hidden="true" /> {DOCUMENT_CONFIG[documentType].plural} <b>{byType[documentType].count}</b>
                </button>
              );
            })}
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
            <>
              <div className="relative hidden overflow-x-auto md:block">
                <table className={own.table}>
                  <caption className="sr-only">Business document register</caption>
                  <thead>
                    <tr>
                      <th scope="col">Document</th>
                      <th scope="col">Type</th>
                      <th scope="col">Party / Supplier</th>
                      <th scope="col">Issue date</th>
                      <th scope="col">Status</th>
                      <th scope="col" className={own.right}>Total</th>
                      <th scope="col" className="w-12"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((businessDocument) => {
                      const name = businessDocument.party?.name || businessDocument.supplier?.name;
                      return (
                        <tr key={businessDocument.id}>
                          <td><Link href={`/documents/${businessDocument.id}`} className={own.number}>{businessDocument.documentNumber}</Link></td>
                          <td><TypeChip type={businessDocument.type} /></td>
                          <td>
                            <span className={own.party}>
                              <b title={name || undefined}>{name || "—"}</b>
                              <small>{businessDocument.supplier ? "Supplier" : businessDocument.party ? "Party" : "Not assigned"}</small>
                            </span>
                          </td>
                          <td className="whitespace-nowrap">{formatDate(businessDocument.issueDate)}</td>
                          <td><StatusBadge status={businessDocument.status} /></td>
                          <td className={`${own.right} ${own.amount}`}>{formatCurrency(businessDocument.grandTotal)}</td>
                          <td className="px-1 text-center">{actionsOf(businessDocument)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className={`${own.cards} md:hidden`} aria-label="Business documents">
                {filtered.map((businessDocument) => {
                  const name = businessDocument.party?.name || businessDocument.supplier?.name;
                  return (
                    <li key={businessDocument.id} className={own.card}>
                      <span className={own.cardTop}>
                        <Link href={`/documents/${businessDocument.id}`} className={own.number}>{businessDocument.documentNumber}</Link>
                        <StatusBadge status={businessDocument.status} />
                      </span>
                      <span className={own.cardSide}>
                        {actionsOf(businessDocument)}
                        <span className={own.amount}>{formatCurrency(businessDocument.grandTotal)}</span>
                      </span>
                      <span className={own.cardMeta}><TypeChip type={businessDocument.type} /><span className="text-xs">{formatDate(businessDocument.issueDate)}</span></span>
                      <span className={own.cardParty}>{name || "No party"}{businessDocument.supplier ? " · Supplier" : ""}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {ready && filtered.length > 0 && (
            <footer className={own.footer}>
              <span>Showing <strong>{filtered.length}</strong> {filtered.length === 1 ? "record" : "records"}{hasFilters ? " (filtered)" : ""}</span>
              <span title="Cancelled and rejected documents are not counted">Value <strong>{formatCurrency(valueOf(filtered.filter(isLive)))}</strong></span>
            </footer>
          )}
        </section>
      </div>

      {workflow && (
        <DocumentConversionDialog record={workflow.record} action={workflow.action} onClose={() => setWorkflow(null)} onUpdated={() => void loadDocuments()} />
      )}
      {dialogs}
    </div>
  );
}

function TypeChip({ type }: { type: BusinessDocumentType }) {
  const config = DOCUMENT_CONFIG[type];
  const Icon = TYPE_ICONS[type];
  return (
    <span className={`${own.typeChip} ${config.soft}`}>
      <span className={own.typeIcon} aria-hidden="true"><Icon size={12} className={config.accent} /></span>
      {config.label}
    </span>
  );
}

function FilterSelect({ label, icon: Icon, value, onChange, options }: { label: string; icon: LucideIcon; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <label className={own.select}>
      <span className="sr-only">{label}</span>
      <Icon size={13} aria-hidden="true" />
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
      </select>
      <ChevronDown size={13} aria-hidden="true" />
    </label>
  );
}
