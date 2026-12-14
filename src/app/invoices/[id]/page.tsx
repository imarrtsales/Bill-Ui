'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle2, Clock3, Download, FileImage, FileText, IndianRupee, Loader2, Mail, MessageCircle, Paperclip, Send, Share2, XCircle } from 'lucide-react';
import DocumentConversionDialog from '@/components/documents/DocumentConversionDialog';
import { conversionReversal } from '@/lib/document-conversion';
import RowActions, { type RowAction } from '@/components/RowActions';
import StatusBadge from '@/components/StatusBadge';
import InvoiceDocument from '@/components/invoices/InvoiceDocument';
import InvoicePaymentsModal from '@/components/invoices/InvoicePaymentsModal';
import InvoicePaymentHistory from '@/components/invoices/InvoicePaymentHistory';
import ConfirmDialog from '@/components/ConfirmDialog';
import { ErrorState, LoadingState } from '@/components/ContentState';
import { toast } from '@/components/ToastProvider';
import { invoiceOutstanding } from '@/lib/outstanding';
import { api, getApiError, getCurrentUser } from '@/lib/api';
import { formatCurrency, formatTransactionDate } from '@/lib/format';
import { getPreferences, normalizePreferences } from '@/lib/preferences';
import { renderMessage, whatsappLink } from '@/lib/messageTemplates';
import type { Invoice, InvoiceDelivery, InvoiceDeliveryChannel } from '@/types';
import BackButton from '@/components/BackButton';

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [showReversal, setShowReversal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadingAttachment, setDownloadingAttachment] = useState('');
  const [sharing, setSharing] = useState(false);
  const [sendingChannel, setSendingChannel] = useState<InvoiceDeliveryChannel | ''>('');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [offerShare, setOfferShare] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Set by the invoice form when the company wants a WhatsApp share offered right after saving.
  useEffect(() => {
    setOfferShare(new URLSearchParams(window.location.search).get('share') === 'whatsapp');
  }, []);

  async function deleteInvoice() {
    if (!invoice || !canDelete || deleting) return;
    setDeleting(true);
    setError('');
    try {
      await api.delete(`/invoices/${invoice.id}`);
      toast.danger('Invoice deleted', { description: invoice.invoiceNumber });
      router.push('/invoices');
      router.refresh();
    } catch (deleteError: unknown) {
      const message = getApiError(deleteError, 'Could not delete invoice.'); setError(message); toast.error(message);
      setConfirmDelete(false);
      setDeleting(false);
    }
  }

  const loadInvoice = useCallback(async (showLoader = false) => {
    if (!id) return;
    if (showLoader) setLoading(true);
    setError('');
    try {
      const { data } = await api.get<Invoice>(`/invoices/${id}`);
      setInvoice(data);
    } catch (loadError: unknown) {
      setError(getApiError(loadError, 'Could not load this invoice.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadInvoice(true);
  }, [loadInvoice]);

  useEffect(() => {
    let active = true;
    void getCurrentUser().then((user) => {
      if (active) setCanDelete(user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN');
    }).catch(() => { if (active) setCanDelete(false); });
    return () => { active = false; };
  }, []);

  async function downloadPdf() {
    if (!invoice || downloading) return;
    setDownloading(true);
    setError('');
    try {
      const response = await api.get(`/invoices/${id}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${invoice.invoiceNumber}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Invoice PDF downloaded');
    } catch (downloadError: unknown) {
      const message = getApiError(downloadError, 'Could not download the invoice PDF.'); setError(message); toast.error(message);
    } finally {
      setDownloading(false);
    }
  }

  async function downloadAttachment(attachmentId: string, fileName: string) {
    if (!invoice || downloadingAttachment) return;
    setDownloadingAttachment(attachmentId);
    setError('');
    try {
      const response = await api.get(`/invoices/${invoice.id}/attachments/${attachmentId}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Attachment downloaded', { description: fileName });
    } catch (downloadError: unknown) {
      const message = getApiError(downloadError, 'Could not download this attachment.'); setError(message); toast.error(message);
    } finally {
      setDownloadingAttachment('');
    }
  }

  function templateValues(amount: number) {
    return {
      FirmName: invoice?.business?.legalName || invoice?.business?.name || '',
      PartyName: invoice?.party.name ?? '',
      InvoiceNumber: invoice?.invoiceNumber ?? '',
      Amount: formatCurrency(amount),
    };
  }

  function invoiceSummary() {
    if (!invoice) return '';
    return renderMessage(normalizePreferences(invoice?.business?.preferences).message.invoiceMessage, templateValues(Number(invoice.grandTotal)));
  }

  function reminderSummary() {
    if (!invoice) return '';
    const balance = Math.max(0, invoiceOutstanding(invoice));
    return renderMessage(getPreferences('message').paymentReminderMessage, templateValues(balance));
  }

  function shareWhatsApp(message = invoiceSummary()) {
    if (!invoice) return;
    window.open(whatsappLink(invoice.party.whatsappNumber || invoice.party.phone, message), '_blank', 'noopener,noreferrer');
  }

  function shareEmail() {
    if (!invoice?.party.email) return;
    const subject = `Invoice ${invoice.invoiceNumber}`;
    window.location.href = `mailto:${encodeURIComponent(invoice.party.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${invoiceSummary()}\n\nPlease find the invoice details above. You can attach the downloaded PDF to this email.`)}`;
  }

  async function nativeShare() {
    if (!invoice || sharing) return;
    setSharing(true); setError('');
    try {
      const response = await api.get(`/invoices/${id}/pdf`, { responseType: 'blob' });
      const file = new File([response.data], `${invoice.invoiceNumber}.pdf`, { type: 'application/pdf' });
      const data: ShareData = { title: `Invoice ${invoice.invoiceNumber}`, text: invoiceSummary(), files: [file] };
      if (navigator.share && navigator.canShare?.(data)) await navigator.share(data);
      else if (navigator.share) await navigator.share({ title: data.title, text: data.text });
      else setError('Native sharing is unavailable in this browser. Use WhatsApp, email, or download the PDF.');
    } catch (shareError: unknown) {
      if (!(shareError instanceof DOMException && shareError.name === 'AbortError')) setError('Could not share the invoice. Try downloading the PDF instead.');
    } finally { setSharing(false); }
  }

  async function sendThroughProvider(channel: InvoiceDeliveryChannel) {
    if (!invoice || sendingChannel) return;
    setSendingChannel(channel); setError('');
    try {
      const { data } = await api.post<InvoiceDelivery[]>(`/invoices/${invoice.id}/deliver`, { channels: [channel] });
      const failed = data.find((attempt) => attempt.status === 'FAILED');
      await loadInvoice();
      if (failed) { const message = failed.errorMessage || `${channel === 'EMAIL' ? 'Email' : 'WhatsApp'} delivery failed.`; setError(message); toast.error(message); }
      else toast.success(`Invoice sent by ${channel === 'EMAIL' ? 'email' : 'WhatsApp'}`);
    } catch (sendError: unknown) { const message = getApiError(sendError, 'Could not send the invoice.'); setError(message); toast.error(message); }
    finally { setSendingChannel(''); }
  }

  async function printPreview(mode: 'regular' | 'thermal') {
    if (!invoice || printing) return;
    const tab = window.open('about:blank', '_blank');
    if (!tab) { toast.error('Allow pop-ups to open the print preview.'); return; }
    tab.opener = null;
    setPrinting(true);
    try {
      const { data } = await api.get<Blob>(`/invoices/${invoice.id}/pdf`, { params: { mode }, responseType: 'blob' });
      const url = URL.createObjectURL(data);
      tab.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (printError: unknown) {
      tab.close();
      toast.error(getApiError(printError, 'Could not open the print preview.'));
    } finally {
      setPrinting(false);
    }
  }

  async function cancelInvoice() {
    if (!invoice || cancelling) return;
    setCancelling(true);
    try {
      await api.post(`/invoices/${invoice.id}/cancel`);
      toast.warning('Invoice cancelled', { description: invoice.invoiceNumber });
      setConfirmCancel(false);
      await loadInvoice();
    } catch (cancelError: unknown) {
      toast.error(getApiError(cancelError, 'Could not cancel invoice.'));
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return <><div className="card"><LoadingState label="Loading invoice..." /></div></>;
  }

  if (error && !invoice) {
    return <><div className="card"><ErrorState message={error} onRetry={() => void loadInvoice(true)} /></div></>;
  }

  if (!invoice) {
    return <><div className="card"><ErrorState message="Invoice not found." /></div></>;
  }

  const balanceDue = Math.max(0, invoiceOutstanding(invoice));
  const reversal = conversionReversal(invoice);
  const phone = invoice.party.whatsappNumber || invoice.party.phone;
  const isOpen = !['CANCELLED', 'DRAFT'].includes(invoice.status);
  const canEdit = invoice.status !== 'CANCELLED' && Number(invoice.amountPaid) === 0 && !invoice.creditTotal;
  const scope = `${invoice.business?.id ? '&companyId=' + encodeURIComponent(invoice.business.id) : ''}${invoice.branchId ? '&branchId=' + encodeURIComponent(invoice.branchId) : ''}`;
  const busyLabel = downloading ? 'Downloading PDF...' : sharing ? 'Preparing to share...' : sendingChannel ? `Sending by ${sendingChannel === 'EMAIL' ? 'email' : 'WhatsApp'}...` : printing ? 'Opening print preview...' : '';

  // Every invoice action lives in one ⋮ menu; actions that cannot apply right now are left out.
  const actions: Array<RowAction | false | null | undefined> = [
    canEdit && { label: 'Edit invoice', icon: 'edit', href: `/invoices/new?editId=${encodeURIComponent(invoice.id)}${scope}` },
    { label: 'Duplicate invoice', icon: 'duplicate', href: `/invoices/new?duplicateId=${encodeURIComponent(invoice.id)}${scope}` },
    invoice.status !== 'CANCELLED' && { label: 'Record payment', icon: 'payment', onClick: () => setShowPayment(true) },
    { label: 'Download PDF', icon: 'download', onClick: () => void downloadPdf() },
    { label: 'Print (regular)', icon: 'print', onClick: () => void printPreview('regular') },
    { label: 'Print (thermal)', icon: 'print', onClick: () => void printPreview('thermal') },
    { label: 'Share...', icon: <Share2 size={15} />, onClick: () => void nativeShare() },
    Boolean(phone) && { label: 'Share on WhatsApp', icon: 'whatsapp', onClick: () => shareWhatsApp() },
    Boolean(phone) && balanceDue > 0 && isOpen && { label: 'Send payment reminder', icon: 'whatsapp', onClick: () => shareWhatsApp(reminderSummary()) },
    Boolean(invoice.party.email) && { label: 'Email', icon: 'email', onClick: shareEmail },
    Boolean(invoice.party.email) && { label: 'Send PDF by email', icon: 'send', onClick: () => void sendThroughProvider('EMAIL') },
    Boolean(phone) && { label: 'Send PDF by WhatsApp', icon: 'send', onClick: () => void sendThroughProvider('WHATSAPP') },
    reversal && { label: reversal.label, icon: 'undo', onClick: () => setShowReversal(true) },
    isOpen && { label: 'Cancel invoice', icon: 'cancel', danger: true, onClick: () => setConfirmCancel(true) },
    canDelete && { label: 'Delete', icon: 'delete', danger: true, onClick: () => setConfirmDelete(true) },
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <BackButton fallback="/invoices" />
          <div className="min-w-0">
            <h1 className="truncate text-lg font-extrabold tracking-tight">Sale Invoice {invoice.invoiceNumber}</h1>
            <p className="text-xs">
              {formatTransactionDate(invoice.issueDate, invoice.createdAt)}
              {reversal && invoice.conversionSource && <> · <Link href={`/documents/${reversal.sourceId}${invoice.business?.id ? '?companyId=' + encodeURIComponent(invoice.business.id) : ''}`} className="font-semibold text-blue-700 hover:underline">Converted from {invoice.conversionSource.documentNumber}</Link></>}
            </p>
          </div>
          <StatusBadge status={invoice.status} />
        </div>
        <div className="flex items-center gap-2">
          {busyLabel && <span role="status" className="inline-flex items-center gap-1.5 text-xs"><Loader2 aria-hidden="true" size={14} className="animate-spin" />{busyLabel}</span>}
          <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <RowActions label={`Actions for invoice ${invoice.invoiceNumber}`} actions={actions} />
          </div>
        </div>
      </div>

      {offerShare && (
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="font-semibold">Invoice saved. Share it with {invoice.party.name} on WhatsApp?</span>
          <span className="flex gap-2">
            <button type="button" onClick={() => { shareWhatsApp(); setOfferShare(false); }} disabled={!phone} className="btn-secondary inline-flex items-center gap-2 text-emerald-700 disabled:opacity-50"><MessageCircle aria-hidden="true" size={15} /> Share on WhatsApp</button>
            <button type="button" onClick={() => setOfferShare(false)} className="btn-secondary">Not now</button>
          </span>
        </div>
      )}

      {error && <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <InvoiceDocument invoice={invoice} balanceDue={balanceDue} />

      <section className="card mx-auto mt-5 max-w-[860px] overflow-hidden">
        <div className="border-b border-slate-100 p-5">
          <h2 className="flex items-center gap-2 font-bold text-slate-900"><IndianRupee size={17} className="text-emerald-600" /> Payment history</h2>
          <p className="mt-1 text-xs text-slate-500">Payments recorded against this invoice.</p>
        </div>
        <InvoicePaymentHistory payments={invoice.payments} />
      </section>

      <section className="card mx-auto mt-5 max-w-[860px] overflow-hidden">
        <div className="border-b border-slate-100 p-5">
          <h2 className="flex items-center gap-2 font-bold text-slate-900"><Paperclip size={17} className="text-blue-600" /> Attachments</h2>
          <p className="mt-1 text-xs text-slate-500">Images and documents saved with this invoice.</p>
        </div>
        {invoice.attachments?.length ? (
          <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {invoice.attachments.map((attachment) => (
              <button
                key={attachment.id}
                type="button"
                onClick={() => void downloadAttachment(attachment.id, attachment.fileName)}
                disabled={Boolean(downloadingAttachment)}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:border-blue-300 hover:bg-blue-50/40 disabled:opacity-60"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                  {attachment.kind === 'IMAGE' ? <FileImage size={18} /> : <FileText size={18} />}
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block truncate text-xs text-slate-800">{attachment.fileName}</strong>
                  <small className="text-caption text-slate-500">{(attachment.size / 1024 / 1024).toFixed(1)} MB</small>
                </span>
                {downloadingAttachment === attachment.id ? <Loader2 size={15} className="shrink-0 animate-spin text-blue-600" /> : <Download size={15} className="shrink-0 text-slate-400" />}
              </button>
            ))}
          </div>
        ) : (
          <p className="p-5 text-xs text-slate-400">No images or documents were uploaded for this invoice.</p>
        )}
      </section>

      <section className="card mx-auto mt-5 max-w-[860px] overflow-hidden">
        <div className="border-b border-slate-100 p-5">
          <h2 className="flex items-center gap-2 font-bold text-slate-900"><Send size={17} className="text-blue-600" /> Delivery history</h2>
          <p className="mt-1 text-xs text-slate-500">Send the PDF from the ⋮ menu above. Every delivery attempt is listed here.</p>
        </div>
        <div className="grid gap-4 p-5 lg:grid-cols-[280px_1fr]">
          <div className="rounded-xl bg-slate-50 p-4 text-xs"><p className="font-bold uppercase tracking-wider text-slate-400">Party destinations</p><div className="mt-3 space-y-2"><p className="flex items-center gap-2 text-slate-700"><Mail size={14} className="text-blue-500" /> {invoice.party.email || 'No email saved'}</p><p className="flex items-center gap-2 text-slate-700"><MessageCircle size={14} className="text-emerald-500" /> {phone || 'No WhatsApp saved'}</p></div><p className="mt-4 border-t border-slate-200 pt-3 text-caption leading-4 text-slate-500">Party preference: <strong className="text-slate-700">{invoice.party.invoiceDeliveryMode === 'AUTOMATIC' ? `Automatic · ${(invoice.party.invoiceDeliveryChannel || 'BOTH').toLowerCase()}` : 'Manual'}</strong></p></div>
          <div>{invoice.deliveries?.length ? <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">{invoice.deliveries.map((delivery) => <div key={delivery.id} className="flex items-start justify-between gap-4 p-3"><div className="flex min-w-0 items-start gap-2.5">{delivery.status === 'SENT' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" /> : delivery.status === 'FAILED' ? <XCircle size={16} className="mt-0.5 shrink-0 text-red-500" /> : <Clock3 size={16} className="mt-0.5 shrink-0 text-amber-500" />}<div className="min-w-0"><p className="text-xs font-bold text-slate-800">{delivery.channel === 'EMAIL' ? 'Email' : 'WhatsApp'} · {delivery.status.toLowerCase()}</p><p className="mt-0.5 truncate text-caption text-slate-500">{delivery.recipient || 'Missing recipient'}</p>{delivery.errorMessage && <p className="mt-1 text-caption leading-4 text-red-600">{delivery.errorMessage}</p>}</div></div><p className="shrink-0 text-caption text-slate-400">{new Date(delivery.attemptedAt).toLocaleString()}</p></div>)}</div> : <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-400">No delivery attempts yet. Use automatic delivery during creation or send from the ⋮ menu.</div>}</div>
        </div>
      </section>

      {showPayment && (
        <InvoicePaymentsModal
          invoiceId={invoice.id}
          onClose={() => setShowPayment(false)}
          onSaved={() => {
            void loadInvoice();
          }}
        />
      )}
      {confirmDelete && <ConfirmDialog title="Delete invoice?" message={`Delete invoice ${invoice.invoiceNumber}? This cannot be undone.`} busy={deleting} onCancel={() => setConfirmDelete(false)} onConfirm={() => void deleteInvoice()} />}
      {confirmCancel && <ConfirmDialog title="Cancel invoice?" message={`Cancel invoice ${invoice.invoiceNumber} and restore its item stock? It stays in the register as cancelled.`} confirmLabel="Cancel invoice" busyLabel="Cancelling..." busy={cancelling} onCancel={() => setConfirmCancel(false)} onConfirm={() => void cancelInvoice()} />}
      {showReversal && <DocumentConversionDialog record={invoice} action="reverse" onClose={() => setShowReversal(false)} />}
    </>
  );
}
