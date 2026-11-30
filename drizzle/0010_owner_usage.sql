CREATE TABLE `platform_events` (
	`id` text PRIMARY KEY NOT NULL,
	`visitor` text NOT NULL,
	`visit` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`name` text NOT NULL,
	`screen` text,
	`viewport` text,
	CONSTRAINT "platform_events_shape" CHECK(("platform_events"."name" = 'screen_viewed' and "platform_events"."screen" is not null and "platform_events"."viewport" is not null) or ("platform_events"."name" in ('onboarding_completed','habit_created','check_in_completed','weekly_review_opened','weekly_review_completed') and "platform_events"."screen" is null and "platform_events"."viewport" is null))
);
--> statement-breakpoint
CREATE INDEX `platform_events_time_idx` ON `platform_events` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `platform_events_visitor_time_idx` ON `platform_events` (`visitor`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `platform_events_visit_time_idx` ON `platform_events` (`visit`,`occurred_at`);