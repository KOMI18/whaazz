import prisma from '../config/prisma.js';
import type { Payment } from '../generated/prisma/client.js';
import { extendedUntil, isPlanId } from '../utils/plans.js';
import { findCollect, genukaPayEnabled, GenukaPayment, getCollect } from './genuka-pay.service.js';

export const publicPayment = { id: true, plan: true, months: true, amount: true, phone: true, status: true, failure: true, createdAt: true } as const;

/** Clôt un paiement en attente ; faux s'il l'était déjà. */
export const failPayment = async (id: string, failure: string) => {
  await prisma.payment.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'FAILED', failure, pendingFor: null } });
};

/** Paiement confirmé : l'offre est activée une seule fois, même si deux vérifications se croisent. */
const activate = (payment: Payment) => prisma.$transaction(async (tx) => {
  const { count } = await tx.payment.updateMany({
    where: { id: payment.id, status: 'PENDING' },
    data: { status: 'SUCCESS', paidAt: new Date(), pendingFor: null },
  });
  if (!count || !isPlanId(payment.plan)) return;
  const user = await tx.user.findUniqueOrThrow({ where: { id: payment.userId } });
  await tx.user.update({ where: { id: user.id }, data: { plan: payment.plan, planUntil: extendedUntil(user, payment.plan, payment.months) } });
});

/** Applique l'état donné par Genuka Pay. */
export const applyState = async (payment: Payment, state: GenukaPayment) => {
  if (state.status === 'SUCCESS') {
    if (Number(state.amount) !== payment.amount || state.currency !== 'XAF') {
      console.error(`Paiement ${payment.id} : montant reçu différent du prix, offre non activée.`);
      return failPayment(payment.id, "Montant reçu différent du prix. Écrivez à contact@invity.site.");
    }
    await activate(payment);
  } else if (['FAILED', 'EXPIRED', 'CANCELLED'].includes(state.status)) {
    await failPayment(payment.id, state.failure?.message || (state.status === 'EXPIRED' ? "Le délai de validation est dépassé." : "Le paiement a été refusé."));
  }
};

/** Demande l'état d'un paiement en attente à Genuka Pay, seule source de vérité. */
export const settle = async (payment: Payment) => {
  if (payment.trackId) return applyState(payment, await getCollect(payment.trackId));
  const found = await findCollect(payment.id);
  if (found) {
    await prisma.payment.update({ where: { id: payment.id }, data: { trackId: found.track_id } });
    return applyState(payment, found);
  }
  // Jamais arrivé chez Genuka Pay : le client peut recommencer
  if (Date.now() - payment.createdAt.getTime() > 5 * 60_000) await failPayment(payment.id, "La demande n'a pas pu être envoyée.");
};

export const settlePendingPayments = async () => {
  if (!genukaPayEnabled()) return;
  try {
    const pending = await prisma.payment.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'desc' }, take: 50 });
    for (const payment of pending) {
      await settle(payment).catch((error) => console.error(`Paiement ${payment.id} non vérifié :`, error?.message));
    }
  } catch (error) {
    console.error('Vérification des paiements impossible :', error);
  }
};
