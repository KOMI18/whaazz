import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { changePassword, getAccount, requestPlan, updateAccount } from '../controllers/account.controller.js';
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
router.post('/plan', limiter(), requestPlan);

export default router;
