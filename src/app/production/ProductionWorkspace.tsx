'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import NextImage from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Ban,
  Boxes,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  CircleDollarSign,
  ClipboardList,
  Factory,
  PackageCheck,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ImagePlus,
  Lock,
  Share2,
  Shirt,
  Trash2,
  TriangleAlert,
  Truck,
  UserPlus,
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
import styles from './ProductionList.module.css';
import theme from './ProductionTheme.module.css';
import type {
  Party,
  PrintEmbroideryEntry,
  ProductionCost,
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

function getPreviousProductionStage(stages: ProductionStage[], currentType: ProductionStageType) {
  const ordered = sortProductionStages(stages);
  const index = ordered.findIndex((stage) => stage.type === currentType);
  return index > 0 ? ordered[index - 1] : undefined;
}

/** Removing a cost also deletes every payment recorded against it (the server cascades), so say so when money was paid. */
function removeCostMessage(cost?: ProductionCost) {
  const paid = Number(cost?.paidAmount ?? 0);
  return paid > 0
    ? `"${cost?.description}" has ${formatCurrency(paid)} paid against it. Removing it also removes those payment records from the order. This cannot be undone.`
    : 'This cost entry will be permanently removed from the order.';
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
    late: orders.filter((order) => !CLOSED_ORDER_STATUSES.includes(order.status) && (daysUntilDue(order) ?? 0) < 0).length,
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
        {/* Header: title, actions and (on the main page) the view tabs. Solid colours only, as the theme turns gradients white.
            An open order shows its own header (order number, status, actions) instead. */}
        {!(orderId && selectedOrder) && <section className={clsx(theme.hero, theme.rise, 'mb-5 rounded-2xl')}>
          <div className={clsx(theme.heroBody, 'flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6')}>
            <div className="flex min-w-0 items-center gap-3.5">
              <span className={clsx(theme.heroIcon, 'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl sm:h-14 sm:w-14')} aria-hidden="true"><Factory size={24} /></span>
              <div className="min-w-0 text-white">
                <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">{orderId ? selectedOrder?.orderNumber ?? 'Order details' : 'Production'}</h1>
                {orderId || loading || error ? (
                  <p className="mt-0.5 text-xs">{orderId ? 'Order information, stages and costs' : 'Orders, stages and delivery at a glance'}</p>
                ) : (
                  <p className="mt-2 flex flex-wrap gap-1.5">
                    <span className={theme.heroChip}><span aria-hidden="true" className={theme.heroDot} />{orders.length} {orders.length === 1 ? 'order' : 'orders'}</span>
                    <span className={theme.heroChip}><span aria-hidden="true" className={clsx(theme.heroDot, stats.active > 0 && theme.heroDotLive)} />{stats.active} in production</span>
                    {stats.late > 0 && <span className={theme.heroChip}><span aria-hidden="true" className={clsx(theme.heroDot, theme.heroDotLate)} />{stats.late} late</span>}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {!orderId && <button type="button" onClick={() => setShowCustomerForm(true)} className={clsx(theme.heroGhost, 'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-bold text-white')}><UserPlus size={15} /> Add customer</button>}
              {!orderId && <button type="button" onClick={() => setShowSupplierForm(true)} className={clsx(theme.heroGhost, 'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-xs font-bold text-white')}><Building2 size={15} /> Add supplier</button>}
              <button type="button" onClick={() => setShowOrderForm(true)} className="btn-primary inline-flex h-10 items-center gap-2 whitespace-nowrap"><Plus size={15} /> New order</button>
            </div>
          </div>
          {!orderId && !loading && !error && orders.length > 0 && (
            <div className={clsx(theme.heroStrip, 'px-5 py-3')}>
              <ProductionViewTabs view={view} onChange={changeView} />
            </div>
          )}
        </section>}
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
                  onNewOrder={() => setShowOrderForm(true)}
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
            order={selectedOrder}
            stage={editingStage}
            previousStage={getPreviousProductionStage(selectedOrder.stages, editingStage.type)}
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
            order={selectedOrder}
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
          message={removeCostMessage(selectedOrder?.costs.find(({ id }) => id === confirmDeleteCostId))}
          confirmLabel="Remove"
          onCancel={() => setConfirmDeleteCostId(null)}
          onConfirm={() => void performRemoveCost()}
        />
      )}
    </>
  );

}

type QuickFilter = 'ALL' | 'ACTIVE' | 'LATE' | 'SOON' | 'READY';
type OrderSort = 'newest' | 'due' | 'progress' | 'pieces' | 'value';

const ACTIVE_ORDER_STATUSES: ProductionOrderStatus[] = ['CONFIRMED', 'IN_PRODUCTION', 'READY'];
const SORT_LABELS: Record<OrderSort, string> = { newest: 'Newest first', due: 'Delivery date', progress: 'Most progress', pieces: 'Most pieces', value: 'Highest value' };

function matchesQuick(order: ProductionOrder, quick: QuickFilter) {
  if (quick === 'ALL') return true;
  if (quick === 'ACTIVE') return ACTIVE_ORDER_STATUSES.includes(order.status);
  if (quick === 'READY') return order.status === 'READY';
  const days = daysUntilDue(order);
  if (days === undefined || order.status === 'CANCELLED') return false;
  return quick === 'LATE' ? days < 0 : days >= 0 && days <= 7;
}

function sortOrders(orders: ProductionOrder[], sort: OrderSort) {
  if (sort === 'newest') return orders; // the server already lists newest first
  const dueTime = (order: ProductionOrder) => (order.dueDate ? new Date(order.dueDate).getTime() : Number.POSITIVE_INFINITY);
  return [...orders].sort((a, b) => {
    if (sort === 'due') return dueTime(a) - dueTime(b);
    if (sort === 'progress') return b.summary.progressPercent - a.summary.progressPercent;
    if (sort === 'pieces') return b.orderedQty - a.orderedQty;
    return Number(b.summary.revenue) - Number(a.summary.revenue);
  });
}

/** The icon for where an order is: its current stage, or draft / delivered / cancelled. */
function processIcon(process: ReturnType<typeof currentProcess>) {
  if (process === 'DRAFT') return ClipboardList;
  if (process === 'DELIVERED') return Truck;
  if (process === 'CANCELLED') return Ban;
  return STAGE_META[process].icon;
}

function DueNote({ order }: { order: ProductionOrder }) {
  const days = daysUntilDue(order);
  if (days === undefined || order.status === 'CANCELLED') return null;
  if (days < 0) return <span className="mt-1 inline-block whitespace-nowrap rounded-md bg-red-50 px-1.5 py-0.5 text-caption font-bold">{-days}d late</span>;
  if (days <= 7) return <span className="mt-1 inline-block whitespace-nowrap rounded-md bg-amber-50 px-1.5 py-0.5 text-caption font-bold">{days === 0 ? 'Due today' : `In ${days}d`}</span>;
  return null;
}

function OrderList({ orders, initialProcess = 'ALL', onSelect, onEdit, onDelete, deletingId, error, canDelete }: { orders: ProductionOrder[]; initialProcess?: ProcessColumn | 'ALL'; onSelect: (id: string) => void; onEdit: (order: ProductionOrder) => void; onDelete: (order: ProductionOrder) => void; deletingId: string; error: string; canDelete: boolean }) {
  const [query, setQuery] = usePageState('ProductionWorkspace.query', '');
  const [stageFilter, setStageFilter] = useState<string>(initialProcess);
  const [quick, setQuick] = useState<QuickFilter>('ALL');
  const [sort, setSort] = usePageState<OrderSort>('ProductionWorkspace.sort', 'newest');
  const term = query.trim().toLowerCase();
  const searched = orders.filter((order) => !term || [order.orderNumber, order.styleName, order.party?.name, order.supplier?.name].some((value) => value?.toLowerCase().includes(term)));
  const quickCounts = {
    ACTIVE: searched.filter((order) => matchesQuick(order, 'ACTIVE')),
    LATE: searched.filter((order) => matchesQuick(order, 'LATE')),
    SOON: searched.filter((order) => matchesQuick(order, 'SOON')),
    READY: searched.filter((order) => matchesQuick(order, 'READY')),
  };
  const quickMatched = searched.filter((order) => matchesQuick(order, quick));
  // One chip per process that has orders (plus the chosen one), each with its count.
  const processes = PROCESS_COLUMNS
    .map((process) => ({ process, count: quickMatched.filter((order) => currentProcess(order) === process).length }))
    .filter(({ process, count }) => count > 0 || process === stageFilter);
  const matchingOrders = sortOrders(quickMatched.filter((order) => stageFilter === 'ALL' || stageFilter === currentProcess(order)), sort);
  const totalPieces = matchingOrders.reduce((total, order) => total + order.orderedQty, 0);
  const totalValue = matchingOrders.reduce((total, order) => total + Number(order.summary.revenue || 0), 0);
  const totalCost = matchingOrders.reduce((total, order) => total + Number(order.summary.totalMakingCost || 0), 0);
  const filtered = Boolean(term) || stageFilter !== 'ALL' || quick !== 'ALL';
  const clearAll = () => { setQuery(''); setStageFilter('ALL'); setQuick('ALL'); };
  const chip = (active: boolean) => clsx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition', active ? 'border-[#2348c8] bg-[#2348c8] text-white' : 'border-[#e4e9f2] bg-white hover:border-[#2348c8] hover:bg-[#eef3ff]');
  const actionsFor = (order: ProductionOrder) => [
    { label: 'View', icon: 'view' as const, onClick: () => onSelect(order.id) },
    { label: 'Edit', icon: 'edit' as const, onClick: () => onEdit(order) },
    canDelete && deletingId !== order.id && { label: 'Delete', icon: 'delete' as const, danger: true, onClick: () => onDelete(order) },
  ];
  const tiles: Array<{ id: Exclude<QuickFilter, 'ALL'>; label: string; icon: typeof Factory; tone: string; accent: string; hint: (list: ProductionOrder[]) => string }> = [
    { id: 'ACTIVE', label: 'In production', icon: Activity, tone: 'bg-[#eef3ff] [&_svg]:text-[#2348c8]', accent: '#2348c8', hint: (list) => `${list.reduce((total, order) => total + order.orderedQty, 0).toLocaleString('en-IN')} pcs` },
    { id: 'LATE', label: 'Late', icon: TriangleAlert, tone: 'bg-red-50 [&_svg]:text-red-600', accent: '#dc2626', hint: (list) => (list.length ? 'Past the delivery date' : 'Nothing overdue') },
    { id: 'SOON', label: 'Due in 7 days', icon: CalendarClock, tone: 'bg-amber-50 [&_svg]:text-amber-600', accent: '#d97706', hint: (list) => (list.length ? 'Delivery this week' : 'Nothing due this week') },
    { id: 'READY', label: 'Ready to dispatch', icon: PackageCheck, tone: 'bg-emerald-50 [&_svg]:text-emerald-600', accent: '#059669', hint: (list) => `${list.reduce((total, order) => total + (order.stages.find((stage) => stage.type === 'FINAL')?.completedQty ?? 0), 0).toLocaleString('en-IN')} good pcs` },
  ];

  return (
    <section className={clsx(styles.list, 'min-w-0 space-y-4')} aria-labelledby="orders-heading">
      {/* Quick filters: each tile shows a count and narrows the list to those orders. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label="Quick filters">
        {tiles.map(({ id, label, icon: Icon, tone, accent, hint }, index) => {
          const list = quickCounts[id];
          const active = quick === id;
          return (
            <button key={id} type="button" aria-pressed={active} onClick={() => setQuick(active ? 'ALL' : id)} style={{ '--tile-accent': accent, '--i': index } as React.CSSProperties} className={clsx(theme.tile, theme.rise, 'group flex min-w-0 items-center gap-2.5 rounded-2xl border bg-white p-3 text-left sm:gap-3 sm:p-4 shadow-sm', active ? 'border-[#2348c8] shadow-[inset_0_0_0_1px_#2348c8]' : 'border-[#e4e9f2]')}>
              <span aria-hidden="true" className={clsx(theme.tileIcon, 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg sm:h-10 sm:w-10 sm:rounded-xl', tone)}><Icon size={17} /></span>
              <span className="relative min-w-0">
                <span className="block text-caption font-bold uppercase leading-tight tracking-wider">{label}</span>
                <span className={clsx(theme.tileValue, 'block text-xl font-extrabold tabular-nums')}>{list.length}</span>
                <span className="block truncate text-caption">{hint(list)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="min-w-0 overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm">
        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-[#e4e9f2] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 id="orders-heading" className="text-base font-extrabold">Production orders</h2>
            <p className="mt-0.5 text-xs">{matchingOrders.length === orders.length ? `${orders.length} ${orders.length === 1 ? 'order' : 'orders'}` : `${matchingOrders.length} of ${orders.length} orders`} · {totalPieces.toLocaleString('en-IN')} pcs</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="relative w-full sm:w-80">
              <span className="sr-only">Find production order</span>
              <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input type="text" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search order, style, customer or supplier" className="h-10 w-full rounded-lg border border-[#d5dcea] bg-white pl-9 pr-9 text-sm outline-none transition focus:border-[#2348c8] focus:ring-2 focus:ring-[#2348c8]/15" />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full hover:bg-slate-100">
                  <X aria-hidden="true" size={14} />
                </button>
              )}
            </label>
            <label className="relative flex items-center">
              <span className="sr-only">Sort orders</span>
              <ArrowUpDown aria-hidden="true" size={14} className="pointer-events-none absolute left-3 text-[#2348c8]" />
              <select value={sort} onChange={(event) => setSort(event.target.value as OrderSort)} className="h-10 w-full rounded-lg border border-[#d5dcea] bg-white pl-8 pr-8 text-xs font-bold outline-none transition focus:border-[#2348c8] focus:ring-2 focus:ring-[#2348c8]/15 sm:w-auto">
                {(Object.keys(SORT_LABELS) as OrderSort[]).map((key) => <option key={key} value={key}>{SORT_LABELS[key]}</option>)}
              </select>
            </label>
          </div>
        </div>

        {/* Process filter */}
        <div className="flex items-center gap-2 overflow-x-auto border-b border-[#e4e9f2] bg-[#f8faff] px-5 py-2.5" role="group" aria-label="Filter by current process">
          <button type="button" aria-pressed={stageFilter === 'ALL'} onClick={() => setStageFilter('ALL')} className={chip(stageFilter === 'ALL')}>All stages <span className="tabular-nums">{quickMatched.length}</span></button>
          {processes.map(({ process, count }) => (
            <button key={process} type="button" aria-pressed={stageFilter === process} onClick={() => setStageFilter(process)} className={chip(stageFilter === process)}>
              {processShortLabel(process)} <span className="tabular-nums">{count}</span>
            </button>
          ))}
          {filtered && <button type="button" onClick={clearAll} className="ml-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold hover:bg-[#eef3ff]"><X aria-hidden="true" size={13} />Clear filters</button>}
        </div>

        {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-5 py-2 text-xs">{error}</p>}

        {matchingOrders.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm font-bold">No orders match</p>
            <p className="mt-1 text-xs">Try another search, stage or quick filter.</p>
            {filtered && <button type="button" onClick={clearAll} className="mt-3 text-xs font-bold text-[#2348c8] hover:underline">Show all orders</button>}
          </div>
        ) : (
          <>
            {/* Cards below 1280px wide, where the table would not fit beside the sidebar. */}
            <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:hidden">
              {matchingOrders.map((order) => {
                const process = currentProcess(order);
                const Icon = processIcon(process);
                const progress = Math.min(order.summary.progressPercent, 100);
                return (
                  <li key={order.id} className="min-w-0">
                    <article onClick={(event) => { if (!(event.target as HTMLElement).closest('button, a, [role="menu"]')) onSelect(order.id); }} className={clsx(theme.card, 'flex h-full cursor-pointer flex-col rounded-xl border border-[#e4e9f2] bg-white p-4', order.status === 'CANCELLED' && 'opacity-75')}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button type="button" onClick={() => onSelect(order.id)} className="break-all text-left text-sm font-extrabold hover:underline" aria-label={`View details for ${order.orderNumber}`}>{order.orderNumber}</button>
                          <p className="truncate text-xs">{order.styleName}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1"><StatusBadge status={order.status} /><RowActions label={`Actions for ${order.orderNumber}`} actions={actionsFor(order)} /></div>
                      </div>
                      <p className="mt-2 truncate text-xs font-semibold">{order.party.name}</p>
                      <div className="mt-3 flex items-center gap-2 text-xs">
                        <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#eef3ff] [&_svg]:text-[#2348c8]"><Icon size={13} /></span>
                        <span className="min-w-0 flex-1 truncate font-semibold">{processLabel(process)}</span>
                        <span className="font-bold tabular-nums">{progress}%</span>
                      </div>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#e4e9f2]"><span className={clsx(theme.fill, 'relative block h-full rounded-full')} style={{ width: `${progress}%` }} /></span>
                      <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-[#eef1f6] pt-3 text-xs">
                        <div><dt className="text-caption">Pieces</dt><dd className="font-extrabold tabular-nums">{order.orderedQty.toLocaleString('en-IN')}</dd></div>
                        <div><dt className="text-caption">Delivery</dt><dd className="font-bold">{order.dueDate ? formatDate(order.dueDate) : 'No date'}</dd><dd><DueNote order={order} /></dd></div>
                        <div className="text-right"><dt className="text-caption">Value</dt><dd className="font-extrabold tabular-nums">{formatCurrency(order.summary.revenue)}</dd></div>
                      </dl>
                    </article>
                  </li>
                );
              })}
            </ul>

            <div className="hidden xl:block">
              <table className={clsx(styles.table, 'w-full text-left text-sm')}>
                <thead>
                  <tr className="border-b border-[#e4e9f2] text-caption font-bold uppercase tracking-wider">
                    <th className="px-5 py-3">Order</th>
                    <th className="px-3 py-3">Customer</th>
                    <th className="px-3 py-3">Stage</th>
                    <th className="px-3 py-3 text-right">Pieces</th>
                    <th className="px-3 py-3">Progress</th>
                    <th className="px-3 py-3">Delivery</th>
                    <th className="px-3 py-3 text-right">Value · cost</th>
                    <th className="w-12 px-2 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {matchingOrders.map((order) => {
                    const process = currentProcess(order);
                    const Icon = processIcon(process);
                    const step = PRODUCTION_PIPELINE.indexOf(process as ProductionStageType);
                    const progress = Math.min(order.summary.progressPercent, 100);
                    return (
                      <tr key={order.id} onClick={(event) => { if (!(event.target as HTMLElement).closest('button, a, [role="menu"]')) onSelect(order.id); }} className={clsx(theme.sweep, 'border-b border-[#eef1f6] last:border-0', order.status === 'CANCELLED' && 'opacity-75')}>
                        <td className="px-5 py-3.5">
                          <button type="button" onClick={() => onSelect(order.id)} className="font-extrabold hover:underline" aria-label={`View details for ${order.orderNumber}`}>{order.orderNumber}</button>
                          <span className="block max-w-[15rem] truncate text-xs" title={order.styleName}>{order.styleName}</span>
                        </td>
                        <td className="max-w-[12rem] px-3 py-3.5"><span className="block truncate font-semibold" title={order.party.name}>{order.party.name}</span>{order.supplier && <span className="block truncate text-caption" title={order.supplier.name}>via {order.supplier.name}</span>}</td>
                        <td className="px-3 py-3.5">
                          <span className="flex items-center gap-2.5">
                            <span aria-hidden="true" className={clsx(styles.stageIcon, 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eef3ff] [&_svg]:text-[#2348c8]')}><Icon size={15} /></span>
                            <span className="min-w-0">
                              <span className="block whitespace-nowrap text-xs font-bold">{processLabel(process)}{step >= 0 && <span className="font-normal"> · {step + 1}/{PRODUCTION_PIPELINE.length}</span>}</span>
                              <span className="mt-0.5 block"><StatusBadge status={order.status} /></span>
                            </span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right font-extrabold tabular-nums">{order.orderedQty.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-3.5">
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-[#e4e9f2]"><span className={clsx(theme.fill, 'relative block h-full rounded-full')} style={{ width: `${progress}%` }} /></span>
                            <span className="text-xs font-bold tabular-nums">{progress}%</span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-xs font-semibold">
                          {order.dueDate ? formatDate(order.dueDate) : 'No date'}
                          <span className="block"><DueNote order={order} /></span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-right">
                          <span className="block font-extrabold tabular-nums">{formatCurrency(order.summary.revenue)}</span>
                          <span className="block text-caption tabular-nums">Cost {formatCurrency(order.summary.totalMakingCost)}</span>
                        </td>
                        <td className="px-2 py-3.5 text-center"><RowActions label={`Actions for ${order.orderNumber}`} actions={actionsFor(order)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-[#e4e9f2] bg-[#f8faff] px-5 py-3 text-xs tabular-nums">
              <span className="font-bold">{matchingOrders.length} {matchingOrders.length === 1 ? 'order' : 'orders'}</span>
              <span className="flex flex-wrap gap-x-6 gap-y-1">
                <span>Pieces <strong>{totalPieces.toLocaleString('en-IN')}</strong></span>
                <span>Order value <strong>{formatCurrency(totalValue)}</strong></span>
                <span>Cost so far <strong>{formatCurrency(totalCost)}</strong></span>
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/** Orders in these states are closed: the server refuses stage changes (or, once dispatched, would reopen the order). */
const CLOSED_ORDER_STATUSES: ProductionOrderStatus[] = ['DISPATCHED', 'COMPLETED', 'CANCELLED'];

/** Same rule as the server summary: per-kg stages charge the output weight, per-piece stages every piece checked. */
function stageCost(stage: ProductionStage) {
  const chargeable = stage.rateUnit === 'KG' ? Number(stage.outputWeightKg || 0) : stage.completedQty + stage.rejectedQty;
  return chargeable * Number(stage.rate || 0) + Number(stage.otherCost || 0);
}

/** Good pieces after the last finished stage (the master only repeats the ordered quantity). */
function latestGoodPieces(stages: ProductionStage[]) {
  const finished = stages.filter((stage) => stage.status === 'COMPLETED' && stage.type !== 'MASTER');
  const last = finished[finished.length - 1];
  return last ? { qty: last.completedQty, after: STAGE_META[last.type].label } : null;
}

const outlineButton = 'inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-[#e4e9f2] bg-white px-3.5 text-xs font-bold transition hover:border-[#2348c8] hover:bg-[#eef3ff] disabled:opacity-50';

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
  onNewOrder,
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
  onNewOrder: () => void;
  deleting: boolean;
  canDelete: boolean;
}) {
  const [confirmDate, setConfirmDate] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10));
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  // The server cancels only confirmed orders (a draft is deleted instead); a dispatched or completed order has left production.
  const cancellable = ['CONFIRMED', 'IN_PRODUCTION', 'READY'].includes(order.status);
  const stages = sortProductionStages(order.stages);
  // Reopening restores the status the server itself would give these stages (the rule it applies after every stage update):
  // all stages completed → Ready, any stage started → In production, otherwise Confirmed.
  const reopenStatus: ProductionOrderStatus = stages.length > 0 && stages.every((stage) => stage.status === 'COMPLETED')
    ? 'READY'
    : stages.some((stage) => stage.status !== 'PENDING') ? 'IN_PRODUCTION' : 'CONFIRMED';
  const isDraft = order.status === 'DRAFT';
  const locked = CLOSED_ORDER_STATUSES.includes(order.status);
  const current = currentProcess(order);
  const days = daysUntilDue(order);
  const good = latestGoodPieces(stages);
  const rejected = stages.reduce((total, stage) => total + stage.rejectedQty, 0);
  const progress = Math.min(order.summary.progressPercent, 100);
  const finalGood = stages.find((stage) => stage.type === 'FINAL')?.completedQty ?? 0;
  const colorCount = Object.keys(order.sizeColorBreakdown ?? {}).length || (order.color ? 1 : 0);
  const sizeCount = Object.keys(order.sizeBreakdown ?? {}).length;
  const dueText = days === undefined ? (order.dueDate ? 'Closed order' : 'Not set') : days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} late` : days === 0 ? 'Due today' : `In ${days} ${days === 1 ? 'day' : 'days'}`;

  return (
    <div className="min-w-0 space-y-4">
      {/* Header: one place for the order number, status, actions and the key figures. Solid colours only (the theme turns gradients white). */}
      <section className="overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm" aria-labelledby="order-heading">
        <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Factory size={22} /></span>
            <div className="min-w-0">
              <Link href="/production" className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"><ArrowLeft aria-hidden="true" size={13} />Production orders</Link>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h1 id="order-heading" className="break-all text-xl font-extrabold tracking-tight sm:text-2xl">{order.orderNumber}</h1>
                <StatusBadge status={order.status} />
                {days !== undefined && days <= 7 && <span className={clsx('whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold', days < 0 ? 'bg-red-50' : 'bg-amber-50')}>{dueText}</span>}
              </div>
              <p className="mt-1 text-sm"><strong>{order.styleName}</strong> · {order.party.name} · Created {formatDate(order.createdAt)}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 lg:max-w-[52%] lg:justify-end">
            <button type="button" onClick={onEditMaster} className={outlineButton}><Pencil aria-hidden="true" size={14} className="text-[#2348c8]" />Edit order</button>
            <button type="button" onClick={onShare} className={outlineButton}><Share2 aria-hidden="true" size={14} className="text-[#2348c8]" />Share for confirmation</button>
            <button type="button" onClick={onNewOrder} className={outlineButton}><Plus aria-hidden="true" size={14} className="text-[#2348c8]" />New order</button>
            {cancellable && <button type="button" disabled={updatingStatus} onClick={() => setConfirmCancel(true)} className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-red-200 bg-white px-3.5 text-xs font-bold transition hover:bg-red-50 disabled:opacity-50"><Ban aria-hidden="true" size={14} className="text-red-600" />Cancel order</button>}
            {canDelete &&<button type="button" disabled={deleting} onClick={onDelete} className="inline-flex h-9 items-center gap-2 rounded-lg border border-red-200 bg-white px-3.5 text-xs font-bold transition hover:bg-red-50 disabled:opacity-50"><Trash2 aria-hidden="true" size={14} className="text-red-600" />{deleting ? 'Deleting...' : 'Delete'}</button>}
          </div>
        </div>

        {isDraft && (
          <div className="flex flex-col gap-3 border-t border-[#e4e9f2] bg-[#eef3ff] px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm"><strong>Draft order.</strong> Check the details and images, share them for confirmation, then confirm to start production.</p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold">Confirmed on<input type="date" aria-label="Confirmation date" value={confirmDate} onChange={(event) => setConfirmDate(event.target.value)} className="mt-1 block h-9 rounded-lg border border-[#d5dcea] bg-white px-2 text-xs" /></label>
              <button type="button" disabled={updatingStatus || !confirmDate} onClick={() => onConfirm(confirmDate)} className="btn-primary inline-flex h-9 items-center gap-2 whitespace-nowrap disabled:opacity-60">{updatingStatus ? 'Confirming...' : 'Confirm order'} <ArrowRight aria-hidden="true" size={15} /></button>
            </div>
          </div>
        )}
        {(order.status === 'READY' || order.status === 'DISPATCHED') && (
          <div className="flex flex-col gap-3 border-t border-emerald-100 bg-emerald-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">{order.status === 'READY'
              ? <><strong>All stages are complete.</strong> {finalGood.toLocaleString('en-IN')} good pieces are ready to dispatch.</>
              : <><strong>Dispatched.</strong> Complete the order once the customer has received it. A completed order can no longer be changed.</>}</p>
            <button type="button" disabled={updatingStatus} onClick={() => (order.status === 'READY' ? onChangeStatus('DISPATCHED') : setConfirmComplete(true))} className="btn-primary inline-flex h-9 items-center gap-2 whitespace-nowrap disabled:opacity-60">
              {order.status === 'READY' ? 'Mark dispatched' : 'Complete order'} <ArrowRight aria-hidden="true" size={15} />
            </button>
          </div>
        )}
        {order.status === 'CANCELLED' && (
          <div className="flex flex-col gap-3 border-t border-red-100 bg-red-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2 text-sm">
              <Ban aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-red-600" />
              <span><strong>This order is cancelled.</strong> Its stages are locked. The stages, costs and images recorded so far are kept. Reopen it to carry on from where it stopped.</span>
            </p>
            <button type="button" disabled={updatingStatus} onClick={() => onChangeStatus(reopenStatus)} title={`Reopens as ${reopenStatus.replace('_', ' ').toLowerCase()}`} className={outlineButton}>
              <RotateCcw aria-hidden="true" size={14} className="text-[#2348c8]" />{updatingStatus ? 'Reopening...' : 'Reopen order'}
            </button>
          </div>
        )}
        {error && <div role="alert" className="border-t border-red-100 bg-red-50 px-5 py-2 text-xs">{error}</div>}

        <dl className="grid grid-cols-2 gap-px border-t border-[#e4e9f2] bg-[#e4e9f2] sm:grid-cols-3 xl:grid-cols-6">
          <Kpi label="Ordered" value={`${order.orderedQty.toLocaleString('en-IN')} pcs`} sub={[colorCount && `${colorCount} ${colorCount === 1 ? 'colour' : 'colours'}`, sizeCount && `${sizeCount} ${sizeCount === 1 ? 'size' : 'sizes'}`].filter(Boolean).join(' · ') || '—'} />
          <Kpi label="Good pieces" value={good ? `${good.qty.toLocaleString('en-IN')} pcs` : '—'} sub={good ? `after ${good.after}` : isDraft ? 'Starts after confirmation' : 'No stage finished yet'} />
          <Kpi label="Rejected" value={`${rejected.toLocaleString('en-IN')} pcs`} sub={rejected && order.orderedQty ? `${((rejected / order.orderedQty) * 100).toFixed(1)}% of the order` : 'None so far'} />
          <Kpi label="Progress" value={`${progress}%`} sub={order.status === 'READY' ? 'Ready to dispatch' : `Now: ${processLabel(current)}`}>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#e4e9f2]"><span className="block h-full rounded-full bg-[#2348c8]" style={{ width: `${progress}%` }} /></span>
          </Kpi>
          <Kpi label="Cost so far" value={formatCurrency(order.summary.totalMakingCost)} sub={`${formatCurrency(order.summary.costPerPiece)} / ordered pc`} />
          <Kpi label="Delivery" value={order.dueDate ? formatDate(order.dueDate) : 'No date'} sub={dueText} tone={days !== undefined && days < 0 ? 'late' : undefined} />
        </dl>
      </section>

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {isDraft ? (
            <section className="rounded-2xl border border-dashed border-[#c9d3e8] bg-white px-5 py-6 text-center">
              <p className="text-sm font-bold">Production stages start after you confirm the order</p>
              <p className="mt-1 text-xs">Confirming completes the master stage and sends all {order.orderedQty.toLocaleString('en-IN')} pieces to fabric purchase.</p>
            </section>
          ) : (
            <>
              {!locked && <StageEntryPanel order={order} stages={stages} onUpdated={onUpdated} onOpenFullForm={onEditStage} />}
              <ProductionWorkflow order={order} stages={stages} locked={locked} onEditStage={onEditStage} />
            </>
          )}
          {!isDraft && <MaterialCosts order={order} onAdd={onAddCost} onRemove={onRemoveCost} />}
          <MasterDetails order={order} />
          {order.images && <ProductionImages order={order} onUpdated={onUpdated} />}
        </div>
        <aside className="min-w-0 space-y-4 xl:sticky xl:top-4" aria-label="Order summary">
          <OrderFacts order={order} />
          <CostSummary order={order} />
        </aside>
      </div>

      {confirmCancel && (
        <ConfirmDialog
          title="Cancel this order?"
          message={`${order.orderNumber} for ${order.party.name} will be cancelled and its stages locked. The stages, costs and images recorded so far are kept.`}
          confirmLabel="Cancel order"
          cancelLabel="Keep order"
          busy={updatingStatus}
          onCancel={() => setConfirmCancel(false)}
          onConfirm={() => { setConfirmCancel(false); onChangeStatus('CANCELLED'); }}
        />
      )}
      {confirmComplete && (
        <ConfirmDialog
          title="Complete this order?"
          message={`${order.orderNumber} will be marked completed. After that its stages can no longer be updated.`}
          confirmLabel="Complete order"
          busy={updatingStatus}
          onCancel={() => setConfirmComplete(false)}
          onConfirm={() => { setConfirmComplete(false); onChangeStatus('COMPLETED'); }}
        />
      )}
    </div>
  );
}

function Kpi({ label, value, sub, tone, children }: { label: string; value: string; sub: string; tone?: 'late'; children?: React.ReactNode }) {
  return (
    <div className={clsx('min-w-0 px-5 py-3', tone === 'late' ? 'bg-red-50' : 'bg-white')}>
      <dt className="text-caption font-bold uppercase tracking-wider">{label}</dt>
      <dd className="mt-0.5 truncate text-base font-extrabold tabular-nums" title={value}>{value}</dd>
      <dd className="truncate text-caption" title={sub}>{sub}</dd>
      {children}
    </div>
  );
}

/**
 * Stage entry: the one place to record production, always on the current stage.
 * Pieces come in from the previous stage's good output, each entry adds to what is already done, and completing the stage
 * sends its good pieces on to the next stage (the server plans and issues them there), which then becomes the entry here.
 */
function StageEntryPanel({ order, stages, onUpdated, onOpenFullForm }: { order: ProductionOrder; stages: ProductionStage[]; onUpdated: (order: ProductionOrder) => void; onOpenFullForm: (stage: ProductionStage) => void }) {
  const index = stages.findIndex((stage) => stage.status !== 'COMPLETED');
  if (index < 0) return null; // every stage is done: the header offers Mark dispatched
  const stage = stages[index];
  return <StageEntryForm key={stage.id} order={order} stage={stage} step={index + 1} total={stages.length} previous={stages[index - 1]} next={stages[index + 1]} onUpdated={onUpdated} onOpenFullForm={onOpenFullForm} />;
}

function StageEntryForm({ order, stage, step, total, previous, next, onUpdated, onOpenFullForm }: { order: ProductionOrder; stage: ProductionStage; step: number; total: number; previous?: ProductionStage; next?: ProductionStage; onUpdated: (order: ProductionOrder) => void; onOpenFullForm: (stage: ProductionStage) => void }) {
  const meta = STAGE_META[stage.type];
  const Icon = meta.icon;
  const isFabric = stage.type === 'FABRIC_PURCHASE';
  // Pieces this stage works on: what was issued to it, or (if nothing was issued yet) the previous stage's good output.
  const received = stage.issuedQty || stage.plannedQty || previous?.completedQty || 0;
  const blank = () => ({ addGood: '', addRejected: '', partnerName: stage.partnerName ?? '', dcNumber: stage.dcNumber ?? '', rate: Number(stage.rate) ? String(stage.rate) : '', otherCost: Number(stage.otherCost) ? String(stage.otherCost) : '', rateUnit: stage.rateUnit ?? (isFabric ? 'KG' : 'PIECE'), inputWeightKg: stage.inputWeightKg ? String(stage.inputWeightKg) : '', outputWeightKg: stage.outputWeightKg ? String(stage.outputWeightKg) : '', notes: stage.notes ?? '' });
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState<'save' | 'complete' | null>(null);
  const [error, setError] = useState('');
  const set = (key: keyof ReturnType<typeof blank>) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { setError(''); setForm((current) => ({ ...current, [key]: event.target.value })); };

  const addGood = Number(form.addGood || 0);
  const addRejected = Number(form.addRejected || 0);
  const good = stage.completedQty + addGood;
  const rejected = stage.rejectedQty + addRejected;
  const left = received - good - rejected;
  // Completing counts every piece not yet entered as good (fabric purchase covers all pieces it received).
  const finalGood = isFabric ? received - stage.rejectedQty : good + Math.max(left, 0);
  const finalRejected = isFabric ? stage.rejectedQty : rejected;
  const chargeable = form.rateUnit === 'KG' ? Number(form.outputWeightKg || 0) : finalGood + finalRejected;
  const stageCostPreview = chargeable * Number(form.rate || 0) + Number(form.otherCost || 0);
  const nextLabel = next ? STAGE_META[next.type].label : null;

  function validate(complete: boolean) {
    if (!received) return `No pieces have reached ${meta.label.toLowerCase()} yet. Complete ${previous ? STAGE_META[previous.type].label.toLowerCase() : 'the previous stage'} first.`;
    if ([form.addGood, form.addRejected].some((value) => value !== '' && (!Number.isSafeInteger(Number(value)) || Number(value) < 0))) return 'Enter whole numbers of pieces (0 or more).';
    if (!isFabric && left < 0) return `That is ${-left} more than the ${received} pieces received. Check the good and rejected counts.`;
    if (!complete && !isFabric && addGood + addRejected === 0 && form.partnerName === (stage.partnerName ?? '') && form.dcNumber === (stage.dcNumber ?? '') && form.rate === (Number(stage.rate) ? String(stage.rate) : '') && form.notes === (stage.notes ?? '') && form.outputWeightKg === (stage.outputWeightKg ? String(stage.outputWeightKg) : '')) return 'Enter the good or rejected pieces to add, or change a detail, before saving.';
    if (form.rateUnit === 'KG' && (complete || Number(form.rate) > 0) && !(Number(form.outputWeightKg) > 0)) return `Enter the ${isFabric ? 'fabric weight' : 'output weight'} in kg: this stage is charged per kilogram.`;
    if (isFabric && Number(form.rate) > 0 && order.costs.some((cost) => cost.category === 'FABRIC')) return 'Fabric is already entered as a material cost. Leave the rate empty here, or remove that cost, so it is not counted twice.';
    if (complete && next && next.completedQty + next.rejectedQty > finalGood) return `${STAGE_META[next.type].label} already has ${next.completedQty + next.rejectedQty} pieces processed, more than ${finalGood}. Correct it first.`;
    return '';
  }

  async function save(complete: boolean) {
    if (saving) return;
    const problem = validate(complete);
    if (problem) { setError(problem); return; }
    setSaving(complete ? 'complete' : 'save'); setError('');
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    try {
      const { data } = await api.patch<ProductionOrder>(`/production-orders/${order.id}/stages/${stage.id}`, {
        status: complete ? 'COMPLETED' : 'IN_PROGRESS',
        // A stage that has not been issued its pieces yet receives the previous stage's good output.
        ...(stage.issuedQty ? {} : { plannedQty: Math.max(stage.plannedQty, received), issuedQty: received }),
        completedQty: complete ? finalGood : isFabric ? stage.completedQty : good,
        rejectedQty: complete ? finalRejected : isFabric ? stage.rejectedQty : rejected,
        rate: Number(form.rate || 0),
        otherCost: Number(form.otherCost || 0),
        rateUnit: form.rateUnit,
        ...(form.inputWeightKg !== '' && { inputWeightKg: Number(form.inputWeightKg) }),
        ...(form.outputWeightKg !== '' && { outputWeightKg: Number(form.outputWeightKg) }),
        partnerName: form.partnerName.trim(),
        dcNumber: form.dcNumber.trim(),
        notes: form.notes.trim(),
        ...(!stage.startDate && { startDate: today }),
      });
      onUpdated(data);
      if (complete) toast.success(`${meta.label} completed`, { description: nextLabel ? `${finalGood.toLocaleString('en-IN')} good pieces sent to ${nextLabel}.` : 'All stages are done. The order is ready to dispatch.' });
      else { toast.success(`${meta.label} updated`, { description: `${good.toLocaleString('en-IN')} good · ${rejected.toLocaleString('en-IN')} rejected · ${Math.max(left, 0).toLocaleString('en-IN')} left` }); setForm(blank); }
    } catch (saveError) {
      setError(getApiError(saveError, `Could not save ${meta.label.toLowerCase()}.`));
    } finally { setSaving(null); }
  }

  const fieldClass = 'h-10 w-full rounded-lg border border-[#d5dcea] bg-white px-3 text-sm outline-none transition focus:border-[#2348c8] focus:ring-2 focus:ring-[#2348c8]/15 disabled:bg-slate-50';
  const label = 'mb-1 block text-xs font-semibold';

  return (
    <section id="stage-entry" tabIndex={-1} aria-labelledby="stage-entry-heading" className="scroll-mt-24 overflow-hidden rounded-2xl border border-[#2348c8]/40 bg-white shadow-sm outline-none ring-[#2348c8]/20 focus-visible:ring-4">
      <header className="flex flex-col gap-2 border-b border-[#dfe6f6] bg-[#eef3ff] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2348c8] text-white"><Icon size={20} /></span>
          <div className="min-w-0">
            <p className="text-caption font-bold uppercase tracking-wider">Stage entry · step {step} of {total}</p>
            <h2 id="stage-entry-heading" className="truncate text-lg font-extrabold">{meta.label}</h2>
          </div>
        </div>
        <p className="flex items-center gap-1.5 text-xs font-semibold">{nextLabel ? <>Next: <strong>{nextLabel}</strong></> : <strong>Last stage</strong>}<ArrowRight aria-hidden="true" size={14} className="text-[#2348c8]" /></p>
      </header>

      {/* Where the pieces stand at this stage. */}
      <div className="grid grid-cols-3 gap-px border-b border-[#e4e9f2] bg-[#e4e9f2] text-center">
        <div className="bg-white px-3 py-3"><p className="text-caption font-bold uppercase tracking-wider">Received</p><p className="text-xl font-extrabold tabular-nums">{received.toLocaleString('en-IN')}</p><p className="truncate text-caption">{previous ? `good pcs from ${STAGE_META[previous.type].shortLabel.toLowerCase()}` : 'ordered pcs'}</p></div>
        <div className="bg-white px-3 py-3"><p className="text-caption font-bold uppercase tracking-wider">Done</p><p className="text-xl font-extrabold tabular-nums">{(stage.completedQty + stage.rejectedQty).toLocaleString('en-IN')}</p><p className="truncate text-caption">{stage.completedQty.toLocaleString('en-IN')} good · {stage.rejectedQty.toLocaleString('en-IN')} rejected</p></div>
        <div className={clsx('px-3 py-3', isFabric ? 'bg-white' : left < 0 ? 'bg-red-50' : 'bg-white')}><p className="text-caption font-bold uppercase tracking-wider">{isFabric ? 'Covers' : 'Left'}</p><p className="text-xl font-extrabold tabular-nums">{(isFabric ? received : Math.max(received - stage.completedQty - stage.rejectedQty, 0)).toLocaleString('en-IN')}</p><p className="truncate text-caption">{isFabric ? 'pcs of the order' : 'pcs still in work'}</p></div>
      </div>

      <div className="space-y-4 px-5 py-4">
        {error && <div role="alert" className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs">{error}</div>}

        {!isFabric && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label><span className={label}>Good pieces to add</span><input type="number" inputMode="numeric" min="0" step="1" placeholder="0" value={form.addGood} onChange={set('addGood')} className={clsx(fieldClass, 'text-base font-bold tabular-nums')} /></label>
            <label><span className={label}>Rejected pieces to add</span><input type="number" inputMode="numeric" min="0" step="1" placeholder="0" value={form.addRejected} onChange={set('addRejected')} className={clsx(fieldClass, 'text-base font-bold tabular-nums')} /></label>
            <p className={clsx('text-xs sm:col-span-2', left < 0 && 'font-bold')}>After this entry: <strong className="tabular-nums">{good.toLocaleString('en-IN')}</strong> good · <strong className="tabular-nums">{rejected.toLocaleString('en-IN')}</strong> rejected · <strong className="tabular-nums">{left.toLocaleString('en-IN')}</strong> left{left < 0 && ' (more than received)'}</p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="lg:col-span-2"><span className={label}>{isFabric ? 'Fabric supplier / mill' : 'Unit / worker'}</span><input value={form.partnerName} onChange={set('partnerName')} placeholder={isFabric ? 'Mill or supplier name' : 'Who is doing this stage'} className={fieldClass} /></label>
          <label><span className={label}>{isFabric ? 'Bill / DC number' : 'DC number'}</span><input value={form.dcNumber} onChange={set('dcNumber')} placeholder="DC-001" className={fieldClass} /></label>
          <label><span className={label}>Charged per</span><select value={form.rateUnit} onChange={set('rateUnit')} className={fieldClass}><option value="PIECE">Piece</option><option value="KG">Kilogram</option></select></label>
          <label><span className={label}>Rate / {form.rateUnit === 'KG' ? 'kg' : 'pc'}</span><input type="number" min="0" step="0.01" placeholder="0.00" value={form.rate} onChange={set('rate')} className={fieldClass} /></label>
          <label><span className={label}>Other cost</span><input type="number" min="0" step="0.01" placeholder="0.00" value={form.otherCost} onChange={set('otherCost')} className={fieldClass} /></label>
          {form.rateUnit === 'KG' && <>
            <label><span className={label}>{isFabric ? 'Fabric issued (kg)' : 'Input weight (kg)'}</span><input type="number" min="0" step="0.001" value={form.inputWeightKg} onChange={set('inputWeightKg')} className={fieldClass} /></label>
            <label><span className={label}>{isFabric ? 'Fabric weight bought (kg) *' : 'Output weight (kg) *'}</span><input type="number" min="0" step="0.001" value={form.outputWeightKg} onChange={set('outputWeightKg')} className={fieldClass} /></label>
          </>}
          <label className="sm:col-span-2 lg:col-span-4"><span className={label}>Notes</span><input value={form.notes} onChange={set('notes')} placeholder="Colour, measurement or quality notes" className={fieldClass} /></label>
        </div>
        {isFabric && order.costs.some((cost) => cost.category === 'FABRIC') && <p className="text-xs">Fabric is already under material costs, so leave this rate empty to avoid counting it twice.</p>}
        <p className="text-xs">Stage cost: <strong className="tabular-nums">{formatCurrency(stageCostPreview)}</strong>{form.rateUnit === 'KG' ? ' · on output weight' : ' · on good + rejected pieces'}</p>
      </div>

      <footer className="flex flex-col gap-3 border-t border-[#e4e9f2] bg-[#f8faff] px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 text-xs">
          {!isFabric && left > 0 && <p>Completing counts the <strong>{left.toLocaleString('en-IN')}</strong> pcs not yet entered as good.</p>}
          <button type="button" onClick={() => onOpenFullForm(stage)} className="font-bold text-[#2348c8] hover:underline">Open full form (planned qty, dates)</button>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {!isFabric && <button type="button" disabled={Boolean(saving)} onClick={() => void save(false)} className={clsx(outlineButton, 'h-10 justify-center')}>{saving === 'save' ? 'Saving...' : 'Save entry'}</button>}
          <button type="button" disabled={Boolean(saving)} onClick={() => void save(true)} className="btn-primary inline-flex h-10 items-center justify-center gap-2 disabled:opacity-60">
            {saving === 'complete' ? 'Completing...' : next ? `Complete & send ${Math.max(finalGood, 0).toLocaleString('en-IN')} pcs to ${STAGE_META[next.type].shortLabel.toLowerCase()}` : 'Complete final stage'}
            <ArrowRight aria-hidden="true" size={15} />
          </button>
        </div>
      </footer>
    </section>
  );
}

function ProductionWorkflow({ order, stages, locked, onEditStage }: { order: ProductionOrder; stages: ProductionStage[]; locked: boolean; onEditStage: (stage: ProductionStage) => void }) {
  const current = currentProcess(order);
  return (
    <section className="overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm" aria-labelledby="workflow-heading">
      <header className="flex flex-col gap-2 border-b border-[#e4e9f2] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="workflow-heading" className="text-base font-extrabold">Production workflow</h2>
          <p className="mt-0.5 text-xs">Each stage passes only its good pieces to the next. Rejected pieces stay at the stage that found them.</p>
        </div>
        {locked && <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs font-bold"><Lock aria-hidden="true" size={12} />Stages locked · order {order.status.toLowerCase()}</span>}
      </header>

      {/* Stepper: where the order is, at a glance. Each step jumps to its stage below. */}
      <ol className="grid grid-cols-4 gap-y-4 border-b border-[#e4e9f2] bg-[#f8faff] px-2 py-4 sm:grid-cols-8" aria-label="Stage progress">
        {stages.map((stage, index) => {
          const done = stage.status === 'COMPLETED';
          const now = !locked && stage.type === current;
          const meta = STAGE_META[stage.type];
          return (
            <li key={stage.id} className="relative flex min-w-0 flex-col items-center text-center">
              {index > 0 && <span aria-hidden="true" className={clsx('absolute right-1/2 top-4 h-0.5 w-full -translate-y-1/2', done || now ? 'bg-[#2348c8]' : 'bg-[#dfe5f1]', index === 4 && 'max-sm:hidden')} />}
              <a href={`#stage-${stage.id}`} aria-label={`${meta.label}: ${done ? 'completed' : now ? 'current stage' : stage.status.toLowerCase().replace('_', ' ')}`} className={clsx('relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-black transition-transform hover:scale-110', done ? 'border-emerald-600 bg-emerald-600 text-white' : now ? 'border-[#2348c8] bg-[#2348c8] text-white ring-4 ring-[#2348c8]/15' : 'border-[#d5dcea] bg-white')}>
                {done ? <Check aria-hidden="true" size={15} /> : index + 1}
              </a>
              <span className="mt-1.5 w-full truncate px-0.5 text-caption font-bold">{meta.shortLabel}</span>
              <span className="text-caption tabular-nums">{stage.status === 'PENDING' && !stage.issuedQty ? '—' : `${(done ? stage.completedQty : stage.issuedQty).toLocaleString('en-IN')} pcs`}</span>
            </li>
          );
        })}
      </ol>

      <ul className="divide-y divide-[#eef1f6]">
        {stages.map((stage, index) => (
          <StageRow key={stage.id} stage={stage} index={index} previous={stages[index - 1]} next={stages[index + 1]} isCurrent={!locked && stage.type === current && stage.status !== 'COMPLETED'} locked={locked} onEdit={() => onEditStage(stage)} />
        ))}
      </ul>
    </section>
  );
}

function StageRow({ stage, index, previous, next, isCurrent, locked, onEdit }: { stage: ProductionStage; index: number; previous?: ProductionStage; next?: ProductionStage; isCurrent: boolean; locked: boolean; onEdit: () => void }) {
  const meta = STAGE_META[stage.type];
  const Icon = meta.icon;
  const cost = stageCost(stage);
  const done = stage.status === 'COMPLETED';
  const waiting = Boolean(previous && previous.status !== 'COMPLETED' && stage.status === 'PENDING');
  const inputKg = Number(stage.inputWeightKg || 0);
  const outputKg = Number(stage.outputWeightKg || 0);
  const byWeight = stage.rateUnit === 'KG' || inputKg > 0 || outputKg > 0;
  const checked = stage.completedQty + stage.rejectedQty;
  const subline = stage.type === 'MASTER' && done
    ? `Order confirmed${stage.completedAt ? ` ${formatDate(stage.completedAt)}` : ''}`
    : [stage.partnerName || 'No unit assigned', stage.dcNumber && `DC ${stage.dcNumber}`, stage.startDate && `Started ${formatDate(stage.startDate)}`, stage.dueDate && !done && `Due ${formatDate(stage.dueDate)}`].filter(Boolean).join(' · ');
  const details: React.ReactNode[] = [];
  if (stage.status === 'IN_PROGRESS' && stage.issuedQty > 0) {
    details.push(<span key="checked" className="inline-flex items-center gap-2"><span className="h-1.5 w-24 overflow-hidden rounded-full bg-[#e4e9f2]"><span className="block h-full rounded-full bg-[#2348c8]" style={{ width: `${Math.min(100, (checked / stage.issuedQty) * 100)}%` }} /></span>{checked.toLocaleString('en-IN')} of {stage.issuedQty.toLocaleString('en-IN')} pcs done</span>);
  }
  if (byWeight && (inputKg || outputKg || Number(stage.rate))) {
    details.push(<span key="kg">{inputKg ? `${inputKg} kg` : '— kg'} in → {outputKg ? `${outputKg} kg` : '— kg'} out · {formatCurrency(stage.rate)} / {stage.rateUnit === 'KG' ? 'kg' : 'pc'}{stage.completedQty && outputKg ? ` · ${(outputKg / stage.completedQty).toFixed(3)} kg / pc` : ''}</span>);
  } else if (Number(stage.rate) > 0) {
    details.push(<span key="rate">{formatCurrency(stage.rate)} / pc</span>);
  }
  if (Number(stage.otherCost) > 0) details.push(<span key="other">+ {formatCurrency(stage.otherCost)} other cost</span>);
  if (done && next) details.push(<span key="passed" className="font-semibold">{stage.completedQty.toLocaleString('en-IN')} good pcs passed to {STAGE_META[next.type].label}</span>);
  if (waiting && previous) details.push(<span key="waiting">Starts when {STAGE_META[previous.type].label.toLowerCase()} is completed</span>);
  if (stage.notes) details.push(<span key="notes" className="w-full break-words">Note: {stage.notes}</span>);

  return (
    <li id={`stage-${stage.id}`} className={clsx('scroll-mt-24 px-4 py-4 transition hover:bg-[#f8faff] sm:px-5', isCurrent && 'bg-[#f8faff] shadow-[inset_3px_0_0_#2348c8]')}>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="flex min-w-0 items-start gap-3">
          <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', meta.accent, waiting && 'opacity-60')}><Icon aria-hidden="true" size={18} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption font-black tabular-nums">{String(index + 1).padStart(2, '0')}</span>
              <h3 className="text-sm font-extrabold">{meta.label}{isCurrent && <span className="sr-only"> (current stage)</span>}</h3>
              <StatusBadge status={stage.status} />

            </div>
            <p className="mt-0.5 truncate text-xs" title={subline}>{subline}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pl-[52px] lg:justify-end lg:pl-0">
          <dl className="grid grid-cols-4 overflow-hidden rounded-lg border border-[#e4e9f2] text-center">
            {([['Planned', stage.plannedQty], ['Issued', stage.issuedQty], ['Good', stage.completedQty], ['Rejected', stage.rejectedQty]] as const).map(([label, value]) => (
              <div key={label} className={clsx('min-w-[54px] border-r border-[#e4e9f2] px-1 py-1 last:border-r-0', label === 'Rejected' && value > 0 && 'bg-red-50')}>
                <dt className="text-caption">{label}</dt>
                <dd className="text-sm font-extrabold tabular-nums">{value.toLocaleString('en-IN')}</dd>
              </div>
            ))}
          </dl>
          <div className="min-w-[84px] text-right">
            <p className="text-sm font-extrabold tabular-nums">{formatCurrency(cost)}</p>
            <p className="text-caption">{cost && stage.completedQty ? `${formatCurrency(cost / stage.completedQty)} / good pc` : 'No cost yet'}</p>
          </div>
          {locked ? (
            <span className="inline-flex h-9 items-center gap-1.5 px-2 text-xs font-bold" title="Closed orders cannot be changed"><Lock aria-hidden="true" size={13} />Locked</span>
          ) : (
            <button type="button" onClick={isCurrent ? () => { const panel = document.getElementById('stage-entry'); panel?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); panel?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true }); } : onEdit} aria-label={`${isCurrent ? 'Enter output for' : done ? 'Correct' : 'Plan'} ${meta.label}`} title={isCurrent ? 'Go to the stage entry' : done ? 'Correct the figures of this finished stage' : 'Set the unit, rate and dates before it starts'} className={clsx(outlineButton, isCurrent && 'border-[#2348c8] bg-[#eef3ff]')}>{isCurrent ? <ArrowRight aria-hidden="true" size={13} className="text-[#2348c8]" /> : <Pencil aria-hidden="true" size={13} className="text-[#2348c8]" />}{isCurrent ? 'Enter' : done ? 'Correct' : 'Plan'}</button>
          )}
        </div>
      </div>
      {details.length > 0 && <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 pl-[52px] text-xs">{details}</div>}
    </li>
  );
}

function MaterialCosts({ order, onAdd, onRemove }: { order: ProductionOrder; onAdd: () => void; onRemove: (id: string) => void }) {
  const total = order.costs.reduce((sum, cost) => sum + Number(cost.amount || 0), 0);
  const paid = order.costs.reduce((sum, cost) => sum + Number(cost.paidAmount || 0), 0);
  return (
    <section className="overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm" aria-labelledby="costs-heading">
      <header className="flex flex-col items-start gap-3 border-b border-[#e4e9f2] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Boxes size={16} /></span>
          <div><h2 id="costs-heading" className="text-base font-extrabold">Material & accessory costs</h2><p className="text-xs">Trims, labels, packing and transport bought for this order.</p></div>
        </div>
        <button type="button" onClick={onAdd} className={outlineButton}><Plus aria-hidden="true" size={14} className="text-[#2348c8]" />Add cost</button>
      </header>
      {order.costs.length === 0 ? (
        <p className="px-5 py-8 text-center text-xs">No material costs added yet.</p>
      ) : (
        <>
          <ul className="divide-y divide-[#eef1f6] md:hidden">
            {order.costs.map((cost) => (
              <li key={cost.id} className="flex items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-bold">{cost.description}</p>
                  <p className="text-caption">{labelize(cost.category)} · {cost.supplier?.name || 'No supplier'}</p>
                  <p className="mt-1 text-xs tabular-nums">{Number(cost.quantity).toLocaleString('en-IN')} × {formatCurrency(cost.rate)} · Paid {formatCurrency(cost.paidAmount)}</p>
                </div>
                <div className="flex shrink-0 items-start gap-1"><strong className="text-sm tabular-nums">{formatCurrency(cost.amount)}</strong><button type="button" onClick={() => onRemove(cost.id)} className="-mt-1 flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-red-50" aria-label={`Remove ${cost.description}`}><Trash2 aria-hidden="true" size={14} className="text-red-600" /></button></div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead><tr className="border-b border-[#e4e9f2] bg-[#f8faff] text-caption font-bold uppercase tracking-wider"><th className="px-5 py-2.5">Cost item</th><th className="px-3 py-2.5">Supplier</th><th className="px-3 py-2.5 text-right">Qty × rate</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5 text-right">Paid</th><th className="px-3 py-2.5 text-right">Balance</th><th className="w-12"><span className="sr-only">Remove</span></th></tr></thead>
              <tbody>
                {order.costs.map((cost) => {
                  const balance = Number(cost.amount) - Number(cost.paidAmount || 0);
                  return (
                    <tr key={cost.id} className="border-b border-[#eef1f6] transition last:border-0 hover:bg-[#f8faff]">
                      <td className="px-5 py-3"><span className="font-bold">{cost.description}</span><span className="block text-caption">{labelize(cost.category)}</span></td>
                      <td className="px-3 py-3">{cost.supplier?.name || '—'}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{Number(cost.quantity).toLocaleString('en-IN')} × {formatCurrency(cost.rate)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-extrabold tabular-nums">{formatCurrency(cost.amount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatCurrency(cost.paidAmount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums">{balance > 0.005 ? formatCurrency(balance) : 'Paid'}</td>
                      <td className="pr-3"><button type="button" onClick={() => onRemove(cost.id)} className="flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-red-50" aria-label={`Remove ${cost.description}`}><Trash2 aria-hidden="true" size={14} className="text-red-600" /></button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t border-[#e4e9f2] bg-[#f8faff] px-5 py-3 text-xs tabular-nums">
            <span>Total <strong>{formatCurrency(total)}</strong></span>
            <span>Paid <strong>{formatCurrency(paid)}</strong></span>
            <span>Balance <strong>{formatCurrency(Math.max(0, total - paid))}</strong></span>
          </div>
        </>
      )}
    </section>
  );
}

function OrderFacts({ order }: { order: ProductionOrder }) {
  const colors = Object.keys(order.sizeColorBreakdown ?? {});
  const rows: Array<[string, React.ReactNode]> = [
    ['Customer', <>{order.party.name}{order.party.phone && <span className="block text-caption font-normal">{order.party.phone}</span>}</>],
    ['Supplier', order.supplier ? <>{order.supplier.name}{order.supplier.phone && <span className="block text-caption font-normal">{order.supplier.phone}</span>}</> : 'Not assigned'],
    ['Fabric', [order.fabricName, order.fabricGsm].filter(Boolean).join(' · ') || '—'],
    ['Colours', colors.length ? colors.join(', ') : order.color || '—'],
    ['Order date', order.orderDate ? formatDate(order.orderDate) : '—'],
    ['Confirmed', order.confirmedAt ? formatDate(order.confirmedAt) : 'Pending'],
    ['Transport', order.transport || '—'],
    ['Destination', order.destination || '—'],
  ];
  if (order.invoiceDetails) rows.push(['Invoice', order.invoiceDetails]);
  return (
    <section className="rounded-2xl border border-[#e4e9f2] bg-white p-5 shadow-sm" aria-labelledby="facts-heading">
      <h2 id="facts-heading" className="text-base font-extrabold">Order details</h2>
      <dl className="mt-2 divide-y divide-[#eef1f6]">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-start justify-between gap-4 py-2 text-xs">
            <dt className="shrink-0">{label}</dt>
            <dd className="min-w-0 break-words text-right font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {order.sizeBreakdown && Object.keys(order.sizeBreakdown).length > 0 && (
        <div className="mt-2 border-t border-[#eef1f6] pt-3">
          <p className="text-caption font-bold uppercase tracking-wider">Sizes</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {Object.entries(order.sizeBreakdown).map(([size, quantity]) => <span key={size} className="rounded-md border border-[#e4e9f2] bg-[#f8faff] px-2 py-1 text-xs font-semibold tabular-nums">{size} <strong className="ml-0.5">{quantity}</strong></span>)}
          </div>
        </div>
      )}
    </section>
  );
}

function MasterDetails({ order }: { order: ProductionOrder }) {
  const rows = productionColorRows(order);
  const artworks = order.instructions?.printEmbroidery?.length ?? 0;
  const instructionCount = (['product', 'accessories', 'packing'] as const).reduce((total, group) => total + (order.instructions?.[group]?.length ?? 0), 0);
  if (!rows.length && !artworks && !instructionCount && !order.notes) return null;
  const summary = [rows.length && `${rows.length} ${rows.length === 1 ? 'colour' : 'colours'}`, artworks && `${artworks} ${artworks === 1 ? 'artwork' : 'artworks'}`, instructionCount && `${instructionCount} ${instructionCount === 1 ? 'instruction' : 'instructions'}`, order.notes && 'notes'].filter(Boolean).join(' · ');
  return (
    <details open={order.status === 'DRAFT'} className="group overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 transition hover:bg-[#f8faff] [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><Shirt size={16} /></span>
          <span className="min-w-0"><span className="block text-base font-extrabold">Quantities & instructions</span><span className="block truncate text-xs">{summary}</span></span>
        </span>
        <ChevronDown aria-hidden="true" size={18} className="shrink-0 transition group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-[#e4e9f2] px-5 py-4">
        <ProductionQuantityTotals rows={rows} />
        {order.sizeColorBreakdown && (
          <div>
            <h3 className="text-xs font-extrabold">Colour × size quantities</h3>
            <div className="mt-2 divide-y divide-[#eef1f6] rounded-xl border border-[#e4e9f2]">
              {Object.entries(order.sizeColorBreakdown).map(([color, sizes]) => (
                <div key={color} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                  <strong className="min-w-20">{color}</strong>
                  {Object.entries(sizes).filter(([, qty]) => qty > 0).map(([size, qty]) => <span key={size} className="rounded-md bg-[#f1f4fa] px-2 py-1 tabular-nums">{size}: {qty}</span>)}
                  <span className="ml-auto font-extrabold tabular-nums">{Object.values(sizes).reduce((sum, qty) => sum + qty, 0)} pcs</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {artworks > 0 && (
          <div>
            <h3 className="flex items-center gap-2 text-xs font-extrabold"><Palette aria-hidden="true" size={13} className="text-violet-600" />Print / embroidery</h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {order.instructions?.printEmbroidery?.map((entry, index) => (
                <div key={index} className="rounded-xl border border-violet-100 bg-violet-50/50 p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-violet-100 px-2 py-0.5 font-bold">{entry.method}</span><strong>{entry.placement}</strong></div>
                  {(entry.size || entry.colors) && <p className="mt-1.5">{[entry.size && `Size: ${entry.size}`, entry.colors && `Colours: ${entry.colors}`].filter(Boolean).join(' · ')}</p>}
                  {entry.detail && <p className="mt-1">{entry.detail}</p>}
                </div>
              ))}
            </div>
          </div>
        )}
        {instructionCount > 0 && (
          <div className="grid gap-3 sm:grid-cols-3">
            {(['product', 'accessories', 'packing'] as const).map((group) => (
              <div key={group} className="rounded-xl border border-[#e4e9f2] bg-[#f8faff] p-3">
                <h3 className="text-xs font-extrabold">{group === 'product' ? 'Product details' : group === 'accessories' ? 'Accessories' : 'Packing'}</h3>
                {(order.instructions?.[group] ?? []).length === 0 ? <p className="mt-2 text-xs">—</p> : (order.instructions?.[group] ?? []).map((item, index) => <p key={index} className="mt-2 text-xs"><strong>{item.item}</strong>: {item.detail}</p>)}
              </div>
            ))}
          </div>
        )}
        {order.notes && <div className="rounded-xl border border-[#e4e9f2] p-3 text-xs"><h3 className="font-extrabold">Additional notes</h3><p className="mt-1 whitespace-pre-line break-words">{order.notes}</p></div>}
      </div>
    </details>
  );
}

function ProductionImages({ order, onUpdated }: { order: ProductionOrder; onUpdated: (order: ProductionOrder) => void }) {
  const [stageType, setStageType] = useState<ProductionStageType>('MASTER');
  const [imageMeta, setImageMeta] = useState({ displayName: '', color: '', sizeLabel: '', details: '' });
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const orderedImages = useMemo(() => orderedProductionImages(order), [order]);
  // Every stage or cost update returns a new order object; only download the images again when the set of images changes.
  const imageKey = (order.images ?? []).map(({ id }) => id).join(',');
  useEffect(() => {
    let active = true;
    const urls: string[] = [];
    const ids = imageKey ? imageKey.split(',') : [];
    void Promise.allSettled(ids.map(async (imageId) => {
      const response = await api.get<Blob>(`/production-orders/${order.id}/images/${imageId}`, { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      urls.push(url);
      return [imageId, url] as const;
    })).then((results) => {
      if (!active) return;
      setPreviews(Object.fromEntries(results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))));
      if (results.some((result) => result.status === 'rejected')) setError('Could not load an image preview.');
    });
    return () => { active = false; urls.forEach((url) => URL.revokeObjectURL(url)); };
  }, [order.id, imageKey]);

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
      setImageMeta({ displayName: '', color: '', sizeLabel: '', details: '' });
      setShowForm(false);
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

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm" aria-labelledby="images-heading">
      <header className="flex flex-col items-start gap-3 border-b border-[#e4e9f2] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><ImagePlus size={16} /></span>
          <div><h2 id="images-heading" className="text-base font-extrabold">Order and process images <span className="ml-1 rounded-full bg-[#eef3ff] px-2 py-0.5 text-xs tabular-nums">{orderedImages.length}</span></h2><p className="text-xs">Fabric, artwork, work in progress and finished goods.</p></div>
        </div>
        <button type="button" aria-expanded={showForm} onClick={() => setShowForm((open) => !open)} className={outlineButton}>{showForm ? <X aria-hidden="true" size={14} /> : <ImagePlus aria-hidden="true" size={14} className="text-[#2348c8]" />}{showForm ? 'Close' : 'Add image'}</button>
      </header>
      {showForm && (
        <div className="border-b border-[#e4e9f2] bg-[#f8faff] px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Image name"><input className="input-field" value={imageMeta.displayName} onChange={(event) => setImageMeta({ ...imageMeta, displayName: event.target.value })} placeholder="Front design" /></Field>
            <Field label="Color"><input className="input-field" value={imageMeta.color} onChange={(event) => setImageMeta({ ...imageMeta, color: event.target.value })} placeholder="White" /></Field>
            <Field label="Size"><input className="input-field" value={imageMeta.sizeLabel} onChange={(event) => setImageMeta({ ...imageMeta, sizeLabel: event.target.value })} placeholder="XL" /></Field>
            <Field label="Process"><select aria-label="Image process" className="input-field" value={stageType} onChange={(event) => setStageType(event.target.value as ProductionStageType)}>{PRODUCTION_PIPELINE.map((type) => <option key={type} value={type}>{STAGE_META[type].label}</option>)}</select></Field>
          </div>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1"><Field label="Details"><input className="input-field" value={imageMeta.details} onChange={(event) => setImageMeta({ ...imageMeta, details: event.target.value })} placeholder="Print size and placement" /></Field></div>
            <label className="btn-primary inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap"><ImagePlus aria-hidden="true" size={15} />{busy ? 'Uploading...' : 'Choose image'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} /></label>
          </div>
        </div>
      )}
      {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-5 py-2 text-xs">{error}</p>}
      {orderedImages.length === 0 ? <p className="px-5 py-8 text-center text-xs">No images yet.</p> : (
        <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-4">
          {orderedImages.map((image, index) => (
            <figure key={image.id} className="group/image min-w-0 overflow-hidden rounded-xl border border-[#e4e9f2] transition hover:border-[#2348c8] hover:shadow-md">
              <div className="relative aspect-[4/3] bg-[#f1f4fa]">{previews[image.id] && <NextImage unoptimized fill sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" src={previews[image.id]} alt={image.displayName || image.fileName} className="object-cover" />}<span className="absolute left-2 top-2 rounded-md bg-white/90 px-1.5 py-0.5 text-caption font-bold">Image {index + 1}</span></div>
              <figcaption className="p-2.5">
                <p className="truncate text-xs font-bold" title={image.fileName}>{image.displayName || image.fileName}</p>
                <p className="truncate text-caption">{[image.stageType ? STAGE_META[image.stageType].shortLabel : 'Order', image.color, image.sizeLabel].filter(Boolean).join(' · ')}</p>
                {image.details && <p className="mt-0.5 line-clamp-2 text-caption">{image.details}</p>}
                <button type="button" disabled={busy} onClick={() => void remove(image.id)} className="mt-1 inline-flex items-center gap-1 text-caption font-bold disabled:opacity-50"><Trash2 aria-hidden="true" size={11} className="text-red-600" />Remove</button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}

function CostSummary({ order }: { order: ProductionOrder }) {
  const summary = order.summary;
  const supplierEstimate = order.orderedQty * Number(order.supplierRate ?? 0);
  return (
    <section className="overflow-hidden rounded-2xl border border-[#e4e9f2] bg-white shadow-sm" aria-labelledby="profit-heading">
      <header className="flex items-center gap-3 border-b border-[#e4e9f2] px-5 py-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef3ff] [&_svg]:text-[#2348c8]" aria-hidden="true"><CircleDollarSign size={16} /></span>
        <div><h2 id="profit-heading" className="text-base font-extrabold">Order profitability</h2><p className="text-xs">Order value against the cost recorded so far.</p></div>
      </header>
      <dl className="space-y-2 px-5 py-4 text-xs">
        <SummaryRow label={`Order value (${order.orderedQty.toLocaleString('en-IN')} × ${formatCurrency(order.saleRate)})`} value={formatCurrency(summary.revenue)} />
        <SummaryRow label="Process cost" value={formatCurrency(summary.processCost)} />
        <SummaryRow label="Material & accessories" value={formatCurrency(summary.materialCost)} />
        <div className="border-t border-[#eef1f6] pt-2"><SummaryRow label="Total making cost" value={formatCurrency(summary.totalMakingCost)} strong /></div>
        <SummaryRow label="Making cost / piece" value={formatCurrency(summary.costPerPiece)} />
      </dl>
      <div className={clsx('mx-4 mb-4 rounded-xl p-4', summary.profit >= 0 ? 'bg-emerald-50' : 'bg-red-50')}>
        <p className="text-caption font-bold uppercase tracking-wider">Projected profit</p>
        <div className="mt-1 flex items-end justify-between gap-2">
          <strong className="text-2xl font-extrabold tabular-nums">{formatCurrency(summary.profit)}</strong>
          <span className="rounded-full bg-white px-2 py-1 text-caption font-bold tabular-nums">{summary.marginPercent}% margin</span>
        </div>
        <p className="mt-1 text-caption">{formatCurrency(order.orderedQty ? summary.profit / order.orderedQty : 0)} / piece · changes as more cost is recorded</p>
      </div>
      {Number(order.supplierRate ?? 0) > 0 && (
        <dl className="space-y-2 border-t border-[#e4e9f2] bg-[#f8faff] px-5 py-3 text-xs">
          <SummaryRow label={`Supplier quote (${formatCurrency(Number(order.supplierRate ?? 0))} / pc)`} value={formatCurrency(supplierEstimate)} />
          <SummaryRow label="Quoted spread" value={formatCurrency(summary.revenue - supplierEstimate)} />
        </dl>
      )}
    </section>
  );
}

function SummaryRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <div className="flex items-center justify-between gap-3"><dt className={strong ? 'font-bold' : undefined}>{label}</dt><dd className={clsx('tabular-nums', strong ? 'text-sm font-extrabold' : 'font-semibold')}>{value}</dd></div>;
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

function StageFormModal({ order, stage, previousStage, nextStage, onClose, onSaved }: { order: ProductionOrder; stage: ProductionStage; previousStage?: ProductionStage; nextStage?: ProductionStage; onClose: () => void; onSaved: (order: ProductionOrder) => void }) {
  const meta = STAGE_META[stage.type];
  // The server refuses to start a stage (status, issued or finished pieces) until the stage before it is completed.
  const waiting = Boolean(previousStage && previousStage.status !== 'COMPLETED');
  const [form, setForm] = useState({ status: stage.status, partnerName: stage.partnerName ?? '', dcNumber: stage.dcNumber ?? '', plannedQty: String(stage.plannedQty), issuedQty: String(stage.issuedQty), completedQty: String(stage.completedQty), rejectedQty: String(stage.rejectedQty), rate: String(stage.rate), otherCost: String(stage.otherCost), inputWeightKg: String(stage.inputWeightKg ?? ''), outputWeightKg: String(stage.outputWeightKg ?? ''), rateUnit: stage.rateUnit ?? 'PIECE', startDate: dateInput(stage.startDate), dueDate: dateInput(stage.dueDate), notes: stage.notes ?? '' });
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const fabricCostEntered = order.costs.some((cost) => cost.category === 'FABRIC');
  const chargeable = form.rateUnit === 'KG' ? Number(form.outputWeightKg || 0) : Number(form.completedQty || 0) + Number(form.rejectedQty || 0);
  const estimatedCost = chargeable * Number(form.rate || 0) + Number(form.otherCost || 0);
  const issued = Number(form.issuedQty || 0);
  const checked = Number(form.completedQty || 0) + Number(form.rejectedQty || 0);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const issuedQty = Number(form.issuedQty);
    const completedQty = Number(form.completedQty);
    const rejectedQty = Number(form.rejectedQty);
    const accountedQty = completedQty + rejectedQty;
    if ([form.plannedQty, form.issuedQty, form.completedQty, form.rejectedQty].some((value) => !Number.isSafeInteger(Number(value)) || Number(value) < 0)) {
      setError('Quantities must be whole numbers of zero or more.');
      return;
    }
    if (issuedQty > Number(form.plannedQty)) {
      setError('Issued quantity cannot exceed the planned quantity.');
      return;
    }
    if (accountedQty > issuedQty) {
      setError('Good and rejected quantities cannot exceed the issued quantity.');
      return;
    }
    if (form.status === 'COMPLETED' && accountedQty !== issuedQty) {
      setError(`Good and rejected pieces (${accountedQty}) must add up to the issued quantity (${issuedQty}) before completing this stage.`);
      return;
    }
    if (form.rateUnit === 'KG' && (form.status === 'COMPLETED' || Number(form.rate) > 0) && !(Number(form.outputWeightKg) > 0)) {
      setError(`Enter the ${stage.type === 'FABRIC_PURCHASE' ? 'purchased fabric' : 'output'} weight: this stage is charged per kilogram.`);
      return;
    }
    if (stage.type === 'FABRIC_PURCHASE' && Number(form.rate) > 0 && fabricCostEntered) {
      setError('Fabric is already entered as a material cost. Record the fabric price in one place only: set this rate to 0, or remove the fabric cost.');
      return;
    }
    if (form.status === 'COMPLETED' && nextStage && nextStage.completedQty + nextStage.rejectedQty > completedQty) {
      setError(`${STAGE_META[nextStage.type].label} has already processed ${nextStage.completedQty + nextStage.rejectedQty} pieces, more than the ${completedQty} good pieces here. Reduce its quantities first.`);
      return;
    }
    setSaving(true); setError('');
    try {
      const { data } = await api.patch<ProductionOrder>(`/production-orders/${order.id}/stages/${stage.id}`, {
        status: form.status,
        plannedQty: Number(form.plannedQty), issuedQty, completedQty, rejectedQty, rate: Number(form.rate || 0), otherCost: Number(form.otherCost || 0),
        ...(stage.rateUnit && { inputWeightKg: form.inputWeightKg === '' ? undefined : Number(form.inputWeightKg), outputWeightKg: form.outputWeightKg === '' ? undefined : Number(form.outputWeightKg), rateUnit: form.rateUnit }),
        // Sent even when empty, so clearing the unit, DC number or notes is saved (leaving them out keeps the old value).
        partnerName: form.partnerName.trim(), dcNumber: form.dcNumber.trim(), notes: form.notes.trim(),
        startDate: form.startDate || undefined, dueDate: form.dueDate || undefined,
      });
      onSaved(data);
    } catch (saveError: unknown) { setError(getApiError(saveError, `Could not update ${meta.label.toLowerCase()}.`)); } finally { setSaving(false); }
  }

  /** Marking the stage completed: every issued piece still unaccounted for is counted as good, so the totals add up. */
  function changeStatus(status: ProductionStage['status']) {
    setForm((current) => {
      if (status !== 'COMPLETED') return { ...current, status };
      const pending = Number(current.issuedQty || 0) - Number(current.completedQty || 0) - Number(current.rejectedQty || 0);
      return { ...current, status, completedQty: pending > 0 ? String(Number(current.completedQty || 0) + pending) : current.completedQty };
    });
  }

  return (
    <Modal title={`Update ${meta.label}`} onClose={onClose} size="lg">
      <form onSubmit={submit} className="space-y-4">
        {error && <FormError message={error} />}
        {waiting && previousStage && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs">This stage starts when <strong>{STAGE_META[previousStage.type].label}</strong> is completed. You can already set the unit, DC number, rate and dates.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Status"><select className="input-field" disabled={waiting} value={form.status} onChange={(e) => changeStatus(e.target.value as ProductionStage['status'])}><option value="PENDING">Pending</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option></select></Field>
          <Field label="Processing unit / master"><input className="input-field" placeholder="Unit or worker name" value={form.partnerName} onChange={(e) => setForm({ ...form, partnerName: e.target.value })} /></Field>
          <Field label="DC number"><input className="input-field" placeholder="DC-001" value={form.dcNumber} onChange={(e) => setForm({ ...form, dcNumber: e.target.value })} /></Field>
        </div>
        <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-4">
          <NumberField label="Planned qty" disabled={waiting} value={form.plannedQty} onChange={(value) => setForm({ ...form, plannedQty: value })} />
          <NumberField label="Issued qty" disabled={waiting} value={form.issuedQty} onChange={(value) => setForm({ ...form, issuedQty: value })} />
          <NumberField label="Good (completed) qty" disabled={waiting} value={form.completedQty} onChange={(value) => setForm({ ...form, completedQty: value })} />
          <NumberField label="Rejected qty" disabled={waiting} value={form.rejectedQty} onChange={(value) => setForm({ ...form, rejectedQty: value })} />
        </div>
        {!waiting && issued > 0 && <p className={clsx('-mt-1 text-xs', checked > issued && 'font-bold')}>{checked.toLocaleString('en-IN')} of {issued.toLocaleString('en-IN')} issued pieces counted{checked < issued ? ` · ${(issued - checked).toLocaleString('en-IN')} still in work` : checked > issued ? ' · more than issued' : ' · all accounted for'}</p>}
        <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-4">
          <NumberField label={form.rateUnit === 'KG' ? 'Rate / kg' : 'Rate / piece'} value={form.rate} step="0.01" onChange={(value) => setForm({ ...form, rate: value })} />
          <NumberField label="Other cost" value={form.otherCost} step="0.01" onChange={(value) => setForm({ ...form, otherCost: value })} />
          <Field label="Start date"><input type="date" className="input-field" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
          <Field label="Due date"><input type="date" className="input-field" min={form.startDate || undefined} value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></Field>
        </div>
        {stage.type === 'FABRIC_PURCHASE' && fabricCostEntered && <p className="-mt-1 text-xs">Fabric is already entered under material costs, so keep this rate at 0 to avoid counting it twice.</p>}
        {stage.rateUnit && <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-3">
          <Field label="Input weight (kg)"><input type="number" min="0" step="0.001" className="input-field" value={form.inputWeightKg} onChange={(event) => setForm({ ...form, inputWeightKg: event.target.value })} /></Field>
          <Field label={stage.type === 'FABRIC_PURCHASE' ? 'Purchased fabric weight (kg)' : 'Output weight (kg)'}><input type="number" min="0" step="0.001" className="input-field" value={form.outputWeightKg} onChange={(event) => setForm({ ...form, outputWeightKg: event.target.value })} /></Field>
          <Field label="Rate charged per"><select className="input-field" value={form.rateUnit} onChange={(event) => setForm({ ...form, rateUnit: event.target.value as 'PIECE' | 'KG' })}><option value="PIECE">Piece</option><option value="KG">Kilogram</option></select></Field>
        </div>}
        <Field label="Stage notes"><textarea rows={2} className="input-field resize-none" placeholder="Colour, artwork, measurement or quality notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs">Estimated stage cost: <strong>{formatCurrency(estimatedCost)}</strong> · Per good piece: <strong>{formatCurrency(Number(form.completedQty) ? estimatedCost / Number(form.completedQty) : 0)}</strong>{form.rateUnit === 'KG' ? ' · charged on output weight' : ' · charged on good + rejected pieces'}</div>
        {nextStage && (
          <div className={clsx('rounded-lg border px-3 py-2.5 text-xs', form.status === 'COMPLETED' ? 'border-emerald-200 bg-emerald-50' : 'border-blue-100 bg-[#eef3ff]')}>
            {form.status === 'COMPLETED'
              ? `${Number(form.completedQty || 0).toLocaleString('en-IN')} good pieces will be planned and issued automatically to ${STAGE_META[nextStage.type].label}.`
              : `Complete this stage to send only its good pieces to ${STAGE_META[nextStage.type].label}. Rejected pieces stay here.`}
          </div>
        )}
        <FormActions saving={saving} onClose={onClose} submitLabel="Update stage" />
      </form>
    </Modal>
  );
}

function CostFormModal({ order, suppliers, onClose, onSaved }: { order: ProductionOrder; suppliers: Supplier[]; onClose: () => void; onSaved: (order: ProductionOrder) => void }) {
  // The server keeps the fabric price in one place: the fabric purchase stage rate or a FABRIC material cost, not both.
  const fabricInStage = Number(order.stages.find((stage) => stage.type === 'FABRIC_PURCHASE')?.rate ?? 0) > 0;
  const [form, setForm] = useState({ category: (fabricInStage ? 'ACCESSORIES' : 'FABRIC') as ProductionCostCategory, description: '', supplierId: '', quantity: '1', rate: '', paidAmount: '0', notes: '' });
  const [saving, setSaving] = useState(false); const [error, setError] = useState('');
  const amount = Number((Number(form.quantity || 0) * Number(form.rate || 0)).toFixed(2));
  const paid = Number(form.paidAmount || 0);
  const fabricBlocked = form.category === 'FABRIC' && fabricInStage;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (saving) return;
    if (fabricBlocked) { setError('The fabric price is already recorded in the fabric purchase stage. Record it in one place only.'); return; }
    if (paid > amount + 0.005) { setError(`Paid (${formatCurrency(paid)}) cannot be more than the cost (${formatCurrency(amount)}).`); return; }
    setSaving(true); setError('');
    try {
      const { data } = await api.post<ProductionOrder>(`/production-orders/${order.id}/costs`, { ...form, description: form.description.trim(), supplierId: form.supplierId || undefined, quantity: Number(form.quantity), rate: Number(form.rate), paidAmount: paid, notes: form.notes.trim() || undefined });
      onSaved(data);
    } catch (saveError: unknown) { setError(getApiError(saveError, 'Could not add production cost.')); } finally { setSaving(false); }
  }
  return (
    <Modal title="Add material cost" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3.5">
        {error && <FormError message={error} />}
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Category"><select className="input-field" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ProductionCostCategory })}>{COST_CATEGORIES.map((category) => <option key={category} value={category}>{labelize(category)}</option>)}</select></Field><Field label="Supplier"><select className="input-field" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">Not assigned</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></Field></div>
        {fabricBlocked && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs">The fabric price is already in the fabric purchase stage. Choose another category, or set that stage&apos;s rate to 0 first.</p>}
        <Field label="Description *"><input required autoFocus className="input-field" placeholder="Navy collar & cuff rib" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <div className="grid gap-3 min-[400px]:grid-cols-2 sm:grid-cols-3"><NumberField label="Quantity" value={form.quantity} step="0.001" onChange={(value) => setForm({ ...form, quantity: value })} /><NumberField label="Rate" value={form.rate} step="0.01" onChange={(value) => setForm({ ...form, rate: value })} /><NumberField label="Paid now" value={form.paidAmount} step="0.01" onChange={(value) => setForm({ ...form, paidAmount: value })} /></div>
        <div className="space-y-1 rounded-lg bg-[#eef3ff] px-3 py-2.5 text-xs">
          <p className="flex justify-between">Total amount <strong className="text-sm">{formatCurrency(amount)}</strong></p>
          <p className={clsx('flex justify-between', paid > amount + 0.005 && 'font-bold')}>Balance to pay <strong>{paid > amount + 0.005 ? 'Paid is more than the cost' : formatCurrency(amount - paid)}</strong></p>
        </div>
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

function NumberField({ label, value, step = '1', disabled = false, onChange }: { label: string; value: string; step?: string; disabled?: boolean; onChange: (value: string) => void }) {
  return <Field label={label}><input type="number" min="0" step={step} required disabled={disabled} className="input-field" value={value} onChange={(event) => onChange(event.target.value)} /></Field>;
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
