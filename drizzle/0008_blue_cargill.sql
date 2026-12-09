ALTER TABLE "mcp_connections" ADD COLUMN "generation" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "mcp_connections" ADD COLUMN "revoked_at" timestamp with time zone;