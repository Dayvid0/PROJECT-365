CREATE TABLE `platform_errors` (
	`id` text PRIMARY KEY NOT NULL,
	`occurred_at` integer NOT NULL,
	`source` text NOT NULL,
	`name` text NOT NULL,
	`message` text NOT NULL,
	`screen` text,
	`status` integer
);
--> statement-breakpoint
CREATE INDEX `platform_errors_time_idx` ON `platform_errors` (`occurred_at`);
