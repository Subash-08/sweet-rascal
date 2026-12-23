import { customerPhonePattern, internationalPhone } from '../phone';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function customerSearch(query: string) {
  const phonePattern = customerPhonePattern(query);
  const sortKey: 'phone' | 'nameKey' = phonePattern ? 'phone' : 'nameKey';
  const filter = query ? phonePattern
    ? { $or: ['phone', 'phoneOriginal', 'companions.phone', 'companions.phoneOriginal'].map(field => ({ [field]: { $regex: phonePattern } })) }
    : { $or: ['nameKey', 'name', 'middleName', 'surname'].map(field => ({
      [field]: { $regex: '(?:^|[^\\p{L}\\p{N}])' + query.split(/\s+/).map(escapeRegex).join('\\s+'), $options: 'i' },
    })) } : {};
  return { sortKey, filter };
}

export function customerDuplicatePhone(phone: string) {
  const pattern = customerPhonePattern(internationalPhone(phone));
  return { $or: ['phone', 'phoneOriginal'].map(field => ({
    [field]: pattern ? { $regex: pattern + '\\s*$' } : phone,
  })) };
}
