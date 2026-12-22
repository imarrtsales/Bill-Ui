import axios, { AxiosHeaders, AxiosInstance, AxiosRequestConfig, AxiosResponse, InternalAxiosRequestConfig, isAxiosError } from 'axios';
import type { RawAxiosHeaders } from 'axios';
import type { Branch, Business, Role } from '@/types';
import { isPasscodeChallenge, passcodeAction, requestActionPasscode } from './actionPasscode';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

// Remove tokens left behind by versions that stored JWTs in browser storage.
if (typeof window !== 'undefined') {
  localStorage.removeItem('accessToken');
  localStorage.removeItem('refreshToken');
}

export const api = axios.create({
  baseURL: API_URL,
  timeout: 45000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

// Any create/update/delete made through `api` clears this cache at once (see the
// response interceptor), so the TTL only limits how stale another user's changes
// can look. A longer TTL saves round trips and the backend's per-minute request budget.
// 5 minutes (raised from 1 at the owner's request, 2026-12-19): going back to a page within that time reuses its data.
const PAGE_CACHE_TTL_MS = 5 * 60_000;
const pageCache = new Map<string, { expiresAt: number; response: AxiosResponse<unknown> }>();
const pageRequests = new Map<string, Promise<AxiosResponse<unknown>>>();
let pageCacheVersion = 0;
const recordBranches = new Map<string,string>();
function operationalRecord(url:string) { return url.match(/^\/(invoices|documents|production-orders|purchase-orders|expenses)\/([^/?]+)(?:[/?]|$)/); }
function rememberRecordBranches(response:AxiosResponse) {
  if(response.config.method?.toLowerCase()!=='get')return;
  const resource=response.config.url?.match(/^\/(invoices|documents|production-orders|purchase-orders|expenses)(?:[/?]|$)/)?.[1];
  const businessId=AxiosHeaders.from(response.config.headers).get('X-Business-Id')?.toString();
  if(!resource||!businessId)return;
  for(const record of Array.isArray(response.data)?response.data:[response.data]) {
    if(!record || typeof record!=='object' || typeof record.id!=='string' || typeof record.branchId!=='string' || record.businessId && record.businessId!==businessId)continue;
    recordBranches.set(businessId+':'+resource+':'+record.id,record.branchId);
    if(recordBranches.size>10000)recordBranches.delete(recordBranches.keys().next().value!);
  }
}

/**
 * Parties (including suppliers) and items are company-wide master data. They
 * are shared by branches inside one company, never across different companies.
 * A party ledger is deliberately excluded because its transactions belong to
 * the currently selected company and branch.
 */
function isSharedMasterRequest(url: string) {
  const path = url.split('?')[0];
  if (path === '/items' || path.startsWith('/items/')) return true;
  if (path === '/suppliers' || path.startsWith('/suppliers/')) return true;
  if (path === '/party-groups' || path.startsWith('/party-groups/')) return true;
  if (path === '/parties') return true;
  return /^\/parties\/[^/]+$/.test(path);
}

function getPageCacheKey(url: string, config: AxiosRequestConfig) {
  const headers = AxiosHeaders.from(
    config.headers as RawAxiosHeaders | AxiosHeaders | undefined,
  );
  const requestedBusinessId = headers.get('X-Business-Id')?.toString();
  const requestedBranchId = headers.get('X-Branch-Id')?.toString();
  const businessId = requestedBusinessId || (typeof window === 'undefined' ? '' : getActiveBusinessId() ?? '');

  if (isSharedMasterRequest(url)) {
    // Party totals are calculated from the active company's transactions, so
    // master records are shared but each company's derived view is cached apart.
    const branchId = requestedBranchId || (typeof window === 'undefined' ? '' : getActiveBranchId(businessId) ?? '');
    return `${businessId}:${branchId}:branch-master:${url}:${JSON.stringify(config.params ?? {})}`;
  }
  const branchId = requestedBranchId || (typeof window === 'undefined' ? '' : getActiveBranchId(businessId) ?? '');
  return `${businessId}:${branchId}:${url}:${JSON.stringify(config.params ?? {})}`;
}

/** Goes up whenever cached data is dropped, e.g. after any save; lets callers tell an older request from a newer one. */
export function apiCacheVersion() {
  return pageCacheVersion;
}

export function clearApiCache() {
  pageCacheVersion += 1;
  pageCache.clear();
  pageRequests.clear();
}

export async function getAllPages<T>(
  url: string,
  config: AxiosRequestConfig = {},
): Promise<AxiosResponse<T[]>> {
  // A caller's AbortSignal only stops that caller waiting. The shared request keeps
  // running so other screens reuse it and its result is cached.
  const { signal, ...sharedConfig } = config;
  const shared = getShared<T[]>(getPageCacheKey(url, sharedConfig), () => collectAllPages<T>(api, url, sharedConfig));
  return signal ? abortable(shared, signal) : shared;
}

/**
 * One GET (no paging) shared and cached the same way as getAllPages: for small lists the server sends whole, such as
 * party groups. Screens that ask for it at the same time share one request, and any save clears it.
 */
export async function getCached<T>(url: string, config: AxiosRequestConfig = {}): Promise<AxiosResponse<T>> {
  const { signal, ...sharedConfig } = config;
  const shared = getShared<T>(`get:${getPageCacheKey(url, sharedConfig)}`, () => api.get<T>(url, sharedConfig));
  return signal ? abortable(shared, signal) : shared;
}

function abortable<T>(promise: Promise<T>, signal: NonNullable<AxiosRequestConfig['signal']>): Promise<T> {
  if (signal.aborted) return Promise.reject(new axios.CanceledError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new axios.CanceledError());
    signal.addEventListener?.('abort', onAbort);
    promise.then(resolve, reject).finally(() => signal.removeEventListener?.('abort', onAbort));
  });
}

function getShared<R>(key: string, load: () => Promise<AxiosResponse<R>>): Promise<AxiosResponse<R>> {
  const cached = pageCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.response as AxiosResponse<R>);
  if (cached) pageCache.delete(key);

  const existing = pageRequests.get(key);
  if (existing) return existing as Promise<AxiosResponse<R>>;

  const requestVersion = pageCacheVersion;
  const request = load()
    .then((response) => {
      if (requestVersion === pageCacheVersion) {
        pageCache.set(key, {
          expiresAt: Date.now() + PAGE_CACHE_TTL_MS,
          response: response as AxiosResponse<unknown>,
        });
      }
      return response;
    })
    .finally(() => { if (pageRequests.get(key) === request) pageRequests.delete(key); });

  pageRequests.set(key, request as Promise<AxiosResponse<unknown>>);
  return request;
}

/** The backend's largest page. */
const PAGE_LIMIT = 100;

/**
 * Reads every page of a list. The first page comes alone; while pages come back full, the next two are asked for
 * together, so a long list needs about half the round trips of one page at a time (2,000 records: 11 waits, not 21).
 * The backend sends no total, so the second page of the last pair can be one empty request past the end; lists that
 * fit in one page cost exactly what they did.
 */
export async function collectAllPages<T>(
  client: Pick<AxiosInstance, 'get'>,
  url: string,
  config: AxiosRequestConfig = {},
): Promise<AxiosResponse<T[]>> {
  const pageAt = (offset: number) => client.get<T[]>(url, { ...config, params: { ...config.params, limit: PAGE_LIMIT, offset } });
  const records: T[] = [];
  let previousPage: string | undefined;
  // Adds one page in order; false once the list has ended.
  const take = (response: AxiosResponse<T[]>) => {
    if (!Array.isArray(response.data)) throw new Error('The server returned an invalid paginated response');
    // Cheap guard against a server that ignores `offset`: compare the edge records'
    // ids instead of serialising every page (which was slow for long lists).
    const fingerprint = pageFingerprint(response.data);
    if (response.data.length && fingerprint === previousPage) throw new Error('The server did not advance to the next page');
    previousPage = fingerprint;
    records.push(...response.data);
    return response.data.length === PAGE_LIMIT;
  };

  const firstResponse = await pageAt(0);
  let more = take(firstResponse);
  while (more) {
    const offset = records.length;
    const [next, after] = await Promise.all([pageAt(offset), pageAt(offset + PAGE_LIMIT)]);
    more = take(next) && take(after);
  }

  return { ...firstResponse, data: records };
}

function pageFingerprint(page: unknown[]) {
  const edge = (record: unknown) => {
    if (record && typeof record === 'object' && 'id' in record) return String((record as { id: unknown }).id);
    return JSON.stringify(record);
  };
  return page.length ? `${page.length}:${edge(page[0])}:${edge(page[page.length - 1])}` : '';
}

const refreshClient = axios.create({
  baseURL: API_URL,
  timeout: 45000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

const sessionClient = axios.create({
  baseURL: API_URL,
  timeout: 45000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

type RetryableRequestConfig = InternalAxiosRequestConfig & { _retry?: boolean; _scopeRetry?: boolean; _authGeneration?: number };

/** The server's business and branch guards answer with these when the ids sent are not open to the user. */
const NO_BUSINESS_ACCESS = 'You do not have access to this business';
const NO_BRANCH_ACCESS = 'This branch is not available for the selected company';

// Login, logout and MFA changes call resetSession(), and an expired or revoked
// session still gets a 401 from the API, so this only skips repeat /auth/me checks
// that otherwise run before the first request every half minute.
const SESSION_CACHE_TTL_MS = 5 * 60_000;
let sessionUser: SessionUser | null = null;
let sessionValidUntil = 0;
let sessionVersion = 0;
let authGeneration = 0;
let redirectingToLogin = false;
let refreshRequest: Promise<void> | null = null;
let sessionRequest: Promise<SessionUser | null> | null = null;
let branchRequest: Promise<string | null> | null = null;

const ACTIVE_BUSINESS_KEY = 'activeBusinessId';
const ACTIVE_WORKSPACE_BRANCH_KEY = 'activeWorkspaceBranchId';
const ACTIVE_BRANCH_PREFIX = 'activeBranchId:';

/**
 * Fires whenever the active company, workspace branch, or operational branch changes.
 * The sidebar and top-menu company picker subscribe to this so they update immediately
 * (no full page reload) no matter which screen made the switch.
 */
const WORKSPACE_CHANGED_EVENT = 'imart:workspace-changed';

function notifyWorkspaceChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(WORKSPACE_CHANGED_EVENT));
}

/** Subscribes to active company/branch changes. Returns an unsubscribe function. */
export function onWorkspaceChanged(handler: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(WORKSPACE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(WORKSPACE_CHANGED_EVENT, handler);
}

/** Ids of the companies the signed-in user can open, read once per session (same rule as the server's business guard). */
let accessibleBusinessIds: Promise<Set<string>> | null = null;
let accessibleBusinessIdsReadAt = 0;

function loadAccessibleBusinessIds(maxAgeMs: number) {
  if (accessibleBusinessIds && Date.now() - accessibleBusinessIdsReadAt <= maxAgeMs) return accessibleBusinessIds;
  accessibleBusinessIdsReadAt = Date.now();
  const request = collectAllPages<Business>(refreshClient, '/businesses').then(({ data }) => new Set(data.map(({ id }) => id)));
  request.catch(() => {
    if (accessibleBusinessIds === request) accessibleBusinessIds = null;
  });
  accessibleBusinessIds = request;
  return request;
}

/**
 * Returns `candidate` when the user can open that company, otherwise the stored
 * active company or the first one they can open (which then becomes active).
 */
async function resolveAccessibleBusinessId(candidate: string | null | undefined) {
  let ids = await loadAccessibleBusinessIds(Number.POSITIVE_INFINITY);
  // A company created or shared since the list was read: read it again (shared by concurrent requests).
  if (candidate && !ids.has(candidate)) ids = await loadAccessibleBusinessIds(5_000);
  if (candidate && ids.has(candidate)) return candidate;

  const stored = getActiveBusinessId();
  if (stored && ids.has(stored)) return stored;
  const first = ids.values().next().value ?? null;
  if (first) {
    if (stored) clearActiveBranch(stored);
    setActiveBusinessId(first);
  } else if (stored) {
    clearActiveBusiness();
  }
  return first;
}

function getPageScopedBusinessId() {
  if (typeof window === 'undefined') return null;
  const isDocumentDetail = /^\/(invoices|documents)\/[^/]+\/?$/.test(window.location.pathname);
  return isDocumentDetail ? new URLSearchParams(window.location.search).get('companyId') : null;
}

api.interceptors.request.use(async (config) => {
  if (typeof window === 'undefined') return config;

  const url = config.url ?? '';
  const canRunWithoutSession =
    url.startsWith('/auth/login') ||
    url.startsWith('/auth/refresh') ||
    url.startsWith('/auth/logout') ||
    url.startsWith('/auth/forgot-password') ||
    url.startsWith('/auth/reset-password');

  if (!canRunWithoutSession) {
    const user = await getCurrentUser();
    if (!user) {
      redirectToLogin();
      throw new axios.Cancel('Authentication required');
    }
  }

  (config as RetryableRequestConfig)._authGeneration = authGeneration;

  const isUnscoped = url === '/action-security' || url.startsWith('/auth/') || url === '/businesses' || url.startsWith('/businesses/');
  if (isUnscoped) return config;

  const headerBusinessId = config.headers.get('X-Business-Id')?.toString() || getPageScopedBusinessId() || undefined;
  // A company id kept in the browser (or captured by a screen) can belong to an old
  // database or to a company the user has lost access to; the server then answers
  // every request with "You do not have access to this business". Swap it for one
  // the user can open, and drop the branch that went with it.
  const businessId = await resolveAccessibleBusinessId(headerBusinessId || getActiveBusinessId());
  const requestedBusinessId = headerBusinessId && headerBusinessId === businessId ? headerBusinessId : undefined;
  if (headerBusinessId && headerBusinessId !== businessId) config.headers.delete('X-Branch-Id');

  if (!businessId) {
    if (window.location.pathname !== '/businesses') window.location.href = '/businesses';
    throw new axios.Cancel('No business selected');
  }

  // Master records are branch-scoped. A company is still required for access,
  // while the selected branch decides which parties, suppliers and items load.
  if (isSharedMasterRequest(url)) {
    let branchId = config.headers.get('X-Branch-Id')?.toString() || getActiveBranchId(businessId);
    if (!branchId) {
      // No branch chosen yet for this business (e.g. right after login, before
      // anything has resolved one) - fall back to the first active branch,
      // same as the general branch-scoped path below. Shares `branchRequest`
      // so concurrent requests (dashboard fires several at once) reuse one fetch.
      branchRequest ??= collectAllPages<Branch>(refreshClient, '/branches', { headers: { 'X-Business-Id': businessId } })
        .then(({ data }) => {
          const firstBranch = data.find(({ isActive }) => isActive)?.id ?? null;
          if (firstBranch) setActiveBranchId(firstBranch, businessId);
          return firstBranch;
        })
        .finally(() => {
          branchRequest = null;
        });
      branchId = await branchRequest;
    }
    if (!branchId || branchId === 'all') throw new axios.Cancel('Select a specific branch to manage master data');
    config.headers['X-Business-Id'] = businessId;
    config.headers['X-Branch-Id'] = branchId;
    return config;
  }

  const isCompanyScoped = url === '/branches' || url.startsWith('/branches/');
  if (isCompanyScoped) {
    config.headers['X-Business-Id'] = businessId;
    return config;
  }

  const record = operationalRecord(url);
  const recordBranch = record && config.method?.toLowerCase() !== 'get' ? recordBranches.get(businessId+':'+record[1]+':'+record[2]) : undefined;
  let branchId = config.headers.get('X-Branch-Id')?.toString() || recordBranch || getActiveBranchId(businessId);
  if (!branchId || (requestedBusinessId && branchId === 'all')) {
    const resolveBranch = () => collectAllPages<Branch>(refreshClient, '/branches', {
      headers: { 'X-Business-Id': businessId },
    })
      .then(({ data }) => {
        const firstBranch = data.find(({ isActive }) => isActive)?.id ?? null;
        if (firstBranch && !requestedBusinessId) setActiveBranchId(firstBranch, businessId);
        return firstBranch;
      });
    if (requestedBusinessId) {
      branchId = await resolveBranch();
    } else {
      branchRequest ??= resolveBranch().finally(() => {
        branchRequest = null;
      });
      branchId = await branchRequest;
    }
  }

  if (!branchId) {
    if (window.location.pathname !== '/businesses') window.location.href = '/businesses';
    throw new axios.Cancel('Create a branch before continuing');
  }

  const isOperational = ['/invoices', '/documents', '/production-orders', '/expenses', '/reports'].some(
    (prefix) => url === prefix || url.startsWith(`${prefix}/`),
  ) || url === '/purchase-orders' || url.startsWith('/purchase-orders/');
  // Operational registers belong to the selected company. The concrete branch
  // is still recorded on creates/updates for audit, but reads combine branches.
  if (isOperational && config.method?.toLowerCase() === 'get' && !url.endsWith('/next-number')) branchId = 'all';
  if (branchId === 'all' && isOperational && config.method?.toLowerCase() !== 'get') {
    throw new axios.Cancel('Select a specific branch before creating or changing records');
  }

  config.headers['X-Business-Id'] = businessId;
  config.headers['X-Branch-Id'] = branchId;
  return config;
});

api.interceptors.response.use(
  (response) => {
    rememberRecordBranches(response);
    if (response.config.method && response.config.method.toLowerCase() !== 'get') clearApiCache();
    return response;
  },
  async (error) => {
    const config = error.config as RetryableRequestConfig | undefined;
    if (config && isPasscodeChallenge(error.response?.status, error.response?.data?.message)) {
      const passcode = await requestActionPasscode(error.response.data.message, passcodeAction(config.method, config.url));
      if (!passcode) throw new axios.Cancel('Change cancelled. No data was saved.');
      config.headers.set('X-Action-Passcode', passcode);
      return api(config);
    }
    const isAuthMutation =
      config?.url?.includes('/auth/login') ||
      config?.url?.includes('/auth/register') ||
      config?.url?.includes('/auth/refresh') ||
      config?.url?.includes('/auth/forgot-password') ||
      config?.url?.includes('/auth/reset-password') ||
      config?.url?.includes('/auth/logout');

    if (error.response?.status === 401 && config && !isAuthMutation) {
      if (config._retry) {
        resetSession();
        redirectToLogin();
        return Promise.reject(error);
      }
      config._retry = true;

      try {
        // A late response may belong to the cookie used before another request
        // completed its refresh. Retry it with the current cookie first.
        if (config._authGeneration === authGeneration) await refreshSession();
        return api(config);
      } catch (refreshError) {
        // Temporary connection/server errors do not invalidate a login.
        if (isAxiosError(refreshError) && refreshError.response?.status === 401) {
          resetSession();
          redirectToLogin();
        }
        return Promise.reject(refreshError);
      }
    }

    // The company or branch sent is no longer open to this user (removed, access taken
    // away, or the database was rebuilt). Re-read the company list, forget the bad ids
    // and send the request once more with a company and branch the user can open.
    const forbiddenMessage = error.response?.status === 403 ? error.response?.data?.message : undefined;
    if (config && !config._scopeRetry && (forbiddenMessage === NO_BUSINESS_ACCESS || forbiddenMessage === NO_BRANCH_ACCESS)) {
      config._scopeRetry = true;
      const sentBusinessId = config.headers.get('X-Business-Id')?.toString();
      if (forbiddenMessage === NO_BUSINESS_ACCESS) {
        accessibleBusinessIds = null;
        if (sentBusinessId && sentBusinessId === getActiveBusinessId()) clearActiveBusiness();
        // The request interceptor checks the company sent against the fresh list and swaps it only if it is gone.
      } else if (sentBusinessId && config.headers.get('X-Branch-Id')?.toString() === getActiveBranchId(sentBusinessId)) {
        clearActiveBranch(sentBusinessId);
        notifyWorkspaceChanged();
      }
      config.headers.delete('X-Branch-Id');
      return api(config);
    }

    if (
      error.response?.status === 403 &&
      error.response?.data?.message === 'Authenticator MFA is required for billing access' &&
      typeof window !== 'undefined' &&
      window.location.pathname !== '/settings/security'
    ) {
      const currentUser = await getCurrentUser().catch(() => null);
      if (currentUser?.mfaEnabled && !currentUser.mfaVerified) {
        window.location.href = '/settings/security';
      }
    }

    return Promise.reject(error);
  },
);

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  sessionId: string;
  mfaEnabled: boolean;
  mfaVerified: boolean;
};

export function resetSession() {
  sessionVersion += 1;
  sessionUser = null;
  sessionValidUntil = 0;
  recordBranches.clear();
  sessionRequest = null;
  accessibleBusinessIds = null;
  branchRequest = null;
  clearApiCache();
}

export function getActiveBusinessId() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACTIVE_BUSINESS_KEY);
}

export function getActiveWorkspaceBranchId() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACTIVE_WORKSPACE_BRANCH_KEY);
}

export function setActiveWorkspaceBranchId(branchId: string) {
  if (typeof window === 'undefined') return;
  const changed = getActiveWorkspaceBranchId() !== branchId;
  if (changed) clearApiCache();
  localStorage.setItem(ACTIVE_WORKSPACE_BRANCH_KEY, branchId);
  if (changed) notifyWorkspaceChanged();
}

export function setActiveBusinessId(businessId: string) {
  if (typeof window === 'undefined') return;
  const changed = localStorage.getItem(ACTIVE_BUSINESS_KEY) !== businessId;
  if (changed) clearApiCache();
  localStorage.setItem(ACTIVE_BUSINESS_KEY, businessId);
  if (changed) notifyWorkspaceChanged();
}

export function getActiveBranchId(businessId = getActiveBusinessId()) {
  if (typeof window === 'undefined' || !businessId) return null;
  return localStorage.getItem(`${ACTIVE_BRANCH_PREFIX}${businessId}`);
}

export function setActiveBranchId(branchId: string, businessId = getActiveBusinessId()) {
  if (typeof window === 'undefined' || !businessId) return;
  const changed = getActiveBranchId(businessId) !== branchId;
  if (changed) clearApiCache();
  localStorage.setItem(`${ACTIVE_BRANCH_PREFIX}${businessId}`, branchId);
  if (changed) notifyWorkspaceChanged();
}

export function clearActiveBranch(businessId = getActiveBusinessId()) {
  if (typeof window === 'undefined' || !businessId) return;
  localStorage.removeItem(`${ACTIVE_BRANCH_PREFIX}${businessId}`);
  clearApiCache();
}

export function clearActiveBusiness() {
  if (typeof window === 'undefined') return;
  clearActiveBranch();
  localStorage.removeItem(ACTIVE_BUSINESS_KEY);
  localStorage.removeItem(ACTIVE_WORKSPACE_BRANCH_KEY);
  clearApiCache();
  notifyWorkspaceChanged();
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  if (sessionUser && Date.now() < sessionValidUntil) return sessionUser;
  if (sessionRequest) return sessionRequest;

  const version = sessionVersion;
  const request = sessionClient
    .get<SessionUser>('/auth/me')
    .then(({ data }) => data)
    .catch(async (error: unknown) => {
      if (!isAxiosError(error) || error.response?.status !== 401) throw error;
      try {
        await refreshSession();
        const { data } = await sessionClient.get<SessionUser>('/auth/me');
        return data;
      } catch (refreshError) {
        if (isAxiosError(refreshError) && refreshError.response?.status === 401) return null;
        throw refreshError;
      }
    })
    .then((user) => {
      if (version === sessionVersion) {
        sessionUser = user;
        sessionValidUntil = user ? Date.now() + SESSION_CACHE_TTL_MS : 0;
      }
      return user;
    })
    .finally(() => {
      if (sessionRequest === request) sessionRequest = null;
    });
  sessionRequest = request;
  return request;
}

async function refreshSession(): Promise<void> {
  if (!refreshRequest) {
    const version = sessionVersion;
    const request = refreshClient
      .post('/auth/refresh')
      .then(() => {
        if (version === sessionVersion) {
          authGeneration += 1;
          sessionValidUntil = 0;
        }
      })
      .finally(() => {
        if (refreshRequest === request) refreshRequest = null;
      });
    refreshRequest = request;
  }
  return refreshRequest;
}

function redirectToLogin() {
  if (
    typeof window !== 'undefined' &&
    window.location.pathname !== '/login' &&
    !redirectingToLogin
  ) {
    redirectingToLogin = true;
    window.location.href = '/login';
  }
}

export function getApiError(error: unknown, fallback = 'Something went wrong. Please try again.') {
  if (axios.isCancel(error)) return error.message || fallback;
  if (!isAxiosError<{ message?: string | string[] }>(error)) return fallback;

  const message = error.response?.data?.message;
  if (Array.isArray(message)) return message[0] ?? fallback;
  if (message) return message;
  if (error.code === 'ECONNABORTED') return 'The request took too long. Please try again.';
  if (!error.response) return 'Unable to reach the server. Check your connection and try again.';
  return fallback;
}
