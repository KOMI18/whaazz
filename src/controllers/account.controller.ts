import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import prisma from '../config/prisma.js';
import { currentMonth, currentPlan } from '../utils/plans.js';
import { startSession } from '../utils/session.js';
import { publicPayment } from '../services/payment.service.js';
import { MODULES } from './auth.controller.js';

export const getAccount = async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId! }, include: { _count: { select: { agents: true } } } });
  if (!user) return res.status(404).json({ error: "Compte introuvable." });
  const contacts = await prisma.monthlyContact.count({ where: { userId: user.id, month: currentMonth() } });
  const payments = await prisma.payment.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10, select: publicPayment });
  const { id, agents, contacts: maxContacts } = currentPlan(user);
  res.json({
    name: user.name, email: user.email, module: user.modules,
    plan: id, planUntil: id === user.plan ? user.planUntil : null,
    payments,
    usage: { agents: user._count.agents, contacts },
    limits: { agents, contacts: maxContacts },
  });
};

export const updateAccount = async (req: Request, res: Response) => {
  const { name, modules } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 100) {
    return res.status(400).json({ error: "Entrez votre nom (100 caractères maximum)." });
  }
  if (!Array.isArray(modules) || !modules.some((m) => m === 'salling_product' || m === 'booking_management')) {
    return res.status(400).json({ error: "Choisissez au moins une activité." });
  }
  const user = await prisma.user.update({
    where: { id: req.userId! },
    data: { name: name.trim(), modules: MODULES.filter((m) => modules.includes(m)) },
  });
  // Le site lit les activités dans la session : on la renouvelle
  startSession(req, res, user);
  res.json({ id: user.id, name: user.name, email: user.email, module: user.modules });
};

export const changePassword = async (req: Request, res: Response) => {
  const { current, password } = req.body ?? {};
  if (typeof current !== 'string' || typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: "Le nouveau mot de passe doit contenir au moins 8 caractères." });
  }
  const user = await prisma.user.findUnique({ where: { id: req.userId! } });
  if (!user || !(await bcrypt.compare(current, user.password))) {
    return res.status(400).json({ error: "Le mot de passe actuel est incorrect." });
  }
  await prisma.user.update({ where: { id: user.id }, data: { password: await bcrypt.hash(password, 10) } });
  res.json({ message: "Mot de passe modifié." });
};

/** Enregistre la demande ; l'offre est activée après paiement avec src/scripts/set-plan.ts. */
