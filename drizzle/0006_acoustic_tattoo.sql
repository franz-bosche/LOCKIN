CREATE TABLE "hobby_week" (
	"hobby_id" text NOT NULL,
	"week" date NOT NULL,
	"target" integer NOT NULL,
	"minutes" integer NOT NULL,
	CONSTRAINT "hobby_week_hobby_id_week_pk" PRIMARY KEY("hobby_id","week")
);
--> statement-breakpoint
ALTER TABLE "hobby_week" ADD CONSTRAINT "hobby_week_hobby_id_hobby_id_fk" FOREIGN KEY ("hobby_id") REFERENCES "public"."hobby"("id") ON DELETE cascade ON UPDATE no action;