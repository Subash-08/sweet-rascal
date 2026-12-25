import { createHash, randomUUID } from 'node:crypto';
import { activeContactLabel, ContactError, googleContactClient, googleContactScope, googleNameParts, marker, sign, verify, type Config, type GooglePerson } from '../google-contacts-server';
import { companionGoogleMode, contactFullName, type Guest } from '../demo';
import { manualGoogleNote } from '../contact-history';
import { reviewPhone, storagePhone, type PhoneReview } from '../phone';
import { CustomerModel, IntegrationModel } from './models';
import { transaction } from './operations';
import type { AnyBulkWriteOperation } from 'mongoose';

const limit = 2000;
const googleFields = 'metadata,names,phoneNumbers,biographies,clientData,memberships';
const resourcePattern = /^people\/[\w-]+$/;
const groupPattern = /^contactGroups\/[\w-]+$/;
type Group = { resourceName: string; name: string; groupType: string; memberCount: number; memberResourceNames?: string[] };
type Link = { scope: string; group: string; resource: string; fingerprint: string };
type ContactFields = { name: string; middleName: string; surname: string; phone: string; phoneOriginal?: string; contactNote: string; extra: { name: string; phone: string; phoneOriginal?: string }[] };
type PreviewTicket = { exp: number; scope: string; group: string; digest: string };
type Review = { resource: string; name: string; phone: string; status: 'ready' | 'linked' | 'review' | 'archived'; issue?: string; phones?: PhoneReview[] };

const fingerprint = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const legacyContactFingerprint = (link: Link) => !link.fingerprint.startsWith('v2:');

function contactFingerprint({ name, middleName, surname, phone, contactNote, extra }: ContactFields, legacy = false) {
  const fields = [name, surname, phone, contactNote, extra.map(({ name, phone }) => ({ name, phone })).sort((a, b) => a.phone.localeCompare(b.phone))];
  return legacy ? fingerprint(fields) : 'v2:' + fingerprint([...fields, middleName]);
}

function customerFingerprint(customer: Pick<Guest, 'name' | 'middleName' | 'surname' | 'phone' | 'companions'> & { contactNote?: string | null; googleHistoryNote?: string | null; googleHistoryManual?: string | null }, legacy = false) {
  return contactFingerprint({ name: customer.name, middleName: customer.middleName ?? '', surname: customer.surname ?? '', phone: customer.phone,
    contactNote: customer.googleHistoryNote && customer.contactNote === customer.googleHistoryManual
      ? customer.googleHistoryNote : customer.contactNote ?? '', extra: customer.companions.filter(person => companionGoogleMode(person) === 'grouped')
      .map(({ name, phone }) => ({ name, phone })) }, legacy);
}

const reviewPersonPhones = (person?: GooglePerson) => person?.phoneNumbers?.length
  ? person.phoneNumbers.map(number => reviewPhone(number.value || number.canonicalForm || '', false, number.canonicalForm))
  : [reviewPhone('')];

function readPerson(person: GooglePerson, checks = reviewPersonPhones(person)): ContactFields | string {
  const { name, middleName, surname } = googleNameParts(person.names);
  const contactNote = person.biographies?.[0]?.value?.trim() ?? '';
  if (!name || [name, middleName, surname].some(part => part.length > 120)) return 'Review the name fields in Google Contacts.';
  const numbers = person.phoneNumbers ?? [];
  const primary = numbers.findIndex(number => number.metadata?.primary);
  const phones = checks.map(storagePhone);
  const issue = checks.find(check => check.status !== 'Valid');
  if (issue) return issue.remarks;
  if (new Set(phones).size !== phones.length) return 'This contact repeats the same phone number.';
  if (numbers.length > 11) return 'This contact has more than 10 additional phone numbers.';
  const main = primary < 0 ? 0 : primary;
  const extra = numbers.flatMap((number, index) => index === main ? [] : [{ name: (number.type?.trim() || 'Phone').slice(0, 120), phone: phones[index]!, phoneOriginal: number.value }]);
  return { name, middleName, surname, phone: phones[main]!, phoneOriginal: numbers[main].value, contactNote, extra };
}

const linkFor = (config: Config, group: string, resource: string, data: ContactFields, legacy = false): Link =>
  ({ scope: googleContactScope(config), group, resource, fingerprint: contactFingerprint(data, legacy) });

export async function labelConnection(config: Config) {
  const record = await IntegrationModel.findById(config.integrationKey).select('labelScope labelGroup lastLabelSync').lean();
  return activeContactLabel(config, record);
}

export function requireCurrentGoogleContact(person: GooglePerson, link: Link, proposedMiddleName?: string) {
  const data = readPerson(person);
  const legacy = legacyContactFingerprint(link);
  if (typeof data === 'string' || contactFingerprint(data, legacy) !== link.fingerprint ||
    (legacy && data.middleName && proposedMiddleName !== undefined && data.middleName !== proposedMiddleName)) {
    throw new ContactError(409, 'This contact changed in Google. Open Settings → Google Contacts → Sync now to review it.');
  }
}

export function syncedGoogleLink(config: Config, group: string, person: GooglePerson, legacy = false) {
  const data = readPerson(person);
  if (typeof data === 'string' || !resourcePattern.test(person.resourceName)) return undefined;
  return linkFor(config, group, person.resourceName, data, legacy);
}

export function checkLabelLink(config: Config, active: string | undefined, link: Link | undefined | null) {
  if (link && (link.scope !== googleContactScope(config) || link.group !== active)) {
    throw new ContactError(409, 'This customer belongs to a different Google label or account. Review the selection in Settings.');
  }
}

export async function contactLabels(config: Config) {
  const call = await googleContactClient(config);
  const labels: Pick<Group, 'resourceName' | 'name' | 'memberCount'>[] = [];
  let pageToken = '';
  do {
    const query = new URLSearchParams({ pageSize: '1000' });
    if (pageToken) query.set('pageToken', pageToken);
    const result = await call<{ contactGroups?: Group[]; nextPageToken?: string }>('contactGroups?' + query);
    for (const group of result.contactGroups ?? []) {
      if (group.groupType === 'USER_CONTACT_GROUP') labels.push({ resourceName: group.resourceName, name: group.name, memberCount: group.memberCount ?? 0 });
    }
    pageToken = result.nextPageToken ?? '';
  } while (pageToken);
  return { labels: labels.sort((a, b) => a.name.localeCompare(b.name)), active: await labelConnection(config) };
}

async function reviewLabel(config: Config, group: string) {
  const call = await googleContactClient(config);
  const label = await call<Group>(group + '?maxMembers=' + limit + '&groupFields=name,groupType,memberCount');
  if (label.groupType !== 'USER_CONTACT_GROUP') throw new ContactError(400, 'Choose a label you created in Google Contacts.');
  const resources = [...new Set(label.memberResourceNames ?? [])].sort();
  if (resources.length !== (label.memberCount ?? 0) || resources.some(resource => !resourcePattern.test(resource))) {
    throw new ContactError(409, 'Google did not return every member of this label. Try again or use a label with at most 2,000 contacts.');
  }
  const people = new Map<string, GooglePerson>();
  const batches = Array.from({ length: Math.ceil(resources.length / 100) }, (_, index) => resources.slice(index * 100, (index + 1) * 100));
  for (let index = 0; index < batches.length; index += 4) {
    const results = await Promise.all(batches.slice(index, index + 4).map(async batch => {
      const query = new URLSearchParams({ personFields: googleFields, sources: 'READ_SOURCE_TYPE_CONTACT' });
      for (const resource of batch) query.append('resourceNames', resource);
      return call<{ responses?: { requestedResourceName: string; person?: GooglePerson }[] }>('people:batchGet?' + query);
    }));
    for (const result of results) for (const row of result.responses ?? []) {
      if (row.person?.resourceName === row.requestedResourceName) people.set(row.requestedResourceName, row.person);
    }
  }
  const scope = googleContactScope(config);
  const candidates = resources.map(resource => {
    const person = people.get(resource);
    const markerId = person?.clientData?.find(item => item.key === marker)?.value;
    const checks = reviewPersonPhones(person);
    const data = person ? readPerson(person, checks) : 'Google could not load this contact. Try again.';
    return { resource, markerId, data, checks, name: typeof data === 'string' ? person?.names?.[0]?.displayName ?? 'Google contact' : contactFullName(data) };
  });
  const phoneCounts = new Map<string, number>();
  const allPhones = new Set<string>();
  for (const { checks } of candidates) {
    const phones = new Set(checks.map(storagePhone).filter((phone): phone is string => Boolean(phone)));
    for (const phone of phones) {
      allPhones.add(phone);
      phoneCounts.set(phone, (phoneCounts.get(phone) ?? 0) + 1);
    }
  }
  const values = [...allPhones];
  const customers = await CustomerModel.find({ $or: [{ 'googleLink.scope': scope, 'googleLink.group': group },
    { 'googleLink.scope': scope, 'googleLink.resource': { $in: resources } },
    { _id: { $in: candidates.flatMap(item => item.markerId?.startsWith('guest-') ? [item.markerId] : []) } },
    { phone: { $in: values } }, { 'companions.phone': { $in: values } }] })
    .select('_id name middleName surname phone contactNote companions googleLink googleHistoryNote googleHistoryManual sync revision archivedAt').lean();
  const byGoogle = new Map(customers.filter(row => row.googleLink?.scope === scope).map(row => [row.googleLink!.resource, row]));
  const byId = new Map(customers.map(row => [row._id, row]));
  const byPhone = new Map<string, Set<string>>();
  for (const row of customers) for (const phone of [row.phone, ...row.companions.map(person => person.phone)]) {
    if (!phone) continue;
    if (!byPhone.has(phone)) byPhone.set(phone, new Set());
    byPhone.get(phone)!.add(row._id);
  }
  const entries = candidates.map(candidate => {
    const { resource, name, markerId, data, checks } = candidate;
    const linked = byGoogle.get(resource);
    const existing = linked ?? (markerId ? byId.get(markerId) : undefined);
    const failure = (issue: string) => ({ resource, name, phone: typeof data === 'string' ? '' : data.phone, status: 'review' as const, issue, phones: checks });
    let row: Review;
    if (existing?.archivedAt) row = { resource, name, phone: existing.phone, status: 'archived', issue: 'Archived in Sweet Rascal.' };
    else if (markerId?.startsWith('companion-')) row = failure('Already managed as an additional contact in Sweet Rascal.');
    else if (typeof data === 'string') row = failure(data);
    else if (existing?.googleLink && (existing.googleLink.scope !== scope || existing.googleLink.resource !== resource)) row = failure('This CRM customer is linked to another Google contact.');
    else {
      const phones = [data.phone, ...data.extra.map(item => item.phone)];
      if (phones.some(phone => [...(byPhone.get(phone) ?? [])].some(id => id !== existing?._id && byId.get(id)?.archivedAt))) {
        row = failure('This number belongs to an archived CRM customer. Restore that customer before linking it.');
      } else if (phones.some(phone => (phoneCounts.get(phone) ?? 0) > 1 || [...(byPhone.get(phone) ?? [])].some(id => id !== existing?._id))) {
        row = failure('A phone number is shared with another contact. Review the match before importing.');
      } else if (existing && existing.googleLink?.group !== group &&
        customerFingerprint(existing, existing.middleName == null) !== contactFingerprint(data, existing.middleName == null)) {
        row = failure('An existing CRM customer has different contact details. Review before linking.');
      } else row = { resource, name, phone: data.phone, status: existing?.googleLink?.group === group ? 'linked' : 'ready' };
    }
    return { row, data, existing, checks };
  });
  function phoneReport() {
    return entries.flatMap(({ row, existing, checks }) => {
      const keys = checks.map(storagePhone);
      return checks.map((check, index) => {
        const key = keys[index];
        const duplicate = key && (keys.filter(phone => phone === key).length > 1 || (phoneCounts.get(key) ?? 0) > 1 ||
          [...(byPhone.get(key) ?? [])].some(id => id !== existing?._id));
        return [row.name, check.original, check.country, check.callingCode, check.type, check.international, check.local, check.status,
          !key ? 'Not checked' : duplicate ? 'Duplicate' : 'No duplicate found',
          [...new Set([check.remarks, row.issue, 'Operator not verified'].filter(Boolean))].join(' · ')];
      });
    });
  }
  return { label, entries, customers, phoneReport };
}

export async function labelAction(config: Config, action: 'preview' | 'import' | 'pull', payload: unknown, actor: string) {
  const value = payload as { group?: unknown; ticket?: unknown; report?: unknown } | null;
  const active = await labelConnection(config);
  const group = action === 'pull' ? active?.group : value?.group;
  if (typeof group !== 'string' || !groupPattern.test(group)) throw new ContactError(400, 'Choose a Google Contacts label first.');
  const scope = googleContactScope(config);
  const reviewed = await reviewLabel(config, group);
  const { entries, label, customers } = reviewed;
  const ready = entries.filter(entry => entry.row.status === 'ready');
  const digest = fingerprint(ready.map(({ row, data, existing }) => [row.resource, data, existing?._id, existing?.revision]));
  if (action === 'preview') return {
    name: label.name, ready: ready.length, linked: entries.filter(entry => entry.row.status === 'linked').length,
    archived: entries.filter(entry => entry.row.status === 'archived').length,
    rows: entries.filter(entry => entry.row.status === 'review').map(entry => entry.row),
    ...(value?.report === true ? { phoneReport: reviewed.phoneReport() } : {}),
    ticket: sign(config, { scope, group, digest, exp: Date.now() + 600_000 }),
  };
  let changed = 0;
  const issues: Review[] = [];
  const now = new Date().toISOString();
  if (action === 'import') {
    const ticket = verify<PreviewTicket>(config, typeof value?.ticket === 'string' ? value.ticket : undefined);
    if (!ticket || ticket.group !== group || ticket.scope !== scope || ticket.digest !== digest) {
      throw new ContactError(409, 'The preview expired or contacts changed. Preview the label again before importing.');
    }
  }
  const relevant = action === 'import' ? ready : entries.filter(entry => entry.existing?.googleLink?.group === group && entry.row.status !== 'archived');
  const staged = [];
  for (const { row, data, existing } of relevant) {
    if (row.status === 'review' || typeof data === 'string') { issues.push(row); continue; }
    const link = linkFor(config, group, row.resource, data);
    if (action === 'pull' && existing?.googleLink?.fingerprint === link.fingerprint) continue;
    const oldLink = existing?.googleLink;
    const legacy = oldLink ? legacyContactFingerprint(oldLink) : false;
    if (action === 'pull' && existing && (customerFingerprint(existing, legacy) !== oldLink?.fingerprint ||
      (legacy && existing.middleName != null && existing.middleName !== data.middleName)) && customerFingerprint(existing) !== link.fingerprint) {
      issues.push({ ...row, status: 'review', issue: 'Both Google and Sweet Rascal have edits. Compare them before saving either version.' });
      continue;
    }
    const remoteNote = data.contactNote;
    let manualNote = remoteNote;
    try { manualNote = manualGoogleNote(remoteNote, existing?.googleHistoryNote ?? undefined); }
    catch (error) { issues.push({ ...row, status: 'review', issue: error instanceof Error ? error.message : 'Review the Google note.' }); continue; }
    const { extra, ...fields } = { ...data, contactNote: manualNote };
    const companions = [...(existing?.companions ?? []).filter(person => companionGoogleMode(person) !== 'grouped'),
      ...extra.map(person => ({ ...person, id: existing?.companions.find(old => companionGoogleMode(old) === 'grouped' && old.phone === person.phone)?.id ?? 'companion-' + randomUUID(), googleMode: 'grouped' as const }))];
    if (companions.length > 10) { issues.push({ ...row, status: 'review', issue: 'This update would exceed the CRM’s 10 additional contacts.' }); continue; }
    const values = { ...fields, companions, nameKey: contactFullName(fields).toLocaleLowerCase('en-IN'), sync: existing?.sync === 'Sync pending' ? 'Sync pending' as const : 'Synced' as const, syncConfirmedAt: existing?.sync === 'Sync pending' ? undefined : now, googleLink: link,
      ...(existing?.googleHistoryNote ? { googleHistoryNote: remoteNote, googleHistoryManual: manualNote } : {}), changedBy: actor };
    staged.push({ row, existing, values });
  }
  // Serial per-contact saves add a network round trip for every row. Check
  // current revisions and phone conflicts once per batch, then write together.
  for (let start = 0; start < staged.length; start += 100) {
    const batch = staged.slice(start, start + 100);
    const result = await transaction(async session => {
      const ids = batch.flatMap(item => item.existing ? [item.existing._id] : []);
      const phones = [...new Set(batch.flatMap(({ values }) => [values.phone, ...values.companions.map(person => person.phone)]).filter(Boolean))];
      const latest = await CustomerModel.find({ $or: [{ _id: { $in: ids } }, { phone: { $in: phones } }, { 'companions.phone': { $in: phones } }] })
        .select('_id phone companions.phone revision archivedAt').session(session).lean();
      const byId = new Map(latest.map(item => [item._id, item]));
      const byPhone = new Map<string, Set<string>>();
      for (const item of latest) for (const phone of [item.phone, ...item.companions.map(person => person.phone)]) {
        if (!byPhone.has(phone)) byPhone.set(phone, new Set());
        byPhone.get(phone)!.add(item._id);
      }
      const operations: AnyBulkWriteOperation<{ _id: string; [field: string]: unknown }>[] = [];
      const issues: Review[] = [];
      for (const { row, existing, values } of batch) {
        const current = existing && byId.get(existing._id);
        const occupied = [values.phone, ...values.companions.map(person => person.phone)].some(phone => [...(byPhone.get(phone) ?? [])].some(id => id !== existing?._id));
        if (occupied || existing && (!current || current.archivedAt || current.revision !== existing.revision)) {
          issues.push({ ...row, status: 'review', issue: 'The CRM contact or phone match changed during sync. Preview again.' });
          continue;
        }
        operations.push(existing ? { updateOne: {
          filter: { _id: existing._id, revision: existing.revision, archivedAt: null },
          update: { $set: values, $unset: { syncIssue: 1 }, $inc: { revision: 1 } },
        } } : { insertOne: { document: { ...values, _id: 'guest-' + randomUUID(), assigned: 'Owner' } } });
      }
      if (!operations.length) return { changed: 0, issues };
      const written = await CustomerModel.bulkWrite(operations, { session });
      if (written.insertedCount + written.matchedCount !== operations.length) {
        throw new ContactError(409, 'Some contacts changed during this batch. Preview the label again to continue.');
      }
      return { changed: operations.length, issues };
    }, 'customer-writes');
    changed += result.changed;
    issues.push(...result.issues);
  }
  if (action === 'pull') {
    const members = new Set(entries.map(entry => entry.row.resource));
    for (const customer of customers) if (!customer.archivedAt && customer.googleLink?.scope === scope && customer.googleLink.group === group && !members.has(customer.googleLink.resource)) {
      issues.push({ resource: customer.googleLink.resource!, name: contactFullName(customer), phone: customer.phone,
        status: 'review', issue: 'This contact was removed from the label or deleted in Google. The CRM record was kept.' });
    }
  }
  await IntegrationModel.updateOne({ _id: config.integrationKey }, { $set: { labelScope: scope, labelGroup: group, lastLabelSync: now } });
  return { group, changed, pending: action === 'pull' ? ready.length : 0, issues, lastSync: now };
}
