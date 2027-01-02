// Donne ou retire l'accès à l'administration : node dist/src/scripts/set-admin.js <email> [non]
import '../config/env.js';
import prisma from '../config/prisma.js';

const [email, answer = 'oui'] = process.argv.slice(2);
if (!email || !['oui', 'non'].includes(answer)) {
  console.error('Usage : set-admin <email> [oui|non]');
  process.exit(1);
}
const { count } = await prisma.user.updateMany({ where: { email }, data: { isAdmin: answer === 'oui' } });
if (!count) {
  console.error('Aucun compte avec cet email.');
  process.exit(1);
}
console.log(`${email} : administration ${answer === 'oui' ? 'autorisée. Reconnectez-vous sur le site.' : 'retirée.'}`);
process.exit(0);
