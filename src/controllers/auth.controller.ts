import { Request, Response } from 'express';
import prisma from '../config/prisma.js';
import bcrypt from 'bcrypt';
import { clearSessionCookie, startSession } from '../utils/session.js';

const MODULES = ['booking_management', 'salling_product', 'faq_support', 'smart_reminders', 'lead_generation'];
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

    startSession(req, res, user);
    res.json({
       id: user.id, name: user.name, email: user.email , module: user.modules
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la connexion." });
  }
};

export const logout = async (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.status(200).json({ message: "Déconnexion réussie" });
};
