-- Renomme la valeur existante : les réservations déjà annulées sont conservées
ALTER TYPE "BookingStatus" RENAME VALUE 'CANCELLE' TO 'CANCELLED';

-- Les commandes existantes n'ont pas décrémenté le stock
ALTER TABLE "orders" ADD COLUMN "stock_reserved" BOOLEAN NOT NULL DEFAULT false;
