/**
 * Offres Whaazz. `contacts` = clients différents servis par mois.
 * Les prix et limites affichés sont dans lib/plans.ts, côté site : garder les deux identiques.
 */
export const PLANS = {
  DECOUVERTE: { label: 'Découverte', agents: 1, contacts: 20 },
  COMMERCE: { label: 'Commerce', agents: 1, contacts: 100 },
  PRO: { label: 'Pro', agents: 3, contacts: 300 },
  BUSINESS: { label: 'Business', agents: 10, contacts: 800 },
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

/** Mois en cours à Douala, par exemple « 2026-12 ». */
export const currentMonth = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
