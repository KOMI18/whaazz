import { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config/env.js';

export const COOKIE_NAME = 'whaazz_token';
const SHARED_DOMAIN = '.invity.site';

const baseOptions: CookieOptions = {
  httpOnly: true,
  secure: true,
  // Front et API partagent le même site : "lax" suffit et protège du CSRF.
  sameSite: 'lax',
  path: '/',
};

// Le front (whaazz.invity.site) lit ce cookie dans proxy.ts : il doit être partagé entre sous-domaines.
const sharedDomain = (req: Request) =>
  req.hostname.endsWith(SHARED_DOMAIN) ? SHARED_DOMAIN : undefined;

export const clearSessionCookie = (req: Request, res: Response) => {
  // Supprime aussi les anciens cookies posés sans domaine.
  res.clearCookie(COOKIE_NAME, baseOptions);
  const domain = sharedDomain(req);
  if (domain) res.clearCookie(COOKIE_NAME, { ...baseOptions, domain });
};

export const startSession = (
  req: Request,
  res: Response,
  user: { id: string; email: string; modules: string[] }
) => {
  const token = jwt.sign(
    { userId: user.id, email: user.email, modules: user.modules },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  const domain = sharedDomain(req);
  if (domain) res.clearCookie(COOKIE_NAME, baseOptions);
  res.cookie(COOKIE_NAME, token, { ...baseOptions, domain, maxAge: 7 * 24 * 60 * 60 * 1000 });
};

export const verifySession = (token: string): string => {
  const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as { userId?: string };
  if (!decoded.userId) throw new Error('Token sans userId');
  return decoded.userId;
};
