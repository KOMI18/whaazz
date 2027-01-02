import axios from 'axios';
import { PAYOUT_HOLD_DAYS } from '../config/env.js';
import prisma from '../config/prisma.js';
import type { Payout, Prisma } from '../generated/prisma/client.js';
import { computeWallet } from '../utils/wallet.js';
import { createPayout, genukaPayEnabled, GenukaPayout, getPayout } from './genuka-pay.service.js';

export const RELEASED = ['FAILED', 'CANCELLED']; // l'argent revient dans le solde

export const readWallet = async (userId: string, db: Prisma.TransactionClient = prisma) => {
  const orders = await db.order.findMany({ where: { userId, paidOnlineAt: { not: null } }, select: { netAmount: true, paidOnlineAt: true } });
  const payouts = await db.payout.aggregate({ where: { userId, status: { notIn: RELEASED } }, _sum: { amount: true } });
  return computeWallet(orders.map((o) => ({ amount: o.netAmount ?? 0, at: o.paidOnlineAt! })), payouts._sum.amount ?? 0, PAYOUT_HOLD_DAYS);
};

/** Réserve la somme dans le solde. null = solde insuffisant. Les demandes d'un même compte passent une par une. */
export const reservePayout = (userId: string, data: { amount: number; phone: string; operator: string; holder: string }) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const { available } = await readWallet(userId, tx);
    return data.amount > available ? null : tx.payout.create({ data: { ...data, userId } });
  });

const OPEN = ['REQUESTED', 'AWAITING_APPROVAL', 'PROCESSING'];

export const applyPayout = async (payout: Payout, state: GenukaPayout) => {
  const final = ['SUCCESS', ...RELEASED].includes(state.status);
  if (!final && !OPEN.includes(state.status)) return console.error(`Retrait ${payout.id} : état inconnu ${state.status}`);
  await prisma.payout.updateMany({
    where: { id: payout.id, status: { in: OPEN } },
    data: {
      status: state.status, genukaId: state.id, completedAt: final ? new Date() : null,
      failure: RELEASED.includes(state.status) ? state.rejection_reason || state.failure?.message || "Le retrait n'a pas abouti." : null,
    },
  });
};

/**
 * Envoie la demande à Genuka Pay. external_id sert de clé d'idempotence : la renvoyer ne crée jamais un second retrait.
 * Refus net : la somme est rendue. Réponse perdue : elle reste réservée et la demande est renvoyée plus tard.
 */
export const sendPayout = async (payout: Payout): Promise<'sent' | 'refused' | 'unknown'> => {
  const [firstName = '', ...rest] = payout.holder.split(/\s+/);
  try {
    await applyPayout(payout, await createPayout({
      amount: payout.amount, currency: 'XAF', country: 'CM', recipient_phone: payout.phone, operator_code: payout.operator,
      recipient_first_name: firstName, recipient_last_name: rest.join(' ') || firstName,
      external_id: payout.id, description: 'Whaazz, retrait commerçant', metadata: { source: 'whaazz' },
    }));
    return 'sent';
  } catch (error: any) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    console.error(`Retrait ${payout.id} :`, status ?? '', error?.response?.data?.message ?? error?.message);
    if (![400, 401, 403, 404, 422].includes(status ?? 0)) return 'unknown';
    await prisma.payout.updateMany({ where: { id: payout.id, status: 'REQUESTED' }, data: { status: 'FAILED', failure: "Refusé par le service de paiement.", completedAt: new Date() } });
    return 'refused';
  }
};

/** Genuka Pay ne prévient pas des changements d'état d'un retrait : on les relit. */
export const settlePayouts = async () => {
  if (!genukaPayEnabled()) return;
  try {
    for (const payout of await prisma.payout.findMany({ where: { status: { in: OPEN } }, orderBy: { createdAt: 'asc' }, take: 50 })) {
      try {
        if (payout.genukaId) await applyPayout(payout, await getPayout(payout.genukaId));
        else if (Date.now() - payout.createdAt.getTime() > 60_000) await sendPayout(payout);
      } catch (error: any) {
        console.error(`Retrait ${payout.id} non vérifié :`, error?.message);
      }
    }
  } catch (error) {
    console.error('Vérification des retraits impossible :', error);
  }
};
