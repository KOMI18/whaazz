import { format, isSameDay, startOfDay } from 'date-fns';
import { BookingStatus, BookingType } from '../types/booking.js';

interface AvailabilityRule {
  dayOfWeek: number | null; // 0 = Dimanche, 1 = Lundi...
  startTime: string | null;
  endTime: string | null;
  specificDate: Date | null;
  maxCapacity: number;
  isUnavailableBlock: boolean;
  blockStartDate: Date | null;
  blockEndDate: Date | null;
}

export interface ResourceWithSchedule {
  bookingType: string;
  duration: number | null;
  maxCapacity: number;
  availabilities: AvailabilityRule[];
  bookings: { status: string; startDate: Date; endDate: Date | null }[];
}

export interface AvailabilityResult {
  available: boolean;
  message: string;
  remainingSeats?: number;
}

const no = (message: string): AvailabilityResult => ({ available: false, message });

export const evaluateAvailability = (
  resource: ResourceWithSchedule,
  start: Date,
  end: Date | null,
  now = new Date()
): AvailabilityResult => {
  const type = resource.bookingType as BookingType;
  const isRange = type === BookingType.DATE_RANGE;

  if (isRange && !end) return no("Une date de fin est requise pour ce type de réservation.");
  if (isRange && end! <= start) return no("La date de fin doit être après la date de début.");
  if (start < (isRange ? startOfDay(now) : now)) return no("Cette date est déjà passée.");

  const durationMs = (resource.duration ?? 0) * 60_000;
  const requestedEnd = isRange ? end! : new Date(start.getTime() + durationMs);

  const isBlocked = resource.availabilities.some(
    (av) =>
      av.isUnavailableBlock && av.blockStartDate && av.blockEndDate &&
      start <= av.blockEndDate && (isRange ? requestedEnd > av.blockStartDate : start >= av.blockStartDate)
  );
  if (isBlocked) return no("La ressource est indisponible à cette date.");

  const active = resource.bookings.filter((b) => b.status !== BookingStatus.CANCELLED);
  const rules = resource.availabilities.filter((av) => !av.isUnavailableBlock);
  const time = format(start, 'HH:mm');
  // Session planifiée exactement à cette heure (date précise ou récurrence hebdomadaire)
  const session = rules.find(
    (av) =>
      av.startTime === time &&
      (av.specificDate ? isSameDay(av.specificDate, start) : av.dayOfWeek === start.getDay())
  );

  const seats = (capacity: number): AvailabilityResult => {
    const taken = active.filter((b) => b.startDate.getTime() === start.getTime()).length;
    const remainingSeats = capacity - taken;
    if (remainingSeats <= 0) return no("Désolé, cette session est complète.");
    return { available: true, message: `Il reste ${remainingSeats} place(s) disponible(s).`, remainingSeats };
  };

  switch (type) {
    case BookingType.TIME_SLOT: {
      const isOpen = rules.some(
        (av) =>
          av.dayOfWeek === start.getDay() && av.startTime && av.endTime &&
          time >= av.startTime && time < av.endTime
      );
      if (!isOpen && !session) return no("L'établissement est fermé ou indisponible à cette heure.");

      const hasConflict = active.some((b) => {
        const other = b.startDate.getTime();
        return other === start.getTime() ||
          (start.getTime() < other + durationMs && requestedEnd.getTime() > other);
      });
      if (hasConflict) return no("Ce créneau horaire est déjà réservé.");
      return { available: true, message: "Créneau disponible." };
    }

    case BookingType.CAPACITY:
      // Sans session planifiée sur la ressource, seule la capacité globale s'applique
      if (rules.length > 0 && !session) return no("Il n'y a aucune session programmée pour ce jour et cette heure.");
      return seats(resource.maxCapacity);

    case BookingType.CAPACITY_RECURRENT:
      if (!session) return no("Il n'y a aucune session programmée pour ce jour et cette heure.");
      return seats(session.maxCapacity);

    case BookingType.DATE_RANGE: {
      const hasOverlap = active.some((b) => start < (b.endDate ?? b.startDate) && requestedEnd > b.startDate);
      if (hasOverlap) return no("La ressource n'est pas disponible pour ces dates.");
      return { available: true, message: "Dates disponibles." };
    }

    default:
      return no("Type de réservation inconnu.");
  }
};
