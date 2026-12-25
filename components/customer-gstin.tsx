'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { workspaceRequest } from '../lib/workspace-client';

const valid = (value: string) => !value || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(value);

export function CustomerGstin({ customerId, connected }: { customerId?: string; connected: boolean }) {
  const id = useId();
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState<string>();
  const [archived, setArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const saving = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    let active = true; mounted.current = true;
    if (connected && customerId) void workspaceRequest('customer-gstin/' + encodeURIComponent(customerId)).then(result => {
      if (active) { setValue(result.gstin); setSaved(result.gstin); setArchived(result.archived); }
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load GSTIN.'); });
    return () => { active = false; mounted.current = false; };
  }, [connected, customerId]);

  async function save() {
    if (saving.current || saved === undefined || value === saved || !customerId || archived) return;
    if (!valid(value)) { setError('Enter a valid 15-character GSTIN or leave it blank.'); return; }
    saving.current = true; setBusy(true); setError(''); setMessage('Saving GSTIN…');
    try {
      const result = await workspaceRequest('customer-gstin', { method: 'POST', body: JSON.stringify({ customerId, gstin: value, expected: saved }) });
      if (mounted.current) { setSaved(result.gstin); setValue(result.gstin); setMessage('GSTIN saved to customer profile.'); }
    } catch (cause) { if (mounted.current) { setError(cause instanceof Error ? cause.message : 'Could not save GSTIN.'); setMessage(''); } }
    finally { saving.current = false; if (mounted.current) setBusy(false); }
  }
  async function reload() {
    if (!customerId || busy) return;
    setBusy(true);
    try {
      const result = await workspaceRequest('customer-gstin/' + encodeURIComponent(customerId));
      if (mounted.current) { setSaved(result.gstin); setValue(result.gstin); setArchived(result.archived); setError(''); setMessage('Saved GSTIN loaded.'); }
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'Could not reload GSTIN.'); }
    finally { if (mounted.current) setBusy(false); }
  }
  return <div className="field">
    <label htmlFor={id}>Customer GSTIN (optional)</label>
    <input id={id} type="text" autoComplete="off" spellCheck={false} maxLength={15} value={value} disabled={!connected || !customerId || saved === undefined || archived || busy}
      aria-describedby={id + '-hint'} aria-invalid={Boolean(error)} onBlur={() => void save()} onChange={event => { setValue(event.target.value.toUpperCase().trim()); setError(''); setMessage(''); }} />
    <small className="hint" id={id + '-hint'}>{!customerId ? 'Select or add a customer to save GSTIN.' : archived ? 'Restore this customer to edit their GSTIN.' : 'Saves on leaving this field. Stored in the customer profile only; not printed or sent to Google.'}</small>
    {customerId && connected && <button type="button" className="text-button" disabled={busy || archived || saved === undefined || value === saved || !valid(value)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save GSTIN'}</button>}
    {message && <small role="status">{message}</small>}
    {error && <><small className="error" role="alert">{error}</small><button type="button" className="text-button" disabled={busy} onClick={() => void reload()}>Reload saved GSTIN (replaces input)</button></>}
  </div>;
}
