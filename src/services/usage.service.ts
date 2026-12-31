import prisma from '../config/prisma.js';
import { currentMonth, currentPlan } from '../utils/plans.js';

/** Compte le client pour ce mois. Faux si la limite de l'offre est atteinte ; un client déjà servi passe toujours. */
export const countContact = async (user: { id: string; plan: string; planUntil: Date | null }, phone: string) => {
  const key = { userId: user.id, month: currentMonth(), phone };
  if (await prisma.monthlyContact.findUnique({ where: { userId_month_phone: key } })) return true;
  const used = await prisma.monthlyContact.count({ where: { userId: key.userId, month: key.month } });
  if (used >= currentPlan(user).contacts) return false;
  await prisma.monthlyContact.createMany({ data: [key], skipDuplicates: true });
  return true;
};
