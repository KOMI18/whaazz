import { Router } from 'express';
import { getStats, getUser, listUsers } from '../controllers/admin.controller.js';
const router = Router();

// Lecture seule
router.get('/stats', getStats);
router.get('/users', listUsers);
router.get('/users/:id', getUser);

export default router;
