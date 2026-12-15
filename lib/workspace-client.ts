import type { Business, Database } from './demo';
import type { AccountAccess } from './staff-access';

export type SignedInUser = { id: string; name: string; email: string } & AccountAccess;
export type ConnectedWorkspace = { user: SignedInUser; business: Business; operations: Omit<Database, 'guests' | 'business'> & { revision: number; syncVersion: string } };

export const workspaceSessionExpired = 'sweet-rascal:session-expired';
let sessionVersion = 0;
function notifySessionExpired(status: number, version: number) {
  if (status === 401 && version === sessionVersion && typeof window !== 'undefined') window.dispatchEvent(new Event(workspaceSessionExpired));
}

export async function workspaceRequest(path: string, options: RequestInit = {}) {
  const version = sessionVersion;
  const result = await fetch('/api/workspace/' + path, {
    ...options, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  if (!result.ok) {
    if (path !== 'login') notifySessionExpired(result.status, version);
    const payload = await result.json().catch(() => null);
    throw Object.assign(new Error(payload?.message || 'The server could not complete the request. Please try again.'), { status: result.status });
  }
  const payload = await result.json().catch(error => {
    if (options.signal?.aborted) throw error;
    throw new Error('The server returned an unexpected response. Please try again.');
  });
  if (path === 'login' || path === 'logout') sessionVersion += 1;
  return payload;
}

export async function downloadWorkspaceFile(path: string, filename: string, current: () => boolean = () => true) {
  const version = sessionVersion;
  const response = await fetch('/api/workspace/' + path, { cache: 'no-store' });
  if (!response.ok) {
    notifySessionExpired(response.status, version);
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.message || 'Download failed. Please retry.');
  }
  const blob = await response.blob();
  if (!current()) return;
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
