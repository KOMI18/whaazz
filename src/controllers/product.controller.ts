import { Request, Response } from 'express';
import prisma from '../config/prisma.js'; 
import { StorageService } from '../services/storage.service.js';
import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic(); // clé lue dans ANTHROPIC_API_KEY

// Entier positif ou nul, sinon null
const parseAmount = (value: unknown): number | null => {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 2_147_483_647 ? n : null;
};

export const createProduct = async (req: Request, res: Response) => {
  try {
    const { name, price, stock, category , description } = req.body;
    const file = req.file;

    if (req.userId === undefined) {
      return res.status(401).json({ error: "Non autorisé : ID utilisateur manquant dans le token." });
    }
    if (!file) {
      return res.status(400).json({ error: "L'image du produit est requise." });
    }

    if (!file.mimetype.startsWith('image/')) {
      return res.status(400).json({ error: "Le fichier doit être une image." });
    }
    const numbers = { price: parseAmount(price), stock: parseAmount(stock) };
    if (!name || numbers.price === null || numbers.stock === null) {
      return res.status(400).json({ error: "Nom, prix ou stock invalide." });
    }

    // 1. Upload vers le stockage Cloud (Cloudflare R2, S3, etc.)
    const imageUrl = await StorageService.uploadFile(file, 'products');

    let aiDescription: string | null = null;
    try {
      // 2. Génération de la description visuelle générique multi-secteurs (Vision AI)
      const aiResponse = await anthropic.messages.create({
        model: "claude-haiku-5-5",
        max_tokens: 2048,
        output_config: { effort: "low" },
        messages: [
          {
            role: "user",
            content: [
              { 
                type: "text", 
                text: `Tu es un expert en analyse visuelle et indexation de données. Ton rôle est de décrire très précisément l'objet ou le sujet principal de cette image de manière totalement neutre, sans te limiter à un secteur spécifique (mode, tech, alimentation, maison, etc.).

  # INSTRUCTIONS :
  1. SUJET PRINCIPAL : Identifie immédiatement l'objet central ou la scène de l'image.
  2. ATTRIBUTS VISUELS : Précise la couleur prédominante, les formes géométriques, les matériaux apparents (métal, plastique, verre, tissu) et l'aspect général (moderne, vintage, neuf, usé).
  3. MARQUES & TEXTES : Si une marque, un texte important ou un logo est distinctement visible sur l'objet ou l'emballage, mentionne-le textuellement.
  4. NEUTRALE : Ignore l'arrière-plan s'il n'apporte rien à la compréhension de l'objet principal.

  # FORMAT DE RÉPONSE ATTENDU (Court, factuel et dense) :
  [Sujet Principal/Catégorie] - [Couleurs & Matériaux] - [Caractéristiques/Détails Distinctifs]

  Exemples de résultats attendus :
  - "Téléphone portable - Noir et aluminium - Écran tactile fissuré avec logo Apple visible au dos."
  - "Chaise de bureau - Bleu turquoise et plastique blanc - Modèle ergonomique à roulettes avec accoudoirs réglables."
  - "Bouteille de jus de fruits - Transparent et étiquette verte - Contenu orange avec inscription '100% Pur Jus' rédigée à la main."

  Si l'image est floue, vide, ou s'il est impossible d'identifier un objet concret, commence obligatoirement ta réponse par le mot exact 'HORS_SUJET'.` 
              },
              { 
                type: "image",
                source: { type: "url", url: imageUrl } 
              }
            ],
          },
        ],
      });
      if (aiResponse.stop_reason === 'end_turn') {
        aiDescription = aiResponse.content.find((block) => block.type === 'text')?.text ?? null;
      }
    } catch (error) {
      // Une panne de l'IA ne doit pas empêcher d'ajouter le produit
      console.error('Analyse image indisponible:', error);
    }
    const visualDescription = [aiDescription, description].filter(Boolean).join(" - ");

    // 3. Enregistrement dans votre base de données via Prisma
    const product = await prisma.product.create({
      data: {
        name,
        price: numbers.price,
        stock: numbers.stock,
        category,
        imageUrl,
        visualDescription: visualDescription || "Aucune description disponible.",
        userId: req.userId
      }
    });

    res.status(201).json(product);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la création du produit." });
  }
};


export const getAllProducts = async (req: Request, res: Response) => {
  try {
    const products = await prisma.product.findMany({
      where: {
        userId: req.userId
      },
      orderBy: { createdAt: 'desc' }
    });

    const totalProducts = products.length;
    
    const stockValue = products.reduce((acc, product) => {
      return acc + (product.price * product.stock);
    }, 0);

    res.json({
      products,
      stats: {
        totalProducts,
        stockValue
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur lors de la récupération du catalogue." });
  }
};

export const searchProducts = async (req: Request, res: Response) => {
  try {
    const { q } = req.query;
    // n8n précise le commerçant ; un utilisateur ne voit que son propre catalogue
    const userId = req.isSystem ? req.query.userId : req.userId;
    if (typeof userId !== 'string' || !userId) {
      return res.status(400).json({ error: "userId est requis." });
    }
    const queryStr = String(q ?? '');

    // 1. On nettoie la chaîne (on enlève les tirets et on découpe par espace)
    const keywords = queryStr
      .replace(/-/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 2); // On ignore les petits mots comme "le", "de"

        if (keywords.length === 0) return res.json([]);

        const products = await prisma.product.findMany({
          where: {
            OR: keywords.map(word => ({
              OR: [
                { name: { contains: word, mode: 'insensitive' } },
                { visualDescription: { contains: word, mode: 'insensitive' } }
              ]
            })),
            userId
          },
          take: 5
        });

    res.json(products);
  } catch (error) {
    res.status(500).json({ error: "Erreur recherche" });
  }
};

const findOwnedProduct = (req: Request) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return null;
  return prisma.product.findFirst({ where: { id, userId: req.userId! } });
};

export const getProduct = async (req: Request, res: Response) => {
  const product = await findOwnedProduct(req);
  if (!product) return res.status(404).json({ error: "Produit introuvable." });
  res.json(product);
};

export const updateProduct = async (req: Request, res: Response) => {
  const product = await findOwnedProduct(req);
  if (!product) return res.status(404).json({ error: "Produit introuvable." });

  const { name, category, visualDescription } = req.body ?? {};
  const price = req.body?.price === undefined ? product.price : parseAmount(req.body.price);
  const stock = req.body?.stock === undefined ? product.stock : parseAmount(req.body.stock);
  if (price === null || stock === null || (name !== undefined && !String(name).trim())) {
    return res.status(400).json({ error: "Nom, prix ou stock invalide." });
  }

  const updated = await prisma.product.update({
    where: { id: product.id },
    data: { name, category, visualDescription, price, stock }
  });
  res.json(updated);
};

export const deleteProduct = async (req: Request, res: Response) => {
  const product = await findOwnedProduct(req);
  if (!product) return res.status(404).json({ error: "Produit introuvable." });

  // L'historique des commandes référence le produit : on le conserve
  const orders = await prisma.orderItem.count({ where: { productId: product.id } });
  if (orders > 0) {
    return res.status(409).json({ error: "Ce produit figure dans des commandes. Mettez son stock à 0 pour ne plus le vendre." });
  }
  await prisma.product.delete({ where: { id: product.id } });
  res.json({ success: true });
};
