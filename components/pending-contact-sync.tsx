'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './pending-contact-sync.module.css';
import { contactRequest } from './google-contacts-settings';

type Item = { id: string; name: string; issue?: string };
export function PendingContactSync({ onUpdated }: { onUpdated: () => void }) {
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reconnectRequired, setReconnectRequired] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState<Item[]>([]);
  const [progress, setProgress] = useState({ total: 0, done: 0, synced: 0 });
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void fetch('/api/google-contacts', { cache: 'no-store' }).then(r => r.json()).then(s => {
      if (mounted.current) setAllowed(s.configured && s.access === 'owner');
    }).catch(() => {});
    return () => { mounted.current = false; };
  }, []);
  async function run(retry?: Item[]) {
    if (running.current) return;
    running.current = true; setProgress({ total: 0, done: 0, synced: 0 }); setBusy(true); setMessage('Preparing pending contacts…');
    const errors: Item[] = [];
    let done = 0, synced = 0;
    try {
      // Web Locks keeps this browser's tabs from starting competing queues. The server
      // write lock and revision check also protect against other browsers and auto-sync.
      const work = async () => {
        const status = await fetch('/api/google-contacts', { cache: 'no-store' }).then(r => r.json());
        if (!status.connected) { setReconnectRequired(true); throw new Error('Google Contacts is disconnected. Reconnect Google account below, then return to Customers and sync pending contacts.'); }
        setReconnectRequired(false);
        const items: Item[] = retry ? [...retry] : [];
        if (!retry) {
          let after = '';
          do {
            const page = await contactRequest('pending', { after });
            items.push(...page.items); after = page.next || '';
          } while (after && mounted.current);
        }
        if (!mounted.current) return;
        setFailed([]); setProgress({ total: items.length, done: 0, synced: 0 });
        setMessage(items.length ? 'Syncing contacts. Keep this page open.' : 'No eligible pending contacts. Customers without a phone are excluded.');
        for (const item of items) {
          if (!mounted.current) break;
          try {
            // Retry short lock contention. Contact-specific errors never stop the queue.
            for (let attempt = 0; ; attempt++) {
              try { await contactRequest('sync', { id: item.id }); break; }
              catch (error) {
                if (error instanceof Error && /another contact is syncing/i.test(error.message) && attempt < 2) {
                  await new Promise(resolve => setTimeout(resolve, 1500)); continue;
                }
                throw error;
              }
            }
            synced++;
          } catch (error) {
            const issue = error instanceof Error ? error.message : 'Contact sync failed.';
            errors.push({ ...item, issue });
            const code = (error as { status?: number }).status;
            if ([401, 403, 429, 500, 502, 503, 504].includes(code || 0) || /reconnect|connect Google|sync is off|another contact is syncing/i.test(issue)) {
              errors.push(...items.slice(done + 1));
              const needsReconnect = /reconnect|connect Google/i.test(issue);
              setReconnectRequired(needsReconnect);
              setMessage(needsReconnect
                ? 'Google authorization has expired or was rejected. Reconnect Google account below. Your contacts remain saved and pending; return to Customers after connecting and choose Sync pending contacts.'
                : 'Sync paused: ' + issue + ' Use Retry failed contacts to continue.');
              done++; setProgress({ total: items.length, done, synced });
              return;
            }
          }
          done++; if (mounted.current) setProgress({ total: items.length, done, synced });
        }
        if (mounted.current && items.length) setMessage(`Finished: ${synced} synced · ${errors.length} need attention.`);
      };
      if (navigator.locks) await navigator.locks.request('sweet-rascal-pending-sync', { ifAvailable: true }, async lock => {
        if (!lock) throw new Error('Pending contacts are already syncing in another tab.');
        await work();
      }); else await work();
    } catch (error) {
      if (mounted.current) setMessage(error instanceof Error ? error.message : 'Could not start contact sync.');
      if (retry) errors.push(...retry.filter(item => !errors.some(row => row.id === item.id)));
    } finally {
      running.current = false;
      if (mounted.current) { setFailed(errors); setBusy(false); onUpdated(); }
    }
  }
  async function reconnect() {
    if (connecting || running.current) return;
    setConnecting(true);
    try {
      const result = await contactRequest('authorize');
      location.assign(result.url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open Google authorization. Try again.');
      setConnecting(false);
    }
  }
  if (!allowed) return null;
  return <section className={`panel section-spacing ${styles.panel}`} aria-label="Sync pending contacts" aria-busy={busy}>
    <div className="title-actions">
      <button className="btn secondary" disabled={busy || connecting || reconnectRequired} onClick={() => void run()}> {busy ? 'Syncing contacts…' : 'Sync pending contacts'}</button>
      {failed.length > 0 && <button className="btn secondary" disabled={busy || connecting || reconnectRequired} onClick={() => void run(failed)}>Retry failed contacts ({failed.length})</button>}
      {reconnectRequired && <button className="btn primary" disabled={busy || connecting} onClick={() => void reconnect()}>{connecting ? 'Opening Google...' : 'Reconnect Google account'}</button>}
    </div>
    <p className="hint">Sends pending customers from all pages to Google Contacts. Contacts with errors are skipped. Keep this page open; unfinished contacts remain pending.</p>
    <p role="status" aria-live="polite">{message}</p>
    {progress.total > 0 && <><progress aria-label="Contact sync progress" max={progress.total} value={progress.done} />
      <p>{progress.done} of {progress.total} processed · {progress.synced} synced</p></>}
    {failed.length > 0 && <details><summary>Contacts needing attention ({failed.length})</summary><ul>{failed.map(item =>
      <li key={item.id}>{item.name} — {item.issue || 'Not attempted; sync paused.'}</li>)}</ul></details>}
  </section>;
}
