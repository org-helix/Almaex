ALTER TABLE "notes" ADD COLUMN "preview" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
-- Previews of the notes written before this version (the app recomputes them on each save).
UPDATE "notes" SET "preview" = left(trim(regexp_replace(regexp_replace(coalesce((
  SELECT string_agg(b->>'text', ' ')
  FROM jsonb_array_elements("blocks") AS b
  WHERE b->>'type' NOT IN ('drawing', 'divider', 'code')
), ''), '[*_`~]', '', 'g'), '\s+', ' ', 'g')), 160);
