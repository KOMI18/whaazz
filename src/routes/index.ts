import {Router} from 'express';
import productRoutes from './product.routes.js';
import orderRoutes from './order.routes.js';
import accountRoutes from './account.routes.js';
import adminRoutes from './admin.routes.js';
import agentRoutes from './agent.routes.js';
import authRoutes from './auth.routes.js';
import bookingRoutes from './booking.route.js'; 
import {authenticate, requireAdmin, requireSystem, requireUser} from '../middlewares/auth.middleware.js';
import webhookRoutes from './webhook.route.js';
import { genukaWebhook } from '../controllers/payment.controller.js';
import { rateLimit } from 'express-rate-limit';
import { getOrderToPay, payOrder } from '../controllers/order-payment.controller.js';
import n8nRoutes from './n8n.routes.js';
const router = Router();
router.use('/auth', authRoutes);
router.post('/webhooks/genuka-pay', genukaWebhook); // authentifié par sa signature
// Lien donné au client : public, protégé par son code impossible à deviner
const payLimiter = (limit: number) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  keyGenerator: (req) => String(req.params.token),
  message: { error: "Trop de demandes. Réessayez dans quelques minutes." },
});
router.get('/pay/:token', payLimiter(300), getOrderToPay);
router.post('/pay/:token', payLimiter(20), payOrder);
router.use(authenticate);
router.use('/admin', requireAdmin, adminRoutes);
router.use('/orders', orderRoutes);
router.use('/' , n8nRoutes);
router.use('/webhook', requireSystem, webhookRoutes);
router.use('/products', requireUser, productRoutes);
router.use('/account', requireUser, accountRoutes);
router.use('/agents', requireUser, agentRoutes);
router.use('/booking', bookingRoutes);
export default router;
