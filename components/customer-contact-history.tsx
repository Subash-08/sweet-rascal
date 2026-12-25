'use client';

import { useRef, useState } from 'react';
import { composeContactNote, type ContactVisit } from '../lib/contact-history';
import { workspaceRequest } from '../lib/workspace-client';
import styles from './customer-contact-history.module.css';

type History = { name: string; manual: string; visits: ContactVisit[]; restricted?: boolean };
export function CustomerContactHistory({ customerId, manual }: { customerId: string; manual?: string }) {
  const [result, setResult] = useState<{ id: string; data?: History; error?: string }>();
  const loading = useRef(false);
  const current = result?.id === customerId ? result : undefined;
  async function load() {
    if (loading.current || current?.data) return;
    loading.current = true;
    try { const data = await workspaceRequest('customer-note-history/' + encodeURIComponent(customerId)); setResult({ id: customerId, data }); }
    catch (error) { setResult({ id: customerId, error: error instanceof Error ? error.message : 'Could not load visit history.' }); }
    finally { loading.current = false; }
  }
  let preview = '', issue = '', omitted = 0;
  if (current?.data) {
    try { const output = composeContactNote(current.data.name, manual ?? current.data.manual, current.data.visits, 120 * 1024); preview = output.note; omitted = output.omitted; }
    catch (error) { issue = error instanceof Error ? error.message : 'Google preview unavailable.'; }
  }
  return <details className={styles.history} onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary>Previous visits & Google note preview</summary>
    {!current && <p role="status">Loading visit history…</p>}
    {current?.error && <><p role="alert">{current.error}</p><button type="button" className="btn secondary" onClick={() => void load()}>Try again</button></>}
    {current?.data && <>
      <p className="hint">Issued bills only. Older records are not added automatically. {current.data.restricted ? 'Your access shows today’s issued bills only. ' : ''}Full details stay in CRM; Google may keep only recent details. Manual notes and all visit dates are protected.</p>
      <details><summary>Google note preview</summary>
        <p className="hint">Approximate size: {new TextEncoder().encode(preview).length.toLocaleString('en-IN')} bytes. Final space depends on the rest of the Google contact.{omitted > 0 ? ` ${omitted} older detail block(s) omitted from Google only.` : ''}</p>
        {issue ? <p role="alert">{issue}</p> : <pre>{preview || 'No note or issued visits yet.'}</pre>}
      </details>
      <details><summary>Full CRM visit details ({current.data.visits.length})</summary>
        {current.data.visits.length ? current.data.visits.map(visit => <section key={visit.id}><pre>{visit.detail}</pre></section>) : <p>No visits recorded by this feature yet.</p>}
      </details>
    </>}
  </details>;
}
