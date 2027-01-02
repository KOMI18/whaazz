import * as express from 'express';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      isAdmin?: boolean;
      rawBody?: Buffer;
      // Vrai pour les appels authentifiés avec la clé interne n8n
      isSystem?: boolean;
    }
  }
}
