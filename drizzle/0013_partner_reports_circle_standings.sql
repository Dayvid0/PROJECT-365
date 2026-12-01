CREATE TABLE `partner_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`recipient_user_id` text NOT NULL,
	`week_start` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partner_reports_owner_recipient_week_uidx` ON `partner_reports` (`owner_user_id`,`recipient_user_id`,`week_start`);--> statement-breakpoint
CREATE INDEX `partner_reports_owner_idx` ON `partner_reports` (`owner_user_id`);--> statement-breakpoint
CREATE INDEX `partner_reports_recipient_idx` ON `partner_reports` (`recipient_user_id`);--> statement-breakpoint
ALTER TABLE `circle_challenge_participants` ADD `display_alias` text;