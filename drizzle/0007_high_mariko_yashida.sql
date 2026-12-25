ALTER TABLE "exam" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "exam" ADD COLUMN "grade" integer;--> statement-breakpoint
ALTER TABLE "exam" ADD COLUMN "laude" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exam" ADD COLUMN "cfu" integer;