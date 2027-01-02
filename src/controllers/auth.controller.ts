import { Request, Response } from 'express';
import prisma from '../config/prisma.js';
import bcrypt from 'bcrypt';
import { JWT_SECRET, SITE_URL } from '../config/env.js';
import { emailEnabled, sendEmail } from '../services/email.service.js';
import { createResetToken, isResetTokenValid, resetTokenUserId } from '../utils/reset-token.js';
import { SUSPENDED } from '../middlewares/auth.middleware.js';
import { clearSessionCookie, startSession } from '../utils/session.js';

export const MODULES = ['booking_management', 'salling_product', 'faq_support', 'smart_reminders', 'lead_generation'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const register = async (req: Request, res: Response) => {
  try {
    const { email, password, name , confirmPassword , modules } = req.body ?? {};
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: "Adresse email invalide." });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: "Le mot de passe doit contenir au moins 8 caractères." });
    }
    if(password !== confirmPassword){
      return res.status(400).json({error:"Les mots de passe ne correspondent pas"})
    }
    // Vérifier si l'utilisateur existe déjà
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) return res.status(400).json({ error: "Cet email est déjà utilisé." });

    // Hasher le mot de passe
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const user = await prisma.user.create({
      data: {
        email,
        name: typeof name === 'string' ? name : null,
        password: hashedPassword,
        modules: Array.isArray(modules) ? MODULES.filter((m) => modules.includes(m)) : []
      }
    });
    startSession(req, res, user);
    res.status(201).json({ message: "Utilisateur créé avec succès" , user:{ id: user.id, name: user.name, email: user.email , module: user.modules} });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      return res.status(400).json({ error: "Cet email est déjà utilisé." });
    }
    console.error(error);
    res.status(500).json({ error: "Erreur lors de l'inscription." });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: "Email et mot de passe requis." });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(401).json({ error: "Identifiants invalides." });

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) return res.status(401).json({ error: "Identifiants invalides." });
    if (user.suspendedAt) return res.status(403).json({ error: SUSPENDED });

    startSession(req, res, user);
    res.json({
       id: user.id, name: user.name, email: user.email , module: user.modules, admin: user.isAdmin
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la connexion." });
  }
};

/** Permet au site de ne proposer « Mot de passe oublié » que si les emails partent vraiment. */
export const authOptions = (req: Request, res: Response) => {
  res.json({ passwordReset: emailEnabled() });
};

export const sendResetEmail = async (email: string) => {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return;
  // Après # : le lien n'apparaît ni dans les journaux du serveur, ni dans le Referer
  const link = `${SITE_URL}/auth/reinitialiser#${createResetToken(JWT_SECRET, user)}`;
  await sendEmail(
    user.email,
    'Choisissez un nouveau mot de passe Whaazz',
    `Bonjour,\n\nPour choisir un nouveau mot de passe, ouvrez ce lien dans les 30 minutes :\n${link}\n\nSi vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.\n\nWhaazz`
  );
};

export const forgotPassword = (req: Request, res: Response) => {
  const { email } = req.body ?? {};
  if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
    return res.status(400).json({ error: "Adresse email invalide." });
  }
  if (!emailEnabled()) {
    return res.status(503).json({ error: "L'envoi d'emails n'est pas encore disponible." });
  }
  // Sans attendre ni différencier : la réponse ne révèle pas si le compte existe
  sendResetEmail(email.trim()).catch((error) => console.error("Email de réinitialisation non envoyé :", error?.message));
  res.json({ message: "Si un compte existe pour cette adresse, un email vient de partir." });
};

export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body ?? {};
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: "Le mot de passe doit contenir au moins 8 caractères." });
    }
    const id = typeof token === 'string' ? resetTokenUserId(token) : null;
    const user = id ? await prisma.user.findUnique({ where: { id } }) : null;
    if (!user || !isResetTokenValid(JWT_SECRET, token, user)) {
      return res.status(400).json({ error: "Ce lien a expiré ou a déjà servi. Demandez-en un nouveau." });
    }
    // Condition sur l'ancien mot de passe : deux envois simultanés du même lien, un seul passe
    const { count } = await prisma.user.updateMany({
      where: { id: user.id, password: user.password },
      data: { password: await bcrypt.hash(password, 10) }
    });
    if (count === 0) {
      return res.status(400).json({ error: "Ce lien a expiré ou a déjà servi. Demandez-en un nouveau." });
    }
    res.json({ message: "Mot de passe modifié." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors du changement de mot de passe." });
  }
};

export const logout = async (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.status(200).json({ message: "Déconnexion réussie" });
};
