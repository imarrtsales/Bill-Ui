"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, BadgeCheck, Building2, Check, FileText, Pencil, Plus, ReceiptText, Search, Trash2, X } from "lucide-react";
import clsx from "clsx";
import ConfirmDialog from "@/components/ConfirmDialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ContentState";
import { api, getActiveBusinessId, getAllPages, getApiError, getCurrentUser } from "@/lib/api";
import type { Business } from "@/types";
import { toast } from "@/components/ToastProvider";
import { formatRoleLabel } from "@/lib/format";
import { switchCompany } from "@/lib/switchCompany";
import { BusinessFormModal } from "./BusinessForms";

type Filter = "ALL" | "GST" | "NON_GST";

/**
 * Companies: every company is a primary company. The only difference between them is GST registration. Each keeps its own
 * invoices and sales; parties, items and suppliers are shared. The active company is the one the app is working in.
 */
export default function StylishBusinessPage() {
  const [companies, setCompanies] = useState<Business[]>([]);
  const [activeId, setActiveId] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [canManage, setCanManage] = useState(false);
  const [roleLabel, setRoleLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState<{ business?: Business } | null>(null);
  const [deleting, setDeleting] = useState<Business | null>(null);
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data }, user] = await Promise.all([getAllPages<Business>("/businesses"), getCurrentUser()]);
      setCompanies(data);
      setActiveId(data.find(({ id }) => id === getActiveBusinessId())?.id ?? data[0]?.id ?? "");
      setCanManage(user?.role === "OWNER" || user?.role === "SUPER_ADMIN");
      setRoleLabel(formatRoleLabel(user?.role));
      setError("");
    } catch (cause) {
      setError(getApiError(cause, "Could not load your companies."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // /businesses?newCompany=1 (from the company menus) opens Add company.
  useEffect(() => {
    if (!canManage || new URLSearchParams(window.location.search).get("newCompany") !== "1") return;
    setForm({});
    window.history.replaceState(null, "", window.location.pathname);
  }, [canManage]);

  const gstCount = companies.filter(({ gstRegistered }) => gstRegistered).length;
  const active = companies.find(({ id }) => id === activeId);
  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return companies
      .filter(({ gstRegistered }) => filter === "ALL" || (filter === "GST" ? gstRegistered : !gstRegistered))
      .filter(({ name, legalName, gstin }) => !query || [name, legalName, gstin].some((value) => value?.toLowerCase().includes(query)))
      .sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId) || a.name.localeCompare(b.name));
  }, [companies, filter, search, activeId]);

  async function open(company: Business) {
    if (company.id === activeId || switching) return;
    setSwitching(company.id);
    await switchCompany(company, { roleLabel, goTo: "/dashboard" });
  }

  async function remove(company: Business) {
    setBusy(true);
    try {
      await api.delete(`/businesses/${company.id}`);
      setDeleting(null);
      toast.success(`${company.name} was deleted.`);
      const next = companies.find(({ id }) => id !== company.id);
      if (company.id === activeId && next) { await switchCompany(next, { roleLabel }); return; }
      await load();
    } catch (deleteError: unknown) {
      setDeleting(null);
      toast.error(getApiError(deleteError, "Could not delete company."));
    } finally {
      setBusy(false);
    }
  }

  const chip = (value: Filter) => clsx("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition", filter === value ? "border-[#2348c8] bg-[#2348c8] text-white" : "border-slate-200 bg-white hover:bg-slate-50");

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Building2 size={22} /></span>
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">Companies</h1>
            <p className="mt-0.5 max-w-2xl text-xs leading-5">Every company is a primary company: GST registered or non-GST. Each keeps its own invoices and sales, and they share your parties, items and suppliers. Open a company to work in it.</p>
          </div>
        </div>
        {canManage && (
          <button type="button" onClick={() => setForm({})} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#2348c8] px-4 text-xs font-bold text-white shadow-sm transition hover:bg-[#1d3caa]">
            <Plus size={15} /> Add company
          </button>
        )}
      </section>

      {loading ? (
        <section className="rounded-2xl border border-slate-200 bg-white"><LoadingState label="Loading companies..." /></section>
      ) : error ? (
        <section className="rounded-2xl border border-slate-200 bg-white"><ErrorState message={error} onRetry={() => void load()} /></section>
      ) : !companies.length ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white py-8">
          <EmptyState icon={Building2} title="Create your first company" description="Add a GST registered or non-GST company to start billing." />
          {canManage && <div className="flex justify-center"><button type="button" onClick={() => setForm({})} className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2348c8] px-4 text-xs font-bold text-white"><Plus size={15} /> Add company</button></div>}
        </section>
      ) : (
        <>
          {/* Figures */}
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Figure icon={Building2} tone="bg-blue-50 text-[#2348c8]" label="Companies" value={String(companies.length)} />
            <Figure icon={BadgeCheck} tone="bg-emerald-50 text-emerald-700" label="GST registered" value={String(gstCount)} />
            <Figure icon={FileText} tone="bg-violet-50 text-violet-700" label="Non-GST" value={String(companies.length - gstCount)} />
            <Figure icon={Check} tone="bg-amber-50 text-amber-700" label="Working in" value={active?.name ?? "—"} hint={active ? (active.gstRegistered ? "GST registered" : "Non-GST") : undefined} />
          </section>

          {/* List */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filter companies">
                <button type="button" aria-pressed={filter === "ALL"} onClick={() => setFilter("ALL")} className={chip("ALL")}>All <span className="tabular-nums opacity-80">{companies.length}</span></button>
                <button type="button" aria-pressed={filter === "GST"} onClick={() => setFilter("GST")} className={chip("GST")}>GST <span className="tabular-nums opacity-80">{gstCount}</span></button>
                <button type="button" aria-pressed={filter === "NON_GST"} onClick={() => setFilter("NON_GST")} className={chip("NON_GST")}>Non-GST <span className="tabular-nums opacity-80">{companies.length - gstCount}</span></button>
              </div>
              <label className="relative w-full lg:w-72">
                <span className="sr-only">Search companies</span>
                <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input type="text" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or GSTIN" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
                {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"><X size={14} /></button>}
              </label>
            </div>

            {!shown.length ? (
              <p className="px-5 py-12 text-center text-sm">No company matches.</p>
            ) : (
              <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-3">
                {shown.map((company) => {
                  const isActive = company.id === activeId;
                  return (
                    <article key={company.id} className={clsx("flex flex-col rounded-xl border bg-white transition hover:shadow-md", isActive ? "border-[#2348c8] ring-1 ring-[#2348c8]" : "border-slate-200")}>
                      <div className="flex items-start gap-3 p-4">
                        <span className={clsx("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", company.gstRegistered ? "bg-emerald-50 text-emerald-700" : "bg-violet-50 text-violet-700")} aria-hidden="true"><Building2 size={20} /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h2 className="truncate text-sm font-extrabold">{company.name}</h2>
                            {isActive && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#2348c8] px-2 py-0.5 text-caption font-bold text-white"><Check size={11} /> Working in</span>}
                          </div>
                          <p className="mt-0.5 truncate text-xs">{company.legalName || "Primary company"}</p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span className={clsx("rounded-md px-1.5 py-0.5 text-caption font-bold", company.gstRegistered ? "bg-emerald-50 text-emerald-700" : "bg-violet-50 text-violet-700")}>{company.gstRegistered ? "GST registered" : "Non-GST"}</span>
                            {company.gstRegistered && company.gstin && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-caption font-bold">{company.gstin}</span>}
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-caption font-bold"><ReceiptText size={11} /> {(company._count?.invoices ?? 0).toLocaleString("en-IN")} invoices</span>
                          </div>
                        </div>
                      </div>
                      <div className="mt-auto flex items-center gap-1.5 border-t border-slate-100 px-3 py-2">
                        {isActive ? (
                          <span className="flex-1 px-1 text-xs font-semibold">You are working in this company</span>
                        ) : (
                          <button type="button" disabled={Boolean(switching)} onClick={() => void open(company)} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#2348c8] px-3 text-xs font-bold text-white transition hover:bg-[#1d3caa] disabled:opacity-60">
                            <ArrowRightLeft size={13} /> {switching === company.id ? "Opening..." : "Open company"}
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button type="button" onClick={() => setForm({ business: company })} aria-label={`Edit ${company.name}`} title="Edit" className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50"><Pencil size={14} className="text-[#2348c8]" /></button>
                            <button type="button" onClick={() => setDeleting(company)} aria-label={`Delete ${company.name}`} title="Delete" className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 hover:bg-red-50"><Trash2 size={14} className="text-red-600" /></button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {form && (
        <BusinessFormModal
          business={form.business}
          onClose={() => setForm(null)}
          onSaved={(saved) => {
            const editing = Boolean(form.business);
            setForm(null);
            toast.success(editing ? `${saved.name} was updated.` : `${saved.name} was added.`);
            void load();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete company?"
          message={`Delete ${deleting.name}? It will be removed from your companies. Its invoices and records are kept for audit and are not permanently erased.`}
          confirmLabel="Delete company"
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={() => void remove(deleting)}
        />
      )}
    </div>
  );
}

function Figure({ icon: Icon, tone, label, value, hint }: { icon: typeof Building2; tone: string; label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <span className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)} aria-hidden="true"><Icon size={18} /></span>
      <div className="min-w-0">
        <p className="truncate text-xs font-bold">{label}</p>
        <p className="truncate text-lg font-extrabold">{value}</p>
        {hint && <p className="truncate text-caption">{hint}</p>}
      </div>
    </div>
  );
}
