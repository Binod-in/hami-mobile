CREATE TYPE "public"."question_category" AS ENUM('fun', 'deep', 'future', 'memories', 'gratitude', 'distance');--> statement-breakpoint
CREATE TABLE "couple_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"day_start" timestamp with time zone NOT NULL,
	"bank_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "couple_visits" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"visit_date" date NOT NULL,
	"place_cipher" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"couple_question_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"answer_cipher" text NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_bank" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "question_category" NOT NULL,
	"text_en" text NOT NULL,
	"text_ne" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "couple_questions" ADD CONSTRAINT "couple_questions_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "couple_questions" ADD CONSTRAINT "couple_questions_bank_id_question_bank_id_fk" FOREIGN KEY ("bank_id") REFERENCES "public"."question_bank"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "couple_visits" ADD CONSTRAINT "couple_visits_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "couple_visits" ADD CONSTRAINT "couple_visits_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_answers" ADD CONSTRAINT "question_answers_couple_question_id_couple_questions_id_fk" FOREIGN KEY ("couple_question_id") REFERENCES "public"."couple_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_answers" ADD CONSTRAINT "question_answers_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "couple_questions_connection_day_idx" ON "couple_questions" USING btree ("connection_id","day_start");--> statement-breakpoint
CREATE UNIQUE INDEX "question_answers_question_author_idx" ON "question_answers" USING btree ("couple_question_id","author_id");