CREATE TYPE "public"."client_event_type" AS ENUM('geolocation_denied', 'geocode_empty', 'suggestion_picked', 'pin_dropped', 'pin_dragged', 'api_error');--> statement-breakpoint
CREATE TYPE "public"."dest_type" AS ENUM('stop', 'place', 'map_pin');--> statement-breakpoint
CREATE TYPE "public"."device_type" AS ENUM('mobile', 'desktop');--> statement-breakpoint
CREATE TYPE "public"."geocode_source" AS ENUM('override', 'cache', 'google', 'nominatim', 'photon', 'manual');--> statement-breakpoint
CREATE TYPE "public"."itinerary_event_kind" AS ENUM('viewed', 'expanded', 'selected');--> statement-breakpoint
CREATE TYPE "public"."origin_type" AS ENUM('gps', 'typed', 'map_pin', 'stop');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('draft', 'submitted', 'approved', 'rejected', 'applied');--> statement-breakpoint
CREATE TYPE "public"."proposal_type" AS ENUM('add_stop', 'move_stop', 'add_route_stop', 'increase_frequency', 'new_route', 'note');--> statement-breakpoint
CREATE TYPE "public"."search_status" AS ENUM('ok', 'no_route', 'error', 'not_found');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('viewer', 'editor', 'admin');--> statement-breakpoint
CREATE TABLE "accounts" (
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_type" "device_type",
	"user_agent_family" text
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"before" jsonb,
	"after" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"type" "client_event_type" NOT NULL,
	"payload" jsonb,
	"is_demo" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_od_flows" (
	"day" date NOT NULL,
	"origin_hex_id" text NOT NULL,
	"dest_hex_id" text NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_od_flows_day_origin_hex_id_dest_hex_id_pk" PRIMARY KEY("day","origin_hex_id","dest_hex_id")
);
--> statement-breakpoint
CREATE TABLE "daily_place_stats" (
	"day" date NOT NULL,
	"dest_label_norm" text NOT NULL,
	"dest_hex_id" text NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"nearest_stop_id" integer,
	CONSTRAINT "daily_place_stats_day_dest_label_norm_dest_hex_id_pk" PRIMARY KEY("day","dest_label_norm","dest_hex_id")
);
--> statement-breakpoint
CREATE TABLE "daily_route_stats" (
	"day" date NOT NULL,
	"route_no" text NOT NULL,
	"hour" integer NOT NULL,
	"weekday" integer NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"selections" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_route_stats_day_route_no_hour_weekday_pk" PRIMARY KEY("day","route_no","hour","weekday")
);
--> statement-breakpoint
CREATE TABLE "daily_search_stats" (
	"day" date PRIMARY KEY NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"unique_sessions" integer DEFAULT 0 NOT NULL,
	"no_route" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"avg_walk_start_m" double precision DEFAULT 0 NOT NULL,
	"avg_walk_end_m" double precision DEFAULT 0 NOT NULL,
	"avg_best_total_mins" double precision DEFAULT 0 NOT NULL,
	"direct_share" double precision DEFAULT 0 NOT NULL,
	"transfer_share" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_stop_usage" (
	"day" date NOT NULL,
	"stop_id" integer NOT NULL,
	"boardings" integer DEFAULT 0 NOT NULL,
	"alightings" integer DEFAULT 0 NOT NULL,
	"nearest_searches" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "daily_stop_usage_day_stop_id_pk" PRIMARY KEY("day","stop_id")
);
--> statement-breakpoint
CREATE TABLE "data_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_by" text,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "hex_cells" (
	"hex_id" text PRIMARY KEY NOT NULL,
	"resolution" integer DEFAULT 8 NOT NULL,
	"center_lat" double precision NOT NULL,
	"center_lng" double precision NOT NULL,
	"stop_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hex_stop_coverage" (
	"hex_id" text NOT NULL,
	"stop_id" integer NOT NULL,
	"is_own" boolean DEFAULT false NOT NULL,
	CONSTRAINT "hex_stop_coverage_hex_id_stop_id_pk" PRIMARY KEY("hex_id","stop_id")
);
--> statement-breakpoint
CREATE TABLE "itinerary_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"search_id" uuid,
	"session_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" "itinerary_event_kind" NOT NULL,
	"transfers" integer DEFAULT 0 NOT NULL,
	"route_nos" text[] NOT NULL,
	"board_stop_id" integer,
	"alight_stop_id" integer,
	"transfer_stop_id" integer,
	"total_mins" integer,
	"walk_start_m" integer,
	"walk_end_m" integer,
	"is_demo" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "proposal_type" NOT NULL,
	"status" "proposal_status" DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"payload" jsonb,
	"evidence" jsonb,
	"created_by" text,
	"reviewed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "route_stops" (
	"route_id" integer NOT NULL,
	"seq" integer NOT NULL,
	"stop_id" integer NOT NULL,
	CONSTRAINT "route_stops_route_id_seq_pk" PRIMARY KEY("route_id","seq")
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" serial PRIMARY KEY NOT NULL,
	"route_no" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"peak_headway_min" integer,
	"offpeak_headway_min" integer,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"origin_type" "origin_type" NOT NULL,
	"origin_hex_id" text,
	"origin_lat" double precision,
	"origin_lng" double precision,
	"dest_type" "dest_type" NOT NULL,
	"dest_label" text NOT NULL,
	"dest_label_norm" text NOT NULL,
	"dest_hex_id" text,
	"dest_lat" double precision,
	"dest_lng" double precision,
	"dest_nearest_stop_id" integer,
	"status" "search_status" NOT NULL,
	"direct_count" integer DEFAULT 0 NOT NULL,
	"indirect_count" integer DEFAULT 0 NOT NULL,
	"best_total_mins" integer,
	"best_walk_start_m" integer,
	"best_walk_end_m" integer,
	"latency_ms" integer,
	"is_demo" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stops" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"hex_id" text,
	"geocode_source" "geocode_source" DEFAULT 'manual',
	"needs_review" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "unmet_demand_cells" (
	"hex_id" text PRIMARY KEY NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"no_route_share" double precision DEFAULT 0 NOT NULL,
	"transfer_share" double precision DEFAULT 0 NOT NULL,
	"avg_end_walk_m" double precision DEFAULT 0 NOT NULL,
	"priority_score" double precision DEFAULT 0 NOT NULL,
	"nearest_stop_ids" text[],
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"email_verified" timestamp with time zone,
	"image" text,
	"role" "user_role" DEFAULT 'viewer' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification_tokens" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "verification_tokens_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_events" ADD CONSTRAINT "client_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_place_stats" ADD CONSTRAINT "daily_place_stats_nearest_stop_id_stops_id_fk" FOREIGN KEY ("nearest_stop_id") REFERENCES "public"."stops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_stop_usage" ADD CONSTRAINT "daily_stop_usage_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hex_stop_coverage" ADD CONSTRAINT "hex_stop_coverage_hex_id_hex_cells_hex_id_fk" FOREIGN KEY ("hex_id") REFERENCES "public"."hex_cells"("hex_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hex_stop_coverage" ADD CONSTRAINT "hex_stop_coverage_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_events" ADD CONSTRAINT "itinerary_events_search_id_search_events_id_fk" FOREIGN KEY ("search_id") REFERENCES "public"."search_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_events" ADD CONSTRAINT "itinerary_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_events" ADD CONSTRAINT "itinerary_events_board_stop_id_stops_id_fk" FOREIGN KEY ("board_stop_id") REFERENCES "public"."stops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_events" ADD CONSTRAINT "itinerary_events_alight_stop_id_stops_id_fk" FOREIGN KEY ("alight_stop_id") REFERENCES "public"."stops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "itinerary_events" ADD CONSTRAINT "itinerary_events_transfer_stop_id_stops_id_fk" FOREIGN KEY ("transfer_stop_id") REFERENCES "public"."stops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_stop_id_stops_id_fk" FOREIGN KEY ("stop_id") REFERENCES "public"."stops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_events" ADD CONSTRAINT "search_events_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_events" ADD CONSTRAINT "search_events_dest_nearest_stop_id_stops_id_fk" FOREIGN KEY ("dest_nearest_stop_id") REFERENCES "public"."stops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unmet_demand_cells" ADD CONSTRAINT "unmet_demand_cells_hex_id_hex_cells_hex_id_fk" FOREIGN KEY ("hex_id") REFERENCES "public"."hex_cells"("hex_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_last_seen_idx" ON "sessions" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_id_idx" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "client_events_created_at_idx" ON "client_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "client_events_session_idx" ON "client_events" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "hex_stop_coverage_stop_id_idx" ON "hex_stop_coverage" USING btree ("stop_id");--> statement-breakpoint
CREATE INDEX "itinerary_events_created_at_idx" ON "itinerary_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "itinerary_events_route_nos_gin_idx" ON "itinerary_events" USING gin ("route_nos");--> statement-breakpoint
CREATE INDEX "itinerary_events_search_idx" ON "itinerary_events" USING btree ("search_id");--> statement-breakpoint
CREATE INDEX "proposals_status_idx" ON "proposals" USING btree ("status");--> statement-breakpoint
CREATE INDEX "proposals_created_at_idx" ON "proposals" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "route_stops_route_stop_seq_idx" ON "route_stops" USING btree ("route_id","stop_id","seq");--> statement-breakpoint
CREATE INDEX "route_stops_stop_id_idx" ON "route_stops" USING btree ("stop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_route_no_key" ON "routes" USING btree ("route_no");--> statement-breakpoint
CREATE INDEX "search_events_created_at_idx" ON "search_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "search_events_dest_hex_time_idx" ON "search_events" USING btree ("dest_hex_id","created_at");--> statement-breakpoint
CREATE INDEX "search_events_dest_label_norm_idx" ON "search_events" USING btree ("dest_label_norm");--> statement-breakpoint
CREATE INDEX "search_events_origin_hex_idx" ON "search_events" USING btree ("origin_hex_id");--> statement-breakpoint
CREATE INDEX "search_events_session_idx" ON "search_events" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stops_name_key" ON "stops" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "stops_name_lower_idx" ON "stops" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "stops_hex_id_idx" ON "stops" USING btree ("hex_id");--> statement-breakpoint
CREATE INDEX "stops_needs_review_idx" ON "stops" USING btree ("needs_review");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_key" ON "users" USING btree ("email");