CREATE TABLE "note_mention_recipients" (
	"note_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"ranges" jsonb NOT NULL,
	CONSTRAINT "note_mention_recipients_ranges_check" CHECK (jsonb_typeof("note_mention_recipients"."ranges") = 'array' and jsonb_array_length("note_mention_recipients"."ranges") > 0)
);
--> statement-breakpoint
ALTER TABLE "note_mention_recipients" ADD CONSTRAINT "note_mention_recipients_note_id_application_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."application_notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_mention_recipients" ADD CONSTRAINT "note_mention_recipients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "note_mention_recipients_note_user_idx" ON "note_mention_recipients" USING btree ("note_id","user_id");--> statement-breakpoint
CREATE INDEX "note_mention_recipients_user_idx" ON "note_mention_recipients" USING btree ("user_id");