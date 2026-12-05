CREATE TABLE IF NOT EXISTS "sanity_counters" (
	"id" text PRIMARY KEY NOT NULL,
	"value" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "sanity_counters" ("id", "value")
VALUES ('demo', 0)
ON CONFLICT ("id") DO NOTHING;
