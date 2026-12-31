CREATE TABLE `resolve_completion_awards` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`habit_name_snapshot` text NOT NULL,
	`habit_date` text NOT NULL,
	`timezone` text NOT NULL,
	`was_scheduled` integer NOT NULL,
	`schedule_snapshot` text,
	`schedule_version` integer,
	`state` text NOT NULL,
	`active_tx_id` text,
	`earn_sequence` integer DEFAULT 1 NOT NULL,
	`reversal_sequence` integer DEFAULT 0 NOT NULL,
	`awarded_at` integer,
	`reversed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resolve_completion_awards_user_habit_date_uidx` ON `resolve_completion_awards` (`user_id`,`habit_id`,`habit_date`);--> statement-breakpoint
CREATE INDEX `resolve_completion_awards_user_state_idx` ON `resolve_completion_awards` (`user_id`,`state`);--> statement-breakpoint
CREATE INDEX `resolve_completion_awards_user_date_idx` ON `resolve_completion_awards` (`user_id`,`habit_date`);--> statement-breakpoint
CREATE TABLE `resolve_rule_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`points_per_qualifying_day` integer DEFAULT 10 NOT NULL,
	`effective_from_date` text NOT NULL,
	`effective_until_date` text,
	`is_active` integer DEFAULT true NOT NULL,
	`config` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resolve_rule_versions_version_uidx` ON `resolve_rule_versions` (`version`);--> statement-breakpoint
CREATE INDEX `resolve_rule_versions_effective_idx` ON `resolve_rule_versions` (`is_active`,`effective_from_date`);--> statement-breakpoint
CREATE TABLE `resolve_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_resolve` integer NOT NULL,
	`habit_id` text,
	`habit_date` text,
	`timezone` text,
	`source` text,
	`rule_version` integer,
	`completion_award_id` text,
	`reference_tx_id` text,
	`idempotency_key` text NOT NULL,
	`reason` text,
	`metadata` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reference_tx_id`) REFERENCES `resolve_transactions`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "resolve_transactions_amount_check" CHECK("resolve_transactions"."amount_resolve" <> 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `resolve_transactions_idempotency_key_uidx` ON `resolve_transactions` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `resolve_transactions_user_created_idx` ON `resolve_transactions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `resolve_transactions_user_kind_idx` ON `resolve_transactions` (`user_id`,`kind`);--> statement-breakpoint
CREATE INDEX `resolve_transactions_user_habit_date_idx` ON `resolve_transactions` (`user_id`,`habit_id`,`habit_date`);--> statement-breakpoint
CREATE INDEX `resolve_transactions_award_idx` ON `resolve_transactions` (`completion_award_id`);--> statement-breakpoint
CREATE TABLE `resolve_wallets` (
	`user_id` text PRIMARY KEY NOT NULL,
	`available_balance` integer DEFAULT 0 NOT NULL,
	`lifetime_earned` integer DEFAULT 0 NOT NULL,
	`lifetime_spent` integer DEFAULT 0 NOT NULL,
	`lifetime_reversed` integer DEFAULT 0 NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
