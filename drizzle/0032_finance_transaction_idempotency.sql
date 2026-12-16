ALTER TABLE `finance_transactions` ADD `idempotency_key` text;
--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `idempotency_hash` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_transactions_idempotency_uidx` ON `finance_transactions` (`user_id`, `idempotency_key`);
