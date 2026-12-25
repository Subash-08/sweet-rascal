'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Smartphone } from 'lucide-react';
import { Field } from './ui';
import { displayPhone, type PhoneReview } from '../lib/phone';

type ActiveLabel = { group: string; lastSync?: string };
type Status = { configured: boolean; access?: 'owner' | 'staff' | null; connected?: boolean; account?: string; appAuth?: boolean;
  active?: ActiveLabel; dailyScheduled?: boolean; reason?: 'storage' | 'storage-unavailable' };
const endpoint = '/api/google-contacts';

export async function contactRequest(action: string, data: object = {}) {
  const result = await fetch(endpoint + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (result.status === 504) {
    throw Object.assign(new Error(action === 'label-import'
      ? 'The import timed out. Some contacts may have saved. Preview the label again to see what remains.'
      : 'Google Contacts took too long to respond. Please try again.'), { status: 504 });
  }
  const payload = await result.json().catch(() => null);
  if (!result.ok || !payload) throw Object.assign(new Error(payload?.message || 'Google Contacts could not complete the request.'), { status: result.status });
  return payload;
}

type Label = { resourceName: string; name: string; memberCount: number };
type LabelRow = { resource: string; name: string; phone: string; issue?: string; phones?: PhoneReview[] };
type LabelPreview = { name: string; ready: number; linked: number; archived?: number; rows: LabelRow[]; ticket: string };
const reviewHeaders = ['Contact name', 'Original phone number', 'Country', 'Country calling code', 'Number type', 'Standard international format', 'Local format', 'Validation status', 'Duplicate status', 'Remarks'];

function savePhoneReview(rows: string[][]) {
  const escape = (value: string) => '"' + (/^\s*[=+\-@]|^[\t\r]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
  const csv = [reviewHeaders, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
  const href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = 'Sweet-Rascal-Google-Phone-Review.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function GoogleLabelSync({ initialActive, initialDailyScheduled }: { initialActive?: ActiveLabel; initialDailyScheduled?: boolean }) {
  const [labels, setLabels] = useState<Label[]>();
  const [group, setGroup] = useState('');
  const [active, setActive] = useState(initialActive);
  const [dailyScheduled, setDailyScheduled] = useState(initialDailyScheduled);
  const [preview, setPreview] = useState<LabelPreview>();
  const [issues, setIssues] = useState<LabelRow[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = preview?.ready ?? 0;
  const linked = preview?.linked ?? 0;

  async function run(action: 'labels' | 'label-preview' | 'label-import' | 'label-pull' | 'phone-report') {
    setBusy(true);
    setStatus('');
    setError('');
    setIssues([]);
    try {
      if (action === 'labels') {
        const result = await contactRequest(action);
        setLabels(result.labels);
        setPreview(undefined);
        setActive(result.active);
        setDailyScheduled(result.dailyScheduled === true);
        setGroup(result.active?.group ?? (result.labels.length === 1 ? result.labels[0].resourceName : ''));
      } else if (action === 'phone-report') {
        const result = await contactRequest('label-preview', { group, report: true });
        setPreview(result);
        savePhoneReview(result.phoneReport);
      } else if (action === 'label-preview') {
        setPreview(undefined);
        setPreview(await contactRequest(action, { group }));
      } else {
        const result = action === 'label-import' ? await contactRequest(action, { group, ticket: preview?.ticket }) : await contactRequest(action);
        setActive({ group: result.group, lastSync: result.lastSync });
        setIssues(result.issues);
        setPreview(undefined);
        setStatus(action === 'label-import'
          ? `Imported or linked ${result.changed} contacts.`
          : `Updated ${result.changed} linked contacts.${result.pending ? ' Preview the label to import ' + result.pending + ' new or unlinked contacts.' : ''}`);
      }
    } catch (cause) {
      if (action === 'label-import' && cause instanceof Error && 'status' in cause && cause.status === 504) setPreview(undefined);
      setError(cause instanceof Error ? cause.message : 'Could not complete the label sync.');
    } finally { setBusy(false); }
  }

  const activeName = labels?.find(label => label.resourceName === active?.group)?.name;
  return <section className="section-spacing" aria-label="Google contact label sync" aria-busy={busy}>
    <h3>Sync a Google label</h3>
    <p className="hint">{active ? 'Sync now fetches and saves updates to linked customers immediately.' : 'Load Google labels and import a label to enable Sync now.'}
      {active && dailyScheduled && ' The daily check is scheduled for 6:30 am IST.'}</p>
    {active && (activeName || active.lastSync) && <p className="hint">
      {activeName && 'Active label: ' + activeName}
      {activeName && active.lastSync && ' · '}
      {active.lastSync && 'Last checked ' + new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(active.lastSync)) + ' IST'}
    </p>}
    <div className="row section-spacing">
      <button type="button" className="btn primary" disabled={busy || !active} onClick={() => void run('label-pull')}>Sync now</button>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => void run('labels')}>{labels ? 'Reload labels' : 'Load Google labels'}</button>
    </div>
    {labels && <>
      <Field label="Google Contacts label"><select value={group} disabled={busy} onChange={event => {
        setGroup(event.target.value); setPreview(undefined); setIssues([]); setError(''); setStatus('');
      }}>
        <option value="">Choose a label</option>
        {labels.map(label => <option key={label.resourceName} value={label.resourceName}>{label.name} ({label.memberCount})</option>)}
      </select></Field>
      {!labels.length && <p className="hint">Create a label in Google Contacts, then reload this list.</p>}
      <div className="row section-spacing">
        <button type="button" className="btn secondary" disabled={busy || !group} onClick={() => void run('label-preview')}>Preview label</button>
      </div>
    </>}
    {preview && <section className="section-spacing">
      <h4>{preview.name} import preview</h4>
      <p>{ready} ready · {linked} linked · {preview.rows.length} need review{Boolean(preview.archived) && ` · ${preview.archived} archived`}</p>
      {preview.rows.length > 0 && <details open={preview.rows.length <= 25}><summary>Contacts that need review</summary><ul>
        {preview.rows.map(row => <li key={row.resource}><strong>{row.name}</strong>{row.phone && ' · ' + displayPhone(row.phone)}
          {' · '}{row.issue}
          {row.phones?.filter(phone => phone.status !== 'Valid').map((phone, index) =>
            <div className="hint" key={index}>{phone.original || 'No number'} · {phone.status}{phone.remarks && ' · ' + phone.remarks}</div>)}</li>)}
      </ul></details>}
      {active && active.group !== group && <p className="hint">Importing switches the active label. Previous CRM records are kept.</p>}
      <button type="button" className="btn primary" disabled={busy || (!ready && !linked)} onClick={() => void run('label-import')}>
        {ready ? `Import ${ready} ${ready === 1 ? 'contact' : 'contacts'}` : 'Use this label'}
      </button>
      <button type="button" className="btn secondary" disabled={busy} onClick={() => void run('phone-report')}>Download phone review CSV</button>
    </section>}
    {busy && <p className="hint" role="status">Checking Google Contacts…</p>}
    {status && <p role="status">{status}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {issues.length > 0 && <details open className="section-spacing"><summary>{issues.length} contacts need review</summary><ul>
      {issues.map(row => <li key={row.resource}><strong>{row.name}</strong> · {row.issue}</li>)}
    </ul></details>}
  </section>;
}

export function GoogleContactsAccess({ ownerView, manageLabels = false, loadWhenVisible = false }: {
  ownerView: boolean; manageLabels?: boolean; loadWhenVisible?: boolean;
}) {
  const [status, setStatus] = useState<Status>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const panel = useRef<HTMLElement>(null);
  async function refresh() {
    const result = await fetch(endpoint + (manageLabels ? '' : '?labels=0'), { cache: 'no-store' });
    setStatus(await result.json());
  }
  useEffect(() => {
    const load = () => { void refresh().catch(() => setStatus({ configured: false })); };
    if (!loadWhenVisible || !panel.current || typeof IntersectionObserver === 'undefined') {
      load();
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      load();
    });
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, [loadWhenVisible, manageLabels, ownerView]);
  useEffect(() => {
    const url = new URL(location.href);
    const result = url.searchParams.get('contactConnection');
    if (!ownerView || !result) return;
    setMessage(result === 'connected' ? 'Google Contacts connected.' : result === 'wrong-account'
      ? 'Choose the restaurant Google account configured for this app.' : 'Google did not connect. Unlock owner access and try again.');
    url.searchParams.delete('contactConnection');
    history.replaceState(null, '', url);
  }, [ownerView]);
  async function act(action: 'unlock' | 'lock' | 'authorize', event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const result = await contactRequest(action, action === 'unlock' ? { code } : {});
      setCode('');
      if (action === 'authorize') { location.assign(result.url); return; }
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not connect. Try again.'); }
    finally { setBusy(false); }
  }
  return <section className="panel settings-panel section-spacing" ref={panel}>
    <div className="section-head"><h2><Smartphone size={17} aria-hidden="true" /> Google Contacts</h2></div>
    {!status ? <p className="hint">Checking contact sync…</p> : !status.configured ? <p className="hint">{
      status.reason === 'storage' ? 'Google Contacts needs persistent storage on this deployment.' :
      status.reason === 'storage-unavailable' ? 'Google Contacts storage is temporarily unavailable. Refresh to retry.' :
      'Google Contacts is not configured on this server. Customer records still save in Sweet Rascal.'
    }</p> :
      status.appAuth && !status.access ? <div><p className="hint">Your session has expired. Sign in again to use Google Contacts.</p><button className="btn secondary" onClick={() => location.reload()}>Sign in again</button></div> : status.access ? <>
        <p className="hint">{status.connected ? 'Google Contacts is connected.' : 'Waiting for the owner to connect Google Contacts.'} {status.account}</p>
        <div className="row">
          {ownerView && status.access === 'owner' && <button className="btn primary" disabled={busy} onClick={() => void act('authorize')}>{status.connected ? 'Reconnect Google account' : 'Connect Google account'}</button>}
          {!status.appAuth && <button className="btn secondary" disabled={busy} onClick={() => void act('lock')}>Lock contact sync here</button>}
        </div>
        {ownerView && status.access !== 'owner' && <p className="hint">To connect or change the account, lock this browser and unlock it with the owner code.</p>}
        {manageLabels && status.appAuth && status.connected && status.access === 'owner' &&
          <GoogleLabelSync key={status.account} initialActive={status.active} initialDailyScheduled={status.dailyScheduled} />}
      </> : <form onSubmit={event => void act('unlock', event)}>
        <Field label="Contact sync access code"><input type="password" autoComplete="off" maxLength={256} required value={code} onChange={event => setCode(event.target.value)} /></Field>
        <p className="hint">{ownerView ? 'Use the owner code to connect the restaurant Google account.' : 'Ask the owner for the staff code. You don’t need the restaurant’s Google password.'}</p>
        <button className="btn primary" disabled={busy}>Unlock contact sync</button>
      </form>}
    {message && <p className="hint" role="status">{message}</p>}
  </section>;
}
