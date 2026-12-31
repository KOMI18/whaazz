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

export const isPlanId = (value: unknown): value is PlanId =>
  typeof value === 'string' && Object.hasOwn(PLANS, value);

/** Offre réellement active : une période payée terminée ramène à Découverte. */
export const currentPlan = (user: { plan: string; planUntil: Date | null }, now = new Date()) => {
  const expired = user.planUntil !== null && user.planUntil <= now;
  const id: PlanId = !expired && isPlanId(user.plan) ? user.plan : 'DECOUVERTE';
  return { id, ...PLANS[id] };
};

type UserPlan = { plan: string; planUntil: Date | null };

/** Fin de période après paiement : un renouvellement en avance s'ajoute à la période en cours. */
export const extendedUntil = (user: UserPlan, plan: PlanId, months = 1, now = new Date()) =>
  addMonths(user.plan === plan && user.planUntil && user.planUntil > now ? user.planUntil : now, months);

/** On peut renouveler son offre ou en prendre une plus grande, jamais écraser une offre sans échéance ou plus grande. */
export const canBuy = (user: UserPlan, plan: PlanId, now = new Date()) => {
  const { id, price } = currentPlan(user, now);
  return PLANS[plan].price > price || (PLANS[plan].price > 0 && id === plan && user.planUntil !== null);
};

/** Mois en cours à Douala, par exemple « 2026-12 ». */
export const currentMonth = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
