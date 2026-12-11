ALTER TABLE `user_preferences` ADD `journal_habit_id` text REFERENCES `habits`(`id`) ON DELETE SET NULL;
