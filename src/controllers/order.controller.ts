import { Request, Response } from 'express';
import { customAlphabet } from 'nanoid';
import prisma from '../config/prisma.js';
import { canPayOnline, payLink, settleOrder } from '../services/order-payment.service.js';

// Minuscules et chiffres : WhatsApp met en italique ce qui est entouré de « _ »
const newPayToken = customAlphabet('abcdefghijkmnpqrstuvwxyz23456789', 18);

const ORDER_STATUSES = ['PENDING', 'PAID', 'SHIPPED', 'CANCELLED'];

export const createOrder = async (req: Request, res: Response) => {
  try {
    const { customerPhone, location , customer_name, agentId } = req.body ?? {};
    // n8n précise le commerçant ; un utilisateur ne commande que pour son propre compte
    const userId = req.isSystem ? req.body?.userId : req.userId;
    const productId = Number(req.body?.productId);
    const quantity = Number(req.body?.quantity ?? 1);

    if (typeof userId !== 'string' || !userId || !Number.isInteger(productId)) {
      return res.status(400).json({ error: "userId et productId sont requis." });
    }
    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ error: "Quantité invalide." });
    }
    
    const product = await prisma.product.findFirst({ where: { id: productId , userId} });
    if (!product) return res.status(404).json({ error: "Produit non trouvé" });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const agent = typeof agentId === 'string' ? await prisma.agent.findFirst({ where: { id: agentId, userId } }) : null;
    const order = await prisma.$transaction(async (tx) => {
      // Décrément conditionnel : deux commandes simultanées ne peuvent pas vendre le même article
      const reserved = await tx.product.updateMany({
        where: { id: product.id, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } }
      });
      if (reserved.count === 0) return null;

      return tx.order.create({
        data: {
          customerPhone,
          totalAmount: product.price * quantity,
          status: 'PENDING',
          location,
          customer_name,
          userId,
          agentId: agent?.id ?? null,
          payToken: canPayOnline(user, product.price * quantity) ? newPayToken() : null,
          stockReserved: true,
          items: {
            create: {
              productId: product.id,
              quantity,
              price: product.price
            }
          }
        }
      });
    });

    if (!order) {
      return res.status(409).json({ error: `Stock insuffisant : il reste ${product.stock} article(s).` });
    }

    res.status(201).json({
      message: "Commande créée avec succès",
      orderId: order.id,
      total: order.totalAmount,
      ...(order.payToken && { paymentLink: payLink(order) })
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de l'enregistrement de la commande."  });
  }
};

export const getAllOrders = async (req: Request, res: Response) => {
  try {
    const orders = await prisma.order.findMany({
      where:{
        userId: req.userId!
      },
      include: {
        items: {
          include: {
            product: {
              select: {
                name: true 
              }
            }
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    res.status(200).json(orders);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la récupération des commandes." });
  }
};

export const updateOrderStatus = async (req: Request, res: Response) => {
  const id = Number(req.params.orderId);
  const status = req.body?.status;
  if (!Number.isInteger(id) || !ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: "Statut invalide." });
  }

  const result = await prisma.$transaction(async (tx) => {
    // Une commande annulée est définitive : son stock a déjà été remis en vente
    const updated = await tx.order.updateMany({
      where: { id, userId: req.userId!, status: { not: 'CANCELLED' } },
      data: { status }
    });
    if (updated.count === 0) return null;

    const order = await tx.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
    if (status === 'CANCELLED' && order.stockReserved) {
      for (const item of order.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } }
        });
      }
      await tx.order.update({ where: { id }, data: { stockReserved: false } });
    }
    return { id, status };
  });

  if (!result) return res.status(404).json({ error: "Commande introuvable ou déjà annulée." });
  res.json(result);
};

export const checkPaymentStatus = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.orderId);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "Commande invalide." });

    // n8n précise le commerçant : un client ne doit pas pouvoir consulter la commande d'un autre commerce
    const userId = req.isSystem ? req.query.userId : req.userId;
    if (typeof userId !== 'string' || !userId) return res.status(400).json({ error: "userId est requis." });

    let order = await prisma.order.findFirst({ where: { id, userId }, include: { user: true } });
    if (!order) return res.status(404).json({ error: "Commande introuvable" });
    if (order.checkoutToken && !order.paidOnlineAt) {
      await settleOrder(order).catch((error) => console.error(`Commande ${id} non vérifiée :`, error?.message));
      order = await prisma.order.findUniqueOrThrow({ where: { id }, include: { user: true } });
    }

    res.json({
      orderId: req.params.orderId,
      status: order.status,
      isPaid: order.status === 'PAID' || order.status === 'SHIPPED',
      ...(order.status === 'PENDING' && order.payToken && canPayOnline(order.user, order.totalAmount) && { paymentLink: payLink(order) })
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la vérification." });
  }
};
