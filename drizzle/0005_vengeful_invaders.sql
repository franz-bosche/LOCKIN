CREATE TABLE "hobby" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"goal" text,
	"deadline" date,
	"weekly" integer NOT NULL,
	"stages" jsonb,
	"streak" integer DEFAULT 0 NOT NULL,
	"best" integer DEFAULT 0 NOT NULL,
	"open_from" date NOT NULL,
	"finished_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hobby_session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"hobby_id" text NOT NULL,
	"day" date NOT NULL,
	"stage" text,
	"status" text DEFAULT 'attiva' NOT NULL,
	"seconds" integer DEFAULT 0 NOT NULL,
	"running_since" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hobby" ADD CONSTRAINT "hobby_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hobby_session" ADD CONSTRAINT "hobby_session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hobby_session" ADD CONSTRAINT "hobby_session_hobby_id_hobby_id_fk" FOREIGN KEY ("hobby_id") REFERENCES "public"."hobby"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hobby_user_idx" ON "hobby" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "hobby_session_idx" ON "hobby_session" USING btree ("hobby_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "hobby_session_open_idx" ON "hobby_session" USING btree ("hobby_id") WHERE "hobby_session"."status" = 'attiva';