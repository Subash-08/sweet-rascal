export const phoneCharacters = /^\+?[\d\s().-]+$/;

export function indianPhoneDigits(value: string) {
  return value.replace(/\D/g, '').replace(/^(0091|91|0)(?=\d{10}$)/, '');
}

// Empty input is optional. Invalid input must remain distinguishable from blank.
export function parseIndianPhone(value: string): string | undefined {
  const text = value.trim();
  if (!text) return '';
  if (text.length > 24 || !phoneCharacters.test(text)) return;
  if (text.startsWith('+') && !/^91\d{10}$/.test(text.replace(/\D/g, ''))) return;
  const digits = indianPhoneDigits(text);
  if (/^\d{10}$/.test(digits) && !/^(\d)\1{9}$/.test(digits)) return digits;
}
