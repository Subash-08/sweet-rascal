import type { Page, Role } from './demo';

export const accessPresets = ['staff', 'billing', 'full'] as const;
export type AccessPreset = typeof accessPresets[number];

export const accessOptions = {
  staff: { label: 'Staff', description: 'Dining, orders, guest contacts, checkout and adding dishes.' },
  billing: { label: 'Billing', description: 'Checkout, bill history, payments, refunds, corrections, price adjustments and customer contacts.' },
  full: { label: 'Manager', description: 'Owner-level operations, including billing, reports, settings, Google Contacts and staff management.' },
} satisfies Record<AccessPreset, { label: string; description: string }>;

export const billingPages: readonly Page[] = ['Overview', 'Dining tables', 'Orders', 'Billing desk', 'Room guest food', 'Room booking', 'Bills', 'Payments', 'Customers', 'My profile'];

export type AccountAccess = { role: Role; access: AccessPreset; roleName: string; primaryOwner: boolean };

export function canManageBilling(role: Role, access?: AccessPreset) {
  return role === 'Owner' || access === 'billing';
}

export function accountAccess(storedRole: string, preset?: string | null, roleName?: string | null): AccountAccess {
  const primaryOwner = storedRole === 'Owner';
  const access = primaryOwner || preset === 'full' ? 'full' : preset === 'billing' ? 'billing' : 'staff';
  return { role: access === 'full' ? 'Owner' : 'Staff', access, primaryOwner,
    roleName: primaryOwner ? 'Owner' : roleName?.trim() || accessOptions[access].label };
}

export function canManageAccount(actor: AccountAccess, target: AccountAccess) {
  return actor.access === 'full' && !target.primaryOwner && (actor.primaryOwner || target.access !== 'full');
}
