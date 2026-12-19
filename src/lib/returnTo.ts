/**
 * "Add new" pages opened from another form (e.g. New customer on a production order) carry ?returnTo=/path. These helpers read
 * it safely (same-site paths only) and build the way back, with the new record's id when one was saved.
 */
export function readReturnTo(): string | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('returnTo');
  return value && value.startsWith('/') && !value.startsWith('//') ? value : null;
}

export function returnUrl(returnTo: string, param?: string, id?: string) {
  const url = new URL(returnTo, window.location.origin);
  if (param && id) url.searchParams.set(param, id);
  return url.pathname + url.search;
}
