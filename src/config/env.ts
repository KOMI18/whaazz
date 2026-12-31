import 'dotenv/config';

// Les créneaux ("10:00") sont saisis en heure locale : le serveur doit raisonner dans le même fuseau.
process.env.TZ ||= 'Africa/Douala';

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
};

export const JWT_SECRET = required('JWT_SECRET');
export const N8N_INTERNAL_KEY = required('N8N_INTERNAL_KEY');

/** Adresse du site, utilisée dans les liens envoyés par email. */
export const SITE_URL = process.env.SITE_URL || 'https://whaazz.invity.site';

/** Clés Genuka Pay (pk_/sk_) : sans elles, le paiement en ligne est refusé. */
export const GENUKA_PAY = {
  url: process.env.GENUKA_PAY_BASE_URL || 'https://api-pay.genuka.com',
  publicKey: process.env.GENUKA_PAY_PUBLIC_KEY ?? '',
  secretKey: process.env.GENUKA_PAY_SECRET_KEY ?? '',
  webhookSecret: process.env.GENUKA_PAY_WEBHOOK_SECRET ?? '',
};

/** Délai avant qu'un paiement client soit retirable, selon l'offre Genuka Pay : 14 jours (Free), 7 (Pro), 1 (Enterprise). */
export const PAYOUT_HOLD_DAYS = Number(process.env.PAYOUT_HOLD_DAYS ?? 14);

export const ALLOWED_ORIGINS = [
  'https://whaazz.invity.site',
  ...(process.env.ORIGIN ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  ...(process.env.NODE_ENV === 'development' ? ['http://localhost:3000'] : []),
];
