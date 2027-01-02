-- AlterTable
ALTER TABLE "users" ADD COLUMN "suspended_at" TIMESTAMP(3), ADD COLUMN "suspended_reason" TEXT, ADD COLUMN "admin_note" TEXT;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN "months" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "admin_actions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "admin" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_actions_user_id_created_at_idx" ON "admin_actions"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
