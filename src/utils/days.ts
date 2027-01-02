const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Jour à Douala, par exemple « 2026-12-31 ». */
export const dayOf = (date = new Date()) => format.format(date);

/** Les `count` derniers jours à Douala, aujourd'hui compris, du plus ancien au plus récent. */
export const lastDays = (count: number, now = new Date()) => {
  const today = new Date(`${dayOf(now)}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, i) => new Date(today - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10));
};
