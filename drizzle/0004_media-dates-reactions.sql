ALTER TYPE "public"."message_kind" ADD VALUE 'video';--> statement-breakpoint
ALTER TYPE "public"."message_kind" ADD VALUE 'voice';--> statement-breakpoint
ALTER TYPE "public"."message_kind" ADD VALUE 'event';--> statement-breakpoint
CREATE TABLE "message_reactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"emoji_cipher" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "start_date" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "gallery_photos" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "message_attachments" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "dob_personal" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "dob_connection" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "anniversary_cipher" text;--> statement-breakpoint
ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_reactions" ADD CONSTRAINT "message_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "message_reactions_message_user_idx" ON "message_reactions" USING btree ("message_id","user_id");