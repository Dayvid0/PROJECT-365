CREATE TABLE `new_year_campaign_states` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`campaign_id` text DEFAULT 'new-year-2027' NOT NULL,
	`acknowledged` integer DEFAULT false NOT NULL,
	`deferred` integer DEFAULT false NOT NULL,
	`deferred_at` integer,
	`first_impression_at` integer NOT NULL,
	`last_shown_at` integer,
	`push_delivered` integer DEFAULT false NOT NULL,
	`push_delivered_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `new_year_campaign_states_user_uidx` ON `new_year_campaign_states` (`user_id`);--> statement-breakpoint
CREATE INDEX `new_year_campaign_states_campaign_idx` ON `new_year_campaign_states` (`campaign_id`);
