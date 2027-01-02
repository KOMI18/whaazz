import { Request, Response } from 'express';
import prisma from '../config/prisma.js';
import { canPayOnline, openCheckout, settleOrder } from '../services/order-payment.service.js';

const include = {
  user: { select: { name: true, onlinePayments: true, suspendedAt: true } },
  items: { select: { quantity: true, product: { select: { name: true } } } },
} as const;
const find = (token: unknown) => prisma.order.findUnique({ where: { payToken: String(token) }, include });
type Found = NonNullable<Awaited<ReturnType<typeof find>>>;
const shopName = async (order: Found) =>
  (order.agentId && (await prisma.agent.findFirst({ where: { id: order.agentId, userId: order.userId } }))?.businessName) || order.user.name || 'Votre vendeur';

/** Page de paiement, ouverte par le client sans compte : ni téléphone, ni adresse, ni nom. */
export const getOrderToPay = async (req: Request, res: Response) => {
  let order = await find(req.params.token);
  if (!order) return res.status(404).json({ error: "Ce lien de paiement n'existe pas." });
  if (order.checkoutToken && !order.paidOnlineAt) {
    await settleOrder(order).catch((error) => console.error('Commande non vérifiée :', error?.message));
    order = (await find(req.params.token))!;
  }
  res.set('Cache-Control', 'no-store').json({
    id: order.id, status: order.status, paid: Boolean(order.paidOnlineAt) || order.status === 'PAID' || order.status === 'SHIPPED',
    total: order.totalAmount, shop: await shopName(order), payable: order.status === 'PENDING' && canPayOnline(order.user, order.totalAmount),
    items: order.items.map((i) => ({ name: i.product.name, quantity: i.quantity })),
  });
};

export const payOrder = async (req: Request, res: Response) => {
  const order = await find(req.params.token);
  if (!order) return res.status(404).json({ error: "Ce lien de paiement n'existe pas." });
  if (order.status !== 'PENDING' || order.paidOnlineAt) return res.status(409).json({ error: "Cette commande n'est plus à payer. Actualisez la page." });
  if (!canPayOnline(order.user, order.totalAmount)) return res.status(409).json({ error: "Le paiement en ligne n'est plus proposé. Contactez le vendeur." });
  try {
    const url = await openCheckout(order, `Commande n° ${order.id}, ${await shopName(order)}`);
    if (!url) return res.status(409).json({ error: "Cette commande n'est plus à payer. Actualisez la page." });
    res.json({ url });
  } catch (error: any) {
    console.error(`Commande ${order.id}, page de paiement :`, error?.response?.status ?? '', error?.message);
    res.status(502).json({ error: "La page de paiement ne s'ouvre pas. Réessayez dans un instant." });
  }
};
