import { addMonths } from 'date-fns';

/**
 * Offres Whaazz. `contacts` = clients différents servis par mois.
 * Les prix et limites affichés sont dans lib/plans.ts, côté site : garder les deux identiques.
 */
export const PLANS = {
  DECOUVERTE: { label: 'Découverte', price: 0, agents: 1, contacts: 20 },
  COMMERCE: { label: 'Commerce', price: 15000, agents: 1, contacts: 100 },
  PRO: { label: 'Pro', price: 35000, agents: 3, contacts: 300 },
  BUSINESS: { label: 'Business', price: 75000, agents: 10, contacts: 800 },
} as const;
export type PlanId = keyof typeof PLANS;

/** Durées payables d'avance et remise en %. Recopiées dans lib/plans.ts, côté site : garder les deux identiques. */
export const DURATIONS = [
  { months: 1, discount: 0 },
  { months: 3, discount: 10 },
  { months: 6, discount: 15 },
  { months: 12, discount: 20 },
] as const;

/** Limite de Genuka Pay par paiement, en FCFA. */
export const MAX_PAYMENT = 500_000;

/** Prix total pour la durée, remise déduite. null = durée non proposée. */
export const planPrice = (plan: PlanId, months: number) => {
  const duration = DURATIONS.find((d) => d.months === months);
  return duration ? Math.round((PLANS[plan].price * months * (100 - duration.discount)) / 100) : null;
};

export const isPlanId = (value: unknown): value is PlanId =>
  typeof value === 'string' && Object.hasOwn(PLANS, value);

/** Offre réellement active : une période payée terminée ramène à Découverte. */
export const currentPlan = (user: { plan: string; planUntil: Date | null }, now = new Date()) => {
  const expired = user.planUntil !== null && user.planUntil <= now;
  const id: PlanId = !expired && isPlanId(user.plan) ? user.plan : 'DECOUVERTE';
  return { id, ...PLANS[id] };
};

type UserPlan = { plan: string; planUntil: Date | null };

/**
 * Fin de période après paiement. Le temps déjà payé n'est jamais perdu : il s'ajoute tel quel à un renouvellement,
 * et sa valeur est convertie en jours quand on passe à une offre plus grande.
 */
export const extendedUntil = (user: UserPlan, plan: PlanId, months = 1, now = new Date()) => {
  const current = currentPlan(user, now);
  const left = user.planUntil && current.price > 0 ? user.planUntil.getTime() - now.getTime() : 0;
  if (left > 0 && current.id === plan) return addMonths(user.planUntil!, months);
  const credit = PLANS[plan].price > current.price ? (left * current.price) / PLANS[plan].price : 0;
  return new Date(addMonths(now, months).getTime() + credit);
};

/** On peut renouveler son offre ou en prendre une plus grande, jamais écraser une offre sans échéance ou plus grande. */
export const canBuy = (user: UserPlan, plan: PlanId, now = new Date()) => {
  const { id, price } = currentPlan(user, now);
  return PLANS[plan].price > price || (PLANS[plan].price > 0 && id === plan && user.planUntil !== null);
};

/** Mois en cours à Douala, par exemple « 2026-12 ». */
export const currentMonth = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
