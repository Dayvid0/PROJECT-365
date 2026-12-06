CREATE TABLE IF NOT EXISTS `quotes` (
	`id` integer PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`author` text NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`text_hash` text NOT NULL,
	`source` text DEFAULT 'QuoteSlate' NOT NULL,
	`source_url` text NOT NULL,
	`license` text NOT NULL,
	`attribution` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `quotes_text_hash_uidx` ON `quotes` (`text_hash`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `quotes_active_id_idx` ON `quotes` (`is_active`,`id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `quotes_source_idx` ON `quotes` (`source`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `daily_quotes` (
	`subject` text NOT NULL,
	`surface` text NOT NULL,
	`date` text NOT NULL,
	`quote_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`subject`, `surface`, `date`),
	FOREIGN KEY (`quote_id`) REFERENCES `quotes`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `daily_quotes_quote_idx` ON `daily_quotes` (`quote_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `daily_quotes_subject_date_idx` ON `daily_quotes` (`subject`,`surface`,`date`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `quote_favorites` (
	`user_id` text NOT NULL,
	`quote_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `quote_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`quote_id`) REFERENCES `quotes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `quote_favorites_user_created_idx` ON `quote_favorites` (`user_id`,`created_at`);
