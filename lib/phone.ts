import parsePhoneNumber from 'libphonenumber-js/max';

export const phoneCharacters = /^\+?[\d\s().-]+$/;
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

export type PhoneReview = {
  original: string; country: string; callingCode: string; type: 'Mobile' | 'Landline' | 'Unknown';
  international: string; local: string; status: 'Valid' | 'Invalid' | 'Needs Verification'; remarks: string;
};

/** Manual entry is India-local unless the user supplies an international prefix.
 * Imported numbers without a trusted calling code need human review. */
export function reviewPhone(original: string, allowIndianLocal = false, canonical?: string): PhoneReview {
  const result: PhoneReview = { original, country: '', callingCode: '', type: 'Unknown', international: '', local: '', status: 'Needs Verification', remarks: '' };
  const raw = original.trim();
  if (!raw) return { ...result, remarks: 'Missing phone number.' };
  if (raw.length > 64 || !phoneCharacters.test(raw)) return { ...result, status: 'Invalid', remarks: 'Contains unsupported characters or an extension. Review the original number.' };
  const internationalInput = raw.startsWith('+') ? raw : raw.startsWith('00') ? '+' + raw.slice(2) : undefined;
  const trusted = canonical?.trim().startsWith('+') ? canonical.trim() : undefined;
  if (!internationalInput && !trusted && !allowIndianLocal) return { ...result, remarks: 'Country calling code is missing. Confirm the country in Google Contacts.' };
  const parsed = parsePhoneNumber(internationalInput ?? trusted ?? raw, { defaultCountry: allowIndianLocal ? 'IN' : undefined, extract: false });
  if (!parsed) return { ...result, remarks: 'Could not identify the country or complete number.' };
  const kind = parsed.getType();
  result.country = parsed.country ? regionNames.of(parsed.country) ?? parsed.country : parsed.isNonGeographic() ? 'Non-geographic' : '';
  result.callingCode = '+' + parsed.countryCallingCode;
  result.type = kind === 'MOBILE' ? 'Mobile' : kind === 'FIXED_LINE' ? 'Landline' : 'Unknown';
  result.international = parsed.number;
  result.local = parsed.formatNational();
  if (!parsed.isPossible()) return { ...result, status: 'Invalid', remarks: 'Length does not match the numbering plan.' };
  if (!parsed.isValid()) return { ...result, status: 'Invalid', remarks: 'Number does not match the numbering plan.' };
  if (!result.country) return { ...result, remarks: 'The calling code is shared and the country could not be confirmed.' };
  return { ...result, status: 'Valid' };
}

export function storagePhone(review: PhoneReview) {
  if (review.status !== 'Valid') return undefined;
  // Existing India records use national digits as their indexed key.
  return review.callingCode === '+91' ? review.international.slice(3) : review.international;
}

export function parseContactPhone(value: string): string | undefined {
  return value.trim() ? storagePhone(reviewPhone(value, true)) : '';
}

export function displayPhone(value: string) {
  if (!value) return '';
  const reviewed = reviewPhone(value, true);
  if (reviewed.status === 'Valid') return parsePhoneNumber(reviewed.international)?.formatInternational() ?? value;
  return value;
}

export function internationalPhone(value: string) {
  const reviewed = reviewPhone(value, true);
  return reviewed.status === 'Valid' ? reviewed.international : '';
}

export const phoneHelp = 'Enter a valid phone number. For numbers outside India, include the country code with +.';
