'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { workspaceRequest, type SignedInUser } from '../lib/workspace-client';
import { accessOptions, accessPresets, canManageAccount, type AccessPreset } from '../lib/staff-access';
import { DataTable, Dialog, Field, Title } from './ui';
import { WorkspaceSkeleton } from './workspace-skeleton';

type TeamMember = SignedInUser & { active: boolean };
export function ConnectedTeam({ current }: { current: SignedInUser }) {
  const [members, setMembers] = useState<TeamMember[]>();
  const [editor, setEditor] = useState<{ member?: TeamMember; access: AccessPreset; roleName: string }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [changing, setChanging] = useState<TeamMember>();
  async function load() { setMembers((await workspaceRequest('users')).users); }
  async function save(payload: object) {
    const result = await workspaceRequest('users', { method: 'POST', body: JSON.stringify(payload) });
    setMembers(current => [...(current ?? []).filter(member => member.id !== result.user.id), result.user]
      .sort((a, b) => a.name.localeCompare(b.name)));
  }
  useEffect(() => { load().catch(error => setError(error.message)); }, []);
  return <>
    <Title title="Staff & access" subtitle="Set a role name and choose what each person can access." action={<button className="btn primary" onClick={() => { setError(''); setEditor({ access: 'staff', roleName: 'Staff' }); }}><Plus size={17} /> Add staff</button>} />
    {!editor && !changing && error && <p className="error" role="alert">{error}</p>}
    {members ? <DataTable rows={members} columns={[
      { label: 'Name', render: member => member.name }, { label: 'Email', render: member => member.email },
      { label: 'Role', render: member => member.roleName }, { label: 'Permissions', render: member => member.primaryOwner ? 'Owner' : accessOptions[member.access].label },
      { label: 'Status', render: member => member.active ? 'Active' : 'Disabled' },
      { label: 'Actions', render: member => member.id === current.id ? 'Your account' : !canManageAccount(current, member) ? 'Primary owner managed' : <div className="row">
        <button className="btn secondary compact" disabled={busy} onClick={() => { setError(''); setEditor({ member, access: member.access, roleName: member.roleName }); }}>Edit access</button>
        <button className="text-button" disabled={busy} onClick={() => { setError(''); setChanging(member); }}>{member.active ? 'Disable access' : 'Enable access'}</button>
      </div> },
    ]} /> : !error && <WorkspaceSkeleton label="Loading staff accounts…" />}
    {changing && <Dialog title={changing.active ? 'Disable staff access?' : 'Enable staff access?'} close={() => { if (!busy) setChanging(undefined); }}>
      <p>{changing.name}{changing.active ? ' will be signed out and lose access.' : ' will be able to sign in again.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="btn secondary" disabled={busy} onClick={() => setChanging(undefined)}>Go back</button><button className="btn primary" disabled={busy} onClick={async () => {
        if (saving.current) return;
        saving.current = true;
        setBusy(true); setError('');
        try { await save({ id: changing.id, active: !changing.active }); setChanging(undefined); }
        catch (error) { setError(error instanceof Error ? error.message : 'Could not update access.'); }
        finally { saving.current = false; setBusy(false); }
      }}>{busy ? 'Saving…' : changing.active ? 'Disable access' : 'Enable access'}</button></div>
    </Dialog>}
    {editor && <Dialog title={editor.member ? 'Edit staff access' : 'Add staff account'} description={editor.member?.name} close={() => { if (!busy) { setEditor(undefined); setError(''); } }}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (saving.current) return;
        saving.current = true;
        const form = new FormData(event.currentTarget);
        const profile = { access: editor.access, roleName: editor.roleName };
        const payload = editor.member ? { id: editor.member.id, profile }
          : { name: form.get('name'), email: form.get('email'), password: form.get('password'), profile };
        setBusy(true); setError('');
        try { await save(payload); setEditor(undefined); }
        catch (error) { setError(error instanceof Error ? error.message : 'Could not save access.'); }
        finally { saving.current = false; setBusy(false); }
      }}>
        <div className="form-grid">{!editor.member && <><Field label="Name"><input name="name" autoComplete="name" required maxLength={120} /></Field>
          <Field label="Email"><input name="email" type="email" autoComplete="off" spellCheck={false} required maxLength={254} /></Field>
          <Field label="Password"><input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required /></Field></>}
          <Field label="Permission preset"><select value={editor.access} onChange={event => {
            const access = event.target.value as AccessPreset;
            setEditor({ ...editor, access, roleName: editor.roleName === accessOptions[editor.access].label ? accessOptions[access].label : editor.roleName });
          }}>{accessPresets.filter(preset => preset !== 'full' || current.primaryOwner).map(preset => <option key={preset} value={preset}>{accessOptions[preset].label}</option>)}</select></Field>
          <Field label="Role name"><input required maxLength={40} value={editor.roleName} onChange={event => setEditor({ ...editor, roleName: event.target.value })} /></Field>
          <p className="hint wide">{accessOptions[editor.access].description}</p>
          {editor.member && <p className="hint wide">The staff member signs in again after access changes.</p>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="btn secondary" disabled={busy} onClick={() => { setEditor(undefined); setError(''); }}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : editor.member ? 'Save access' : 'Create staff account'}</button></div>
      </form>
    </Dialog>}
  </>;
}
