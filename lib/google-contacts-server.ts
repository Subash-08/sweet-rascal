import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { connectDatabase, databaseConfigured } from './server/database';
import { IntegrationModel, LockModel } from './server/models';
import { googleContactBytes } from './contact-history';
import { isLocalOrigin } from './server/auth';
import { displayPhone, internationalPhone, parseContactPhone, reviewPhone, storagePhone } from './phone';

export const contactScope = 'https://www.googleapis.com/auth/contacts';
export const cookieName = 'sr_contact_access';
export const stateCookie = 'sr_contact_oauth';
export const callbackPath = '/api/google-contacts/callback';
export type ContactRole = 'owner' | 'staff';

export class ContactError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function config() {
  const origin = process.env.CONTACTS_ORIGIN?.trim();
  const { GOOGLE_CONTACTS_CLIENT_ID: clientId, GOOGLE_CONTACTS_CLIENT_SECRET: clientSecret, GOOGLE_CONTACTS_ACCOUNT: account,
    CONTACTS_OWNER_CODE: owner, CONTACTS_STAFF_CODE: staff, CONTACTS_STORAGE_KEY: rawKey } = process.env;
  if (!origin || !clientId || !clientSecret || !account || !/^[a-f\d]{64}$/i.test(rawKey ?? '')) return null;
  if (!databaseConfigured() && (!owner || !staff || owner === staff || !/^[a-f\d]{32,}$/i.test(owner) || !/^[a-f\d]{32,}$/i.test(staff))) return null;
  try {
    const url = new URL(origin);
    if ((url.origin !== origin && url.origin + '/' !== origin) ||
      !(url.protocol === 'https:' || isLocalOrigin(url))) return null;
    const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    const redis = redisUrl && redisToken && new URL(redisUrl).protocol === 'https:'
      ? { url: redisUrl, token: redisToken, key: 'sweet-rascal:contacts:' + pkceChallenge(url.origin) } : undefined;
    return { origin: url.origin, clientId, clientSecret, account: account.trim().toLowerCase(), owner: owner || '', staff: staff || '',
      key: Buffer.from(rawKey!, 'hex'), secure: url.protocol === 'https:',
      redis, mongo: databaseConfigured(), integrationKey: 'google-contacts:' + pkceChallenge(url.origin),
      storageReady: databaseConfigured() || Boolean(redis) || !(process.env.VERCEL === '1' || redisUrl || redisToken),
      tokenFile: resolve(/* turbopackIgnore: true */ process.env.CONTACTS_TOKEN_FILE || '.sweet-rascal/google-contacts.enc') };
  } catch { return null; }
}
export type Config = NonNullable<ReturnType<typeof config>>;

export function matchSecret(a: string, b: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}
export function sign(c: Config, data: object) {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return payload + '.' + createHmac('sha256', c.key).update('sr-contacts:' + payload).digest('base64url');
}
export function verify<T>(c: Config, raw?: string): T | undefined {
  const [payload, mac, extra] = (raw ?? '').split('.');
  if (!payload || !mac || extra !== undefined || !matchSecret(mac, createHmac('sha256', c.key).update('sr-contacts:' + payload).digest('base64url'))) return;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof data.exp === 'number' && data.exp > Date.now()) return data as T;
  } catch { /* Invalid cookie. */ }
}
export function randomValue() { return randomBytes(32).toString('base64url'); }
export function pkceChallenge(verifier: string) { return createHash('sha256').update(verifier).digest('base64url'); }

type Connection = { account: string; clientId: string; refresh: string };
async function redisCommand<T>(redis: NonNullable<Config['redis']>, command: (string | number)[]): Promise<T> {
  try {
    const response = await fetch(redis.url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + redis.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(command), cache: 'no-store', signal: AbortSignal.timeout(5_000),
    });
    const data = response.ok ? await response.json() : null;
    if (data && !data.error && 'result' in data) return data.result as T;
  } catch { /* Keep storage credentials and provider errors on the server. */ }
  throw new ContactError(503, 'Google Contacts storage is unavailable. Try again.');
}
function decodeConnection(c: Config, stored?: string | null): Connection | null {
  if (!stored) return null;
  try {
    const [iv, tag, bytes] = stored.split('.');
    const decrypt = createDecipheriv('aes-256-gcm', c.key, Buffer.from(iv, 'base64url'));
    decrypt.setAuthTag(Buffer.from(tag, 'base64url'));
    const value = JSON.parse(Buffer.concat([decrypt.update(Buffer.from(bytes, 'base64url')), decrypt.final()]).toString()) as Connection;
    return value.account === c.account && value.clientId === c.clientId && value.refresh ? value : null;
  } catch { return null; }
}
export async function connection(c: Config) {
  if (c.mongo) await connectDatabase();
  const stored = c.mongo
    ? (await IntegrationModel.findById(c.integrationKey).select('encrypted').lean())?.encrypted
    : c.redis
    ? await redisCommand<string | null>(c.redis, ['GET', c.redis.key])
    : await readFile(c.tokenFile, 'utf8').catch(() => null);
  return decodeConnection(c, stored);
}

export const googleContactScope = (c: Config) => pkceChallenge(c.integrationKey + '|' + c.account);

export function activeContactLabel(c: Config, record?: { labelScope?: string | null; labelGroup?: string | null; lastLabelSync?: string | null } | null) {
  if (record?.labelScope !== googleContactScope(c) || !record.labelGroup) return undefined;
  return { group: record.labelGroup, lastSync: record.lastLabelSync ?? undefined };
}

export async function googleContactStatus(c: Config, includeLabel: boolean) {
  if (!includeLabel || !c.mongo) return { connected: Boolean(await connection(c)) };
  await connectDatabase();
  const record = await IntegrationModel.findById(c.integrationKey).select('encrypted labelScope labelGroup lastLabelSync').lean();
  const connected = Boolean(decodeConnection(c, record?.encrypted));
  return { connected, active: connected ? activeContactLabel(c, record) : undefined };
}
export async function saveConnection(c: Config, refresh: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', c.key, iv);
  const value = Buffer.concat([cipher.update(JSON.stringify({ account: c.account, clientId: c.clientId, refresh })), cipher.final()]);
  const encrypted = [iv, cipher.getAuthTag(), value].map(part => part.toString('base64url')).join('.');
  if (c.mongo) {
    await connectDatabase();
    await IntegrationModel.updateOne({ _id: c.integrationKey }, { $set: { encrypted } }, { upsert: true, runValidators: true });
    return;
  }
  if (c.redis) {
    if (await redisCommand(c.redis, ['SET', c.redis.key, encrypted]) !== 'OK') {
      throw new ContactError(503, 'Could not save the Google Contacts connection.');
    }
    return;
  }
  await mkdir(dirname(c.tokenFile), { recursive: true, mode: 0o700 });
  const temp = c.tokenFile + '.' + randomValue();
  await writeFile(temp, encrypted, { mode: 0o600, flag: 'wx' });
  try { await rename(temp, c.tokenFile); } finally { await unlink(temp).catch(() => {}); }
}

async function google<T>(url: string, init: RequestInit, fail: (status: number) => ContactError): Promise<T> {
  let response: Response;
  try { response = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10_000) }); }
  catch { throw new ContactError(503, 'Google could not be reached. Retry contact sync.'); }
  if (!response.ok) throw fail(response.status);
  return response.json();
}
type Tokens = { access_token: string; refresh_token?: string; scope: string };
export function token(c: Config, fields: Record<string, string>) {
  return google<Tokens>('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ ...fields, client_id: c.clientId, client_secret: c.clientSecret }),
  }, status => status === 400 || status === 401
    ? new ContactError(409, 'Google authorization needs attention. Ask the owner to reconnect in Settings.')
    : new ContactError(503, 'Google could not authorize the connection. Try again.'));
}
export function identity(access: string) {
  return google<{ email?: string; email_verified?: boolean }>('https://openidconnect.googleapis.com/v1/userinfo',
    { headers: { Authorization: 'Bearer ' + access } }, () => new ContactError(403, 'Could not verify the Google account.'));
}

export type GooglePerson = {
  resourceName: string; metadata?: { sources?: unknown[] }; clientData?: { key: string; value: string }[];
  names?: { displayName?: string; givenName?: string; familyName?: string; middleName?: string; honorificPrefix?: string; honorificSuffix?: string }[];
  phoneNumbers?: { value: string; canonicalForm?: string; type?: string; metadata?: { primary?: boolean } }[];
  biographies?: { value: string }[];
  memberships?: { contactGroupMembership?: { contactGroupResourceName?: string } }[];
};
type Contact = { id: string; name: string; middleName?: string; surname?: string; phone: string; note: string; additionalPhones: { name: string; phone: string }[] };
export const marker = 'sweet_rascal_contact_id';
const phoneMarker = 'sweet_rascal_managed_phones';
const fields = 'metadata,names,phoneNumbers,clientData,biographies';

export function googleNameParts(names?: GooglePerson['names']) {
  const primary = names?.[0];
  const given = primary?.givenName?.trim() ?? '';
  const middle = primary?.middleName?.trim() ?? '';
  const family = primary?.familyName?.trim() ?? '';
  return { name: given || middle || family || primary?.displayName?.trim() || '',
    middleName: given ? middle : '', surname: given || middle ? family : '' };
}

export function normalPhone(value: string) {
  return parseContactPhone(value) ?? '';
}
const googlePhoneKey = (phone: { value: string; canonicalForm?: string }) => storagePhone(reviewPhone(phone.value, false, phone.canonicalForm)) ?? '';
export function contactInput(raw: unknown): Contact {
  const value = raw as Partial<Contact> | null;
  if (!value || typeof value.id !== 'string' || !/^(guest|companion)-[a-f\d-]{36}$/i.test(value.id) ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 120 ||
      typeof value.phone !== 'string' || !normalPhone(value.phone) ||
      typeof value.note !== 'string') throw new ContactError(400, 'Enter a name and valid mobile number.');
  if (value.surname !== undefined && (typeof value.surname !== 'string' || value.surname.trim().length > 120)) {
    throw new ContactError(400, 'Surname must be 120 characters or fewer.');
  }
  if (value.middleName !== undefined && (typeof value.middleName !== 'string' || value.middleName.trim().length > 120)) {
    throw new ContactError(400, 'Middle name must be 120 characters or fewer.');
  }
  const additionalPhones = value.additionalPhones ?? [];
  if (!Array.isArray(additionalPhones) || additionalPhones.length > 10 || additionalPhones.some(item =>
    !item || typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 120 ||
    typeof item.phone !== 'string' || !normalPhone(item.phone))) {
    throw new ContactError(400, 'Enter a name and valid mobile number for each additional contact.');
  }
  const phone = normalPhone(value.phone);
  const normalized = additionalPhones.map(item => ({ name: item.name.trim(), phone: normalPhone(item.phone) }));
  if (new Set([phone, ...normalized.map(item => item.phone)]).size !== normalized.length + 1) {
    throw new ContactError(409, 'Use each mobile number only once in a Google contact.');
  }
  return { id: value.id, name: value.name.trim(), middleName: value.middleName?.trim(), surname: value.surname?.trim(), phone, note: value.note.trim(), additionalPhones: normalized };
}

let tail: Promise<unknown> = Promise.resolve();
export function serial<T>(action: () => Promise<T>) {
  const result = tail.then(action);
  tail = result.catch(() => {});
  return result;
}
export async function singleContactWrite<T>(c: Config, action: () => Promise<T>) {
  if (c.mongo) {
    await connectDatabase();
    const owner = randomValue();
    const now = new Date();
    try {
      await LockModel.findOneAndUpdate({ _id: c.integrationKey, expiresAt: { $lte: now } },
        { $set: { owner, expiresAt: new Date(Date.now() + 90_000) } }, { upsert: true });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 11000) {
        throw new ContactError(409, 'Another contact is syncing. Retry in a moment.');
      }
      throw error;
    }
    try { return await action(); }
    finally { await LockModel.deleteOne({ _id: c.integrationKey, owner }).catch(() => {}); }
  }
  if (!c.redis) return serial(action);
  const key = c.redis.key + ':lock';
  const owner = randomValue();
  if (await redisCommand(c.redis, ['SET', key, owner, 'NX', 'EX', 90]) !== 'OK') {
    throw new ContactError(409, 'Another contact is syncing. Please retry in a moment.');
  }
  try { return await action(); }
  finally {
    const release = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";
    await redisCommand(c.redis, ['EVAL', release, 1, key, owner]).catch(() => {});
  }
}
export async function googleContactClient(c: Config) {
  const linked = await connection(c);
  if (!linked) throw new ContactError(409, 'Ask the owner to connect Google Contacts in Settings.');
  const tokens = await token(c, { grant_type: 'refresh_token', refresh_token: linked.refresh });
  return <T>(endpoint: string, method = 'GET', body?: object) =>
    google<T>('https://people.googleapis.com/v1/' + endpoint, {
      method, headers: { Authorization: 'Bearer ' + tokens.access_token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }, status => {
      if (status === 401 || status === 403) return new ContactError(409, 'Google Contacts permission is unavailable. Ask the owner to reconnect in Settings.');
      if (status === 429) return new ContactError(429, 'Google Contacts is receiving too many requests. Wait a minute, then retry.');
      if (status === 400 || status === 409 || status === 412) return new ContactError(409, 'Google rejected the update. The contact may have changed or contain unsupported details. Open it in Google Contacts, review it, then retry.');
      return new ContactError(503, 'Google Contacts could not complete the request. Retry shortly.');
    });
}

export async function syncContact(c: Config, input: Contact, options?: {
  resource?: string; group?: string; check?: (person: GooglePerson) => void; composeNote?: (person: GooglePerson | undefined, availableBytes: number) => string;
}) {
  const call = await googleContactClient(c);
  const requestedFields = options ? fields + ',memberships' : fields;
  let pageToken = '';
  let match: GooglePerson | undefined;
  const duplicates = new Map<string, { number: string; name: string }>();
  const requestedPhones = new Set([input.phone, ...input.additionalPhones.map(item => item.phone)]);
  for (let page = 0; ; page++) {
    if (page === 50) throw new ContactError(503, 'The Google address book is too large for this pilot.');
    const params = new URLSearchParams({ personFields: requestedFields, pageSize: '1000', sources: 'READ_SOURCE_TYPE_CONTACT' });
    if (pageToken) params.set('pageToken', pageToken);
    const result = await call<{ connections?: GooglePerson[]; nextPageToken?: string }>('people/me/connections?' + params);
    for (const person of result.connections ?? []) {
      if (options?.resource ? person.resourceName === options.resource : person.clientData?.some(item => item.key === marker && item.value === input.id)) {
        if (match && match.resourceName !== person.resourceName) throw new ContactError(409, 'More than one Google contact is linked. Review the address book before retrying.');
        match = person;
      }
      for (const phone of person.phoneNumbers ?? []) {
        const number = googlePhoneKey(phone);
        if (requestedPhones.has(number) && !duplicates.has(person.resourceName)) {
          const name = person.names?.[0]?.displayName || person.names?.[0]?.givenName || 'an existing contact';
          duplicates.set(person.resourceName, { number, name: name.slice(0, 120) });
        }
      }
    }
    if (!result.nextPageToken) break;
    pageToken = result.nextPageToken;
  }
  if (options?.resource && !match) throw new ContactError(409, 'The linked Google contact is missing. Review the label in Settings.');
  if (match && options?.group && !match.memberships?.some(item => item.contactGroupMembership?.contactGroupResourceName === options.group)) {
    throw new ContactError(409, 'This Google contact is outside the selected label.');
  }
  if (match && options?.composeNote) {
    const sizeFields = fields + ',memberships,addresses,emailAddresses,organizations,urls,userDefined,birthdays,events,relations,interests,skills,nicknames,occupations,locations';
    match = await call<GooglePerson>(match.resourceName + '?personFields=' + sizeFields);
  }
  if (match) options?.check?.(match);
  const conflict = [...duplicates].find(([id]) => id !== match?.resourceName)?.[1];
  if (conflict) {
    const label = conflict.number === input.phone ? 'Main number' :
      input.additionalPhones.find(person => person.phone === conflict.number)?.name || 'Additional number';
    throw new ContactError(409, label + ' (' + displayPhone(conflict.number) + ') already exists in Google Contacts under ' +
      conflict.name + '. Open that Google contact and review the shared number, then retry.');
  }
  const managedMarker = { key: phoneMarker, value: [...requestedPhones].join(',') };
  const preservedPhones = match?.phoneNumbers ?? [];
  const originalByNumber = new Map(preservedPhones.map(phone => [googlePhoneKey(phone), phone.value]));
  const previousManaged = new Set(match?.clientData?.find(item => item.key === phoneMarker)?.value.split(',') ??
    preservedPhones.slice(0, 1).map(googlePhoneKey));
  const extraPhones = preservedPhones.filter(phone => {
    const number = googlePhoneKey(phone);
    return !number || !requestedPhones.has(number) && !previousManaged.has(number);
  }).map(({ value, type }) => ({ value, type }));
  const { givenName, familyName, middleName, honorificPrefix, honorificSuffix } = match?.names?.[0] ?? {};
  const previousName = googleNameParts(match?.names);
  const keepGoogleNameFields = !givenName?.trim() && Boolean(middleName?.trim() || familyName?.trim()) &&
    previousName.name === input.name && (input.middleName ?? '') === previousName.middleName &&
    (input.surname ?? previousName.surname) === previousName.surname;
  const managed = { names: [keepGoogleNameFields ? { givenName, familyName, middleName, honorificPrefix, honorificSuffix }
    : { givenName: input.name, familyName: input.surname ?? familyName, middleName: input.middleName ?? middleName, honorificPrefix, honorificSuffix }],
    phoneNumbers: [{ value: originalByNumber.get(input.phone) ?? internationalPhone(input.phone),
      type: reviewPhone(input.phone, true).type === 'Mobile' ? 'mobile' : 'other' },
      ...input.additionalPhones.map(item => ({ value: originalByNumber.get(item.phone) ?? internationalPhone(item.phone), type: item.name })), ...extraPhones],
    biographies: input.note ? [{ value: input.note, contentType: 'TEXT_PLAIN' }] : [] };
  const overhead = Buffer.byteLength(JSON.stringify({ ...match, ...managed, biographies: [] }), 'utf8') + 8192;
  const available = Math.max(0, googleContactBytes - overhead);
  const note = options?.composeNote ? options.composeNote(match, available) : input.note;
  if (Buffer.byteLength(note, 'utf8') > available) throw new ContactError(409, 'The note exceeds Google contact space. It remains saved in CRM.');
  managed.biographies = note ? [{ value: note, contentType: 'TEXT_PLAIN' }] : [];
  if (match) {
    if (!/^people\/[a-z\d_-]+$/i.test(match.resourceName) || !match.metadata?.sources?.length) throw new ContactError(409, 'The linked Google contact needs review.');
    return await call<GooglePerson>(match.resourceName + ':updateContact?updatePersonFields=names,phoneNumbers,biographies,clientData&personFields=' + requestedFields, 'PATCH',
      { ...managed, clientData: [...(match.clientData ?? []).filter(item => item.key !== phoneMarker && item.key !== marker),
        { key: marker, value: input.id }, managedMarker],
        resourceName: match.resourceName, metadata: { sources: match.metadata.sources } });
  } else {
    const memberships = options?.group ? [{ contactGroupMembership: { contactGroupResourceName: options.group } }] : undefined;
    return await call<GooglePerson>('people:createContact?personFields=' + requestedFields, 'POST', { ...managed, memberships, clientData: [{ key: marker, value: input.id }, managedMarker] });
  }
}
