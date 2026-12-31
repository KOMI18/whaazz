import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { changePassword, getAccount, updateAccount } from '../controllers/account.controller.js';
import { getWallet, requestPayout, setOnlinePayments } from '../controllers/wallet.controller.js';
import { getPayment, payPlan } from '../controllers/payment.controller.js';
const router = Router();

const limiter = () => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.userId!,
  message: { error: "Trop de tentatives. Réessayez dans 15 minutes." },
});

router.get('/', getAccount);
router.put('/', updateAccount);
router.post('/password', limiter(), changePassword);
router.post('/payments', limiter(), payPlan);
router.get('/payments/:id', getPayment);
router.get('/wallet', getWallet);
router.put('/wallet', setOnlinePayments);
router.post('/payouts', limiter(), requestPayout);

export default router;
