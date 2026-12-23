'use client';

import { useEffect, useRef, useState } from 'react';
import { invoiceNumber, type InvoiceSequence } from '../lib/invoice-sequence';
import { workspaceRequest } from '../lib/workspace-client';
import { Field } from './ui';

export function InvoiceSequenceSettings() {
  const [sequences, setSequences] = useState<InvoiceSequence[]>();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let current = true;
    setError('');
    workspaceRequest('invoice-sequences').then(result => {
      if (current) setSequences(result.sequences);
    }).catch(error => { if (current) setError(error instanceof Error ? error.message : 'Could not load invoice numbering.'); });
    return () => { current = false; };
  }, [version]);
  return <section className="panel settings-panel">
    <h2>Invoice numbering</h2>
    <p className="hint">Sweet Rascal dining and room food share a sequence. RHS room bookings use their own sequence. The financial year changes automatically on 1 April.</p>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!sequences && !error && <p role="status">Loading invoice numbering…</p>}
    {sequences?.map(sequence => <SequenceForm key={sequence.business + ':' + sequence.series + ':' + sequence.next}
      sequence={sequence} saved={() => { setNotice('Invoice sequence saved. New bills will use the updated sequence.'); setVersion(value => value + 1); }} />)}
    <button type="button" className="text-button" onClick={() => setVersion(value => value + 1)}>Reload sequences</button>
  </section>;
}

function SequenceForm({ sequence, saved }: { sequence: InvoiceSequence; saved: () => void }) {
  const [next, setNext] = useState(String(sequence.next));
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const candidate = Number(next);
  const valid = /^\d{1,6}$/.test(next) && candidate >= sequence.next && candidate <= 999999;
  return <form className="settings-group" onSubmit={async event => {
    event.preventDefault();
    if (lock.current || !valid || reason.trim().length < 3) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      await workspaceRequest('invoice-sequences', { method: 'POST', body: JSON.stringify({
        business: sequence.business, series: sequence.series, expectedNext: sequence.next, next: candidate, reason: reason.trim(),
      }) });
      setMessage('Invoice sequence saved.'); saved();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save invoice numbering.'); }
    finally { lock.current = false; setBusy(false); }
  }}>
    <h3>{sequence.business === 'rhs' ? 'RHS · Room booking' : 'Sweet Rascal · Dining and room food'}</h3>
    <p>Next invoice <strong>{invoiceNumber(sequence.series, sequence.next)}</strong></p>
    {sequence.lastUsed > 0 && <p className="hint">Last issued · {invoiceNumber(sequence.series, sequence.lastUsed)}</p>}
    <Field label="Next invoice number"><input inputMode="numeric" required value={next} maxLength={6} onChange={event => setNext(event.target.value)} disabled={busy} /></Field>
    <p className="hint">{valid ? 'Preview · ' + invoiceNumber(sequence.series, candidate) : 'Enter a whole number from ' + sequence.next + ' to 999999.'} Increasing the sequence leaves a recorded gap.</p>
    <Field label="Reason"><input required minLength={3} maxLength={240} value={reason} onChange={event => setReason(event.target.value)} disabled={busy} /></Field>
    {message && <p role="status">{message}</p>}
    <button className="btn secondary" disabled={busy || !valid || reason.trim().length < 3 || candidate === sequence.next}>{busy ? 'Saving…' : 'Save sequence'}</button>
  </form>;
}
