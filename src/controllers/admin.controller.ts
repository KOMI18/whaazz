import { Request, Response } from 'express';
import { findUsers, readStats, readUser, USER_FILTERS, UserFilter } from '../services/admin.service.js';
import { readWallet } from '../services/wallet.service.js';

export const getStats = async (req: Request, res: Response) => {
  const days = Number(req.query.days ?? 30);
  if (![7, 30, 90].includes(days)) return res.status(400).json({ error: "Choisissez 7, 30 ou 90 jours." });
  res.json(await readStats(days));
};

export const listUsers = async (req: Request, res: Response) => {
  const { q = '', filter = 'ALL', page = '1' } = req.query;
  const number = Number(page);
  if (typeof q !== 'string' || q.length > 100 || !USER_FILTERS.includes(filter as UserFilter) || !Number.isInteger(number) || number < 1 || number > 100_000) {
    return res.status(400).json({ error: "Recherche invalide." });
  }
  res.json(await findUsers(q.trim(), filter as UserFilter, number));
};

export const getUser = async (req: Request, res: Response) => {
  const user = await readUser(String(req.params.id));
  if (!user) return res.status(404).json({ error: "Commerçant introuvable." });
  const { total, available, held } = await readWallet(user.id);
  res.json({ ...user, wallet: { total, available, held } });
};
