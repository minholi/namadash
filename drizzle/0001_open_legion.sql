CREATE TABLE "data_dictionaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"title" text NOT NULL,
	"scope" text,
	"content" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text DEFAULT 'local' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'mcp' NOT NULL,
	"profile" text DEFAULT 'auto' NOT NULL,
	"url" text,
	"auth" text DEFAULT 'none' NOT NULL,
	"secret" text,
	"read_tools" jsonb,
	"query_tools" jsonb,
	"scopes" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"origin" text DEFAULT 'ui' NOT NULL,
	"created_by" text DEFAULT 'local' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "data_sources" ("id", "name", "kind", "profile", "auth", "enabled", "origin", "created_by")
VALUES ('00000000-0000-4000-8000-000000000001', 'Dados simulados', 'simulated', 'simulated', 'none', true, 'builtin', 'system')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "source_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "source_id" uuid DEFAULT '00000000-0000-4000-8000-000000000001' NOT NULL;--> statement-breakpoint
ALTER TABLE "data_dictionaries" ADD CONSTRAINT "data_dictionaries_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "data_dictionaries_source_title_unique" ON "data_dictionaries" USING btree ("source_id","title");--> statement-breakpoint
CREATE UNIQUE INDEX "data_sources_url_unique" ON "data_sources" USING btree ("url");--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;