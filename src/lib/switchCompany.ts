import { api, getActiveBranchId, setActiveBranchId, setActiveBusinessId, setActiveWorkspaceBranchId } from '@/lib/api';
import { toast } from '@/components/ToastProvider';
import type { Branch, Business } from '@/types';

/**
 * Makes `company` the active company and reloads the app inside it. Every company is a primary company (GST or non-GST), so
 * switching only changes which company's invoices, sales and settings are shown.
 */
export async function switchCompany(company: Pick<Business, 'id' | 'name' | 'workspaceBranchId'>, options: { roleLabel?: string; goTo?: string } = {}) {
  setActiveBusinessId(company.id);
  if (company.workspaceBranchId) setActiveWorkspaceBranchId(company.workspaceBranchId);
  try {
    const { data } = await api.get<Branch[]>('/branches', { headers: { 'X-Business-Id': company.id } });
    const stored = getActiveBranchId(company.id);
    const branch = data.find(({ id, isActive }) => id === stored && isActive) ?? data.find(({ isActive }) => isActive);
    if (branch) setActiveBranchId(branch.id, company.id);
  } catch {
    /* The app picks the company's first branch on load. */
  }
  toast.queueForNextLoad(`Switched to ${company.name}`, 'success', options.roleLabel ? { description: `Welcome, ${options.roleLabel}.` } : undefined);
  if (options.goTo) window.location.href = options.goTo;
  else window.location.reload();
}
