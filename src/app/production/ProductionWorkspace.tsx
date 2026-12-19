'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import NextImage from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Boxes,
  Building2,
  CalendarDays,
  CircleDollarSign,
  Factory,
  PackageCheck,
  Palette,
  Pencil,
  Plus,
  Search,
  ImagePlus,
  Share2,
  Shirt,
  Trash2,
  Truck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import PageHeader from '@/components/PageHeader';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import StatusBadge from '@/components/StatusBadge';
import { EmptyState, ErrorState, LoadingState } from '@/components/ContentState';
import { api, getAllPages, getApiError, getCurrentUser } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';
import { prepareUploads } from '@/lib/imageCompression';
import { orderedProductionImages, productionColorRows, productionTotals, PRODUCTION_SIZES } from '@/lib/production-master';
import ProductionQuantityTotals from '@/components/production/ProductionQuantityTotals';
import ProductionConfirmationShare from '@/components/production/ProductionConfirmationShare';
import ProductionMasterImages, { type PendingMasterImage } from '@/components/production/ProductionMasterImages';
import { currentProcess, daysUntilDue, PROCESS_COLUMNS, PRODUCTION_PIPELINE, sortProductionStages, type ProcessColumn } from '@/lib/production-dashboard';
import { processLabel, processShortLabel, STAGE_META } from './productionMeta';
import RowActions from '@/components/RowActions';
import { toast } from '@/components/ToastProvider';
import { PartyFormModal } from '@/app/parties/PartyWorkspace';
import { SupplierFormModal as SupplierEditor } from '@/components/purchases/SupplierRegister';
import { codeSet } from '@/lib/codes';
import { ProductionBoard, ProductionDashboard, ProductionViewTabs, type ProductionView } from './ProductionDashboard';
import { usePageState } from '@/lib/navigation';
import type {
  Party,
  PrintEmbroideryEntry,
  ProductionCostCategory,
  ProductionOrder,
  ProductionOrderStatus,
  ProductionStage,
  ProductionStageType,
  Supplier,
} from '@/types';

const VIEW_STORAGE_KEY = 'production:view';

function readStoredView(): ProductionView {
  try {
    const stored = window.localStorage.getItem(VIEW_STORAGE_KEY);
    return stored === 'board' || stored === 'list' ? stored : 'dashboard';
  } catch { return 'dashboard'; }
}

function getNextProductionStage(stages: ProductionStage[], currentType: ProductionStageType) {
  const ordered = sortProductionStages(stages);
  const nextType = ordered[ordered.findIndex((stage) => stage.type === currentType) + 1]?.type;
  return nextType ? stages.find((stage) => stage.type === nextType) : undefined;
}

const COST_CATEGORIES: ProductionCostCategory[] = [
  'FABRIC', 'COLLAR_RIB', 'ACCESSORIES', 'LABELS', 'TAGS', 'POLY_BAGS', 'BUTTONS', 'CARTONS', 'TRANSPORT', 'OTHER',
];

const SIZES = PRODUCTION_SIZES;

export function ProductionWorkspace({ orderId }: { orderId?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [editingMaster, setEditingMaster] = useState<ProductionOrder | null>(null);
  const [sharingOrder, setSharingOrder] = useState<ProductionOrder | null>(null);
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [editingStage, setEditingStage] = useState<ProductionStage | null>(null);
  const [showCostForm, setShowCostForm] = useState(false);
  const [actionError, setActionError] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [masterSupported, setMasterSupported] = useState(false);
  const [canDeleteOrder, setCanDeleteOrder] = useState(false);
  const [confirmDeleteOrder, setConfirmDeleteOrder] = useState<ProductionOrder | null>(null);
  const [confirmDeleteCostId, setConfirmDeleteCostId] = useState<string | null>(null);
  const [view, setView] = useState<ProductionView>('dashboard');
  const [listProcess, setListProcess] = useState<ProcessColumn | 'ALL'>('ALL');
  const [masterDraft, setMasterDraft] = useState<MasterDraft | null>(null);

  useEffect(() => { setView(readStoredView()); }, []);

  const changeView = useCallback((next: ProductionView) => {
    setView(next);
    try { window.localStorage.setItem(VIEW_STORAGE_KEY, next); } catch { /* storage unavailable */ }
  }, []);

  const openOrder = useCallback((id: string) => router.push(`/production/${id}`), [router]);

  useEffect(() => {
    let active = true;
    void api.get<{ masterVersion: number }>('/production-orders/capabilities').then(({ data }) => {
      if (active) setMasterSupported(data.masterVersion >= 2);
    }).catch(() => { if (active) setMasterSupported(false); });
    void getCurrentUser().then((user) => {
      if (active) setCanDeleteOrder(user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN');
    }).catch(() => { if (active) setCanDeleteOrder(false); });
    return () => { active = false; };
  }, []);

  const addParty = useCallback((party: Party) => {
    setParties((current) => [...current.filter(({ id }) => id !== party.id), party].sort((a, b) => a.name.localeCompare(b.name)));
  }, []);

  const addSupplier = useCallback((supplier: Supplier) => {
    setSuppliers((current) => [...current.filter(({ id }) => id !== supplier.id), supplier].sort((a, b) => a.name.localeCompare(b.name)));
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [{ data: production }, { data: partyData }, { data: supplierData }] = await Promise.all([
        getAllPages<ProductionOrder>('/production-orders'),
        getAllPages<Party>('/parties'),
        getAllPages<Supplier>('/suppliers'),
      ]);
      setOrders(production);
      setParties(partyData);
      setSuppliers(supplierData);
      const requestedOrderId = orderId ?? searchParams.get('orderId');
      setSelectedId(requestedOrderId && production.some(({ id }) => id === requestedOrderId) ? requestedOrderId : '');
    } catch (loadError: unknown) {
      setError(getApiError(loadError, 'Could not load production workspace.'));
    } finally {
      setLoading(false);
    }
  }, [orderId, searchParams]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const linkedOrderId = searchParams.get('orderId');
    if (!orderId && linkedOrderId) router.replace(`/production/${linkedOrderId}`);
  }, [orderId, router, searchParams]);

  const selectedOrder = orders.find(({ id }) => id === selectedId);

  // Back from Add Party / Add Supplier (/production?resume=master&partyId=… or &supplierId=…): reopen the order form as it was,
  // with the new party or supplier selected.
  useEffect(() => {
    if (loading || !masterSupported || searchParams.get('resume') !== 'master') return;
    let saved: MasterDraft | null = null;
    try { saved = JSON.parse(window.sessionStorage.getItem(MASTER_DRAFT_KEY) ?? 'null') as MasterDraft | null; } catch { saved = null; }
    window.sessionStorage.removeItem(MASTER_DRAFT_KEY);
    router.replace('/production', { scroll: false });
    if (!saved) return;
    const partyId = searchParams.get('partyId');
    const supplierId = searchParams.get('supplierId');
    const draft: MasterDraft = { ...saved, form: { ...saved.form, ...(partyId ? { partyId } : {}), ...(supplierId ? { supplierId } : {}) } };
    setMasterDraft(draft);
    const order = draft.orderId ? orders.find(({ id }) => id === draft.orderId) : undefined;
    if (order) setEditingMaster(order);
    else setShowOrderForm(true);
  }, [loading, masterSupported, searchParams, orders, router]);
  useEffect(() => {
    if (selectedOrder && searchParams.get('share') === 'confirmation') {
      setSharingOrder(selectedOrder);
      router.replace(`/production/${selectedOrder.id}`, { scroll: false });
    }
  }, [selectedOrder, searchParams, router]);
  const stats = useMemo(() => ({
    active: orders.filter(({ status }) => !['DRAFT', 'DISPATCHED', 'COMPLETED', 'CANCELLED'].includes(status)).length,
  }), [orders]);

  function applyUpdatedOrder(updated: ProductionOrder) {
    setOrders((current) => current.map((order) => order.id === updated.id ? updated : order));
  }

  function requestDeleteOrder(order: ProductionOrder) {
    if (deletingId || !canDeleteOrder) return;
    setConfirmDeleteOrder(order);
  }

  async function performDeleteOrder() {
    const order = confirmDeleteOrder;
    if (!order || deletingId) return;
    setDeletingId(order.id);
    setActionError('');
    try {
      await api.delete(`/production-orders/${order.id}`);
      setOrders((current) => current.filter((entry) => entry.id !== order.id));
      if (selectedId === order.id) setSelectedId('');
      setConfirmDeleteOrder(null);
      if (orderId) router.push('/production');
    } catch (deleteError) {
      setActionError(getApiError(deleteError, 'Could not delete production order.'));
      setConfirmDeleteOrder(null);
    } finally {
      setDeletingId('');
    }
  }

  async function changeStatus(status: ProductionOrderStatus) {
    if (!selectedOrder || updatingStatus) return;
    setUpdatingStatus(true);
    setActionError('');
    try {
      const { data } = await api.patch<ProductionOrder>(`/production-orders/${selectedOrder.id}/status`, { status });
      applyUpdatedOrder(data);
    } catch (statusError: unknown) {
      setActionError(getApiError(statusError, 'Could not update order status.'));
    } finally {
      setUpdatingStatus(false);
    }
  }

  function requestRemoveCost(costId: string) {
    if (!selectedOrder) return;
    setConfirmDeleteCostId(costId);
  }

  async function performRemoveCost() {
    const costId = confirmDeleteCostId;
    if (!selectedOrder || !costId) return;
    setActionError('');
    try {
      const { data } = await api.delete<ProductionOrder>(`/production-orders/${selectedOrder.id}/costs/${costId}`);
      applyUpdatedOrder(data);
    } catch (removeError: unknown) {
      setActionError(getApiError(removeError, 'Could not remove cost.'));
    } finally {
      setConfirmDeleteCostId(null);
    }
  }

  async function confirmOrder(confirmedAt: string) {
    if (!selectedOrder || updatingStatus) return;
    setUpdatingStatus(true); setActionError('');
    try {
      const { data } = await api.patch<ProductionOrder>(`/production-orders/${selectedOrder.id}/confirm`, { confirmedAt });
      applyUpdatedOrder(data);
    } catch (confirmError) { setActionError(getApiError(confirmError, 'Could not confirm order.')); }
    finally { setUpdatingStatus(false); }
  }

  return (
    <>
      <div className="min-w-0 bg-slate-50/70">
        {/* Header: title, actions and (on the main page) the view tabs. Solid colours only, as the theme turns gradients white. */}
        <section className="mb-5 rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Factory size={22} /></span>
              <div className="min-w-0">
                <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">{orderId ? selectedOrder?.orderNumber ?? 'Order details' : 'Production'}</h1>
                <p className="mt-0.5 text-xs">{orderId ? 'Order information, stages and costs' : `${orders.length} ${orders.length === 1 ? 'order' : 'orders'} · ${stats.active} in production`}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {!orderId && <button type="button" onClick={() => setShowCustomerForm(true)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold transition hover:bg-slate-50"><UserPlus size={15} className="text-[#2348c8]" /> Add customer</button>}
              {!orderId && <button type="button" onClick={() => setShowSupplierForm(true)} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold transition hover:bg-slate-50"><Building2 size={15} className="text-violet-600" /> Add supplier</button>}
              <button type="button" onClick={() => setShowOrderForm(true)} className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"><Plus size={15} /> New order</button>
            </div>
          </div>
          {!orderId && !loading && !error && orders.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">
              <ProductionViewTabs view={view} onChange={changeView} counts={{ orders: orders.length, active: stats.active }} />
            </div>
          )}
        </section>
        {loading ? (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <LoadingState label="Loading production orders..." />
          </section>
        ) : error ? (
          <section className="overflow-hidden rounded-2xl border border-red-100 bg-white shadow-sm">
            <ErrorState
              message={error}
              onRetry={loadData}
            />
          </section>
        ) : orders.length === 0 ? (
          /* Empty */
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.05)]">
            <EmptyState
              icon={Factory}
              title="No production orders yet"
              description="Create your first order to start the production workflow."
            />

            <div className="flex justify-center pb-6">
              <button
                type="button"
                onClick={() => setShowOrderForm(true)}
                className="btn-primary inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Plus size={14} />
                Create First Order
              </button>
            </div>
          </section>
        ) : (
          <section className="min-w-0">
            {orderId ? (
              selectedOrder ? (
                <OrderDetail
                  order={selectedOrder}
                  error={actionError}
                  updatingStatus={updatingStatus}
                  onEditStage={setEditingStage}
                  onAddCost={() => setShowCostForm(true)}
                  onRemoveCost={requestRemoveCost}
                  onChangeStatus={(status) => void changeStatus(status)}
                  onUpdated={applyUpdatedOrder}
                  onConfirm={(date) => void confirmOrder(date)}
                  onEditMaster={() => setEditingMaster(selectedOrder)}
                  onShare={() => setSharingOrder(selectedOrder)}
                  onDelete={() => requestDeleteOrder(selectedOrder)}
                  deleting={deletingId === selectedOrder.id}
                  canDelete={canDeleteOrder}
                />
              ) : <ErrorState message="Production order not found." onRetry={loadData} />
            ) : (
              view === 'dashboard' ? (
                <ProductionDashboard orders={orders} onOpenOrder={openOrder} onShowProcess={(process) => { setListProcess(process); changeView('list'); }} onShowAll={() => { setListProcess('ALL'); changeView('list'); }} />
              ) : view === 'board' ? (
                <ProductionBoard orders={orders} onOpenOrder={openOrder} />
              ) : (
                <OrderList key={listProcess} initialProcess={listProcess} orders={orders} onSelect={openOrder} onEdit={setEditingMaster} onDelete={requestDeleteOrder} deletingId={deletingId} error={actionError} canDelete={canDeleteOrder} />
              )
            )}
          </section>
        )}
      </div>

      {/* ============================================================ */}
      {/* MODALS                                                       */}
      {/* ============================================================ */}

      {showOrderForm && (
        masterSupported ? <MasterOrderForm
          draft={masterDraft}
          parties={parties}
          suppliers={suppliers}
          onPartyCreated={addParty}
          onSupplierCreated={addSupplier}
          onClose={() => { setShowOrderForm(false); setMasterDraft(null); }}
          onSaved={(order) => { setMasterDraft(null); setOrders((current) => [order, ...current]); setSelectedId(order.id); setShowOrderForm(false); router.push(`/production/${order.id}?share=confirmation`); }}
        /> : <OrderFormModal
          parties={parties}
          suppliers={suppliers}
          onPartyCreated={addParty}
          onSupplierCreated={addSupplier}
          onClose={() =>
            setShowOrderForm(false)
          }
          onSaved={(order) => {
            setOrders((current) => [
              order,
              ...current,
            ]);

            setSelectedId(order.id);
            setShowOrderForm(false);
            router.push(`/production/${order.id}`);
          }}
        />
      )}

      {editingMaster && <MasterOrderForm
        draft={masterDraft}
        parties={parties}
        suppliers={suppliers}
        initialOrder={editingMaster}
        onPartyCreated={addParty}
        onSupplierCreated={addSupplier}
        onClose={() => { setEditingMaster(null); setMasterDraft(null); }}
        onSaved={(order) => { setMasterDraft(null); applyUpdatedOrder(order); setEditingMaster(null); setSharingOrder(order); }}
      />}

      {sharingOrder && <ProductionConfirmationShare order={sharingOrder} onClose={() => setSharingOrder(null)} />}

      {showSupplierForm && (
        <SupplierFormModal
          onClose={() =>
            setShowSupplierForm(false)
          }
          onSaved={(supplier) => {
            addSupplier(supplier);
            setShowSupplierForm(false);
          }}
        />
      )}

      {showCustomerForm && (
        <CustomerFormModal
          parties={parties}
          onClose={() => setShowCustomerForm(false)}
          onSaved={(party, keepOpen) => {
            addParty(party);
            if (!keepOpen) setShowCustomerForm(false);
          }}
        />
      )}

      {editingStage &&
        selectedOrder && (
          <StageFormModal
            orderId={selectedOrder.id}
            stage={editingStage}
            nextStage={getNextProductionStage(
              selectedOrder.stages,
              editingStage.type,
            )}
            onClose={() =>
              setEditingStage(null)
            }
            onSaved={(order) => {
              applyUpdatedOrder(order);
              setEditingStage(null);
            }}
          />
        )}

      {showCostForm &&
        selectedOrder && (
          <CostFormModal
            orderId={selectedOrder.id}
            suppliers={suppliers}
            onClose={() =>
              setShowCostForm(false)
            }
            onSaved={(order) => {
              applyUpdatedOrder(order);
              setShowCostForm(false);
            }}
          />
        )}

      {confirmDeleteOrder && (
        <ConfirmDialog
          title="Delete production order?"
          message={`Delete production order ${confirmDeleteOrder.orderNumber} and all its stages, costs and images? This cannot be undone.`}
          confirmLabel="Delete"
          busy={deletingId === confirmDeleteOrder.id}
          onCancel={() => setConfirmDeleteOrder(null)}
          onConfirm={() => void performDeleteOrder()}
        />
      )}

      {confirmDeleteCostId && (
        <ConfirmDialog
          title="Remove cost entry?"
          message="This cost entry will be permanently removed from the order."
          confirmLabel="Remove"
          onCancel={() => setConfirmDeleteCostId(null)}
          onConfirm={() => void performRemoveCost()}
        />
      )}
    </>
  );

}

function OrderList({ orders, initialProcess = 'ALL', onSelect, onEdit, onDelete, deletingId, error, canDelete }: { orders: ProductionOrder[]; initialProcess?: ProcessColumn | 'ALL'; onSelect: (id: string) => void; onEdit: (order: ProductionOrder) => void; onDelete: (order: ProductionOrder) => void; deletingId: string; error: string; canDelete: boolean }) {
  const [query, setQuery] = usePageState('ProductionWorkspace.query', '');
  const [stageFilter, setStageFilter] = useState<string>(initialProcess);
  const term = query.trim().toLowerCase();
  const searched = orders.filter((order) => !term || [order.orderNumber, order.styleName, order.party?.name, order.supplier?.name].some((value) => value?.toLowerCase().includes(term)));
  // One chip per process that has orders (plus the chosen one), each with its count.
  const processes = PROCESS_COLUMNS
    .map((process) => ({ process, count: searched.filter((order) => currentProcess(order) === process).length }))
    .filter(({ process, count }) => count > 0 || process === stageFilter);
  const matchingOrders = searched.filter((order) => stageFilter === 'ALL' || stageFilter === currentProcess(order));
  const totalPieces = matchingOrders.reduce((total, order) => total + order.orderedQty, 0);
  const totalCost = matchingOrders.reduce((total, order) => total + Number(order.summary.totalMakingCost || 0), 0);
  const chip = (active: boolean) => clsx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition', active ? 'border-[#2348c8] bg-[#2348c8] text-white' : 'border-slate-200 bg-white hover:bg-slate-50');

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-extrabold">Orders</h2>
          <p className="mt-0.5 text-xs">{matchingOrders.length} of {orders.length} orders · {totalPieces.toLocaleString('en-IN')} pcs</p>
        </div>
        <label className="relative w-full sm:w-80">
          <span className="sr-only">Find production order</span>
          <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search order, style, customer or supplier" className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100">
              <X aria-hidden="true" size={14} />
            </button>
          )}
        </label>
      </div>

      {/* Process filter */}
      <div className="flex gap-2 overflow-x-auto border-b border-slate-200 bg-slate-50 px-5 py-2.5" role="group" aria-label="Filter by current process">
        <button type="button" aria-pressed={stageFilter === 'ALL'} onClick={() => setStageFilter('ALL')} className={chip(stageFilter === 'ALL')}>All <span className="tabular-nums opacity-80">{searched.length}</span></button>
        {processes.map(({ process, count }) => (
          <button key={process} type="button" aria-pressed={stageFilter === process} onClick={() => setStageFilter(process)} className={chip(stageFilter === process)}>
            {processShortLabel(process)} <span className="tabular-nums opacity-80">{count}</span>
          </button>
        ))}
      </div>

      {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-5 py-2 text-xs text-red-700">{error}</p>}

      {matchingOrders.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-bold">No orders match</p>
          <p className="mt-1 text-xs">Try another search or process.</p>
          {(query || stageFilter !== 'ALL') && <button type="button" onClick={() => { setQuery(''); setStageFilter('ALL'); }} className="mt-3 text-xs font-bold text-[#2348c8]">Show all orders</button>}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-caption font-bold uppercase tracking-wider">
                <th className="px-5 py-2.5">Order</th>
                <th className="px-3 py-2.5">Customer</th>
                <th className="px-3 py-2.5">Process</th>
                <th className="px-3 py-2.5 text-right">Pieces</th>
                <th className="px-3 py-2.5">Progress</th>
                <th className="px-3 py-2.5">Delivery</th>
                <th className="px-3 py-2.5 text-right">Cost so far</th>
                <th className="w-12 px-2 py-2.5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {matchingOrders.map((order) => {
                const days = daysUntilDue(order);
                const open = !['DISPATCHED', 'COMPLETED', 'CANCELLED'].includes(order.status);
                const late = open && days !== undefined && days < 0;
                const soon = open && days !== undefined && days >= 0 && days <= 7;
                return (
                  <tr key={order.id} onClick={(event) => { if (!(event.target as HTMLElement).closest('button, a')) onSelect(order.id); }} className="cursor-pointer border-b border-slate-100 transition last:border-0 hover:bg-blue-50/60">
                    <td className="px-5 py-3">
                      <button type="button" onClick={() => onSelect(order.id)} className="font-extrabold hover:underline" aria-label={`View details for ${order.orderNumber}`}>{order.orderNumber}</button>
                      <span className="block max-w-[14rem] truncate text-xs">{order.styleName}</span>
                    </td>
                    <td className="max-w-[12rem] truncate px-3 py-3 font-semibold">{order.party.name}</td>
                    <td className="px-3 py-3">
                      <span className="flex flex-col items-start gap-1"><StatusBadge status={order.status} /><span className="text-xs">{processLabel(currentProcess(order))}</span></span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">{order.orderedQty.toLocaleString('en-IN')}</td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-[#2348c8]" style={{ width: `${Math.min(order.summary.progressPercent, 100)}%` }} /></span>
                        <span className="text-xs font-bold tabular-nums">{order.summary.progressPercent}%</span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs font-semibold">
                      {order.dueDate ? formatDate(order.dueDate) : 'No date'}
                      {late && <span className="mt-1 block w-fit rounded-md bg-red-50 px-1.5 py-0.5 text-caption font-bold text-red-700">{-(days ?? 0)}d late</span>}
                      {soon && <span className="mt-1 block w-fit rounded-md bg-amber-50 px-1.5 py-0.5 text-caption font-bold text-amber-800">{days === 0 ? 'Due today' : `In ${days}d`}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-extrabold tabular-nums">{formatCurrency(order.summary.totalMakingCost)}</td>
                    <td className="px-2 py-3 text-center">
                      <RowActions
                        label={`Actions for ${order.orderNumber}`}
                        actions={[
                          { label: 'View', icon: 'view', onClick: () => onSelect(order.id) },
                          { label: 'Edit', icon: 'edit', onClick: () => onEdit(order) },
                          canDelete && deletingId !== order.id && { label: 'Delete', icon: 'delete', danger: true, onClick: () => onDelete(order) },
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-extrabold">
                <td className="px-5 py-3" colSpan={3}>Total · {matchingOrders.length} {matchingOrders.length === 1 ? 'order' : 'orders'}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{totalPieces.toLocaleString('en-IN')}</td>
                <td colSpan={2} />
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatCurrency(totalCost)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
function OrderDetail({
  order,
  error,
  updatingStatus,
  onEditStage,
  onAddCost,
  onRemoveCost,
  onChangeStatus,
  onUpdated,
  onConfirm,
  onEditMaster,
  onShare,
  onDelete,
  deleting,
  canDelete,
}: {
  order: ProductionOrder;
  error: string;
  updatingStatus: boolean;
  onEditStage: (stage: ProductionStage) => void;
  onAddCost: () => void;
  onRemoveCost: (id: string) => void;
  onChangeStatus: (status: ProductionOrderStatus) => void;
  onUpdated: (order: ProductionOrder) => void;
  onConfirm: (date: string) => void;
  onEditMaster: () => void;
  onShare: () => void;
  onDelete: () => void;
  deleting: boolean;
  canDelete: boolean;
}) {
  const nextAction = order.status === 'READY' ? { label: 'Mark dispatched', status: 'DISPATCHED' as const } : order.status === 'DISPATCHED' ? { label: 'Complete order', status: 'COMPLETED' as const } : null;
  const [confirmDate, setConfirmDate] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
  const stages = sortProductionStages(order.stages);
  return (
    <div className="min-w-0 space-y-4">
      <section className="card overflow-hidden">
        <div className="relative overflow-hidden bg-slate-950 px-4 py-4 text-white sm:px-5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_0%,rgba(37,99,235,0.35),transparent_38%),radial-gradient(circle_at_95%_100%,rgba(124,58,237,0.22),transparent_42%)]" />
          <div className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:linear-gradient(rgba(255,255,255,0.2)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.2)_1px,transparent_1px)] [background-size:30px_30px]" />
          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="mb-1 flex flex-wrap items-center gap-2"><StatusBadge status={order.status} /><span className="text-caption text-slate-400">Created {formatDate(order.createdAt)}</span></div>
              <h2 className="text-lg font-extrabold tracking-tight">{order.styleName}</h2>
              <p className="text-xs text-slate-400">Order {order.orderNumber}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {order.status === 'DRAFT' && <label className="text-caption text-slate-300">Confirm date<input type="date" aria-label="Confirmation date" value={confirmDate} onChange={(event) => setConfirmDate(event.target.value)} className="mt-1 block rounded-lg border border-white/20 bg-slate-900 px-2 py-1.5 text-xs text-white" /></label>}
              <button type="button" onClick={onEditMaster} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/10"><Pencil aria-hidden="true" size={14} />Edit order</button>
              <button type="button" onClick={onShare} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-white/10"><Share2 aria-hidden="true" size={14} />Share for confirmation</button>
              {canDelete && <button type="button" disabled={deleting} onClick={onDelete} className="inline-flex items-center gap-2 rounded-lg border border-red-400/30 px-3.5 py-2 text-xs font-bold text-red-200 transition hover:bg-red-500/10 disabled:opacity-50"><Trash2 aria-hidden="true" size={14} />{deleting ? 'Deleting...' : 'Delete'}</button>}
              {order.status === 'DRAFT' && <button type="button" disabled={updatingStatus || !confirmDate} onClick={() => onConfirm(confirmDate)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-blue-950/40 transition hover:-translate-y-0.5 hover:bg-blue-500 disabled:opacity-60 disabled:hover:translate-y-0">Confirm order <ArrowRight aria-hidden="true" size={15} /></button>}
            </div>
            {nextAction && (
              <button type="button" disabled={updatingStatus} onClick={() => onChangeStatus(nextAction.status)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-lg transition hover:-translate-y-0.5 hover:bg-blue-50 disabled:opacity-60 disabled:hover:translate-y-0">
                {nextAction.label} <ArrowRight aria-hidden="true" size={15} />
              </button>
            )}
          </div>
        </div>
        {error && <div role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</div>}
        <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
          <InfoCell icon={Users} label="Party" value={order.party.name} />
          <InfoCell icon={Truck} label="Supplier" value={order.supplier?.name || 'Not assigned'} sub={order.supplier?.phone || undefined} />
          <InfoCell icon={Boxes} label="Fabric" value={[order.fabricName, order.fabricGsm].filter(Boolean).join(' · ') || '—'} />
          <InfoCell icon={Palette} label="Colour" value={order.color || '—'} />
          <InfoCell icon={PackageCheck} label="Order qty" value={`${order.orderedQty.toLocaleString('en-IN')} pcs`} />
          <InfoCell icon={CalendarDays} label="Due date" value={formatDate(order.dueDate)} />
        </div>
        {order.sizeBreakdown && Object.keys(order.sizeBreakdown).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">
            <span className="mr-1 text-caption font-bold uppercase tracking-wider text-slate-400">Size breakdown</span>
            {Object.entries(order.sizeBreakdown).map(([size, quantity]) => (
              <span key={size} className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700">{size} <strong className="ml-1 text-slate-950">{quantity}</strong></span>
            ))}
          </div>
        )}
      </section>

      <MasterDetails order={order} />
      {order.images && <ProductionImages order={order} onUpdated={onUpdated} />}
      {order.status !== 'DRAFT' && <>
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {/* Header */}
          <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <h3 className="text-sm font-extrabold text-slate-950">
                Production Workflow
              </h3>

              <p className="mt-1 text-xs text-slate-500">
                Update DC, quantity, unit and cost at every stage.
              </p>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2">
              <div>
                <p className="text-caption font-bold uppercase tracking-wider text-blue-400">
                  Overall Progress
                </p>

                <p className="text-sm font-black text-blue-700">
                  {order.summary.progressPercent}%
                </p>
              </div>

              <div className="h-2 w-20 overflow-hidden rounded-full bg-blue-100">
                <div
                  className="h-full rounded-full bg-blue-600 transition-all duration-500"
                  style={{
                    width: `${Math.min(
                      order.summary.progressPercent,
                      100,
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {/* Workflow Cards */}
          <div className="p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2.5">
              <span className="mr-1 text-caption font-bold uppercase tracking-wider text-blue-500">Good quantity flow</span>
              {stages.map((stage, index) => (
                <div key={`flow-${stage.id}`} className="flex items-center gap-2">
                  {index > 0 && <ArrowRight aria-hidden="true" size={13} className="text-blue-300" />}
                  <span className={clsx('rounded-lg border px-2 py-1 text-caption font-bold', stage.status === 'COMPLETED' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : stage.status === 'IN_PROGRESS' ? 'border-blue-200 bg-white text-blue-700' : 'border-slate-200 bg-white text-slate-500')}>
                    {STAGE_META[stage.type].shortLabel} · {stage.issuedQty} pcs
                  </span>
                </div>
              ))}
              <span className="ml-auto text-caption text-slate-500">Rejected pieces do not move forward.</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {stages.map((stage, index) => {
                const nextStage = stages[index + 1];
                return (
                  <div
                    key={stage.id}
                    className="
            group
            relative
            overflow-hidden
            rounded-2xl
            border
            border-slate-200
            bg-gradient-to-br
            from-white
            to-slate-50/70
            p-2
            shadow-[0_4px_15px_rgba(15,23,42,0.04)]
            transition-all
            duration-300
            hover:-translate-y-1
            hover:border-blue-200
            hover:bg-blue-50/40
            hover:shadow-[0_15px_35px_rgba(15,23,42,0.10)]
          "
                  >
                    {/* Stage Number */}
                    <div className="mb-2 flex items-center justify-between px-1 pt-1">
                      <div className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-slate-900 px-2 text-caption font-black text-white transition-colors group-hover:bg-blue-600">
                        {String(index + 1).padStart(2, "0")}
                      </div>

                      <button
                        type="button"
                        onClick={() => onEditStage(stage)}
                        className="
                rounded-lg
                bg-blue-600
                px-3
                py-1.5
                text-caption
                font-bold
                text-white
                shadow-sm
                transition-all
                hover:bg-blue-700
                hover:shadow-md
                active:scale-95
              "
                      >
                        Edit
                      </button>
                    </div>

                    {/* Existing Stage Card */}
                    <StageCard
                      stage={stage}
                      onEdit={() => onEditStage(stage)}
                    />

                    {stage.status === 'COMPLETED' && nextStage && (
                      <div className="mx-1 mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-caption font-semibold text-emerald-700">
                        {stage.completedQty.toLocaleString('en-IN')} good pcs issued to {STAGE_META[nextStage.type].label}
                      </div>
                    )}

                    {/* Hover bottom line */}
                    <div className="absolute bottom-0 left-0 h-[3px] w-0 bg-blue-600 transition-all duration-300 group-hover:w-full" />
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="grid min-w-0 gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="card overflow-hidden">
            <div className="flex flex-col items-start gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div className="flex items-center gap-2.5"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Boxes aria-hidden="true" size={15} /></span><div><h3 className="text-sm font-bold text-slate-950">Material & accessory costing</h3><p className="text-xs text-slate-500">Fabric, trims, labels, packing and transport.</p></div></div>
              <button type="button" onClick={onAddCost} className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"><Plus aria-hidden="true" size={14} /> Add cost</button>
            </div>
            {order.costs.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">No material costs added yet.</div>
            ) : (
              <>
                <div className="divide-y divide-slate-100 md:hidden">
                  {order.costs.map((cost) => (
                    <div key={cost.id} className="p-4">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0"><p className="break-words text-xs font-semibold text-slate-800">{cost.description}</p><p className="mt-0.5 text-caption text-slate-400">{labelize(cost.category)}</p></div>
                        <button type="button" onClick={() => onRemoveCost(cost.id)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${cost.description}`}><Trash2 aria-hidden="true" size={14} /></button>
                      </div>
                      <p className="mt-2 truncate text-xs text-slate-500">{cost.supplier?.name || 'No supplier'}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"><span className="text-slate-500">{Number(cost.quantity).toLocaleString('en-IN')} × {formatCurrency(cost.rate)}</span><strong className="text-slate-900">{formatCurrency(cost.amount)}</strong></div>
                    </div>
                  ))}
                </div>

                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[590px] text-xs">
                    <thead className="bg-slate-50 text-left text-caption uppercase tracking-wider text-slate-400"><tr><th className="px-4 py-2.5">Cost item</th><th className="px-4 py-2.5">Supplier</th><th className="px-4 py-2.5 text-right">Qty × rate</th><th className="px-4 py-2.5 text-right">Amount</th><th className="w-10" /></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {order.costs.map((cost) => (
                        <tr key={cost.id} className="transition hover:bg-slate-50">
                          <td className="px-4 py-3"><span className="font-semibold text-slate-800">{cost.description}</span><span className="mt-0.5 block text-caption text-slate-400">{labelize(cost.category)}</span></td>
                          <td className="px-4 py-3 text-slate-500">{cost.supplier?.name || '—'}</td>
                          <td className="px-4 py-3 text-right text-slate-500">{Number(cost.quantity).toLocaleString('en-IN')} × {formatCurrency(cost.rate)}</td>
                          <td className="px-4 py-3 text-right font-bold text-slate-900">{formatCurrency(cost.amount)}</td>
                          <td className="pr-3"><button type="button" onClick={() => onRemoveCost(cost.id)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-red-50 hover:text-red-600" aria-label={`Remove ${cost.description}`}><Trash2 aria-hidden="true" size={14} /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
          <CostSummary order={order} />
        </section>
      </>}
    </div>
  );
}

function MasterDetails({ order }: { order: ProductionOrder }) {
  if (!order.orderDate && !order.sizeColorBreakdown && !order.instructions) return null;
  const supplierEstimate = order.orderedQty * Number(order.supplierRate ?? 0);
  return <section className="card space-y-4 p-4 sm:p-5">
    <div className="flex items-center gap-2.5"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Factory aria-hidden="true" size={15} /></span><div><h3 className="text-sm font-bold text-slate-900">Order master</h3><p className="text-xs text-slate-500">{order.status === 'DRAFT' ? 'Review this draft before confirming production.' : 'Customer and supplier order details.'}</p></div></div>
    <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4"><div><p className="text-slate-400">Order date</p><strong>{formatDate(order.orderDate)}</strong></div><div><p className="text-slate-400">Confirmed</p><strong>{order.confirmedAt ? formatDate(order.confirmedAt) : 'Pending'}</strong></div><div><p className="text-slate-400">Transport</p><strong className="break-words">{order.transport || '—'}</strong></div><div><p className="text-slate-400">Destination</p><strong className="break-words">{order.destination || '—'}</strong></div></div>
    {order.invoiceDetails && <p className="text-xs text-slate-600"><strong>Invoice details:</strong> {order.invoiceDetails}</p>}
    <ProductionQuantityTotals rows={productionColorRows(order)} />
    <div className="grid gap-2 rounded-xl bg-blue-50 p-3 text-xs sm:grid-cols-3"><p>Customer estimate <strong className="block text-blue-900">{formatCurrency(order.summary.revenue)}</strong></p><p>Supplier estimate <strong className="block text-blue-900">{formatCurrency(supplierEstimate)}</strong></p><p>Estimated spread <strong className="block text-blue-900">{formatCurrency(order.summary.revenue - supplierEstimate)}</strong></p></div>
    {order.sizeColorBreakdown && <div><h4 className="text-xs font-bold text-slate-800">Color × size quantities</h4><div className="mt-2 space-y-2">{Object.entries(order.sizeColorBreakdown).map(([color, sizes]) => <div key={color} className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2 text-xs"><strong className="min-w-20 text-slate-800">{color}</strong>{Object.entries(sizes).filter(([, qty]) => qty > 0).map(([size, qty]) => <span key={size} className="rounded-md bg-slate-100 px-2 py-1 text-slate-600">{size}: {qty}</span>)}<span className="ml-auto font-bold text-blue-700">{Object.values(sizes).reduce((sum, qty) => sum + qty, 0)} pcs</span></div>)}</div></div>}
    {(order.instructions?.printEmbroidery?.length ?? 0) > 0 && <div><h4 className="flex items-center gap-2 text-xs font-bold text-slate-800"><Palette aria-hidden="true" size={13} className="text-violet-600" />Print / embroidery</h4><div className="mt-2 grid gap-2 sm:grid-cols-2">{order.instructions?.printEmbroidery?.map((entry, index) => <div key={index} className="rounded-xl border border-violet-100 bg-violet-50/50 p-3 text-xs"><div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-700">{entry.method}</span><strong className="text-slate-800">{entry.placement}</strong></div>{(entry.size || entry.colors) && <p className="mt-1.5 text-xs text-slate-600">{[entry.size && `Size: ${entry.size}`, entry.colors && `Colours: ${entry.colors}`].filter(Boolean).join(' · ')}</p>}{entry.detail && <p className="mt-1 text-xs text-slate-600">{entry.detail}</p>}</div>)}</div></div>}
    {order.instructions && <div className="grid gap-3 sm:grid-cols-3">{(['product', 'accessories', 'packing'] as const).map((group) => <div key={group} className="rounded-xl bg-slate-50 p-3"><h4 className="text-xs font-bold capitalize text-slate-800">{group === 'product' ? 'Product details' : group}</h4>{(order.instructions?.[group] ?? []).map((item, index) => <p key={index} className="mt-2 text-xs text-slate-600"><strong>{item.item}</strong>: {item.detail}</p>)}</div>)}</div>}
  </section>;
}

function ProductionImages({ order, onUpdated }: { order: ProductionOrder; onUpdated: (order: ProductionOrder) => void }) {
  const [stageType, setStageType] = useState<ProductionStageType>('MASTER');
  const [imageMeta, setImageMeta] = useState({ displayName: '', color: '', sizeLabel: '', details: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const orderedImages = useMemo(() => orderedProductionImages(order), [order]);
  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    void Promise.all((order.images ?? []).map(async (image) => {
      const response = await api.get<Blob>(`/production-orders/${order.id}/images/${image.id}`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      urls.push(url);
      return [image.id, url] as const;
    })).then((entries) => { if (active) setPreviews(Object.fromEntries(entries)); }).catch(() => { if (active) setError('Could not load an image preview.'); });
    return () => { active = false; urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [order.id, order.images]);

  async function upload(original?: File) {
    if (!original) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(original.type)) {
      setError('Choose a JPG, PNG, or WEBP image under 5 MB.');
      return;
    }
    setBusy(true); setError('');
    try {
      const [file] = await prepareUploads([original]);
      if (file.size > 5 * 1024 * 1024) {
        setError('Choose a JPG, PNG, or WEBP image under 5 MB.');
        return;
      }
      const body = new FormData();
      body.append('image', file);
      body.append('stageType', stageType);
      Object.entries(imageMeta).forEach(([key, value]) => { if (value.trim()) body.append(key, value.trim()); });
      await api.post(`/production-orders/${order.id}/images`, body, { headers: { 'Content-Type': undefined } });
      const { data } = await api.get<ProductionOrder>(`/production-orders/${order.id}`);
      onUpdated(data);
    } catch (uploadError) { setError(getApiError(uploadError, 'Could not upload image.')); }
    finally { setBusy(false); }
  }

  async function remove(imageId: string) {
    setBusy(true); setError('');
    try {
      await api.delete(`/production-orders/${order.id}/images/${imageId}`);
      const { data } = await api.get<ProductionOrder>(`/production-orders/${order.id}`);
      onUpdated(data);
    } catch (removeError) { setError(getApiError(removeError, 'Could not remove image.')); }
    finally { setBusy(false); }
  }

  return <section className="card min-w-0 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2.5"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><ImagePlus aria-hidden="true" size={15} /></span><div><h3 className="text-sm font-bold text-slate-900">Order and process images</h3><p className="text-xs text-slate-500">Upload fabric, artwork, work in progress, and finished goods.</p></div></div></div>
    <div className="mt-3 grid gap-2 sm:grid-cols-2"><Field label="Image name"><input className="input-field" value={imageMeta.displayName} onChange={(event) => setImageMeta({ ...imageMeta, displayName: event.target.value })} placeholder="Front design" /></Field><Field label="Color"><input className="input-field" value={imageMeta.color} onChange={(event) => setImageMeta({ ...imageMeta, color: event.target.value })} placeholder="White" /></Field><Field label="Size"><input className="input-field" value={imageMeta.sizeLabel} onChange={(event) => setImageMeta({ ...imageMeta, sizeLabel: event.target.value })} placeholder="XL" /></Field><Field label="Details"><input className="input-field" value={imageMeta.details} onChange={(event) => setImageMeta({ ...imageMeta, details: event.target.value })} placeholder="Print size and placement" /></Field></div>
    <div className="mt-3 flex flex-wrap gap-2"><select aria-label="Image process" className="input-field max-w-56" value={stageType} onChange={(event) => setStageType(event.target.value as ProductionStageType)}>{PRODUCTION_PIPELINE.map((type) => <option key={type} value={type}>{STAGE_META[type].label}</option>)}</select><label className="btn-secondary inline-flex cursor-pointer items-center gap-2"><ImagePlus aria-hidden="true" size={15} />{busy ? 'Uploading...' : 'Add image'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} /></label></div>
    {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {orderedImages.map((image, index) => <div key={image.id} className="min-w-0 overflow-hidden rounded-xl border border-slate-200"><div className="relative aspect-square bg-slate-100">{previews[image.id] && <NextImage unoptimized fill sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" src={previews[image.id]} alt={image.displayName || image.fileName} className="object-cover" />}</div><div className="p-2"><p className="text-caption font-bold text-blue-700">Image {index + 1}</p><p className="truncate text-caption font-semibold text-slate-700" title={image.fileName}>{image.displayName || image.fileName}</p><p className="text-caption text-slate-400">{image.stageType ? STAGE_META[image.stageType].shortLabel : 'Order'} {image.color} {image.sizeLabel}</p>{image.details && <p className="mt-1 text-caption text-slate-500">{image.details}</p>}<button type="button" disabled={busy} onClick={() => void remove(image.id)} className="mt-1 text-caption font-semibold text-red-600">Remove</button></div></div>)}
    </div>
    {!order.images?.length && <p className="mt-3 text-xs text-slate-400">No images yet.</p>}
  </section>;
}

function InfoCell({ icon: Icon, label, value, sub }: { icon: typeof Users; label: string; value: string; sub?: string }) {
  return (
    <div className="group flex min-w-0 items-start gap-2.5 px-3.5 py-3 transition hover:bg-slate-50">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 transition group-hover:bg-blue-600 group-hover:text-white"><Icon aria-hidden="true" size={13} /></span>
      <span className="min-w-0">
        <span className="block text-caption font-bold uppercase tracking-wider text-slate-400">{label}</span>
        <span className="mt-0.5 block truncate text-xs font-semibold text-slate-800" title={value}>{value}</span>
        {sub && <span className="mt-0.5 block truncate text-caption text-slate-500" title={sub}>{sub}</span>}
      </span>
    </div>
  );
}

function StageCard({ stage, onEdit }: { stage: ProductionStage; onEdit: () => void }) {
  const meta = STAGE_META[stage.type];
  const Icon = meta.icon;
  const chargeable = stage.rateUnit === 'KG' ? Number(stage.outputWeightKg || 0) : stage.completedQty + stage.rejectedQty;
  const cost = chargeable * Number(stage.rate) + Number(stage.otherCost);
  const perPiece = stage.completedQty ? cost / stage.completedQty : 0;
  return (
    <article className={clsx('relative overflow-hidden rounded-xl border p-3.5', stage.status === 'COMPLETED' ? 'border-emerald-200 bg-emerald-50/30' : 'border-slate-200 bg-white')}>
      <div className="flex items-start justify-between gap-2">
        <span className={clsx('flex h-9 w-9 items-center justify-center rounded-lg', meta.accent)}><Icon aria-hidden="true" size={17} /></span>
        <button type="button" onClick={onEdit} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-blue-600" aria-label={`Edit ${meta.label}`}><Pencil aria-hidden="true" size={14} /></button>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2"><h4 className="text-xs font-bold text-slate-900">{meta.label}</h4><StatusBadge status={stage.status} /></div>
      <div className="mt-3 grid grid-cols-4 gap-1 text-center">
        <MiniStat label="Planned" value={stage.plannedQty} /><MiniStat label="Issued" value={stage.issuedQty} /><MiniStat label="Completed" value={stage.completedQty} /><MiniStat label="Rejected" value={stage.rejectedQty} />
      </div>
      {stage.rateUnit && <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 text-caption text-slate-600">
        <span>In: <strong>{stage.inputWeightKg ?? '—'} kg</strong></span><span>Out: <strong>{stage.outputWeightKg ?? '—'} kg</strong></span>
        <span>Rate: <strong>{formatCurrency(stage.rate)} / {stage.rateUnit === 'KG' ? 'kg' : 'pc'}</strong></span><span>Cost / pc: <strong>{formatCurrency(perPiece)}</strong></span>
        <span>Weight / pc: <strong>{stage.completedQty ? (Number(stage.outputWeightKg || 0) / stage.completedQty).toFixed(3) : '0.000'} kg</strong></span>
      </div>}
      <div className="mt-3 space-y-1 text-caption text-slate-500">
        <p className="truncate"><strong className="text-slate-700">Unit:</strong> {stage.partnerName || 'Not assigned'}</p>
        <p className="truncate"><strong className="text-slate-700">DC:</strong> {stage.dcNumber || '—'} · <strong className="text-slate-700">Cost:</strong> {formatCurrency(cost)}</p>
      </div>
    </article>
  );
}

function MiniStat({ label, value }: { label: string; value: number }) {
  return <span className="rounded-lg bg-slate-50 px-1 py-2"><strong className="block text-xs text-slate-900">{value}</strong><span className="text-caption text-slate-400">{label}</span></span>;
}

function CostSummary({ order }: { order: ProductionOrder }) {
  const summary = order.summary;
  return (
    <aside className="overflow-hidden rounded-xl bg-slate-950 text-white shadow-xl shadow-slate-200">
      <div className="border-b border-white/10 p-4"><div className="flex items-center gap-2"><CircleDollarSign aria-hidden="true" size={18} className="text-blue-300" /><h3 className="text-sm font-bold">Order profitability</h3></div><p className="mt-1 text-caption text-slate-400">Live actual cost based on recorded production.</p></div>
      <div className="space-y-2.5 p-4 text-xs">
        <SummaryRow label={`Revenue (${order.orderedQty} × ${formatCurrency(order.saleRate)})`} value={formatCurrency(summary.revenue)} />
        <SummaryRow label="Selling price / piece" value={formatCurrency(order.saleRate)} />
        <SummaryRow label="Process cost" value={formatCurrency(summary.processCost)} />
        <SummaryRow label="Material & accessories" value={formatCurrency(summary.materialCost)} />
        <div className="my-3 border-t border-white/10" />
        <SummaryRow label="Total making cost" value={formatCurrency(summary.totalMakingCost)} strong />
        <SummaryRow label="Making cost / piece" value={formatCurrency(summary.costPerPiece)} />
        <SummaryRow label="Projected profit / piece" value={formatCurrency(order.orderedQty ? summary.profit / order.orderedQty : 0)} />
      </div>
      <div className={clsx('m-3 mt-0 rounded-xl p-3.5', summary.profit >= 0 ? 'bg-emerald-500/15' : 'bg-red-500/15')}>
        <span className="text-caption font-bold uppercase tracking-wider text-slate-400">Projected profit</span>
        <div className="mt-1 flex items-end justify-between gap-2"><strong className={clsx('text-xl', summary.profit >= 0 ? 'text-emerald-300' : 'text-red-300')}>{formatCurrency(summary.profit)}</strong><span className="rounded-full bg-white/10 px-2 py-1 text-caption font-bold">{summary.marginPercent}% margin</span></div>
      </div>
    </aside>
  );
}

function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className="flex items-center justify-between gap-3"><span className={strong ? 'font-semibold text-slate-200' : 'text-slate-400'}>{label}</span><span className={strong ? 'font-extrabold text-white' : 'font-semibold text-slate-200'}>{value}</span></div>;
}

type MasterInstruction = { item: string; detail: string };
/** The master order form as typed, kept while the user adds a party or supplier on its own page. */
type MasterDraft = {
  orderId?: string;
  form: { orderNumber: string; partyId: string; supplierId: string; orderDate: string; dueDate: string; invoiceDetails: string; transport: string; destination: string; styleName: string; fabricName: string; fabricGsm: string; saleRate: string; supplierRate: string; notes: string };
  colors: Array<{ color: string; sizes: Record<string, string> }>;
  instructions: Record<'product' | 'accessories' | 'packing', MasterInstruction[]>;
  printEntries: PrintEntryDraft[];
  dueDateTouched: boolean;
};
const MASTER_DRAFT_KEY = 'production:masterDraft';
type InstructionGroup = 'product' | 'accessories' | 'packing';
const INSTRUCTION_OPTIONS: Record<InstructionGroup, string[]> = {
  product: ['Button', 'Collar', 'Pocket', 'Slit', 'Neck tape', 'Sleeve', 'Fabric'],
  accessories: ['Main label', 'Wash care label', 'Size label', 'Tag', 'Tissue paper'],
  packing: ['Fold', 'Poly bag', 'Insert card', 'Carton', 'Ironing', 'Rope'],
};

const PRINT_METHODS = ['Screen print', 'Digital print (DTF)', 'Sublimation', 'Heat transfer', 'Puff print', 'Embroidery', '3D embroidery', 'Patch / badge', 'Applique'];
const PRINT_PLACEMENTS = ['Front centre', 'Left chest', 'Right chest', 'Back centre', 'Back neck', 'Left sleeve', 'Right sleeve', 'Collar', 'Pocket', 'Bottom hem'];

type PrintEntryDraft = { method: string; placement: string; size: string; colors: string; detail: string };

function emptyPrintEntry(): PrintEntryDraft {
  return { method: '', placement: '', size: '', colors: '', detail: '' };
}

function trimPrintEntry(entry: PrintEntryDraft): PrintEntryDraft {
  return { method: entry.method.trim(), placement: entry.placement.trim(), size: entry.size.trim(), colors: entry.colors.trim(), detail: entry.detail.trim() };
}

function PrintEmbroiderySection({ entries, onChange }: { entries: PrintEntryDraft[]; onChange: (entries: PrintEntryDraft[]) => void }) {
  const update = (index: number, key: keyof PrintEntryDraft, value: string) => onChange(entries.map((entry, position) => position === index ? { ...entry, [key]: value } : entry));
  const filled = entries.filter((entry) => entry.method.trim() && entry.placement.trim()).length;
  return (
    <FormSection title="Print / embroidery" icon={Palette} trailing={filled > 0 ? <span className="rounded-lg bg-violet-50 px-2 py-1 text-xs font-bold text-violet-700">{filled} {filled === 1 ? 'artwork' : 'artworks'}</span> : undefined}>
      <datalist id="print-methods">{PRINT_METHODS.map((method) => <option key={method} value={method} />)}</datalist>
      <datalist id="print-placements">{PRINT_PLACEMENTS.map((placement) => <option key={placement} value={placement} />)}</datalist>
      {entries.length === 0 ? <p className="text-xs text-slate-500">No print or embroidery on this order.</p> : (
        <div className="space-y-3">
          {entries.map((entry, index) => (
            <div key={index} className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Artwork {index + 1}</span>
                <button type="button" aria-label={`Remove artwork ${index + 1}`} className="inline-flex items-center gap-1 text-xs font-bold text-red-600" onClick={() => onChange(entries.filter((_, position) => position !== index))}><Trash2 aria-hidden="true" size={13} />Remove</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Method *"><input list="print-methods" className="input-field" placeholder="Select or type" value={entry.method} onChange={(event) => update(index, 'method', event.target.value)} /></Field>
                <Field label="Placement *"><input list="print-placements" className="input-field" placeholder="Select or type" value={entry.placement} onChange={(event) => update(index, 'placement', event.target.value)} /></Field>
                <Field label="Size"><input className="input-field" placeholder="e.g. 3 × 3 in" value={entry.size} onChange={(event) => update(index, 'size', event.target.value)} /></Field>
                <Field label="Colours"><input className="input-field" placeholder="e.g. White, Navy" value={entry.colors} onChange={(event) => update(index, 'colors', event.target.value)} /></Field>
              </div>
              <div className="mt-3"><Field label="Artwork details"><input className="input-field" placeholder="Logo name, thread / ink type, artwork file reference…" value={entry.detail} onChange={(event) => update(index, 'detail', event.target.value)} /></Field></div>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="mt-3 text-xs font-bold text-blue-600" onClick={() => onChange([...entries, emptyPrintEntry()])}>+ Add print / embroidery</button>
    </FormSection>
  );
}

function MasterOrderForm({ parties, suppliers, initialOrder, draft, onClose, onSaved }: { parties: Party[]; suppliers: Supplier[]; initialOrder?: ProductionOrder; draft?: MasterDraft | null; onPartyCreated: (party: Party) => void; onSupplierCreated: (supplier: Supplier) => void; onClose: () => void; onSaved: (order: ProductionOrder) => void }) {
  const router = useRouter();
  // New orders: delivery date follows order date + 7 days until the user picks a delivery date themselves.
  const [dueDateTouched, setDueDateTouched] = useState(draft?.dueDateTouched ?? Boolean(initialOrder));
  const quantityLocked = Boolean(initialOrder && initialOrder.status !== 'DRAFT');
  const sizeOptions = useMemo(() => [...new Set([...SIZES, ...Object.keys(initialOrder?.sizeBreakdown ?? {}), ...Object.values(initialOrder?.sizeColorBreakdown ?? {}).flatMap((sizes) => Object.keys(sizes))])], [initialOrder]);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const defaultNumber = `PO-${today.replaceAll('-', '')}-${String(Date.now()).slice(-4)}`;
  const [form, setForm] = useState(() => draft?.form ?? { orderNumber: initialOrder?.orderNumber ?? defaultNumber, partyId: initialOrder?.party.id ?? parties[0]?.id ?? '', supplierId: initialOrder?.supplier?.id ?? '', orderDate: initialOrder?.orderDate ? dateInput(initialOrder.orderDate) : today, dueDate: initialOrder?.dueDate ? dateInput(initialOrder.dueDate) : initialOrder ? '' : addDaysToDateInput(today, DEFAULT_DELIVERY_DAYS), invoiceDetails: initialOrder?.invoiceDetails ?? '', transport: initialOrder?.transport ?? '', destination: initialOrder?.destination ?? '', styleName: initialOrder?.styleName ?? '', fabricName: initialOrder?.fabricName ?? '', fabricGsm: initialOrder?.fabricGsm ?? '', saleRate: String(initialOrder?.saleRate ?? ''), supplierRate: String(initialOrder?.supplierRate ?? ''), notes: initialOrder?.notes ?? '' });
  const [colors, setColors] = useState<Array<{ color: string; sizes: Record<string, string> }>>(() => {
    if (draft?.colors) return draft.colors;
    const breakdown = initialOrder?.sizeColorBreakdown ?? (initialOrder?.sizeBreakdown ? { [initialOrder.color || 'Unspecified']: initialOrder.sizeBreakdown } : undefined);
    return breakdown ? Object.entries(breakdown).map(([color, sizes]) => ({ color, sizes: Object.fromEntries(sizeOptions.map((size) => [size, String(sizes[size] ?? '')])) })) : [{ color: '', sizes: Object.fromEntries(sizeOptions.map((size) => [size, ''])) }];
  });
  const [instructions, setInstructions] = useState<Record<InstructionGroup, MasterInstruction[]>>(() => draft?.instructions ?? { product: initialOrder?.instructions?.product ?? [{ item: 'Button', detail: '' }, { item: 'Collar', detail: '' }, { item: 'Pocket', detail: '' }], accessories: initialOrder?.instructions?.accessories ?? [{ item: 'Main label', detail: '' }, { item: 'Tag', detail: '' }], packing: initialOrder?.instructions?.packing ?? [{ item: 'Fold', detail: '' }, { item: 'Poly bag', detail: '' }, { item: 'Insert card', detail: '' }] });
  const [printEntries, setPrintEntries] = useState<PrintEntryDraft[]>(() => draft?.printEntries ?? initialOrder?.instructions?.printEmbroidery?.map((entry) => ({ method: entry.method ?? '', placement: entry.placement ?? '', size: entry.size ?? '', colors: entry.colors ?? '', detail: entry.detail ?? '' })) ?? (initialOrder ? [] : [emptyPrintEntry()]));
  const [pendingImages, setPendingImages] = useState<PendingMasterImage[]>([]);
  const [imageError, setImageError] = useState('');
  const [uploadProgress, setUploadProgress] = useState('');
  const pendingUrls = useRef(new Set<string>());
  const uploadedImages = useRef(new Set<string>());
  const persistedOrder = useRef<ProductionOrder | null>(initialOrder ?? null);
  const nextImageId = useRef(0);
  useEffect(() => {
    const urls = pendingUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = productionTotals(colors).total;
  const customerEstimate = total * Number(form.saleRate || 0);
  const supplierEstimate = total * Number(form.supplierRate || 0);

  // "New customer" / "New supplier" open the Add Party / Add Supplier pages. The order typed so far is kept for this tab and
  // reopened when that page sends the user back, with the new party or supplier selected.
  function leaveFor(kind: 'customer' | 'supplier') {
    const saved: MasterDraft = { orderId: initialOrder?.id, form, colors, instructions, printEntries, dueDateTouched };
    try { window.sessionStorage.setItem(MASTER_DRAFT_KEY, JSON.stringify(saved)); } catch { /* storage unavailable: the page still opens */ }
    if (pendingImages.length) toast.warning('Images are not kept', { description: 'Add the order images again when you come back.' });
    const back = encodeURIComponent('/production?resume=master');
    router.push(kind === 'customer' ? `/parties/details?create=1&returnTo=${back}` : `/purchases/suppliers?create=1&returnTo=${back}`);
  }

  function updateInstruction(group: InstructionGroup, index: number, key: keyof MasterInstruction, value: string) {
    setInstructions((current) => ({ ...current, [group]: current[group].map((entry, position) => position === index ? { ...entry, [key]: value } : entry) }));
  }

  function addImages(files: File[]) {
    if (saving || !files.length) return;
    if (files.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      setImageError('Choose JPG, PNG or WEBP images.'); return;
    }
    setImageError('');
    const added = files.map((file) => {
      const previewUrl = URL.createObjectURL(file); pendingUrls.current.add(previewUrl);
      return { id: `master-image-${nextImageId.current++}`, file, previewUrl };
    });
    setPendingImages((current) => [...current, ...added]);
  }

  function removePendingImage(id: string) {
    if (saving || uploadedImages.current.has(id)) return;
    const image = pendingImages.find((entry) => entry.id === id);
    if (image) { URL.revokeObjectURL(image.previewUrl); pendingUrls.current.delete(image.previewUrl); }
    setImageError('');
    setPendingImages((current) => current.filter((entry) => entry.id !== id));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!form.partyId) { setError('Select a customer.'); return; }
    if (colors.some((row) => Object.values(row.sizes).some((value) => !Number.isSafeInteger(Number(value)) || Number(value) < 0))) { setError('Quantities must be whole numbers of zero or more.'); return; }
    if (total <= 0) { setError('Enter at least one color and size quantity.'); return; }
    const usedColors = colors.filter((row) => Object.values(row.sizes).some((value) => Number(value) > 0));
    if (usedColors.some((row) => !row.color.trim()) || new Set(usedColors.map((row) => row.color.trim().toLowerCase())).size !== usedColors.length) { setError('Give each used color a unique name.'); return; }
    const sizeBreakdown = Object.fromEntries(sizeOptions.map((size) => [size, usedColors.reduce((sum, row) => sum + Number(row.sizes[size] || 0), 0)]).filter(([, value]) => Number(value) > 0));
    const sizeColorBreakdown = Object.fromEntries(usedColors.map((row) => [row.color.trim(), Object.fromEntries(Object.entries(row.sizes).filter(([, value]) => Number(value) > 0).map(([size, value]) => [size, Number(value)]))]));
    const filledPrints = printEntries.map(trimPrintEntry).filter((entry) => Object.values(entry).some(Boolean));
    if (filledPrints.some((entry) => !entry.method || !entry.placement)) { setError('Each print / embroidery entry needs a method and a placement.'); return; }
    const payload = {
      ...form, supplierId: form.supplierId || undefined, dueDate: form.dueDate || undefined,
      orderedQty: total, saleRate: Number(form.saleRate), supplierRate: Number(form.supplierRate || 0),
      sizeBreakdown, sizeColorBreakdown,
      instructions: {
        ...Object.fromEntries((['product', 'accessories', 'packing'] as InstructionGroup[]).map((group) => [group, instructions[group].filter((entry) => entry.item.trim() && entry.detail.trim()).map((entry) => ({ item: entry.item.trim(), detail: entry.detail.trim() }))])),
        printEmbroidery: filledPrints.map((entry): PrintEmbroideryEntry => ({ method: entry.method, placement: entry.placement, size: entry.size || undefined, colors: entry.colors || undefined, detail: entry.detail || undefined })),
      },
    };
    setSaving(true); setError(''); setImageError('');
    let saveStage: 'order' | 'upload' | 'refresh' = 'order';
    let imageNumber = 0;
    try {
      const remaining = pendingImages.filter((image) => !uploadedImages.current.has(image.id));
      setUploadProgress(remaining.length ? 'Preparing images…' : '');
      const files = await prepareUploads(remaining.map((image) => image.file));
      if (files.some((file) => file.size > 5 * 1024 * 1024)) {
        setImageError('Each image must be under 5 MB after compression. Remove or replace the larger image.'); return;
      }
      const existingOrder = persistedOrder.current;
      const { data } = await (existingOrder
        ? api.patch<ProductionOrder>(`/production-orders/${existingOrder.id}/master`, payload)
        : api.post<ProductionOrder>('/production-orders', payload));
      persistedOrder.current = data;
      saveStage = 'upload';
      for (const [index, image] of remaining.entries()) {
        imageNumber = (initialOrder?.images?.length ?? 0) + pendingImages.findIndex((entry) => entry.id === image.id) + 1;
        setUploadProgress(`Uploading Image ${imageNumber}…`);
        const body = new FormData(); body.append('image', files[index]); body.append('stageType', 'MASTER');
        await api.post(`/production-orders/${data.id}/images`, body, { headers: { 'Content-Type': undefined } });
        uploadedImages.current.add(image.id);
        setPendingImages((current) => current.map((entry) => entry.id === image.id ? { ...entry, uploaded: true } : entry));
      }
      saveStage = 'refresh';
      if (pendingImages.length) {
        setUploadProgress('Finishing order…');
        const response = await api.get<ProductionOrder>(`/production-orders/${data.id}`);
        persistedOrder.current = response.data;
        onSaved(response.data);
      } else onSaved(data);
    } catch (saveError) {
      const message = getApiError(saveError, 'Please try again.');
      setError(saveStage === 'upload' ? `Order saved. Image ${imageNumber} could not upload. Save again to retry the remaining images. ${message}` : saveStage === 'refresh' ? `Order and images saved. Save again to refresh the order. ${message}` : `Could not save production order. ${message}`);
    } finally { setSaving(false); setUploadProgress(''); }
  }

  return <Modal title={initialOrder ? 'Edit production order' : 'New production order master'} onClose={() => { if (!saving) onClose(); }} size="full">
    <form onSubmit={submit} className="space-y-5 pb-8">
      <fieldset disabled={saving} className="min-w-0 space-y-5">
      {error && <FormError message={error} />}
      <p className="rounded-xl bg-blue-50 px-4 py-3 text-xs text-blue-800">{quantityLocked ? 'Order quantity is locked after confirmation. You can update customer, delivery, style, prices and instructions.' : 'Save this order as a draft. Review the details and add images before confirming production.'}</p>
      <FormSection title="Order and delivery" icon={Factory}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Order number *"><input required className="input-field" value={form.orderNumber} onChange={(event) => setForm({ ...form, orderNumber: event.target.value })} /></Field>
          <Field label="Order date *"><input required type="date" className="input-field" value={form.orderDate} onChange={(event) => { const orderDate = event.target.value; setForm((current) => ({ ...current, orderDate, dueDate: dueDateTouched ? current.dueDate : addDaysToDateInput(orderDate, DEFAULT_DELIVERY_DAYS) })); }} /></Field>
          <Field label="Delivery date"><input type="date" className="input-field" min={form.orderDate || undefined} value={form.dueDate} onChange={(event) => { setDueDateTouched(true); setForm({ ...form, dueDate: event.target.value }); }} />{!dueDateTouched && form.dueDate && <span className="mt-1 block text-xs text-slate-500">Auto: {DEFAULT_DELIVERY_DAYS} days after order date</span>}</Field>
          <PickerField label="Customer *" actionLabel="New customer" onAction={() => leaveFor('customer')}><select required aria-label="Customer" className="input-field" value={form.partyId} onChange={(event) => setForm({ ...form, partyId: event.target.value })}><option value="">Select customer</option>{parties.map((party) => <option key={party.id} value={party.id}>{party.name}{party.group ? ` · ${party.group}` : ""}</option>)}</select></PickerField>
          <PickerField label="Supplier" actionLabel="New supplier" onAction={() => leaveFor('supplier')}><select aria-label="Supplier" className="input-field" value={form.supplierId} onChange={(event) => setForm({ ...form, supplierId: event.target.value })}><option value="">Not assigned</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></PickerField>
          <Field label="Transport"><input className="input-field" value={form.transport} onChange={(event) => setForm({ ...form, transport: event.target.value })} /></Field>
          <Field label="Destination"><input className="input-field" value={form.destination} onChange={(event) => setForm({ ...form, destination: event.target.value })} /></Field>
          <Field label="Invoice details"><input className="input-field" value={form.invoiceDetails} onChange={(event) => setForm({ ...form, invoiceDetails: event.target.value })} /></Field>
        </div>
      </FormSection>
      <FormSection title="Style and pricing" icon={Shirt}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Style / product *"><input required className="input-field" value={form.styleName} onChange={(event) => setForm({ ...form, styleName: event.target.value })} placeholder="Men's polo T-shirt" /></Field>
          <Field label="Fabric"><input className="input-field" value={form.fabricName} onChange={(event) => setForm({ ...form, fabricName: event.target.value })} placeholder="Airtex cotton" /></Field>
          <Field label="GSM / finish"><input className="input-field" value={form.fabricGsm} onChange={(event) => setForm({ ...form, fabricGsm: event.target.value })} /></Field>
          <Field label="Customer price / piece *"><input required type="number" min="0" step="0.01" className="input-field" value={form.saleRate} onChange={(event) => setForm({ ...form, saleRate: event.target.value })} /></Field>
          <Field label="Supplier price / piece"><input type="number" min="0" step="0.01" className="input-field" value={form.supplierRate} onChange={(event) => setForm({ ...form, supplierRate: event.target.value })} /></Field>
        </div>
      </FormSection>
      <FormSection title="Color and size quantities" icon={Palette} trailing={<span className="rounded-lg bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700">{total} pieces</span>}>
        <fieldset disabled={quantityLocked} className="space-y-3">{colors.map((row, index) => <div key={index} className="rounded-xl border border-slate-200 p-3"><div className="mb-3 flex items-center gap-2"><input aria-label={`Color ${index + 1}`} list="production-default-colors" autoComplete="off" className="input-field max-w-52" placeholder="Color, e.g. White" value={row.color} onChange={(event) => setColors((current) => current.map((entry, position) => position === index ? { ...entry, color: event.target.value } : entry))} /><span className="text-xs font-bold text-slate-600">{Object.values(row.sizes).reduce((sum, value) => sum + Number(value || 0), 0)} pcs</span>{colors.length > 1 && <button type="button" className="ml-auto text-xs font-bold text-red-600" onClick={() => setColors((current) => current.filter((_, position) => position !== index))}>Remove</button>}</div><div className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-4 md:grid-cols-7">{sizeOptions.map((size) => <Field key={size} label={size}><input type="number" min="0" step="1" className="input-field px-2 text-center" value={row.sizes[size]} onChange={(event) => setColors((current) => current.map((entry, position) => position === index ? { ...entry, sizes: { ...entry.sizes, [size]: event.target.value } } : entry))} /></Field>)}</div></div>)}</fieldset>
        <datalist id="production-default-colors">{DEFAULT_COLORS.filter((name) => !colors.some((row) => row.color.trim().toLowerCase() === name.toLowerCase())).map((name) => <option key={name} value={name} />)}</datalist>
        <button type="button" disabled={quantityLocked} className="btn-secondary mt-3 text-xs" onClick={() => setColors((current) => [...current, { color: '', sizes: Object.fromEntries(sizeOptions.map((size) => [size, ''])) }])}>Add color</button>
      </FormSection>
      <ProductionQuantityTotals rows={colors} />
      <PrintEmbroiderySection entries={printEntries} onChange={setPrintEntries} />
      <div className="grid gap-3 sm:grid-cols-3">{(['product', 'accessories', 'packing'] as InstructionGroup[]).map((group) => <FormSection key={group} title={group === 'product' ? 'Product details' : group === 'accessories' ? 'Accessories' : 'Packing'} icon={group === 'product' ? Shirt : group === 'accessories' ? PackageCheck : Boxes}><datalist id={`options-${group}`}>{INSTRUCTION_OPTIONS[group].map((item) => <option key={item} value={item} />)}</datalist><div className="space-y-2">{instructions[group].map((entry, index) => <div key={index} className="flex gap-2"><div className="min-w-0 flex-1 space-y-1"><input list={`options-${group}`} aria-label={`${group} item ${index + 1}`} className="input-field" placeholder="Select or enter item" value={entry.item} onChange={(event) => updateInstruction(group, index, 'item', event.target.value)} /><input aria-label={`${group} details ${index + 1}`} className="input-field" placeholder="Details" value={entry.detail} onChange={(event) => updateInstruction(group, index, 'detail', event.target.value)} /></div><button type="button" aria-label={`Remove ${group} item`} className="self-start text-red-600" onClick={() => setInstructions((current) => ({ ...current, [group]: current[group].filter((_, position) => position !== index) }))}><Trash2 size={15} /></button></div>)}</div><button type="button" className="mt-2 text-xs font-bold text-blue-600" onClick={() => setInstructions((current) => ({ ...current, [group]: [...current[group], { item: '', detail: '' }] }))}>+ Add item</button></FormSection>)}</div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2" data-master-notes-images>
        <Field label="Additional notes"><textarea rows={7} className="input-field resize-y" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Add any extra instructions for this order" /></Field>
        <div className="min-w-0"><ProductionMasterImages order={initialOrder} pending={pendingImages} disabled={saving} progress={uploadProgress} onAdd={addImages} onRemove={removePendingImage} />{imageError && <p role="alert" className="mt-2 text-xs text-red-600">{imageError}</p>}</div>
      </div>
      <div className="grid gap-3 rounded-xl bg-slate-950 p-4 text-xs text-white sm:grid-cols-3"><p>Customer estimate <strong className="block text-base">{formatCurrency(customerEstimate)}</strong></p><p>Supplier estimate <strong className="block text-base">{formatCurrency(supplierEstimate)}</strong></p><p>Estimated spread <strong className="block text-base">{formatCurrency(customerEstimate - supplierEstimate)}</strong></p></div>
      <FormActions saving={saving} onClose={onClose} submitLabel={initialOrder ? 'Save changes' : 'Save draft order'} />
      </fieldset>
    </form>
  </Modal>;
}


function OrderFormModal({ parties, suppliers, onPartyCreated, onSupplierCreated, onClose, onSaved }: { parties: Party[]; suppliers: Supplier[]; onPartyCreated: (party: Party) => void; onSupplierCreated: (supplier: Supplier) => void; onClose: () => void; onSaved: (order: ProductionOrder) => void }) {
  const [creating, setCreating] = useState<'customer' | 'supplier' | null>(null);
  const now = new Date();
  const defaultNumber = `PO-${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getTime()).slice(-4)}`;
  const [form, setForm] = useState({ orderNumber: defaultNumber, partyId: parties[0]?.id ?? '', supplierId: '', styleName: '', fabricName: '', fabricGsm: '', color: '', saleRate: '', dueDate: '', notes: '' });
  const [sizes, setSizes] = useState<Record<string, string>>(Object.fromEntries(SIZES.map((size) => [size, ''])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = Object.values(sizes).reduce((sum, quantity) => sum + (Number(quantity) || 0), 0);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!form.partyId) { setError('Add or select a party first.'); return; }
    if (total <= 0) { setError('Enter at least one size quantity.'); return; }
    setSaving(true); setError('');
    try {
      const sizeBreakdown = Object.fromEntries(Object.entries(sizes).filter(([, value]) => Number(value) > 0).map(([size, value]) => [size, Number(value)]));
      const { data } = await api.post<ProductionOrder>('/production-orders', {
        ...form,
        supplierId: form.supplierId || undefined,
        fabricName: form.fabricName.trim() || undefined,
        fabricGsm: form.fabricGsm.trim() || undefined,
        color: form.color.trim() || undefined,
        dueDate: form.dueDate || undefined,
        notes: form.notes.trim() || undefined,
        styleName: form.styleName.trim(),
        orderedQty: total,
        saleRate: Number(form.saleRate),
        sizeBreakdown,
      });
      onSaved(data);
    } catch (saveError: unknown) {
      setError(getApiError(saveError, 'Could not create production order.'));
    } finally { setSaving(false); }
  }

  return (
    <Modal title="New production order" onClose={onClose} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error && <FormError message={error} />}
        {parties.length === 0 && <div className="rounded-xl border border-dashed border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">Create a customer before adding an order. <button type="button" onClick={() => setCreating('customer')} className="font-bold underline">Add customer</button></div>}
        <FormSection title="Order master" icon={Factory}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Order number *"><input required className="input-field" value={form.orderNumber} onChange={(e) => setForm({ ...form, orderNumber: e.target.value })} /></Field>
            <PickerField label="Party *" actionLabel="New customer" onAction={() => setCreating('customer')}><select required aria-label="Party" className="input-field" value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })}><option value="">Select party</option>{parties.map((party) => <option key={party.id} value={party.id}>{party.name}{party.group ? ` · ${party.group}` : ""}</option>)}</select></PickerField>
            <PickerField label="Primary supplier" actionLabel="New supplier" onAction={() => setCreating('supplier')}><select aria-label="Primary supplier" className="input-field" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">Not assigned</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></PickerField>
            <Field label="Style / product *"><input required className="input-field" placeholder="Mens polo T-shirt" value={form.styleName} onChange={(e) => setForm({ ...form, styleName: e.target.value })} /></Field>
            <Field label="Fabric"><input className="input-field" placeholder="Airtex / cotton" value={form.fabricName} onChange={(e) => setForm({ ...form, fabricName: e.target.value })} /></Field>
            <Field label="GSM / finish"><input className="input-field" placeholder="240 GSM bio wash" value={form.fabricGsm} onChange={(e) => setForm({ ...form, fabricGsm: e.target.value })} /></Field>
            <Field label="Colour"><input className="input-field" placeholder="Navy blue" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></Field>
            <Field label="Party rate / pc *"><input required min="0" step="0.01" type="number" className="input-field" value={form.saleRate} onChange={(e) => setForm({ ...form, saleRate: e.target.value })} /></Field>
            <Field label="Delivery date"><input type="date" className="input-field" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
          </div>
        </FormSection>
        <FormSection title="Size ratio" icon={Shirt} trailing={<span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">Total {total} pcs</span>}>
          <div className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-4 sm:grid-cols-7">{SIZES.map((size) => <Field key={size} label={size}><input min="0" type="number" className="input-field px-2 text-center" value={sizes[size]} onChange={(e) => setSizes({ ...sizes, [size]: e.target.value })} /></Field>)}</div>
        </FormSection>
        <Field label="Production notes"><textarea rows={2} className="input-field resize-none" placeholder="Artwork, labels, packing or quality instructions" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <FormActions saving={saving} onClose={onClose} submitLabel="Create order" />
      </form>
      {creating === 'customer' && <CustomerFormModal parties={parties} onClose={() => setCreating(null)} onSaved={(party, keepOpen) => { onPartyCreated(party); setForm((current) => ({ ...current, partyId: party.id })); if (!keepOpen) setCreating(null); }} />}
      {creating === 'supplier' && <SupplierFormModal onClose={() => setCreating(null)} onSaved={(supplier) => { onSupplierCreated(supplier); setForm((current) => ({ ...current, supplierId: supplier.id })); setCreating(null); }} />}
    </Modal>
  );
}

/** "New supplier" / "Add supplier" open the same Add supplier form as the Suppliers page. */
function SupplierFormModal({ onClose, onSaved }: { onClose: () => void; onSaved: (supplier: Supplier) => void }) {
  return <SupplierEditor supplier={null} onClose={onClose} onSaved={(supplier) => onSaved(supplier)} />;
}

/**
 * "New customer" / "Add customer" open the same Add Party form as the Parties page (code, GST & address, credit, etc.).
 * `keepOpen` is true after "Save & New": the party is added, and the form stays open for the next one.
 */
function CustomerFormModal({ parties, onClose, onSaved }: { parties: Party[]; onClose: () => void; onSaved: (party: Party, keepOpen?: boolean) => void }) {
  return <PartyFormModal party={null} takenCodes={codeSet(parties)} initialTab="profile" onClose={onClose} onSaved={onSaved} />;
}

/** Common garment colours offered while typing a colour name; any other name can still be typed. */
const DEFAULT_COLORS = [
  'White', 'Off White', 'Cream', 'Ivory', 'Beige', 'Black', 'Charcoal', 'Grey', 'Light Grey', 'Grey Melange', 'Silver',
  'Navy Blue', 'Royal Blue', 'Sky Blue', 'Light Blue', 'Denim Blue', 'Teal', 'Turquoise', 'Aqua',
  'Red', 'Maroon', 'Wine', 'Burgundy', 'Pink', 'Baby Pink', 'Rose', 'Peach', 'Coral', 'Orange', 'Rust',
  'Yellow', 'Lemon Yellow', 'Mustard', 'Gold', 'Green', 'Bottle Green', 'Olive Green', 'Parrot Green', 'Mint Green', 'Sea Green',
  'Purple', 'Lavender', 'Lilac', 'Violet', 'Magenta', 'Brown', 'Chocolate', 'Coffee', 'Tan', 'Khaki', 'Camel',
];

function StageFormModal({ orderId, stage, nextStage, onClose, onSaved }: { orderId: string; stage: ProductionStage; nextStage?: ProductionStage; onClose: () => void; onSaved: (order: ProductionOrder) => void }) {
  const meta = STAGE_META[stage.type];
  const [form, setForm] = useState({ status: stage.status, partnerName: stage.partnerName ?? '', dcNumber: stage.dcNumber ?? '', plannedQty: String(stage.plannedQty), issuedQty: String(stage.issuedQty), completedQty: String(stage.completedQty), rejectedQty: String(stage.rejectedQty), rate: String(stage.rate), otherCost: String(stage.otherCost), inputWeightKg: String(stage.inputWeightKg ?? ''), outputWeightKg: String(stage.outputWeightKg ?? ''), rateUnit: stage.rateUnit ?? 'PIECE', startDate: dateInput(stage.startDate), dueDate: dateInput(stage.dueDate), notes: stage.notes ?? '' });
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const issuedQty = Number(form.issuedQty);
    const completedQty = Number(form.completedQty);
    const rejectedQty = Number(form.rejectedQty);
    const accountedQty = completedQty + rejectedQty;
    if (issuedQty > Number(form.plannedQty)) {
      setError('Issued quantity cannot exceed the planned quantity.');
      return;
    }
    if (accountedQty > issuedQty) {
      setError('Completed and rejected quantities cannot exceed the issued quantity.');
      return;
    }
    if (form.status === 'COMPLETED' && accountedQty !== issuedQty) {
      setError('Completed and rejected quantities must equal the issued quantity before completing this stage.');
      return;
    }
    setSaving(true); setError('');
    try {
      const { data } = await api.patch<ProductionOrder>(`/production-orders/${orderId}/stages/${stage.id}`, {
        status: form.status,
        plannedQty: Number(form.plannedQty), issuedQty: Number(form.issuedQty), completedQty: Number(form.completedQty), rejectedQty: Number(form.rejectedQty), rate: Number(form.rate), otherCost: Number(form.otherCost),
        ...(stage.rateUnit && { inputWeightKg: form.inputWeightKg === '' ? undefined : Number(form.inputWeightKg), outputWeightKg: form.outputWeightKg === '' ? undefined : Number(form.outputWeightKg), rateUnit: form.rateUnit }),
        partnerName: form.partnerName.trim() || undefined, dcNumber: form.dcNumber.trim() || undefined, startDate: form.startDate || undefined, dueDate: form.dueDate || undefined, notes: form.notes.trim() || undefined,
      });
      onSaved(data);
    } catch (saveError: unknown) { setError(getApiError(saveError, `Could not update ${meta.label.toLowerCase()}.`)); } finally { setSaving(false); }
  }
  return (
    <Modal title={`Update ${meta.label}`} onClose={onClose} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error && <FormError message={error} />}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Status"><select className="input-field" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProductionStage['status'] })}><option value="PENDING">Pending</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option></select></Field>
          <Field label="Processing unit / master"><input className="input-field" placeholder="Unit or worker name" value={form.partnerName} onChange={(e) => setForm({ ...form, partnerName: e.target.value })} /></Field>
          <Field label="DC number"><input className="input-field" placeholder="DC-001" value={form.dcNumber} onChange={(e) => setForm({ ...form, dcNumber: e.target.value })} /></Field>
        </div>
        <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-4">
          <NumberField label="Planned qty" value={form.plannedQty} onChange={(value) => setForm({ ...form, plannedQty: value })} />
          <NumberField label="Issued qty" value={form.issuedQty} onChange={(value) => setForm({ ...form, issuedQty: value })} />
          <NumberField label="Completed qty" value={form.completedQty} onChange={(value) => setForm({ ...form, completedQty: value })} />
          <NumberField label="Rejected qty" value={form.rejectedQty} onChange={(value) => setForm({ ...form, rejectedQty: value })} />
        </div>
        <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-4">
          <NumberField label={stage.rateUnit ? 'Process rate' : 'Rate / piece'} value={form.rate} step="0.01" onChange={(value) => setForm({ ...form, rate: value })} />
          <NumberField label="Other cost" value={form.otherCost} step="0.01" onChange={(value) => setForm({ ...form, otherCost: value })} />
          <Field label="Start date"><input type="date" className="input-field" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
          <Field label="Due date"><input type="date" className="input-field" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
        </div>
        {stage.rateUnit && <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-3">
          <Field label="Input weight (kg)"><input type="number" min="0" step="0.001" className="input-field" value={form.inputWeightKg} onChange={(event) => setForm({ ...form, inputWeightKg: event.target.value })} /></Field>
          <Field label={stage.type === 'FABRIC_PURCHASE' ? 'Purchased fabric weight (kg)' : 'Output weight (kg)'}><input type="number" min="0" step="0.001" className="input-field" value={form.outputWeightKg} onChange={(event) => setForm({ ...form, outputWeightKg: event.target.value })} /></Field>
          <Field label="Rate charged per"><select className="input-field" value={form.rateUnit} onChange={(event) => setForm({ ...form, rateUnit: event.target.value as 'PIECE' | 'KG' })}><option value="PIECE">Piece</option><option value="KG">Kilogram</option></select></Field>
        </div>}
        <Field label="Stage notes"><textarea rows={2} className="input-field resize-none" placeholder="Colour, artwork, measurement or quality notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">Estimated stage cost: <strong className="text-slate-950">{formatCurrency((form.rateUnit === 'KG' ? Number(form.outputWeightKg) : Number(form.completedQty) + Number(form.rejectedQty)) * Number(form.rate) + Number(form.otherCost))}</strong> · Per completed piece: <strong>{formatCurrency(Number(form.completedQty) ? ((form.rateUnit === 'KG' ? Number(form.outputWeightKg) : Number(form.completedQty) + Number(form.rejectedQty)) * Number(form.rate) + Number(form.otherCost)) / Number(form.completedQty) : 0)}</strong></div>
        {nextStage && (
          <div className={clsx('rounded-lg border px-3 py-2.5 text-xs', form.status === 'COMPLETED' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-blue-100 bg-blue-50 text-blue-800')}>
            {form.status === 'COMPLETED'
              ? `${Number(form.completedQty).toLocaleString('en-IN')} completed good pieces will be planned and issued automatically to ${STAGE_META[nextStage.type].label}.`
              : `Complete this stage to send only its completed good quantity to ${STAGE_META[nextStage.type].label}. Rejected pieces stay here.`}
          </div>
        )}
        <FormActions saving={saving} onClose={onClose} submitLabel="Update stage" />
      </form>
    </Modal>
  );
}

function CostFormModal({ orderId, suppliers, onClose, onSaved }: { orderId: string; suppliers: Supplier[]; onClose: () => void; onSaved: (order: ProductionOrder) => void }) {
  const [form, setForm] = useState({ category: 'FABRIC' as ProductionCostCategory, description: '', supplierId: '', quantity: '1', rate: '', paidAmount: '0', notes: '' });
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const amount = Number(form.quantity) * Number(form.rate);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (saving) return; setSaving(true); setError('');
    try {
      const { data } = await api.post<ProductionOrder>(`/production-orders/${orderId}/costs`, { ...form, supplierId: form.supplierId || undefined, quantity: Number(form.quantity), rate: Number(form.rate), paidAmount: Number(form.paidAmount), notes: form.notes.trim() || undefined });
      onSaved(data);
    } catch (saveError: unknown) { setError(getApiError(saveError, 'Could not add production cost.')); } finally { setSaving(false); }
  }
  return (
    <Modal title="Add material cost" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3.5">
        {error && <FormError message={error} />}
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Category"><select className="input-field" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ProductionCostCategory })}>{COST_CATEGORIES.map((category) => <option key={category} value={category}>{labelize(category)}</option>)}</select></Field><Field label="Supplier"><select className="input-field" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">Not assigned</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></Field></div>
        <Field label="Description *"><input required autoFocus className="input-field" placeholder="Navy Airtex fabric" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-3"><NumberField label="Quantity" value={form.quantity} step="0.001" onChange={(value) => setForm({ ...form, quantity: value })} /><NumberField label="Rate" value={form.rate} step="0.01" onChange={(value) => setForm({ ...form, rate: value })} /><NumberField label="Paid" value={form.paidAmount} step="0.01" onChange={(value) => setForm({ ...form, paidAmount: value })} /></div>
        <div className="rounded-lg bg-blue-50 px-3 py-2.5 text-xs text-blue-800">Total amount <strong className="float-right text-sm">{formatCurrency(amount)}</strong></div>
        <Field label="Notes"><textarea rows={2} className="input-field resize-none" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <FormActions saving={saving} onClose={onClose} submitLabel="Add cost" />
      </form>
    </Modal>
  );
}

function FormSection({ title, icon: Icon, trailing, children }: { title: string; icon: typeof Factory; trailing?: React.ReactNode; children: React.ReactNode }) {
  return <fieldset className="rounded-xl border border-slate-200 p-3.5"><legend className="px-1.5"><span className="flex items-center gap-2 text-xs font-bold text-slate-800"><Icon aria-hidden="true" size={15} className="text-blue-600" />{title}{trailing}</span></legend>{children}</fieldset>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="label">{label}</span>{children}</label>;
}

function PickerField({ label, actionLabel, onAction, children }: { label: string; actionLabel: string; onAction: () => void; children: React.ReactNode }) {
  return <div><div className="flex items-center justify-between gap-2"><span className="label">{label}</span><button type="button" onClick={onAction} className="mb-1 inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold text-blue-600 hover:text-blue-700"><Plus aria-hidden="true" size={12} />{actionLabel}</button></div>{children}</div>;
}

function NumberField({ label, value, step = '1', onChange }: { label: string; value: string; step?: string; onChange: (value: string) => void }) {
  return <Field label={label}><input type="number" min="0" step={step} required className="input-field" value={value} onChange={(event) => onChange(event.target.value)} /></Field>;
}

function FormActions({ saving, onClose, submitLabel }: { saving: boolean; onClose: () => void; submitLabel: string }) {
  return <div className="flex justify-end gap-2 pt-1"><button type="button" onClick={onClose} className="btn-secondary">Cancel</button><button type="submit" disabled={saving} className="btn-primary min-w-28">{saving ? 'Saving...' : submitLabel}</button></div>;
}

function FormError({ message }: { message: string }) {
  return <div role="alert" className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">{message}</div>;
}

function labelize(value: string) {
  return value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const DEFAULT_DELIVERY_DAYS = 7;

/** Adds whole days to a yyyy-mm-dd value without timezone drift; returns '' for an empty or invalid date. */
function addDaysToDateInput(value: string, days: number) {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return '';
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function dateInput(value?: string) {
  return value ? new Date(value).toISOString().slice(0, 10) : '';
}
