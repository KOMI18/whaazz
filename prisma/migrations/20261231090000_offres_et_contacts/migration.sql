-- Offre de chaque compte
ALTER TABLE "users" ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'DECOUVERTE',
ADD COLUMN "plan_until" TIMESTAMP(3),
ADD COLUMN "plan_requested" TEXT;
-- Les comptes ouverts avant les offres gardent un accès large : personne n'est coupé
UPDATE "users" SET "plan" = 'BUSINESS';

-- À qui l'agent répond
ALTER TABLE "agents" ADD COLUMN "reply_mode" TEXT NOT NULL DEFAULT 'ALL',
ADD COLUMN "contacts" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Clients différents servis chaque mois, pour les limites des offres
CREATE TABLE "monthly_contacts" (
    "user_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    CONSTRAINT "monthly_contacts_pkey" PRIMARY KEY ("user_id", "month", "phone")
);
ALTER TABLE "monthly_contacts" ADD CONSTRAINT "monthly_contacts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
