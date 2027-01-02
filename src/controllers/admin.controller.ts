import { Request, Response } from 'express';
import prisma from '../config/prisma.js';
import { emailEnabled } from '../services/email.service.js';
import { extendedUntil, isPlanId, PLANS } from '../utils/plans.js';
import { sendResetEmail } from './auth.controller.js';
import { findCustomers, findUsers, readStats, readUser, USER_FILTERS, UserFilter } from '../services/admin.service.js';
import { readWallet } from '../services/wallet.service.js';

export const getStats = async (req: Request, res: Response) => {
  const days = Number(req.query.days ?? 30);
  if (![7, 30, 90].includes(days)) return res.status(400).json({ error: "Choisissez 7, 30 ou 90 jours." });
  res.json(await readStats(days));
};

export const listUsers = async (req: Request, res: Response) => {
  const { q = '', filter = 'ALL', page = '1' } = req.query;
  const number = Number(page);
  if (typeof q !== 'string' || q.length > 100 || !USER_FILTERS.includes(filter as UserFilter) || !Number.isInteger(number) || number < 1 || number > 100_000) {
    return res.status(400).json({ error: "Recherche invalide." });
  }
  res.json(await findUsers(q.trim(), filter as UserFilter, number));
};

export const getUser = async (req: Request, res: Response) => {
  const user = await readUser(String(req.params.id));
  if (!user) return res.status(404).json({ error: "Commerçant introuvable." });
  const { total, available, held } = await readWallet(user.id);
  res.json({ ...user, wallet: { total, available, held } });
};

export const listCustomers = async (req: Request, res: Response) => {
  const { q = '', page = '1' } = req.query;
  const number = Number(page);
  if (typeof q !== 'string' || q.length > 100 || !Number.isInteger(number) || number < 1 || number > 100_000) {
    return res.status(400).json({ error: "Recherche invalide." });
  }
  res.json(await findCustomers(String(req.params.id), q.trim(), number));
};

/** Applique l'action et la note dans le journal, ensemble ou pas du tout. */
const act = async (req: Request, title: string, detail: string | null, data: object = {}) => {
  const admin = await prisma.user.findUniqueOrThrow({ where: { id: req.userId! }, select: { email: true } });
  await prisma.$transaction([
    prisma.user.update({ where: { id: String(req.params.id) }, data }),
    prisma.adminAction.create({ data: { userId: String(req.params.id), admin: admin.email, title, detail } }),
  ]);
};
const target = (req: Request) => prisma.user.findUnique({ where: { id: String(req.params.id) } });
const NOT_FOUND = { error: "Commerçant introuvable." };

export const setSuspension = async (req: Request, res: Response) => {
  const { suspended, reason } = req.body ?? {};
  if (typeof suspended !== 'boolean') return res.status(400).json({ error: "Demande invalide." });
  if (suspended && (typeof reason !== 'string' || !reason.trim() || reason.length > 500)) {
    return res.status(400).json({ error: "Indiquez le motif (500 caractères maximum)." });
  }
  const user = await target(req);
  if (!user) return res.status(404).json(NOT_FOUND);
  if (suspended && user.isAdmin) return res.status(409).json({ error: "Un compte administrateur ne peut pas être suspendu." });
  if (suspended === Boolean(user.suspendedAt)) return res.status(409).json({ error: suspended ? "Ce compte est déjà suspendu." : "Ce compte n'est pas suspendu." });
  if (suspended) await act(req, 'Compte suspendu', reason.trim(), { suspendedAt: new Date(), suspendedReason: reason.trim() });
  else await act(req, 'Compte réactivé', null, { suspendedAt: null, suspendedReason: null });
  res.json({ suspended });
};

/** Offre donnée sans paiement en ligne (espèces, geste commercial). months null = sans échéance. */
export const setPlan = async (req: Request, res: Response) => {
  const { plan, months } = req.body ?? {};
  if (!isPlanId(plan) || (months !== null && (!Number.isInteger(months) || months < 1 || months > 24))) {
    return res.status(400).json({ error: "Choisissez une offre et une durée." });
  }
  const user = await target(req);
  if (!user) return res.status(404).json(NOT_FOUND);
  const planUntil = plan === 'DECOUVERTE' || months === null ? null : extendedUntil(user, plan, months);
  const until = plan === 'DECOUVERTE' ? '' : planUntil ? `, jusqu'au ${planUntil.toLocaleDateString('fr-FR', { timeZone: 'Africa/Douala' })}` : ', sans échéance';
  await act(req, 'Offre modifiée', `${PLANS[plan].label}${until}`, { plan, planUntil, planRequested: null });
  res.json({ plan, planUntil });
};

export const setNote = async (req: Request, res: Response) => {
  const { note } = req.body ?? {};
  if (typeof note !== 'string' || note.length > 2000) return res.status(400).json({ error: "La note est limitée à 2 000 caractères." });
  const { count } = await prisma.user.updateMany({ where: { id: String(req.params.id) }, data: { adminNote: note.trim() || null } });
  if (!count) return res.status(404).json(NOT_FOUND);
  res.json({ note: note.trim() });
};

export const sendPasswordLink = async (req: Request, res: Response) => {
  const user = await target(req);
  if (!user) return res.status(404).json(NOT_FOUND);
  if (!emailEnabled()) return res.status(503).json({ error: "L'envoi d'emails n'est pas encore disponible." });
  try {
    await sendResetEmail(user.email);
  } catch (error: any) {
    console.error('Lien de mot de passe non envoyé :', error?.message);
    return res.status(502).json({ error: "L'email n'est pas parti. Réessayez dans un instant." });
  }
  await act(req, 'Lien de mot de passe envoyé', null);
  res.json({ sent: true });
};
