'use client';
import { useCallback,useEffect,useMemo,useState } from 'react';import Link from 'next/link';import { useRouter } from 'next/navigation';import { ArrowDown,ArrowRightLeft,ArrowUp,ArrowUpDown,ChevronDown,Download,FileSpreadsheet,Pencil,Plus,Printer,Search,Settings,Share2,Trash2,X } from 'lucide-react';
import styles from './ReferenceRegister.module.css';
import WhatsAppIcon from '@/components/icons/WhatsAppIcon';
import RowActions, { type RowAction } from './RowActions';
import { printTableNear } from '@/lib/printSheet';
import InvoiceRegisterView from './invoices/InvoiceRegisterView';
import { useTransactionActions } from './transactionActions';
import DocumentConversionDialog from './documents/DocumentConversionDialog';
import { conversionOptions, conversionReversal, type ConversionRecord } from '@/lib/document-conversion';
import InvoicePaymentsModal from './invoices/InvoicePaymentsModal';
import ConfirmDialog from './ConfirmDialog';import PageHeader from './PageHeader';import { EmptyState,ErrorState,LoadingState } from './ContentState';import { api,getAllPages,getApiError,getActiveBranchId,onWorkspaceChanged } from '@/lib/api';import { askDocumentPasscode } from '@/lib/partyPasscode';import { editPath,canEdit,canDeleteRecord } from './transactionActions';import { formatCurrency,formatDate } from '@/lib/format';import { sumMoney,subtractMoney } from '@/lib/billing';import { localDate } from '@/lib/business-report';import { invoiceOutstanding,documentOutstanding } from '@/lib/outstanding';import { toast } from './ToastProvider';import type { Invoice,BusinessDocument,BusinessDocumentType } from '@/types';
import { usePageState } from '@/lib/navigation';
export type RecordRow={id:string;number:string;party:string;partyId:string;date:string;due?:string;total:string;paid:string;balance:number;status:string;firm:string;branchId:string;user:string;raw:Invoice|BusinessDocument};
type Props={title:string;type:'INVOICE'|BusinessDocumentType;actionLabel:string;createPath:string;emptyDescription?:string};
/** Colour of a status pill, from the label statusLabel() shows. */
function statusTone(label:string){if(label==='Cancelled'||label.startsWith('Overdue'))return 'red';if(label==='Draft')return 'grey';if(label==='Converted')return 'violet';if(label==='Paid')return 'green';if(label==='Partial'||label==='Unpaid')return 'amber';return 'blue';}
export default function ReferenceRegister({title,type,actionLabel,createPath,emptyDescription}:Props){
const [paymentInvoiceId,setPaymentInvoiceId]=useState('');
// Every customer (or supplier) from the master list, so the side list shows all of them, not only those with records here.
const supplierSide=['PURCHASE_INVOICE','DEBIT_NOTE','PURCHASE_ORDER','GOODS_RECEIPT_NOTE'].includes(type);
const [directory,setDirectory]=useState<string[]>([]),[customerQuery,setCustomerQuery]=useState('');
const loadDirectory=useCallback(async()=>{try{const {data}=await getAllPages<{name:string}>(supplierSide?'/suppliers':'/parties');setDirectory(data.map(({name})=>name).filter(Boolean));}catch{setDirectory([]);}},[supplierSide]);
const [workflow,setWorkflow]=useState<{record:ConversionRecord;action:'convert'|'reverse'}|null>(null);
const router=useRouter();const [records,setRecords]=useState<RecordRow[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[query, setQuery]=usePageState('ReferenceRegister.query', ''),[status, setStatus]=usePageState('ReferenceRegister.status', 'ALL'),[from, setFrom]=usePageState('ReferenceRegister.from', ''),[to, setTo]=usePageState('ReferenceRegister.to', ''),[firm, setFirm]=usePageState('ReferenceRegister.firm', 'ALL'),[user, setUser]=usePageState('ReferenceRegister.user', 'ALL'),[customer, setCustomer]=usePageState('ReferenceRegister.customer', 'ALL'),[busy,setBusy]=useState(''),[sort, setSort]=usePageState('ReferenceRegister.sort', {key:'date',asc:false}),[shareMenuId,setShareMenuId]=useState('');const [confirmDeleteRow,setConfirmDeleteRow]=useState<RecordRow|null>(null);const [deleteBusy,setDeleteBusy]=useState(false);const resource=type==='INVOICE'?'invoices':'documents';
const load=useCallback(async()=>{setLoading(true);setError('');try{const {data}=await getAllPages<Invoice|BusinessDocument>('/'+resource);setRecords(data.filter(r=>type==='INVOICE'||('type'in r&&r.type===type)).map(r=>{const invoice='invoiceNumber'in r;return{id:r.id,number:invoice?r.invoiceNumber:r.documentNumber,party:r.party?.name||(!invoice?r.supplier?.name:'')||'—',partyId:r.party?.id||'',date:r.issueDate,due:r.dueDate,total:r.grandTotal,paid:(invoice?r.amountPaid:r.paidAmount)||'0',balance:invoice?invoiceOutstanding(r):documentOutstanding(r),status:r.status,firm:r.business?.name||r.branch?.name||'Current Firm',branchId:r.branchId||'',user:('createdBy'in r?r.createdBy?.name:undefined)||'All Users',raw:r};}));}catch(e){setError(getApiError(e,'Could not load '+title.toLowerCase()));}finally{setLoading(false);}},[resource,type,title]);
useEffect(()=>{if(new URLSearchParams(window.location.search).get('status')==='overdue')setStatus('OVERDUE');},[setStatus]);
useEffect(()=>{void load();},[load]);
useEffect(()=>{void loadDirectory();return onWorkspaceChanged(()=>{setDirectory([]);void loadDirectory();});},[loadDirectory]);
useEffect(()=>{
  if(records.length===0)return;
  const bid=getActiveBranchId();
  if(!bid||bid==='all')return;
  const match=records.find(r=>r.branchId===bid);
  if(match)setFirm(current=>current==='ALL'?match.firm:current);
},[records, setFirm]);
useEffect(()=>onWorkspaceChanged(()=>{setFirm('ALL');void load();}),[load, setFirm]);
const {actionsFor,dialogs}=useTransactionActions(()=>void load());
const baseFiltered=useMemo(()=>records.filter(r=>{const q=query.toLowerCase();return (!q||[r.number,r.party,r.status].some(v=>v.toLowerCase().includes(q)))&&(!from||r.date.slice(0,10)>=from)&&(!to||r.date.slice(0,10)<=to)&&(status==='ALL'||(status==='PAID'?r.balance===0&&!['DRAFT','CANCELLED'].includes(r.status):status==='UNPAID'?r.balance>0:status==='OVERDUE'?r.balance>0&&!!r.due&&r.due.slice(0,10)<localDate()&&!['DRAFT','CANCELLED'].includes(r.status):r.status===status))&&(firm==='ALL'||r.firm===firm)&&(user==='ALL'||r.user===user);}),[records,query,from,to,status,firm,user]);
const customerList=useMemo(()=>{const map=new Map<string,{name:string;partyId:string;count:number}>();for(const name of directory)if(!map.has(name))map.set(name,{name,partyId:'',count:0});for(const r of records){if(!r.party||r.party==='—')continue;if(!map.has(r.party))map.set(r.party,{name:r.party,partyId:r.partyId,count:0});const entry=map.get(r.party)!;entry.count++;if(!entry.partyId)entry.partyId=r.partyId;}return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name));},[records,directory]);
const visibleCustomers=useMemo(()=>{const q=customerQuery.trim().toLowerCase();return q?customerList.filter(({name})=>name.toLowerCase().includes(q)):customerList;},[customerList,customerQuery]);
const filtered=useMemo(()=>(customer==='ALL'?baseFiltered:baseFiltered.filter(r=>r.party===customer)).sort((a,b)=>{const key=sort.key as 'date'|'party'|'number'|'total'|'balance'|'status';const x=a[key],y=b[key];return (key==='total'||key==='balance'?Number(x)-Number(y):String(x).localeCompare(String(y)))*(sort.asc?1:-1);}),[baseFiltered,customer,sort]);
const active=filtered.filter(r=>!['DRAFT','CANCELLED','REJECTED'].includes(r.status));const total=sumMoney(active.map(r=>r.total));const paid=sumMoney(active.map(r=>r.paid));const balance=sumMoney(active.map(r=>r.balance));const quotations=['QUOTATION','PROFORMA_INVOICE','SALES_ORDER','DELIVERY_CHALLAN'].includes(type);
function exportCsv(){const rows=[['Date','Reference','Party','Total','Received / Paid','Balance','Status'],...filtered.map(r=>[formatDate(r.date),r.number,r.party,r.total,r.paid,r.balance,r.status])];const csv=rows.map(row=>row.map(v=>{let s=String(v);if(/^[=+@-]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=title.toLowerCase().replaceAll(' ','-')+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function pdf(r:RecordRow){const tab=window.open('about:blank','_blank');if(!tab){toast.error('Allow pop-ups to view this PDF.');return;}tab.opener=null;setBusy(r.id);try{const {data}=await api.get<Blob>('/'+resource+'/'+r.id+'/pdf',{responseType:'blob'});const url=URL.createObjectURL(data);tab.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),120000);}catch(e){tab.close();toast.error(getApiError(e,'Could not open PDF.'));}finally{setBusy('');}}

async function handleEdit(r:RecordRow){const passcode=await askDocumentPasscode('edit');if(!passcode)return;router.push(editPath(r.raw,'editId'));}
async function handleDeleteClick(r:RecordRow){const passcode=await askDocumentPasscode('delete');if(!passcode)return;setConfirmDeleteRow(r);}
async function runDelete(){if(!confirmDeleteRow)return;setDeleteBusy(true);try{await api.delete('/'+resource+'/'+confirmDeleteRow.id);toast.success('Deleted',{description:confirmDeleteRow.number});setConfirmDeleteRow(null);void load();}catch(e){toast.error(getApiError(e,'Could not delete.'));}finally{setDeleteBusy(false);}}
/** Estimate / Quotation rows show only the ⋮ menu, so its Edit and Delete ask for the document passcode like the old row buttons did. */
function quotationMenu(r:RecordRow,items:Array<RowAction|false|undefined>):Array<RowAction|false|undefined>{if(type!=='QUOTATION')return items;const out:RowAction[]=items.flatMap((a):RowAction[]=>!a||a.label==='Delete'?[]:a.label==='Edit'?[{label:'Edit',icon:'edit',onClick:()=>void handleEdit(r)}]:[a]);if(canDeleteRecord(r.raw))out.push({label:'Delete',icon:'delete',danger:true,onClick:()=>void handleDeleteClick(r)});return out;}
function statusLabel(r:RecordRow){if(r.status==='CANCELLED')return 'Cancelled';if(r.status==='DRAFT')return 'Draft';if(r.status==='CONVERTED')return 'Converted';if(quotations)return 'Open';if(!r.balance)return 'Paid';if(r.due){const days=Math.floor((Date.now()-new Date(r.due.slice(0,10)+'T23:59:59').getTime())/86400000);if(days>=0)return 'Overdue ('+(days+1)+' days)';}return Number(r.paid)>0?'Partial':'Unpaid';}
const registerDialogs=<>{workflow&&<DocumentConversionDialog record={workflow.record} action={workflow.action} onClose={()=>setWorkflow(null)} onUpdated={()=>void load()}/>}{paymentInvoiceId&&<InvoicePaymentsModal key={paymentInvoiceId} invoiceId={paymentInvoiceId} onClose={()=>setPaymentInvoiceId('')} onSaved={()=>void load()}/>}{confirmDeleteRow&&<ConfirmDialog title={'Delete '+confirmDeleteRow.number+'?'} message="This document will be permanently removed from the register." confirmLabel="Delete" busyLabel="Deleting..." busy={deleteBusy} onCancel={()=>setConfirmDeleteRow(null)} onConfirm={()=>void runDelete()}/>}{dialogs}</>;
const columns=[[type==='INVOICE'?'Invoice no':'Reference no','number'],['Party Name','party'],['Transaction','type'],['Amount','total'],['Balance','balance'],['Status','status']];
if(resource==='invoices')return <><InvoiceRegisterView
 title={title} actionLabel={actionLabel} createPath={createPath}
 rows={filtered} recordCount={records.length} customers={customerList}
 firms={[...new Set(records.map(r=>r.firm))]} users={[...new Set(records.map(r=>r.user))]}
 filters={{query,status,from,to,firm,user,customer}}
 onFilterChange={(key,value)=>({query:setQuery,status:setStatus,from:setFrom,to:setTo,firm:setFirm,user:setUser,customer:setCustomer}[key])(value)}
 onClearFilters={()=>{setQuery('');setStatus('ALL');setFrom('');setTo('');setFirm('ALL');setUser('ALL');setCustomer('ALL');}}
 sort={sort} onSort={(key)=>setSort({key,asc:sort.key===key?!sort.asc:true})}
 total={total} paid={paid} balance={balance} loading={loading} error={error}
 onRetry={()=>void load()} onExport={exportCsv} statusLabel={statusLabel}
 renderActions={(r)=><>
  <RowActions label={'Actions for '+r.number} actions={actionsFor(r.raw,{onPrint:()=>void pdf(r),onReverse:conversionReversal(r.raw)?()=>setWorkflow({record:r.raw,action:'reverse'}):undefined,reverseLabel:conversionReversal(r.raw)?.label,onRecordPayment:()=>setPaymentInvoiceId(r.id)})}/>
 </>}
/>{registerDialogs}</>;
const filtersActive=Boolean(from||to||status!=='ALL'||firm!=='ALL'||user!=='ALL'||customer!=='ALL');
const clearFilters=()=>{setFrom('');setTo('');setStatus('ALL');setFirm('ALL');setUser('ALL');setCustomer('ALL');};
const totalLabel=type==='INVOICE'?'Sales total':type==='PURCHASE_INVOICE'?'Purchases total':type==='QUOTATION'?'Quotations total':'Total';
const typeLabel=type==='INVOICE'?'Sale':type.replaceAll('_',' ').toLowerCase().replace(/(^| )\w/g,ch=>ch.toUpperCase());
return <><div className={styles.page}>
<PageHeader title={title} action={<div className={styles.headerActions}><Link className="btn-primary inline-flex items-center gap-2 whitespace-nowrap" href={createPath}><Plus size={16}/>{actionLabel}</Link><Link href="/settings/transaction" aria-label="Transaction settings" title="Transaction settings" className={styles.iconButton}><Settings size={16} aria-hidden="true"/></Link></div>}/>
<div className={`reference-filters ${styles.filters}`}>
  <div className="reference-filter-group">
    <span className="reference-filter-label">Status</span>
    <select aria-label="Filter transaction status" value={status} onChange={e=>setStatus(e.target.value)}><option value="ALL">All {title}</option><option value="PAID">Paid</option><option value="UNPAID">Unpaid</option><option value="OVERDUE">Overdue</option><option value="DRAFT">Draft</option><option value="CANCELLED">Cancelled</option>{quotations&&<option value="CONVERTED">Converted</option>}</select>
  </div>
  <div className="reference-filter-group">
    <span className="reference-filter-label">Date range</span>
    <div className="reference-filter-dates">
      <input type="date" aria-label="From date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/>
      <span aria-hidden="true">→</span>
      <input type="date" aria-label="To date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/>
    </div>
  </div>
  <div className="reference-filter-group">
    <span className="reference-filter-label">Firm</span>
    <select aria-label="Filter firms" value={firm} onChange={e=>setFirm(e.target.value)}><option value="ALL">All Firms</option>{[...new Set(records.map(r=>r.firm))].map(v=><option key={v}>{v}</option>)}</select>
  </div>
  <div className="reference-filter-group">
    <span className="reference-filter-label">User</span>
    <select aria-label="Filter users" value={user} onChange={e=>setUser(e.target.value)}><option value="ALL">All Users</option>{[...new Set(records.map(r=>r.user))].map(v=><option key={v}>{v}</option>)}</select>
  </div>
  {filtersActive&&<button type="button" className={`reference-filter-clear ${styles.clear}`} onClick={clearFilters}><X size={13} aria-hidden="true"/> Clear</button>}
</div>
<div className={styles.body}>
<aside className={styles.side} aria-label={supplierSide?'Suppliers':'Customers'}>
  <div className={styles.sideHead}><span>{supplierSide?'Suppliers':'Customers'}</span><span className={styles.count}>{customerList.length}</span></div>
  <label className={styles.sideSearch}><Search size={14} aria-hidden="true"/><input value={customerQuery} onChange={e=>setCustomerQuery(e.target.value)} placeholder={supplierSide?'Search suppliers':'Search customers'} aria-label={supplierSide?'Search suppliers':'Search customers'}/></label>
  <div className={styles.list}>
    <button type="button" className={styles.customer} aria-pressed={customer==='ALL'} onClick={()=>setCustomer('ALL')}><span>All</span><span className={styles.count}>{records.length}</span></button>
    {visibleCustomers.length===0&&customerQuery&&<p className={styles.noMatch}>No match</p>}
    {visibleCustomers.map(c=><button key={c.name} type="button" className={styles.customer} aria-pressed={customer===c.name} data-empty={c.count===0||undefined} title={c.name} onClick={()=>setCustomer(c.name===customer?'ALL':c.name)}><span className={styles.customerName}>{c.name}</span><span className={styles.count}>{c.count}</span></button>)}
  </div>
</aside>
<section className={styles.panel} aria-labelledby="register-transactions-heading">
  <div className={styles.panelHead}>
    <h2 id="register-transactions-heading">Transactions <span className={styles.count}>{filtered.length}</span>{customer!=='ALL'&&<button type="button" className={styles.customerChip} onClick={()=>setCustomer('ALL')} title="Show all" aria-label={'Show all, not only '+customer}>· {customer}<X size={12} aria-hidden="true"/></button>}</h2>
    <div className={styles.tools}>
      <label className={styles.search}><Search size={15} aria-hidden="true"/><input aria-label={'Search '+title} placeholder="Search number, party or status" value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button type="button" aria-label="Clear search" onClick={()=>setQuery('')}><X size={13} aria-hidden="true"/></button>}</label>
      {type!=='QUOTATION'&&<><button type="button" className={styles.iconButton} onClick={exportCsv} title="Export CSV" aria-label="Export transactions"><FileSpreadsheet size={16} aria-hidden="true"/></button><button type="button" className={styles.iconButton} onClick={(event)=>void printTableNear(event.currentTarget,title)} title="Print" aria-label="Print register"><Printer size={16} aria-hidden="true"/></button></>}
    </div>
  </div>
  <dl className={styles.summary}>
    <div data-tone="total"><dt>{totalLabel}</dt><dd>{formatCurrency(total)}</dd></div>
    <div data-tone="paid"><dt>{quotations?'Converted':'Received'}</dt><dd>{formatCurrency(paid)}</dd></div>
    <div data-tone="open"><dt>{quotations?'Open':'Balance'}</dt><dd>{formatCurrency(balance)}</dd></div>
  </dl>
{loading?<LoadingState label={'Loading '+title.toLowerCase()+'...'}/>:error?<ErrorState message={error} onRetry={load}/>:!filtered.length?<EmptyState icon={FileSpreadsheet} title="No matching transactions" description={query?'Try another search or clear your filters.':emptyDescription||'Create your first transaction to get started.'}/>:<div className={styles.tableWrap}><table className={styles.table}><thead><tr>{columns.map(([label,key])=><th key={key} className={key==='total'||key==='balance'?styles.num:undefined} aria-sort={sort.key===key?(sort.asc?'ascending':'descending'):undefined}><button type="button" onClick={()=>setSort({key,asc:sort.key===key?!sort.asc:true})}>{label}{sort.key===key?(sort.asc?<ArrowUp size={12} aria-hidden="true"/>:<ArrowDown size={12} aria-hidden="true"/>):<ArrowUpDown size={12} aria-hidden="true"/>}</button></th>)}<th className={styles.actionsHead}>Actions</th></tr></thead><tbody>{filtered.map(r=>{const label=statusLabel(r);return <tr key={r.id}><td className={styles.numberCell}><Link href={'/'+resource+'/'+r.id} title={r.number}>{r.number}</Link><small>{formatDate(r.date)}</small></td><td className={styles.partyCell} title={r.party}>{r.partyId?<Link href={'/parties/'+r.partyId}>{r.party}</Link>:r.party}</td><td className={styles.typeCell}>{typeLabel}</td><td className={`${styles.num} ${styles.amountCell}`} data-label="Amount">{formatCurrency(r.total)}</td><td className={`${styles.num} ${styles.balanceCell}`} data-label={quotations?'Open':'Balance'}>{formatCurrency(r.balance)}</td><td className={styles.statusCell}><span className={styles.status} data-tone={statusTone(label)}>{label}</span></td><td className={styles.actionsCell}><div data-row-actions className="reference-row-actions">{type!=='QUOTATION'&&<>{conversionOptions(r.raw).length>0?<button type="button" disabled={busy===r.id} onClick={()=>setWorkflow({record:r.raw,action:'convert'})} title="Convert" className={`flex items-center gap-1 text-blue-600 text-xs ${styles.convert}`}><ArrowRightLeft size={15} aria-hidden="true" className={styles.convertIcon}/><span className={styles.convertText}>Convert</span><ChevronDown size={14} aria-hidden="true"/></button>:<button type="button" disabled={busy===r.id} aria-label={'Print '+r.number} onClick={()=>void pdf(r)}><Printer size={18}/></button>}<div style={{position:'relative'}} onBlur={(e)=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setShareMenuId('');}}><button type="button" aria-label={'Share '+r.number} aria-expanded={shareMenuId===r.id} onClick={()=>setShareMenuId(shareMenuId===r.id?'':r.id)}><Share2 size={18}/></button>{shareMenuId===r.id&&<div className="reference-row-menu" style={{minWidth:160,right:0,top:'110%'}}><button type="button" role="menuitem" onClick={()=>{void pdf(r);setShareMenuId('');}}><Download size={14}/>&nbsp;Download PDF</button><a role="menuitem" href={'https://wa.me/?text='+encodeURIComponent(r.number+' – '+r.party)} target="_blank" rel="noopener noreferrer" onClick={()=>setShareMenuId('')}><WhatsAppIcon size={14}/>&nbsp;WhatsApp</a></div>}</div>{type!=='INVOICE'&&canEdit(r.raw)&&<button type="button" disabled={busy===r.id} aria-label={'Edit '+r.number} style={{color:'#1d4ed8'}} onClick={()=>void handleEdit(r)}><Pencil size={17}/></button>}{type!=='INVOICE'&&canDeleteRecord(r.raw)&&<button type="button" disabled={busy===r.id} aria-label={'Delete '+r.number} style={{color:'#dc2626'}} onClick={()=>void handleDeleteClick(r)}><Trash2 size={17}/></button>}</>}<RowActions label={'Actions for '+r.number} actions={quotationMenu(r,actionsFor(r.raw,{onPrint:()=>void pdf(r),onConvert:conversionOptions(r.raw).length>0?()=>setWorkflow({record:r.raw,action:'convert'}):undefined,onReverse:conversionReversal(r.raw)?()=>setWorkflow({record:r.raw,action:'reverse'}):undefined,reverseLabel:conversionReversal(r.raw)?.label,onRecordPayment:type==='INVOICE'?()=>setPaymentInvoiceId(r.id):undefined}))}/></div></td></tr>;})}</tbody></table></div>}
</section>
</div></div>{registerDialogs}</>}
