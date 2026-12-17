CREATE TABLE IF NOT EXISTS `journal_entry_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`user_id` text NOT NULL,
	`version` integer NOT NULL,
	`title` text,
	`body` text DEFAULT '' NOT NULL,
	`saved_at` integer NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `journal_entry_versions_entry_version_idx` ON `journal_entry_versions` (`entry_id`,`version`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `journal_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`pin_hash` text,
	`pin_failed_attempts` integer DEFAULT 0 NOT NULL,
	`pin_locked_until` integer,
	`lock_timeout_minutes` integer DEFAULT 5 NOT NULL,
	`blur_previews` integer DEFAULT false NOT NULL,
	`reminder_time` text,
	`reminder_enabled` integer DEFAULT false NOT NULL,
	`timezone` text,
	`freezes_per_month` integer DEFAULT 2 NOT NULL,
	`share_streak_only` integer DEFAULT false NOT NULL,
	`dismissed_insights` text DEFAULT '{}' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `journal_streak_freezes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`frozen_date` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `journal_streak_freezes_user_date_uidx` ON `journal_streak_freezes` (`user_id`,`frozen_date`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `journal_prompts` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`text` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `journal_pinned_prompts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`prompt_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `journal_pinned_prompts_user_prompt_uidx` ON `journal_pinned_prompts` (`user_id`,`prompt_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `journal_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`entry_id` text NOT NULL,
	`user_id` text NOT NULL,
	`storage_path` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `journal_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `journal_attachments_entry_idx` ON `journal_attachments` (`entry_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `journal_attachments_user_idx` ON `journal_attachments` (`user_id`);
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `body_plain` text;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `word_count` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `feelings` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `feeling_intensity` integer;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `energy` integer;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `influences` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `linked_goal_id` text REFERENCES `goals`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `linked_habit_id` text REFERENCES `habits`(`id`) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `is_starred` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `is_one_line` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `is_draft` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `unlock_at` integer;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `deleted_at` integer;
--> statement-breakpoint
ALTER TABLE `journal_entries` ADD `version` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `journal_entries_user_starred_idx` ON `journal_entries` (`user_id`,`is_starred`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `journal_entries_user_deleted_idx` ON `journal_entries` (`user_id`,`deleted_at`);
--> statement-breakpoint
INSERT OR IGNORE INTO `journal_prompts` (`id`, `category`, `text`) VALUES
	('gratitude-1', 'gratitude', 'What are three small things that made today feel good?'),
	('gratitude-2', 'gratitude', 'Who are you grateful for right now, and why?'),
	('gratitude-3', 'gratitude', 'What part of your day would you like to remember?'),
	('gratitude-4', 'gratitude', 'What comfort did you notice today that you usually overlook?'),
	('gratitude-5', 'gratitude', 'What is something your past self would be glad you have now?'),
	('gratitude-6', 'gratitude', 'What did someone do for you recently that you appreciate?'),
	('gratitude-7', 'gratitude', 'What made you smile today, even briefly?'),
	('gratitude-8', 'gratitude', 'What is one thing you are thankful for in your body or health today?'),
	('work-1', 'work', 'What felt meaningful in your work today?'),
	('work-2', 'work', 'What is one thing you want to finish tomorrow?'),
	('work-3', 'work', 'What drained your focus today, and what helped it return?'),
	('work-4', 'work', 'What did you learn at work today?'),
	('work-5', 'work', 'Where did you make progress, even if it was small?'),
	('work-6', 'work', 'What would make tomorrow at work feel lighter?'),
	('work-7', 'work', 'What is a challenge you are working through right now?'),
	('work-8', 'work', 'What boundary would help you protect your focus this week?'),
	('relationships-1', 'relationships', 'Who did you feel close to today?'),
	('relationships-2', 'relationships', 'What conversation stayed with you today?'),
	('relationships-3', 'relationships', 'How did you show up for someone you care about?'),
	('relationships-4', 'relationships', 'What do you appreciate about a person in your life right now?'),
	('relationships-5', 'relationships', 'Where could you be a little more open with someone this week?'),
	('relationships-6', 'relationships', 'What relationship feels supportive right now?'),
	('relationships-7', 'relationships', 'Who would you like to reach out to soon, and what would you say?'),
	('relationships-8', 'relationships', 'What did you learn about yourself from someone else today?'),
	('energy-1', 'energy', 'What gave you energy today?'),
	('energy-2', 'energy', 'What left you feeling tired today?'),
	('energy-3', 'energy', 'When did you feel most awake today?'),
	('energy-4', 'energy', 'What small habit helped your energy today?'),
	('energy-5', 'energy', 'What would help you rest well tonight?'),
	('energy-6', 'energy', 'Where did you spend your energy today, and was it worth it?'),
	('energy-7', 'energy', 'What made you feel calm today?'),
	('energy-8', 'energy', 'What are you looking forward to that brings you energy?'),
	('tomorrow-1', 'tomorrow', 'What is one thing you want to do for yourself tomorrow?'),
	('tomorrow-2', 'tomorrow', 'What would make tomorrow feel like a good day?'),
	('tomorrow-3', 'tomorrow', 'What can you let go of before you sleep tonight?'),
	('tomorrow-4', 'tomorrow', 'What small step will move you closer to a goal tomorrow?'),
	('tomorrow-5', 'tomorrow', 'How do you want to feel when you wake up tomorrow?'),
	('tomorrow-6', 'tomorrow', 'What is one thing on tomorrow''s list that you can prepare for now?'),
	('tomorrow-7', 'tomorrow', 'What would you like to say to your future self?'),
	('tomorrow-8', 'tomorrow', 'What is one kind thing you can do for tomorrow-you?');
