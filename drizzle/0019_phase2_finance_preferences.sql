CREATE TABLE `finance_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`currency` text DEFAULT 'UGX' NOT NULL,
	`starting_balance` integer DEFAULT 0 NOT NULL,
	`current_balance_anchor` integer DEFAULT 0 NOT NULL,
	`budget_anchor_day` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "finance_preferences_budget_anchor_day_check" CHECK("finance_preferences"."budget_anchor_day" IS NULL OR ("finance_preferences"."budget_anchor_day" >= 1 AND "finance_preferences"."budget_anchor_day" <= 31))
);
