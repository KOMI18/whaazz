import { timingSafeEqual } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { N8N_INTERNAL_KEY } from '../config/env.js';
import { COOKIE_NAME, verifySession } from '../utils/session.js';

const isN8nKey = (key: unknown): boolean => {
  if (typeof key !== 'string') return false;
  const received = Buffer.from(key);
  const expected = Buffer.from(N8N_INTERNAL_KEY);
  return received.length === expected.length && timingSafeEqual(received, expected);
};

// Accepte soit un utilisateur (cookie), soit n8n (clé interne).
export const authenticate = (req: Request, res: Response, next: NextFunction) => {
  if (isN8nKey(req.headers['x-n8n-api-key'])) {
    req.isSystem = true;
    return next();
  }

  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: "Accès refusé. Token ou clé API manquante." });
  }

  try {
    req.userId = verifySession(token);
  } catch {
    return res.status(401).json({ error: "Token invalide ou expiré." });
  }
  next();
};

export const requireUser = (req: Request, res: Response, next: NextFunction) => {
  if (!req.userId) return res.status(403).json({ error: "Réservé aux utilisateurs connectés." });
  next();
};

export const requireSystem = (req: Request, res: Response, next: NextFunction) => {
  if (!req.isSystem) return res.status(403).json({ error: "Réservé aux appels internes." });
  next();
};
