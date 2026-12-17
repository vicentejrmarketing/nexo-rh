-- CreateEnum
CREATE TYPE "TrialStatus" AS ENUM ('IN_TRIAL', 'APPROVED', 'IN_ADMISSION');

-- CreateEnum
CREATE TYPE "ExperienceDecision" AS ENUM ('EXTENDED', 'EFFECTIVE', 'TERMINATED');

-- AlterTable
ALTER TABLE "candidate_jobs" ADD COLUMN     "exp1DecidedAt" TIMESTAMP(3),
ADD COLUMN     "exp1Decision" "ExperienceDecision",
ADD COLUMN     "exp1Note" TEXT,
ADD COLUMN     "exp2DecidedAt" TIMESTAMP(3),
ADD COLUMN     "exp2Decision" "ExperienceDecision",
ADD COLUMN     "exp2Note" TEXT,
ADD COLUMN     "trialHireDate" TIMESTAMP(3),
ADD COLUMN     "trialNote" TEXT,
ADD COLUMN     "trialStartedAt" TIMESTAMP(3),
ADD COLUMN     "trialStatus" "TrialStatus";
