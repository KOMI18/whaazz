import bcrypt from 'bcrypt';
import { Request, Response } from 'express';
import prisma from '../config/prisma.js';
import { genukaPayEnabled } from '../services/genuka-pay.service.js';
import { readWallet, reservePayout, sendPayout } from '../services/wallet.service.js';
import { PAYOUT_HOLD_DAYS } from '../config/env.js';
import { toE164 } from '../utils/phone.js';

const MIN_PAYOUT = 500;
const publicPayout = { id: true, amount: true, phone: true, operator: true, status: true, failure: true, createdAt: true } as const;

export const getWallet = async (req: Request, res: Response) => {
  const userId = req.userId!;
  const [user, wallet, payouts, credits] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    readWallet(userId),
    prisma.payout.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20, select: publicPayout }),
    prisma.order.findMany({ where: { userId, paidOnlineAt: { not: null } }, orderBy: { paidOnlineAt: 'desc' }, take: 20, select: { id: true, totalAmount: true, netAmount: true, paidOnlineAt: true, customer_name: true, status: true } }),
  ]);
  res.json({ ...wallet, onlinePayments: user.onlinePayments, holdDays: PAYOUT_HOLD_DAYS, minPayout: MIN_PAYOUT, payouts, credits });
};

export const setOnlinePayments = async (req: Request, res: Response) => {
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: "Demande invalide." });
  const { onlinePayments } = await prisma.user.update({ where: { id: req.userId! }, data: { onlinePayments: req.body.enabled } });
  res.json({ onlinePayments });
};

export const requestPayout = async (req: Request, res: Response) => {
  const { amount, operator, holder, password } = req.body ?? {};
  const phone = toE164(req.body?.phone);
  if (!Number.isInteger(amount) || amount < MIN_PAYOUT) return res.status(400).json({ error: `Le retrait minimum est de ${MIN_PAYOUT} FCFA.` });
  if (amount > 500_000) return res.status(400).json({ error: "Le retrait maximum est de 500 000 FCFA par demande." });
  if (!phone) return res.status(400).json({ error: "Entrez un numéro MTN ou Orange du Cameroun, par exemple 6XX XX XX XX." });
  if (operator !== 'ORANGE_MONEY' && operator !== 'MTN_MOMO') return res.status(400).json({ error: "Choisissez Orange Money ou MTN MoMo." });
  if (typeof holder !== 'string' || holder.trim().length < 3 || holder.length > 100) return res.status(400).json({ error: "Entrez le nom du titulaire du numéro." });
  // Une session laissée ouverte ne suffit pas pour sortir de l'argent
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! } });
  if (typeof password !== 'string' || !(await bcrypt.compare(password, user.password))) return res.status(400).json({ error: "Le mot de passe est incorrect." });
  if (!genukaPayEnabled()) return res.status(503).json({ error: "Les retraits sont indisponibles pour le moment." });

  const payout = await reservePayout(user.id, { amount, phone, operator, holder: holder.trim() });
  if (!payout) return res.status(409).json({ error: "Votre solde disponible est insuffisant." });
  if ((await sendPayout(payout)) === 'refused') {
    return res.status(502).json({ error: "Le retrait n'est pas possible pour le moment. Votre solde est intact. Réessayez plus tard ou écrivez à contact@invity.site." });
  }
  res.status(201).json(await prisma.payout.findUniqueOrThrow({ where: { id: payout.id }, select: publicPayout }));
};
