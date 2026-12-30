import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { authOptions, forgotPassword, register, resetPassword, login, logout } from '../controllers/auth.controller.js';
const router = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  // Par IP + email : des clients partageant une IP (proxy, 4G) ne se bloquent pas entre eux.
  keyGenerator: (req) =>
    `${ipKeyGenerator(req.ip ?? '')}:${String(req.body?.email ?? '').toLowerCase()}`,
  message: { error: "Trop de tentatives. Réessayez dans 15 minutes." },
});

router.post('/login', limiter, login);
router.post('/register', limiter, register);
// Chaque demande compte, même réussie : évite d'inonder une boîte mail.
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: { error: "Trop de demandes. Réessayez dans 15 minutes." },
});
router.get('/options', authOptions);
router.post('/forgot-password', resetLimiter, forgotPassword);
router.post('/reset-password', limiter, resetPassword);
// Public : un token expiré doit pouvoir être effacé.
router.post('/logout', logout);
export default router;
