ALTER TABLE `finance_import_batches` ADD `file_hash` text;
--> statement-breakpoint
CREATE INDEX `finance_import_batches_user_hash_idx` ON `finance_import_batches` (`user_id`, `file_hash`);
