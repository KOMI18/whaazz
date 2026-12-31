// Active une offre après paiement : node dist/src/scripts/set-plan.js <email> <offre> [mois, 1 par défaut]
import '../config/env.js';
import prisma from '../config/prisma.js';
import { isPlanId, PLANS } from '../utils/plans.js';

const [email, plan, months = '1'] = process.argv.slice(2);
const count = Number(months);
if (!email || !isPlanId(plan) || !Number.isInteger(count) || count < 1) {
  console.error(`Usage : set-plan <email> <${Object.keys(PLANS).join('|')}> [mois]`);
  process.exit(1);
}
const user = await prisma.user.findUnique({ where: { email } });
if (!user) {
  console.error('Aucun compte avec cet email.');
  process.exit(1);
}
// Un renouvellement en avance s'ajoute à la période en cours
const start = user.plan === plan && user.planUntil && user.planUntil > new Date() ? user.planUntil : new Date();
const until = new Date(start);
until.setMonth(until.getMonth() + count);
const planUntil = plan === 'DECOUVERTE' ? null : until;
await prisma.user.update({ where: { id: user.id }, data: { plan, planUntil, planRequested: null } });
console.log(`${email} : ${PLANS[plan].label}${planUntil ? ` jusqu'au ${planUntil.toLocaleDateString('fr-FR')}` : ''}`);
process.exit(0);
