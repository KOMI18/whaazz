import prisma from '../config/prisma.js';
import { dayOf } from '../utils/days.js';

const EVERY = 5 * 60_000;
const written = new Map<string, number>();

/** Note la visite du commerçant, au plus toutes les 5 minutes, sans retarder ni bloquer sa demande. */
export const trackVisit = (userId: string, now = new Date()) => {
  if (now.getTime() - (written.get(userId) ?? 0) < EVERY) return;
  written.set(userId, now.getTime());
  const save = async () => {
    const { count } = await prisma.user.updateMany({ where: { id: userId }, data: { lastSeenAt: now } });
    if (count) await prisma.activeDay.createMany({ data: { userId, day: dayOf(now) }, skipDuplicates: true });
  };
  save().catch((error) => console.error('Visite non enregistrée :', error?.message));
};
