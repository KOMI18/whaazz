import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { createAgent, helpWrite, pairAgent, getAgentQRCode , getAgents, updateAgent , getAgentsId  , LogouInstance , DeleteInstance} from '../controllers/agent.controller.js';
const router = Router();

const audio = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
router.post('/help-write', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => req.userId!,
  message: { error: "Trop de demandes. Réessayez dans 15 minutes." },
}), audio.single('audio'), helpWrite);

router.post('/create' ,  createAgent);
router.get('/:id/qrcode', getAgentQRCode);
// Chaque demande envoie une notification sur le téléphone visé
router.post('/:id/pair', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 6,
  keyGenerator: (req) => req.userId!,
  message: { error: "Trop de demandes. Réessayez dans 15 minutes." },
}), pairAgent);

router.get('/', getAgents);
router.get('/:id', getAgentsId);
router.put('/:id', updateAgent);
router.delete('/logout/:id', LogouInstance);
router.delete('/delete/:id', DeleteInstance);

export default router;
