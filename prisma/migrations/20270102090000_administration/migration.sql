-- AlterTable
ALTER TABLE "users" ADD COLUMN "is_admin" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "last_seen_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "active_days" (
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,

    CONSTRAINT "active_days_pkey" PRIMARY KEY ("user_id","day")
);

-- CreateIndex
CREATE INDEX "active_days_day_idx" ON "active_days"("day");

-- AddForeignKey
ALTER TABLE "active_days" ADD CONSTRAINT "active_days_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
