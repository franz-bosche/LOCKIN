CREATE TABLE "exam_simulation" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"exam_id" text NOT NULL,
	"status" text DEFAULT 'attiva' NOT NULL,
	"questions" jsonb NOT NULL,
	"answers" jsonb NOT NULL,
	"answers_rev" integer DEFAULT 0 NOT NULL,
	"checks" jsonb,
	"grade" integer,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"grading_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "exam_simulation" ADD CONSTRAINT "exam_simulation_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_simulation" ADD CONSTRAINT "exam_simulation_exam_id_exam_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exam"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_simulation_user_exam_idx" ON "exam_simulation" USING btree ("user_id","exam_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_simulation_one_open_idx" ON "exam_simulation" USING btree ("exam_id") WHERE "exam_simulation"."status" != 'valutata';