import { ALLOWED_ORIGINS } from './config/env.js';
import express, { NextFunction, Request, Response } from 'express';
import cors, { CorsOptions } from 'cors';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import multer from 'multer';
import routes from './routes/index.js';

export const corsOptions: CorsOptions = {
  origin: ALLOWED_ORIGINS,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

export const app = express();
// Derrière Traefik : nécessaire pour connaître l'IP du client.
app.set('trust proxy', 1);
app.use(cookieParser());
app.use(morgan('dev'));
app.use(cors(corsOptions));
// Le corps brut sert à vérifier la signature des webhooks
app.use(express.json({ verify: (req, _res, buf) => { (req as Request).rawBody = buf; } }));

app.get('/ping', (req, res) => { res.send('pong 🚀'); });
app.use('/api', routes);

app.use((error: any, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) {
    return res.status(400).json({ error: "Fichier invalide (5 Mo maximum)." });
  }
  const status = Number(error?.status) || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({ error: status < 500 ? "Requête invalide." : "Erreur interne." });
});
