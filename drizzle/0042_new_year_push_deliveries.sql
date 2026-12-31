CREATE TABLE `new_year_push_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`campaign_id` text DEFAULT 'new-year-2027' NOT NULL,
	`delivered` integer DEFAULT false NOT NULL,
	`delivered_at` integer,
	`claim_token` text,
	`claimed_at` integer,
	`claim_expires_at` integer,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`last_attempt_at` integer,
	`next_attempt_at` integer,
	`last_failure` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `new_year_push_deliveries_user_campaign_uidx` ON `new_year_push_deliveries` (`user_id`,`campaign_id`);--> statement-breakpoint
CREATE INDEX `new_year_push_deliveries_campaign_idx` ON `new_year_push_deliveries` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `new_year_push_deliveries_campaign_delivered_idx` ON `new_year_push_deliveries` (`campaign_id`,`delivered`);--> statement-breakpoint
INSERT OR IGNORE INTO `new_year_push_deliveries` (`id`, `user_id`, `campaign_id`, `delivered`, `delivered_at`, `claim_token`, `claimed_at`, `claim_expires_at`, `attempt_count`, `last_attempt_at`, `next_attempt_at`, `last_failure`, `created_at`, `updated_at`)
SELECT lower(hex(randomblob(16))), `user_id`, `campaign_id`, 1, COALESCE(`push_delivered_at`, `updated_at`), NULL, NULL, NULL, 1, NULL, NULL, NULL, `updated_at`, `updated_at`
FROM `new_year_campaign_states`
WHERE `push_delivered` = 1;