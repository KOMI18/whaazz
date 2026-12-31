// Active une offre après paiement : node dist/src/scripts/set-plan.js <email> <offre> [mois, 1 par défaut]
import '../config/env.js';
import prisma from '../config/prisma.js';
import { extendedUntil, isPlanId, PLANS } from '../utils/plans.js';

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
const planUntil = plan === 'DECOUVERTE' ? null : extendedUntil(user, plan, count);
await prisma.user.update({ where: { id: user.id }, data: { plan, planUntil, planRequested: null } });
console.log(`${email} : ${PLANS[plan].label}${planUntil ? ` jusqu'au ${planUntil.toLocaleDateString('fr-FR')}` : ''}`);
process.exit(0);
