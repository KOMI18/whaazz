import { Router } from 'express';
import { getStats, getUser, listCustomers, listUsers, sendPasswordLink, setNote, setPlan, setSuspension } from '../controllers/admin.controller.js';
const router = Router();

router.get('/stats', getStats);
router.get('/users', listUsers);
router.get('/users/:id', getUser);
router.get('/users/:id/customers', listCustomers);
router.put('/users/:id/suspension', setSuspension);
router.put('/users/:id/plan', setPlan);
router.put('/users/:id/note', setNote);
router.post('/users/:id/password-link', sendPasswordLink);

export default router;
