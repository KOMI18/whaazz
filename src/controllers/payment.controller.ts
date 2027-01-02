import axios from 'axios';
import { Request, Response } from 'express';
import { GENUKA_PAY, SITE_URL } from '../config/env.js';
import prisma from '../config/prisma.js';
import { genukaPayEnabled, startCollect, validWebhookSignature } from '../services/genuka-pay.service.js';
import { applyState, failPayment, publicPayment, settle } from '../services/payment.service.js';
import { settleOrder } from '../services/order-payment.service.js';
import { toE164 } from '../utils/phone.js';
import { canBuy, isPlanId, MAX_PAYMENT, planPrice, PLANS } from '../utils/plans.js';

export const payPlan = async (req: Request, res: Response) => {
  const { plan, months = 1 } = req.body ?? {};
  if (!isPlanId(plan) || PLANS[plan].price === 0) return res.status(400).json({ error: "Offre inconnue." });
  const amount = planPrice(plan, months);
  if (amount === null) return res.status(400).json({ error: "Choisissez une durée de 1, 3, 6 ou 12 mois." });
  if (amount > MAX_PAYMENT) return res.status(400).json({ error: "Ce montant dépasse la limite d'un paiement Mobile Money. Écrivez à contact@invity.site." });
  const phone = toE164(req.body.phone);
  if (!phone) return res.status(400).json({ error: "Entrez un numéro MTN ou Orange du Cameroun, par exemple 6XX XX XX XX." });
  if (!genukaPayEnabled()) return res.status(503).json({ error: "Le paiement en ligne est indisponible pour le moment." });

  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! } });
  if (!canBuy(user, plan)) return res.status(409).json({ error: "Votre offre actuelle est déjà égale ou supérieure." });

  let payment;
  try {
    payment = await prisma.payment.create({ data: { userId: user.id, plan, months, amount, phone, pendingFor: user.id } });
  } catch (error: any) {
    if (error?.code !== 'P2002') throw error;
    return res.status(409).json({ error: "Un paiement est déjà en attente. Validez-le sur votre téléphone ou patientez quelques minutes." });
  }

  let token: string | null = null;
  let redirectUrl: string | null = null;
  try {
    const state = await startCollect({
      amount: payment.amount, currency: 'XAF', payer_phone: phone, external_id: payment.id,
      return_url: `${SITE_URL}/dashboard/parametres`,
      metadata: { description: `Whaazz, offre ${PLANS[plan].label}, ${months} mois`, country: 'CM' },
    });
    token = state.payment_token ?? null;
    redirectUrl = state.redirect_url ?? null;
    payment = await prisma.payment.update({ where: { id: payment.id }, data: { trackId: state.track_id } });
    await applyState(payment, state);
  } catch (error: any) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    console.error(`Paiement ${payment.id} :`, status ?? '', error?.message);
    // Refus net : rien n'a été débité. Sinon (coupure, erreur 5xx) l'état est inconnu : il reste en attente et sera vérifié.
    if (status && status < 500) {
      await failPayment(payment.id, "La demande de paiement a été refusée.");
      return res.status(502).json({ error: "Le paiement n'a pas pu être lancé. Vérifiez le numéro puis réessayez." });
    }
  }
  const fresh = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id }, select: publicPayment });
  res.status(201).json({ ...fresh, token, redirectUrl });
};

export const getPayment = async (req: Request, res: Response) => {
  const where = { id: String(req.params.id), userId: req.userId! };
  const payment = await prisma.payment.findFirst({ where });
  if (!payment) return res.status(404).json({ error: "Paiement introuvable." });
  if (payment.status === 'PENDING') {
    await settle(payment).catch((error) => console.error(`Paiement ${payment.id} non vérifié :`, error?.message));
  }
  res.json(await prisma.payment.findFirst({ where, select: publicPayment }));
};

/** Genuka Pay prévient qu'un paiement a changé. Son état est redemandé à l'API : le contenu reçu ne fait jamais foi. */
export const genukaWebhook = async (req: Request, res: Response) => {
  if (!validWebhookSignature(GENUKA_PAY.webhookSecret, req.rawBody, req.headers['signature'])) {
    return res.status(401).json({ error: "Signature invalide." });
  }
  res.json({ received: true });
  const { data } = req.body ?? {};
  // Lien de paiement d'une commande
  if (data?.metadata?.source === 'whaazz' && data.metadata.order_id) {
    const orderId = Number(data.metadata.order_id);
    if (!Number.isInteger(orderId)) return;
    try {
      const order = await prisma.order.findUnique({ where: { id: orderId } });
      if (order) await settleOrder(order);
    } catch (error: any) {
      console.error(`Webhook, commande ${orderId} non vérifiée :`, error?.message);
    }
    return;
  }
  const id = data?.metadata?.external_id ?? data?.idempotency_key ?? data?.external_id;
  if (typeof id !== 'string') return;
  try {
    // Le compte est partagé avec d'autres sites : leurs paiements sont inconnus ici, donc ignorés
    const payment = await prisma.payment.findFirst({ where: { id, status: 'PENDING' } });
    if (payment) await settle(payment);
  } catch (error: any) {
    console.error(`Webhook, paiement ${id} non vérifié :`, error?.message);
  }
};
