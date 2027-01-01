CREATE TABLE `user_perks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`perk_key` text NOT NULL,
	`perk_kind` text NOT NULL,
	`reason` text,
	`granted_by` text NOT NULL,
	`granted_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	`revoked_by` text,
	`revoke_reason` text,
	`resolve_amount` integer,
	`resolve_tx_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_perks_user_idx` ON `user_perks` (`user_id`);--> statement-breakpoint
CREATE INDEX `user_perks_active_idx` ON `user_perks` (`user_id`,`revoked_at`,`expires_at`);--> statement-breakpoint
CREATE TABLE `owner_audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`target_user_id` text,
	`metadata` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `owner_audit_log_created_idx` ON `owner_audit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `owner_audit_log_target_idx` ON `owner_audit_log` (`target_user_id`);
