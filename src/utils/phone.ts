/** Numéro camerounais au format international, sinon null. */
export const toE164 = (value: unknown) => {
  const local = String(value ?? '').replace(/\D/g, '').replace(/^(00)?237/, '');
  return /^6\d{8}$/.test(local) ? `+237${local}` : null;
};
