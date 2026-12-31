import { Request, Response } from 'express';
import prisma from '../config/prisma.js';
import { customAlphabet } from 'nanoid';
import { EvolutionService } from '../services/evolution.service.js';
import { currentPlan } from '../utils/plans.js';
import { isHelpKind, writeInstructions } from '../services/gemini.service.js';
import { cleanContacts, isReplyMode } from '../utils/reply-rules.js';


const nanoid = customAlphabet('1234567890abcdef', 6);

const PAYMENT_INFO_ERROR = "Les informations de paiement doivent être un texte de 200 caractères maximum.";
const isValidPaymentInfo = (value: unknown): value is string | null | undefined =>
  value === undefined || value === null || (typeof value === 'string' && value.length <= 200);
// undefined = champ non modifié ; vide = numéro retiré
const normalizePaymentInfo = (value: string | null | undefined) =>
  value === undefined ? undefined : value?.trim() || null;

export const createAgent = async (req: Request, res: Response) => {
  try {
    const { name , businessName , domain , businessGoal , paymentInfo } = req.body ?? {};
    const userId = req.userId;
    if ([name, businessName, domain, businessGoal].some((v) => typeof v !== 'string' || !v.trim())) {
      return res.status(400).json({ error: "Tous les champs de l'agent sont obligatoires." });
    }
    if (!isValidPaymentInfo(paymentInfo)) return res.status(400).json({ error: PAYMENT_INFO_ERROR });
    const instanceName = `${name.toLowerCase().replace(/\s+/g, '-')}-${nanoid()}`;
    if (!userId) {
      return res.status(401).json({ 
        error: "Non autorisé : ID utilisateur manquant dans le token." 
      });
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { _count: { select: { agents: true } } } });
    if (!user) return res.status(401).json({ error: "Compte introuvable." });
    const { label, agents: maxAgents } = currentPlan(user);
    if (user._count.agents >= maxAgents) {
      return res.status(403).json({ error: `L'offre ${label} comprend ${maxAgents} agent${maxAgents > 1 ? 's' : ''}. Changez d'offre dans Paramètres pour en ajouter.` });
    }
    const agent = await prisma.agent.create({
      data: {
        name,
        instanceName,
        isActive: false,
        userId: userId,
        businessName ,
        domain,
        businessGoal,
        paymentInfo: normalizePaymentInfo(paymentInfo)
      }
    });

    try {
      await EvolutionService.createInstance(instanceName);
    } catch (error) {
      // Sans instance WhatsApp, l'agent serait inutilisable
      await prisma.agent.delete({ where: { id: agent.id } });
      throw error;
    }

    res.status(201).json(agent);
  } catch (error) {
    console.log(error);
    res.status(500).json({ error: "Erreur lors de la création de l'agent." });
  }
};


/** Aide à la rédaction : renvoie une proposition, sans rien enregistrer. */
export const helpWrite = async (req: Request, res: Response) => {
  const { kind } = req.body ?? {};
  const read = (key: string, max: number) => {
    const value = req.body?.[key];
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  };
  const request = read('request', 3000);
  if (!isHelpKind(kind)) return res.status(400).json({ error: "Demande invalide." });
  if (req.file && !/^(audio|video)\/(webm|mp4|ogg|mpeg|wav|aac)\b/.test(req.file.mimetype)) {
    return res.status(400).json({ error: "Ce format audio n'est pas pris en charge." });
  }
  if (!request && !req.file?.size) return res.status(400).json({ error: kind === 'product' ? "Écrivez ou dites comment est le produit." : "Écrivez ou dites ce que l'agent doit faire." });
  try {
    const business = [read('businessName', 120), read('domain', 120)].filter(Boolean).join(', ');
    const text = await writeInstructions({ kind, request, current: read('current', 5000), business, product: read('product', 200), audio: req.file });
    if (!text) return res.status(422).json({ error: "Je n'ai pas bien compris. Reformulez, ou parlez plus près du micro." });
    res.json({ text });
  } catch (error) {
    console.error(error);
    res.status(502).json({ error: "L'aide à la rédaction est indisponible. Réessayez dans un instant." });
  }
};

export const updateAgent = async (req: Request, res: Response) => {
  try {
    const  id  = req.params.id as string;
    const { name, systemPrompt, isActive, paymentInfo, businessName, domain, businessGoal, replyMode } = req.body ?? {};
    if (!isValidPaymentInfo(paymentInfo)) return res.status(400).json({ error: PAYMENT_INFO_ERROR });
    if ([name, businessName, domain, businessGoal].some((v) => v !== undefined && (typeof v !== 'string' || !v.trim()))) {
      return res.status(400).json({ error: "Le nom, l'entreprise, l'activité et l'objectif sont obligatoires." });
    }
    if (replyMode !== undefined && !isReplyMode(replyMode)) return res.status(400).json({ error: "Choix de contacts invalide." });
    const contacts = req.body?.contacts === undefined ? undefined : cleanContacts(req.body.contacts);
    if (contacts === null) {
      return res.status(400).json({ error: "Vérifiez les numéros : 8 à 15 chiffres chacun, 500 numéros maximum." });
    }

    const owned = await prisma.agent.findFirst({ where: { id, userId: req.userId! } });
    if (!owned) return res.status(404).json({ error: "Agent non trouvé" });
    if ((replyMode ?? owned.replyMode) === 'ONLY' && (contacts ?? owned.contacts).length === 0) {
      return res.status(400).json({ error: "Ajoutez au moins un numéro, sinon l'agent ne répondra à personne." });
    }

    const agent = await prisma.agent.update({
      where: { id },
      data: { name, systemPrompt, isActive, businessName, domain, businessGoal, replyMode, contacts, paymentInfo: normalizePaymentInfo(paymentInfo) }
    });

    res.status(200).json(agent);
  } catch (error) {
    res.status(500).json({ error: "Erreur lors de la mise à jour." });
  }
};

export const getAgentQRCode = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const agent = await prisma.agent.findFirst({ where: { id: id as string, userId: req.userId! } });

    if (!agent) return res.status(404).json({ error: "Agent non trouvé" });

    // On demande à Evolution API le code de connexion
    const connectionData = await EvolutionService.getQRCode(agent.instanceName);

    res.json(connectionData);
  } catch (error) {
    
    res.status(500).json({ error: "Impossible de générer le QR Code." });
  }
};
/** Connexion par code à 8 caractères, pour qui n'a qu'un seul téléphone. */
export const pairAgent = async (req: Request, res: Response) => {
  try {
    const number = String(req.body?.number ?? '').replace(/\D/g, '').replace(/^00/, '');
    if (number.length < 10 || number.length > 15) {
      return res.status(400).json({ error: "Entrez le numéro avec l'indicatif du pays, par exemple 237 6XX XX XX XX." });
    }
    const agent = await prisma.agent.findFirst({ where: { id: req.params.id as string, userId: req.userId! } });
    if (!agent) return res.status(404).json({ error: "Agent non trouvé" });

    const live = await EvolutionService.getConnectionStatus(agent.instanceName).catch((error) => {
      if (error.response?.status === 404) return null;
      throw error;
    });
    if (live?.instance?.state === 'open') {
      return res.status(409).json({ error: "Cet agent est déjà relié à WhatsApp." });
    }

    // Evolution ignore le numéro sur une instance déjà en attente : on la remplace par une neuve
    const instanceName = `${agent.instanceName.replace(/-[0-9a-f]{6}$/, '')}-${nanoid()}`;
    const created = await EvolutionService.createInstance(instanceName, number);
    try {
      await prisma.agent.update({ where: { id: agent.id }, data: { instanceName } });
    } catch (error) {
      await EvolutionService.deleteInstance(instanceName).catch(() => {});
      throw error;
    }
    if (live) {
      await EvolutionService.deleteInstance(agent.instanceName)
        .catch((error) => console.error("Ancienne instance non supprimée :", agent.instanceName, error?.message));
    }

    res.json({ pairingCode: created?.qrcode?.pairingCode ?? null });
  } catch (error) {
    console.error("Code de connexion :", (error as Error).message);
    res.status(500).json({ error: "WhatsApp n'a pas donné de code. Réessayez dans un instant." });
  }
};

export const getAgents = async (req: Request, res: Response) => {
  try {
    const agents = await prisma.agent.findMany({
      where: {
        userId: req.userId!
      }
    });
    res.json(agents);
  } catch (error) {
  console.log(error);
  
    res.status(500).json({ error: "Erreur lors de la recherche des agents." });
  }
};
export const getAgentsId = async (req: Request, res: Response) => {
  try {
    const agents = await prisma.agent.findFirst({
      where: {
        id: req.params.id as string,
        userId: req.userId!
      }
    });
    if (!agents) return res.status(404).json({ error: "Agent non trouvé" });
    res.json(agents);
  } catch (error) {
    res.status(500).json({ error: "Erreur lors de la recherche des agents." });
  }
};
export const LogouInstance = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const agent = await prisma.agent.findFirst({ where: { id: id as string, userId: req.userId! } });

    if (!agent) return res.status(404).json({ error: "Agent non rencontré" });

    const connectionData = await EvolutionService.disconectInstance(agent.instanceName);
    await prisma.agent.update({
      where: { id: id as string },
      data: { isActive: false  , status: "DISCONNECTED" }
    });
    res.json(connectionData);
  } catch (error) {
    res.status(500).json({ error: "Impossible de déconnecter l'agent." });
  }
};
export const DeleteInstance = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const agent = await prisma.agent.findFirst({ where: { id: id as string, userId: req.userId! } });

    if (!agent) return res.status(404).json({ error: "Agent non rencontré" });

    const upcoming = await prisma.booking.count({
      where: { resource: { agentId: agent.id }, status: { not: 'CANCELLED' }, startDate: { gte: new Date() } }
    });
    if (upcoming > 0) {
      return res.status(409).json({ error: `Cet agent a ${upcoming} réservation(s) à venir. Annulez-les avant de le supprimer.` });
    }

    try {
      await EvolutionService.deleteInstance(agent.instanceName);
    } catch (error) {
      // L'instance peut déjà avoir disparu côté Evolution
      if ((error as { response?: { status?: number } }).response?.status !== 404) throw error;
    }
    const resource = { agentId: agent.id };
    await prisma.$transaction([
      prisma.booking.deleteMany({ where: { resource } }),
      prisma.availability.deleteMany({ where: { resource } }),
      prisma.bookableResource.deleteMany({ where: resource }),
      prisma.agent.delete({ where: { id: agent.id } }),
    ]);

    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Impossible de supprimer l'agent." });
  }
};