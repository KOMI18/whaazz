import { Router } from 'express';
import { createOrder, checkPaymentStatus , getAllOrders, updateOrderStatus } from '../controllers/order.controller.js';
import { requireUser } from '../middlewares/auth.middleware.js';
const router = Router();

router.post('/draft', createOrder);
router.get('/', requireUser, getAllOrders);
router.get('/:orderId/status', checkPaymentStatus);
router.put('/:orderId/status', requireUser, updateOrderStatus);

export default router;
