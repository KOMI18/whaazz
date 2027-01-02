import axios from 'axios';
import { SITE_URL } from '../config/env.js';
import prisma from '../config/prisma.js';
import type { Order } from '../generated/prisma/client.js';
import { netReceived } from '../utils/wallet.js';
import { EvolutionService } from './evolution.service.js';
import { Checkout, createCheckout, genukaPayEnabled, getCheckout } from './genuka-pay.service.js';

const SESSION_MINUTES = 30;
const OPEN = ['CREATED', 'INITIATED', 'PROCESSING', 'FAILED']; // FAILED : le client peut réessayer sur la même page

/** Limites de Genuka Pay par paiement, en FCFA. */
export const canPayOnline = (user: { onlinePayments: boolean; suspendedAt: Date | null }, total: number) =>
  user.onlinePayments && !user.suspendedAt && genukaPayEnabled() && total >= 100 && total <= 500_000;

export const payLink = (order: Pick<Order, 'payToken'>) => `${SITE_URL}/payer/${order.payToken}`;

const confirmToCustomer = async (order: Order) => {
  if (!order.agentId || !order.customerPhone) return;
  const agent = await prisma.agent.findFirst({ where: { id: order.agentId, userId: order.userId } });
  if (!agent) return;
  await EvolutionService.sendText(agent.instanceName, order.customerPhone,
    `Paiement reçu ✅ Votre commande n° ${order.id} est confirmée. Merci !`);
};

/** Paiement en ligne reçu : ajouté au solde du commerçant et annoncé au client une seule fois. */
const markPaid = async (order: Order, state: Checkout) => {
  const { count } = await prisma.order.updateMany({
    where: { id: order.id, paidOnlineAt: null },
    data: { paidOnlineAt: new Date(), paymentRef: state.token, netAmount: netReceived(order.totalAmount, state.payins) },
  });
  if (!count) return;
  // Une commande annulée entre-temps le reste : le commerçant voit qu'elle a été payée et doit rembourser
  const confirmed = await prisma.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'PAID' } });
  if (confirmed.count) await confirmToCustomer(order).catch((error) => console.error(`Commande ${order.id} payée, message non envoyé :`, error?.message));
};

/** Demande à Genuka Pay, seule source de vérité, si la commande a été payée. Renvoie l'état de la page en cours. */
export const settleOrder = async (order: Order): Promise<Checkout | null> => {
  if (!order.checkoutToken || order.paidOnlineAt) return null;
  try {
    const state = await getCheckout(order.checkoutToken);
    if (state.status === 'SUCCESS') {
      if (Number(state.amount) === order.totalAmount && state.currency === 'XAF') await markPaid(order, state);
      else console.error(`Commande ${order.id} : montant payé différent du total, à vérifier.`);
    }
    return state;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null;
    throw error;
  }
};

/** Adresse de la page Genuka Pay ; réutilise celle en cours pour ne jamais faire payer deux fois. null = plus rien à payer. */
export const openCheckout = async (order: Order, label: string): Promise<string | null> => {
  const current = await settleOrder(order);
  if (current?.status === 'SUCCESS') return null;
  const inFlight = current && ['INITIATED', 'PROCESSING'].includes(current.status);
  const valid = current && OPEN.includes(current.status) && new Date(current.expires_at).getTime() > Date.now() + 60_000;
  if (order.checkoutUrl && (valid || inFlight)) return order.checkoutUrl;

  const link = payLink(order);
  const created = await createCheckout({
    amount: order.totalAmount, currency: 'XAF', description: label.slice(0, 255), return_url: link, cancel_url: link,
    expires_at: new Date(Date.now() + SESSION_MINUTES * 60_000).toISOString(),
    metadata: { source: 'whaazz', order_id: String(order.id) },
  });
  // Deux clics simultanés : seule la première page créée est donnée au client
  const { count } = await prisma.order.updateMany({
    where: { id: order.id, checkoutToken: order.checkoutToken, status: 'PENDING' },
    data: { checkoutToken: created.token, checkoutUrl: created.urls.checkout, checkoutAt: new Date() },
  });
  if (count) return created.urls.checkout;
  const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
  return fresh.status === 'PENDING' ? fresh.checkoutUrl : null;
};

/** Prend en compte les paiements des clients qui ne reviennent pas sur la page. */
export const settlePendingOrders = async () => {
  if (!genukaPayEnabled()) return;
  try {
    const orders = await prisma.order.findMany({
      where: { checkoutToken: { not: null }, paidOnlineAt: null, checkoutAt: { gt: new Date(Date.now() - 2 * 3600_000) } },
      orderBy: { checkoutAt: 'desc' }, take: 50,
    });
    for (const order of orders) {
      await settleOrder(order).catch((error) => console.error(`Commande ${order.id} non vérifiée :`, error?.message));
    }
  } catch (error) {
    console.error('Vérification des commandes impossible :', error);
  }
};
