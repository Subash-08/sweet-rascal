import { z } from 'zod';
import { companionGoogleMode, contactNoteMaxLength } from '../demo';
import { parseContactPhone, phoneHelp } from '../phone';

export const mobileNumberInput = z.string().transform((value, ctx) => {
  const phone = parseContactPhone(value);
  if (phone !== undefined) return phone;
  ctx.addIssue({ code: 'custom', message: phoneHelp });
  return z.NEVER;
});
const phone = mobileNumberInput;
export const accountEmailInput = z.string().trim().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).toLowerCase();
const id = z.string().regex(/^(guest|companion)-[a-f\d-]{36}$/i);
const surname = z.string().trim().max(120).optional();
export const customerInput = z.object({
  id, name: z.string().trim().min(1).max(120), middleName: z.string().trim().max(120).optional(), surname, phone, phoneOriginal: z.string().max(64).optional(),
  notes: z.string().max(2000).default(''), contactNote: z.string().max(contactNoteMaxLength, 'Phone contact note must be 10,000 characters or fewer.').default(''),
  companions: z.array(z.object({ id, name: z.string().trim().min(1).max(120), surname, phone: phone.refine(Boolean), phoneOriginal: z.string().max(64).optional(), saveToGoogle: z.boolean().optional(),
    googleMode: z.enum(['grouped', 'separate', 'none']).optional() })).max(10).default([]),
  revision: z.number().int().nonnegative().optional(),
}).refine(value => Boolean(value.phone) || !value.companions.some(person => companionGoogleMode(person) === 'grouped'),
  'Enter the customer’s main mobile number to add numbers to their Google contact.');
export const businessInput = z.object({
  name: z.string().trim().min(1).max(120), address: z.string().trim().min(1).max(500),
  phone: z.string().trim().min(1).max(24), gstin: z.string().trim().max(15),
  footer: z.string().max(240), taxRate: z.number().min(0).max(50).multipleOf(.005),
  staffDiscountLimit: z.number().min(0).max(100).multipleOf(.01).optional(), contactSync: z.boolean(),
  revision: z.number().int().nonnegative(),
});
