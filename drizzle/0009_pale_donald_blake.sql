CREATE TABLE `finance_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`currency` text DEFAULT 'UGX' NOT NULL,
	`opening_balance` integer DEFAULT 0 NOT NULL,
	`current_balance` integer DEFAULT 0 NOT NULL,
	`is_sample` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finance_accounts_user_idx` ON `finance_accounts` (`user_id`);--> statement-breakpoint
CREATE TABLE `finance_budgets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`scope` text NOT NULL,
	`category_id` text,
	`period` text DEFAULT 'monthly' NOT NULL,
	`amount` integer NOT NULL,
	`rollover` integer DEFAULT false NOT NULL,
	`start_date` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finance_budgets_user_idx` ON `finance_budgets` (`user_id`,`period`);--> statement-breakpoint
CREATE TABLE `finance_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finance_categories_user_idx` ON `finance_categories` (`user_id`,`position`);--> statement-breakpoint
CREATE TABLE `finance_debts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`lender` text NOT NULL,
	`original_amount` integer DEFAULT 0 NOT NULL,
	`outstanding_balance` integer DEFAULT 0 NOT NULL,
	`total_principal_paid` integer DEFAULT 0 NOT NULL,
	`total_interest_paid` integer DEFAULT 0 NOT NULL,
	`interest_rate_bps` integer DEFAULT 0 NOT NULL,
	`loan_date` text,
	`due_date` text,
	`status` text DEFAULT 'needs_details' NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finance_debts_user_idx` ON `finance_debts` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `finance_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`target_amount` integer NOT NULL,
	`opening_saved` integer DEFAULT 0 NOT NULL,
	`current_saved` integer DEFAULT 0 NOT NULL,
	`target_date` text,
	`contribution_frequency` text DEFAULT 'monthly' NOT NULL,
	`contribution_amount` integer DEFAULT 0 NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finance_goals_user_idx` ON `finance_goals` (`user_id`,`position`);--> statement-breakpoint
CREATE TABLE `finance_import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`file_name` text NOT NULL,
	`row_count` integer DEFAULT 0 NOT NULL,
	`issue_count` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'preview' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `finance_import_batches_user_idx` ON `finance_import_batches` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `finance_recurring_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`account_id` text NOT NULL,
	`related_account_id` text,
	`category_id` text,
	`amount` integer NOT NULL,
	`cadence` text NOT NULL,
	`next_run_date` text NOT NULL,
	`end_date` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`related_account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `finance_recurring_user_idx` ON `finance_recurring_rules` (`user_id`,`next_run_date`);--> statement-breakpoint
CREATE TABLE `finance_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`related_account_id` text,
	`type` text NOT NULL,
	`category_id` text,
	`subcategory` text,
	`amount` integer NOT NULL,
	`occurred_on` text,
	`occurred_at` integer,
	`date_precision` text DEFAULT 'day' NOT NULL,
	`description` text NOT NULL,
	`merchant` text,
	`notes` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`import_batch_id` text,
	`import_row_key` text,
	`debt_id` text,
	`goal_id` text,
	`recurring_rule_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`related_account_id`) REFERENCES `finance_accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`import_batch_id`) REFERENCES `finance_import_batches`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`debt_id`) REFERENCES `finance_debts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`goal_id`) REFERENCES `finance_goals`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`recurring_rule_id`) REFERENCES `finance_recurring_rules`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "finance_transactions_amount_check" CHECK("finance_transactions"."amount" > 0),
	CONSTRAINT "finance_transactions_date_precision_check" CHECK(("finance_transactions"."date_precision" <> 'unknown' OR ("finance_transactions"."occurred_on" IS NULL AND "finance_transactions"."occurred_at" IS NULL)))
);
--> statement-breakpoint
CREATE INDEX `finance_transactions_user_idx` ON `finance_transactions` (`user_id`);--> statement-breakpoint
CREATE INDEX `finance_transactions_user_date_idx` ON `finance_transactions` (`user_id`,`occurred_on`);--> statement-breakpoint
CREATE INDEX `finance_transactions_user_type_idx` ON `finance_transactions` (`user_id`,`type`);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_transactions_import_row_uidx` ON `finance_transactions` (`user_id`,`import_batch_id`,`import_row_key`);