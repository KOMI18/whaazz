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

export const ALLOWED_ORIGINS = [
  'https://whaazz.invity.site',
  ...(process.env.ORIGIN ?? '').split(',').map((o) => o.trim()).filter(Boolean),
  ...(process.env.NODE_ENV === 'development' ? ['http://localhost:3000'] : []),
];
