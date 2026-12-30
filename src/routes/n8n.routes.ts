import { Router } from 'express';
import { searchProducts } from '../controllers/product.controller.js';
const router = Router();

router.get('/products/search', searchProducts);

export default router;
