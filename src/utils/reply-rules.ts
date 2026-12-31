const REPLY_MODES = ['ALL', 'ONLY', 'EXCEPT', 'PAUSED'];
const MAX_CONTACTS = 500;

export const isReplyMode = (value: unknown): value is string => REPLY_MODES.includes(value as string);

/** Numéros en chiffres, sans doublon ; null si l'un d'eux est invalide. */
export const cleanContacts = (value: unknown): string[] | null => {
  if (!Array.isArray(value) || value.length > MAX_CONTACTS) return null;
  const numbers = value.map((v) => String(v).replace(/\D/g, '').replace(/^00/, ''));
  if (numbers.some((n) => n.length < 8 || n.length > 15)) return null;
  return [...new Set(numbers)];
};

// Un numéro saisi sans indicatif (6XX XX XX XX) désigne le même contact que 237 6XX XX XX XX
const sameContact = (saved: string, phone: string) => phone.endsWith(saved) || saved.endsWith(phone);

export const shouldReply = (mode: string, contacts: string[], phone: string): boolean => {
  if (mode === 'PAUSED') return false;
  if (mode === 'ALL') return true;
  // Expéditeur inconnu : dans le doute, on ne répond pas
  if (phone.length < 8) return false;
  const listed = contacts.some((c) => sameContact(c, phone));
  return mode === 'ONLY' ? listed : !listed;
};
