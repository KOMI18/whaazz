/** Frais Genuka Pay au Cameroun (3 % + 25 FCFA), si le montant net exact n'est pas fourni. */
const estimatedNet = (amount: number) => Math.max(0, amount - Math.ceil(amount * 0.03) - 25);

/** Ce que le commerçant reçoit : le net donné par Genuka Pay pour la tentative réussie, jamais plus que le total. */
export const netReceived = (total: number, payins?: { status: string; net_amount?: number | string | null }[]) => {
  const net = Number(payins?.find((p) => p.status === 'SUCCESS')?.net_amount ?? NaN);
  return Number.isFinite(net) && net > 0 ? Math.min(Math.floor(net), total) : estimatedNet(total);
};

const DAY = 86_400_000;

/** Solde : les paiements reçus il y a moins de `holdDays` ne sont pas encore retirables (délai de Genuka Pay). */
export const computeWallet = (credits: { amount: number; at: Date }[], withdrawn: number, holdDays: number, now = Date.now()) => {
  const total = credits.reduce((sum, c) => sum + c.amount, 0) - withdrawn;
  const held = credits.filter((c) => c.at.getTime() + holdDays * DAY > now);
  const available = Math.max(0, total - held.reduce((sum, c) => sum + c.amount, 0));
  const nextRelease = held.length ? new Date(Math.min(...held.map((c) => c.at.getTime())) + holdDays * DAY) : null;
  return { total, available, held: total - available, nextRelease };
};
