import { Request , Response } from 'express';
import prisma from '../config/prisma.js';
import { evaluateAvailability } from '../utils/availability.js';
import { addDays, addMinutes, format, getDay } from 'date-fns';

//Ce contrôleur permet à l'IA de lister tout ce qui est disponible à la réservation pour l'agent en cours.
export const searchBookingCatalog = async (req: Request, res: Response) => {
  try {
    const { agentId } = req.query;
    if (typeof agentId !== 'string' || !agentId) {
      return res.status(400).json({ error: "agentId est requis." });
    }
    
    // 1. Récupérer toutes les règles d'indisponibilités et disponibilités
    const resources = await prisma.bookableResource.findMany({
      where: { agentId, ...ownerFilter(req) },
      include: { availabilities: true }
    });

    const startRange = new Date(); // Aujourd'hui
    const endRange = addDays(startRange, 7); // Les 7 prochains jours

    const finalPlanning = resources.map(resource => {
      let realSlots: Array<{ date: string; time: string; capacity: number }> = [];

      // Séparer les règles pour aller plus vite
      const recurrents = resource.availabilities.filter(a => a.dayOfWeek !== null && !a.isUnavailableBlock);
      const uniques = resource.availabilities.filter(a => a.specificDate !== null && !a.isUnavailableBlock);
      const blocks = resource.availabilities.filter(a => a.isUnavailableBlock);

      // Boucler sur les 7 prochains jours pour générer le planning réel
      for (let i = 0; i < 7; i++) {
        const currentDay = addDays(startRange, i);
        // Prisma / JS: 0=Dimanche, 1=Lundi... Attention à matcher ton mapping (1=Lundi dans ton comm)
        const currentDayNum = getDay(currentDay); 

        // A. On check les récurrents pour ce jour précis de la semaine
        recurrents.forEach(rule => {
          if (rule.dayOfWeek === currentDayNum) {
            realSlots.push({
              date: format(currentDay, 'yyyy-MM-dd'),
              time: rule.startTime!,
              capacity: rule.maxCapacity
            });
          }
        });
      }

      // B. On ajoute les sessions uniques (specificDate) qui sont dans notre semaine
      uniques.forEach(rule => {
        const slotDate = new Date(rule.specificDate!);
        if (slotDate >= startRange && slotDate <= endRange) {
          realSlots.push({
            date: format(slotDate, 'yyyy-MM-dd'),
            time: rule.startTime || format(slotDate, 'HH:mm'),
            capacity: rule.maxCapacity
          });
        }
      });

      // C. CRUCIAL : On filtre et supprime les créneaux qui sont bloqués/annulés cette semaine
      realSlots = realSlots.filter(slot => {
        const slotFullDateTime = new Date(`${slot.date}T${slot.time}:00`);
        
        // Si le créneau tombe dans une période d'indisponibilité, on le jette
        const isBlocked = blocks.some(block => {
          return slotFullDateTime >= new Date(block.blockStartDate!) && 
                 slotFullDateTime <= new Date(block.blockEndDate!);
        });

        return !isBlocked; // On garde si c'est pas bloqué
      });

      return {
        resourceId: resource.id,
        name: resource.title,
        price: resource.price,
        slots: realSlots 
      };
    });

    return res.json(finalPlanning);

  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Erreur génération planning." });
  }
};

const parseDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// n8n (clé interne) sert tous les commerçants ; un utilisateur n'accède qu'à ses agents
const ownerFilter = (req: Request) => (req.isSystem ? {} : { agent: { userId: req.userId! } });

export const checkAvailability = async (req: Request, res: Response) => {
  try {
    const { resourceId, start_date, end_date } = req.body ?? {};
    const start = parseDate(start_date);
    if (typeof resourceId !== 'string' || !start) {
      return res.status(400).json({ error: "resourceId et une start_date valide sont requis." });
    }

    const resource = await prisma.bookableResource.findFirst({
      where: { id: resourceId, ...ownerFilter(req) },
      include: { availabilities: true, bookings: true }
    });
    if (!resource) {
      return res.status(404).json({ error: "Ressource introuvable." });
    }

    return res.json(evaluateAvailability(resource, start, parseDate(end_date)));
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Erreur lors de la vérification des disponibilités." });
  }
};

export const confirmBooking = async (req: Request, res: Response) => {
  try {
    const { resourceId, start_date, end_date, customer_name, customer_phone } = req.body ?? {};

    if (typeof resourceId !== 'string' || !resourceId || !start_date || !customer_name || !customer_phone) {
      return res.status(400).json({ error: "Champs obligatoires manquants." });
    }
    const start = parseDate(start_date);
    const end = parseDate(end_date);
    if (!start) return res.status(400).json({ error: "Date de début invalide." });

    const result = await prisma.$transaction(async (tx) => {
      // Verrou par ressource : deux clients ne peuvent pas prendre la dernière place en même temps
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${resourceId}))`;

      const resource = await tx.bookableResource.findFirst({
        where: { id: resourceId, ...ownerFilter(req) },
        include: { availabilities: true, bookings: true }
      });
      if (!resource) return { status: 404, error: "Ressource introuvable." };

      const availability = evaluateAvailability(resource, start, end);
      if (!availability.available) return { status: 409, error: availability.message };

      const booking = await tx.booking.create({
        data: {
          bookableResourceId: resourceId,
          customerName: String(customer_name),
          customerPhone: String(customer_phone),
          startDate: start,
          endDate: end,
          status: "PENDING" // En attente de validation/paiement par le propriétaire
        }
      });
      return { booking };
    });

    if (!result.booking) {
      return res.status(result.status!).json({ success: false, error: result.error });
    }
    return res.json({
      success: true,
      message: "Réservation enregistrée avec succès !",
      booking: result.booking
    });

  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: "Impossible de finaliser la réservation." });
  }
};

// Validation, annulation ou encaissement par le commerçant
export const updateBooking = async (req: Request, res: Response) => {
  const { status, paymentStatus } = req.body ?? {};
  const validStatus = status === undefined || ['PENDING', 'CONFIRMED', 'CANCELLED'].includes(status);
  const validPayment = paymentStatus === undefined || ['PAID', 'UNPAID'].includes(paymentStatus);
  if (!validStatus || !validPayment || (status === undefined && paymentStatus === undefined)) {
    return res.status(400).json({ error: "Statut invalide." });
  }

  // Une réservation annulée a libéré sa place : elle ne peut pas être réactivée
  const updated = await prisma.booking.updateMany({
    where: {
      id: req.params.id as string,
      resource: { agent: { userId: req.userId! } },
      status: { not: 'CANCELLED' }
    },
    data: { status, paymentStatus }
  });
  if (updated.count === 0) return res.status(404).json({ error: "Réservation introuvable ou déjà annulée." });
  res.json({ success: true });
};

export const createBookableResource = async (req: Request, res: Response) => {
  try {
    const { 
      agentId, 
      title, 
      description, 
      price, 
      bookingType, 
      duration, 
      maxCapacity, 
      availabilities 
    } = req.body ?? {};

    // 1. Validations de base
    if (!agentId || !title || !bookingType) {
      return res.status(400).json({ error: "Les champs agentId, title et bookingType sont obligatoires." });
    }

    const agent = await prisma.agent.findFirst({ where: { id: String(agentId), userId: req.userId! } });
    if (!agent) return res.status(404).json({ error: "Agent introuvable." });

    if (!Number.isFinite(Number(price)) || Number(price) < 0) {
      return res.status(400).json({ error: "Prix invalide." });
    }

    // Ajout de "CAPACITY_RECURRENT" dans la liste des types autorisés
    const validTypes = ["TIME_SLOT", "CAPACITY", "CAPACITY_RECURRENT", "DATE_RANGE"];
    if (!validTypes.includes(bookingType)) {
      return res.status(400).json({ error: "Type de réservation invalide." });
    }

    // 2. Nettoyage et cohérence des données selon le type
    let finalDuration = null;
    let finalMaxCapacity = 1;

    // Pour les rendez-vous solos et le Pilates, la durée du cours/RDV est requise
    if (bookingType === "TIME_SLOT" || bookingType === "CAPACITY_RECURRENT") {
      if (!duration) return res.status(400).json({ error: `La durée est requise pour le type ${bookingType}.` });
      finalDuration = Number(duration);
    }

    // Pour un événement unique (Conférence, Masterclass sur une seule date)
    if (bookingType === "CAPACITY") {
      if (!maxCapacity) return res.status(400).json({ error: "La capacité maximale globale est requise pour le type CAPACITY." });
      finalMaxCapacity = Number(maxCapacity);
    }

    // 3. Création de la ressource et mapping dynamique des disponibilités
    const newResource = await prisma.bookableResource.create({
      data: {
        agentId,
        title,
        description: description ?? '',
        userId: req.userId!,
        price: Number(price),
        bookingType,
        duration: finalDuration,
        maxCapacity: finalMaxCapacity, // Reste à 1 par défaut pour TIME_SLOT/DATE_RANGE
        
        availabilities: availabilities && Array.isArray(availabilities) ? {
          create: availabilities.map((av: any) => {
            // Logique spécifique pour CAPACITY_RECURRENT (ex: Pilates)
            // Si le frontend envoie une capacité par créneau, on la prend, sinon on met 1 par défaut
            let slotCapacity = 1;
            if (bookingType === "CAPACITY_RECURRENT") {
              slotCapacity = av.maxCapacity ? Number(av.maxCapacity) : 10; // 10 par défaut si non spécifié
            }

            return {
              dayOfWeek: av.dayOfWeek !== undefined ? Number(av.dayOfWeek) : null,
              startTime: av.startTime || null,
              endTime: av.endTime || null,
              maxCapacity: slotCapacity, // On injecte la capacité au niveau du créneau !
              specificDate: av.specificDate ? new Date(av.specificDate) : null,
              isUnavailableBlock: av.isUnavailableBlock || false,
              blockStartDate: av.blockStartDate ? new Date(av.blockStartDate) : null,
              blockEndDate: av.blockEndDate ? new Date(av.blockEndDate) : null,
            };
          })
        } : undefined
      },
      include: {
        availabilities: true 
      }
    });

    // Correction du status code (201 pour la création)
    return res.status(201).json({
      success: true,
      message: "Le service réservable a été créé avec succès.",
      resource: newResource
    });

  } catch (error) {
    console.error("Erreur createBookableResource:", error);
    return res.status(500).json({ error: "Erreur interne lors de la création du service." });
  }
};
export const getAllBookings = async (req: Request, res: Response) => {
  try {
    const { agentId } = req.query;
    const resources = await prisma.bookableResource.findMany({
      where: { agentId: String(agentId), agent: { userId: req.userId! } },
      include: { availabilities: true }
    });
    res.json(resources);
  } catch (e){
    console.error(e);
    res.status(500).json({ error: "Impossible de récupérer les prestations." });
  }
};
export const addResourceAvailabilities = async (req: Request, res: Response) => {
  try {
   
    const { availabilities , id } = req.body ?? {}; 
    // 1. Validation des entrées de base
    if (!id) {
      return res.status(400).json({ error: "L'identifiant du service est obligatoire." });
    }

    if (!availabilities || !Array.isArray(availabilities) || availabilities.length === 0) {
      return res.status(400).json({ error: "Un tableau de disponibilités non vide est requis." });
    }

    // 2. Vérifier si la ressource existe et récupérer son type de gestion (bookingType)
    const existingResource = await prisma.bookableResource.findFirst({
      where: { id: String(id), agent: { userId: req.userId! } },
    });

    if (!existingResource) {
      return res.status(404).json({ error: "Le service spécifié est introuvable." });
    }

    // 3. Traitement et injection des nouvelles disponibilités
    const updatedResource = await prisma.bookableResource.update({
      where: { id },
      data: {
        availabilities: {
          // On utilise "create" pour ajouter les nouveaux éléments au tableau existant
          create: availabilities.map((av: any) => {
            
            // Logique de capacité identique à ton service de création
            let slotCapacity = 1;
            if (existingResource.bookingType === "CAPACITY_RECURRENT") {
              slotCapacity = av.maxCapacity ? Number(av.maxCapacity) : 10;
            } else if (existingResource.bookingType === "CAPACITY") {
              slotCapacity = existingResource.maxCapacity; 
            }

            return {
              dayOfWeek: av.dayOfWeek !== undefined ? Number(av.dayOfWeek) : null,
              startTime: av.startTime || null,
              endTime: av.endTime || null,
              maxCapacity: slotCapacity,
              specificDate: av.specificDate ? new Date(av.specificDate) : null,
              isUnavailableBlock: av.isUnavailableBlock || false,
              blockStartDate: av.blockStartDate ? new Date(av.blockStartDate) : null,
              blockEndDate: av.blockEndDate ? new Date(av.blockEndDate) : null,
            };
          }),
        },
      },
      // On inclut les disponibilités mises à jour pour renvoyer la ressource complète au front-end
      include: {
        availabilities: true,
      },
    });

    return res.status(200).json(updatedResource);

  } catch (error) {
    console.error("Erreur addResourceAvailabilities:", error);
    return res.status(500).json({ error: "Erreur interne lors de l'ajout des disponibilités." });
  }
};
export const getUserBookings = async (req: Request, res: Response) => {
  try {
    // Récupère les réservations dont la ressource appartient à l'utilisateur connecté
    const bookings = await prisma.booking.findMany({
      where: {
        resource: {
          // Via l'agent : les anciennes ressources n'ont pas de userId
          agent: { userId: req.userId! }
        }
      },
      include: {
        resource: {
          select: {
            title: true,  // Récupère le nom de la prestation (ex: "Séance Pilates")
            price: true, // Récupère le tarif de la prestation
            duration: true
          }
        }
      },
      orderBy: {
        startDate: "desc" // Les plus récentes en premier
      }
    });

    // Formate les données pour correspondre exactement à ce qu'attend ton frontend
    const formattedBookings = bookings.map((b) => {
      // Sans date de fin, on la déduit de la durée de la prestation
      const end = b.endDate ?? (b.resource.duration ? addMinutes(b.startDate, b.resource.duration) : null);
      return {
        id: b.id,
        clientName: b.customerName,
        clientPhone: b.customerPhone,
        serviceTitle: b.resource.title,
        date: b.startDate,
        timeSlot: [b.startDate, end].filter((d) => d !== null).map((d) => format(d, 'HH:mm')).join(' - '),
        price: b.resource.price,
        status: b.status, // "PENDING", "CONFIRMED", ou "CANCELLED"
        paymentStatus: b.paymentStatus
      };
    });

    return res.status(200).json(formattedBookings);

  } catch (error) {
    console.error("Erreur getUserBookings:", error);
    return res.status(500).json({ error: "Impossible de récupérer les réservations." });
  }
};
