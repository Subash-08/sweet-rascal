import { NextRequest, NextResponse } from 'next/server';
import {
  callbackPath, config, googleContactStatus, ContactError, contactInput, contactScope, cookieName, identity, matchSecret,
  pkceChallenge, randomValue, saveConnection, sign, singleContactWrite, stateCookie, syncContact, token, verify, type ContactRole,
} from '../../../../lib/google-contacts-server';
import { composeContactNote, manualGoogleNote } from '../../../../lib/contact-history';
import { customerContactVisits } from '../../../../lib/server/customer-contact-history';
import { currentUser } from '../../../../lib/server/auth';
import { BusinessModel, CustomerModel } from '../../../../lib/server/models';
import { databaseConfigured } from '../../../../lib/server/database';
import { googleContactsForGuest } from '../../../../lib/demo';
import { checkLabelLink, contactLabels, labelAction, labelConnection, legacyContactFingerprint, requireCurrentGoogleContact, syncedGoogleLink } from '../../../../lib/server/google-label-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
type Context = { params: Promise<{ action?: string[] }> };
type Session = { role: ContactRole; fingerprint: string; exp: number };
type Flow = { state: string; verifier: string; exp: number };
const sessionSeconds = 60 * 60 * 12;
const dailyScheduled = () => process.env.VERCEL_ENV === 'production' && Boolean(process.env.CRON_SECRET);
const response = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const cookie = (secure: boolean, maxAge: number) => ({ httpOnly: true, secure, maxAge, sameSite: 'lax' as const, path: '/api/google-contacts' });

async function readContactBody(request: NextRequest, limit: number): Promise<unknown> {
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let raw = '';
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) {
          await reader.cancel().catch(() => {});
          throw new ContactError(413, 'Contact data is too long.');
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } finally { reader.releaseLock(); }
  }
  return JSON.parse(raw);
}

async function session(request: NextRequest, settings: NonNullable<ReturnType<typeof config>>) {
  if (databaseConfigured()) {
    const user = await currentUser();
    return user?.role === 'Owner' ? 'owner' : user?.role === 'Staff' ? 'staff' : undefined;
  }
  const auth = verify<Session>(settings, request.cookies.get(cookieName)?.value);
  if (!auth || (auth.role !== 'owner' && auth.role !== 'staff')) return;
  const code = settings[auth.role];
  if (matchSecret(auth.fingerprint, pkceChallenge(code))) return auth.role;
}
function redirect(settings: NonNullable<ReturnType<typeof config>>, result: string) {
  return NextResponse.redirect(new URL('/settings?contactConnection=' + result, settings.origin));
}

export async function GET(request: NextRequest, context: Context) {
  const settings = config();
  const action = ((await context.params).action ?? []).join('/');
  if (!settings) return action === '' ? response({ configured: false }) : response({ message: 'Contact sync is not configured.' }, 503);
  if (!settings.storageReady) return action === '' ? response({ configured: false, reason: 'storage' }) : response({ message: 'Google Contacts needs persistent storage.' }, 503);
  let role: ContactRole | undefined;
  try { role = await session(request, settings); } catch { return response({ configured: false, reason: 'storage-unavailable' }, 503); }
  if (!action) {
    try {
      const includeLabel = role === 'owner' && settings.mongo && request.nextUrl.searchParams.get('labels') !== '0';
      const status = role ? await googleContactStatus(settings, includeLabel) : { connected: false };
      return response({ configured: true, access: role ?? null, appAuth: databaseConfigured(), ...status,
        dailyScheduled: includeLabel && status.connected ? dailyScheduled() : undefined,
        account: role === 'owner' ? settings.account : undefined });
    } catch { return response({ configured: false, reason: 'storage-unavailable' }, 503); }
  }
  if (action !== 'callback') return response({ message: 'Not found.' }, 404);
  if (role !== 'owner') return redirect(settings, 'unauthorized');
  const flow = verify<Flow>(settings, request.cookies.get(stateCookie)?.value);
  const params = request.nextUrl.searchParams;
  let result = 'failed';
  try {
    if (!flow || !matchSecret(flow.state, params.get('state') ?? '') || !params.get('code')) return redirect(settings, 'failed');
    const credentials = await token(settings, {
      grant_type: 'authorization_code', code: params.get('code')!, code_verifier: flow.verifier, redirect_uri: settings.origin + callbackPath,
    });
    const profile = await identity(credentials.access_token);
    if (profile.email_verified !== true || profile.email?.toLowerCase() !== settings.account) result = 'wrong-account';
    else if (credentials.refresh_token && credentials.scope?.split(' ').includes(contactScope)) {
      await singleContactWrite(settings, () => saveConnection(settings, credentials.refresh_token!));
      result = 'connected';
    }
  } catch { /* No Google tokens or details are returned in the redirect. */ }
  const next = redirect(settings, result);
  next.cookies.set(stateCookie, '', cookie(settings.secure, 0));
  return next;
}

export async function POST(request: NextRequest, context: Context) {
  const settings = config();
  if (!settings) return response({ message: 'Google Contacts is not configured.' }, 503);
  if (!settings.storageReady) return response({ message: 'Google Contacts needs persistent storage.' }, 503);
  if (request.headers.get('origin') !== settings.origin) return response({ message: 'Invalid request origin.' }, 403);
  const action = ((await context.params).action ?? []).join('/');
  try {
    const role = await session(request, settings);
    if (action === 'lock') {
      const next = response({ ok: true });
      next.cookies.set(cookieName, '', cookie(settings.secure, 0));
      next.cookies.set(stateCookie, '', cookie(settings.secure, 0));
      return next;
    }
    if (action === 'unlock') {
      if (databaseConfigured()) return response({ message: 'Sign in with your Sweet Rascal account.' }, 401);
      const input = await request.json().catch(() => null);
      if (typeof input?.code !== 'string' || input.code.length > 256) return response({ message: 'Enter a valid contact sync access code.' }, 400);
      const grant = matchSecret(input.code, settings.owner) ? 'owner' : matchSecret(input.code, settings.staff) ? 'staff' : undefined;
      if (!grant) return response({ message: 'That access code was not accepted.' }, 403);
      const next = response({ ok: true });
      next.cookies.set(cookieName, sign(settings, { role: grant, fingerprint: pkceChallenge(settings[grant]), exp: Date.now() + sessionSeconds * 1000 }), cookie(settings.secure, sessionSeconds));
      return next;
    }
    if (!role) return response({ message: 'Unlock Google Contacts on this browser before syncing.' }, 401);
    if (action === 'pending') {
      if (role !== 'owner' || !settings.mongo) return response({ message: 'Only the Owner can sync pending contacts.' }, 403);
      const payload = await readContactBody(request, 4096) as { after?: unknown };
      const after = typeof payload?.after === 'string' ? payload.after : '';
      if (after.length > 200) return response({ message: 'Invalid pending contact cursor.' }, 400);
      const rows = await CustomerModel.find({ archivedAt: null, sync: 'Sync pending',
        ...(after ? { _id: { $gt: after } } : {}) }).select('_id name middleName surname phone companions').sort({ _id: 1 }).limit(101).lean();
      const page = rows.slice(0, 100);
      return response({ items: page.filter(row => googleContactsForGuest({ ...row, id: row._id }).length)
        .map(row => ({ id: row._id, name: [row.name, row.middleName, row.surname].filter(Boolean).join(' ') })),
        next: rows.length > 100 ? page[page.length - 1]._id : null });
    }
    if (action === 'authorize') {
      if (role !== 'owner') return response({ message: 'Only the owner can connect the Google account.' }, 403);
      const flow = { state: randomValue(), verifier: randomValue(), exp: Date.now() + 600_000 };
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({ client_id: settings.clientId, redirect_uri: settings.origin + callbackPath, response_type: 'code',
        scope: 'openid email ' + contactScope, state: flow.state, access_type: 'offline', prompt: 'consent',
        login_hint: settings.account, code_challenge: pkceChallenge(flow.verifier), code_challenge_method: 'S256' }).toString();
      const next = response({ url: url.toString() });
      next.cookies.set(stateCookie, sign(settings, flow), cookie(settings.secure, 600));
      return next;
    }
    if (['labels', 'label-preview', 'label-import', 'label-pull'].includes(action)) {
      if (role !== 'owner' || !settings.mongo) return response({ message: 'Only the Owner can manage label imports in the connected CRM.' }, 403);
      if (action === 'labels') return response({ ...await contactLabels(settings), dailyScheduled: dailyScheduled() });
      const payload = await readContactBody(request, 4096);
      const owner = await currentUser();
      if (owner?.role !== 'Owner') return response({ message: 'Sign in as Owner to manage this label.' }, 403);
      if (action === 'label-preview') return response(await labelAction(settings, 'preview', payload, owner.id));
      return response(await singleContactWrite(settings, () => labelAction(settings, action === 'label-import' ? 'import' : 'pull', payload, owner.id)));
    }
    if (action === 'sync') {
      const connectedWorkspace = databaseConfigured();
      // The connected workspace sends only an ID. The preview sends the full note and labeled numbers.
      const payload = await readContactBody(request, connectedWorkspace ? 4096 : 524_288);
      if (connectedWorkspace) {
        const id = (payload as { id?: unknown } | null)?.id;
        if (typeof id !== 'string') return response({ message: 'Choose a saved customer.' }, 400);
        const customer = await CustomerModel.findById(id).lean();
        if (!customer) return response({ message: 'Save this customer before syncing.' }, 404);
        if (customer.archivedAt) return response({ message: 'Restore this customer in Sweet Rascal before syncing.' }, 409);
        const business = await BusinessModel.findById('restaurant').lean();
        if (!business?.contactSync) return response({ message: 'Automatic contact sync is off in Settings.' }, 409);
        const contacts = googleContactsForGuest({ ...customer, id: customer._id });
        if (!contacts.length) return response({ message: 'Add a phone number to sync.' }, 400);
        try {
          const validated = contacts.map(contactInput);
          const phones = validated.flatMap(contact => [contact.phone, ...contact.additionalPhones.map(person => person.phone)]);
          if (new Set(phones).size !== phones.length) throw new ContactError(409, 'A phone number can only be synced once per customer.');
          const confirmedAt = await singleContactWrite(settings, async () => {
            if (!await CustomerModel.exists({ _id: id, revision: customer.revision, archivedAt: null })) {
              throw new ContactError(409, 'This customer changed. Reopen the record before syncing.');
            }
            // Recheck after taking the shared write lock: another tab or auto-sync may have finished.
            if (await CustomerModel.exists({ _id: id, revision: customer.revision, sync: 'Synced', syncConfirmedAt: { $exists: true } })) {
              return customer.syncConfirmedAt || new Date().toISOString();
            }
            const active = await labelConnection(settings);
            checkLabelLink(settings, active?.group, customer.googleLink);
            let googleLink = customer.googleLink ?? undefined;
            const visits = await customerContactVisits(id);
            let savedGoogleNote: string | undefined;
            if (!validated.some(contact => contact.id === id) && googleLink) throw new ContactError(409, 'A linked contact needs a main mobile number.');
            for (const contact of validated) {
              const primary = contact.id === id;
              const currentLink = primary ? googleLink : undefined;
              const options = primary && active ? { group: active.group, resource: currentLink?.resource,
                check: currentLink ? (person: Parameters<typeof requireCurrentGoogleContact>[0]) => requireCurrentGoogleContact(person, currentLink, contact.middleName) : undefined } : undefined;
              const composeNote = primary ? (person: Parameters<typeof requireCurrentGoogleContact>[0] | undefined, available: number) => {
                try {
                  const remote = person?.biographies?.[0]?.value ?? '';
                  const remoteManual = manualGoogleNote(remote, customer.googleHistoryNote ?? undefined);
                  const baseline = customer.googleHistoryManual ?? customer.contactNote;
                  if (person && remoteManual.trim() !== baseline.trim() && remoteManual.trim() !== customer.contactNote.trim()) {
                    throw new Error('Manual notes changed in Google. Use Settings → Sync now to review them before sending CRM changes.');
                  }
                  return composeContactNote([customer.name, customer.middleName, customer.surname].filter(Boolean).join(' '), customer.contactNote, visits, available).note;
                } catch (error) { throw new ContactError(409, error instanceof Error ? error.message : 'Review contact note size.'); }
              } : undefined;
              const result = await syncContact(settings, contact, { ...options, composeNote });
              if (primary) savedGoogleNote = result.biographies?.[0]?.value ?? '';
              if (primary && active) {
                googleLink = syncedGoogleLink(settings, active.group, result,
                  Boolean(currentLink && legacyContactFingerprint(currentLink) && contact.middleName === undefined)) ?? googleLink;
              }
            }
            const at = new Date().toISOString();
            const updated = await CustomerModel.updateOne({ _id: id, revision: customer.revision },
              { $set: { sync: 'Synced', syncConfirmedAt: at, ...(googleLink ? { googleLink } : {}), ...(savedGoogleNote !== undefined ? { googleHistoryNote: savedGoogleNote, googleHistoryManual: customer.contactNote } : {}) }, $unset: { syncIssue: 1 } });
            if (!updated.matchedCount) throw new ContactError(409, 'Customer changed during sync. Save or retry the latest details.');
            return at;
          });
          return response({ synced: true, syncConfirmedAt: confirmedAt });
        } catch (error) {
          await CustomerModel.updateOne({ _id: id, revision: customer.revision, sync: 'Sync pending' }, { $set: { sync: 'Sync pending', syncIssue: error instanceof ContactError ? error.message : 'Contact sync failed. Retry.' }, $unset: { syncConfirmedAt: 1 } });
          throw error;
        }
      }
      const input = contactInput(payload);
      await singleContactWrite(settings, () => syncContact(settings, input));
      return response({ synced: true });
    }
    return response({ message: 'Not found.' }, 404);
  } catch (error) {
    if (error instanceof ContactError) return response({ message: error.message }, error.status);
    if (error instanceof SyntaxError) return response({ message: 'Invalid contact data.' }, 400);
    return response({ message: 'Contact sync could not be completed. Try again.' }, 503);
  }
}
