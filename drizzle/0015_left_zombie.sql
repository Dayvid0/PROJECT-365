CREATE TABLE `daily_reflections` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`item_id` text NOT NULL,
	`phase` text DEFAULT 'open' NOT NULL,
	`note` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `date`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `daily_reflections_user_updated_idx` ON `daily_reflections` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `reading_books` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`habit_id` text,
	`title` text NOT NULL,
	`author` text NOT NULL,
	`total_pages` integer NOT NULL,
	`current_page` integer DEFAULT 0 NOT NULL,
	`completion_rule` text DEFAULT 'page-10' NOT NULL,
	`cover_image_url` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `reading_books_user_idx` ON `reading_books` (`user_id`);--> statement-breakpoint
CREATE INDEX `reading_books_user_habit_idx` ON `reading_books` (`user_id`,`habit_id`);--> statement-breakpoint
CREATE TABLE `reading_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`book_id` text NOT NULL,
	`date` text NOT NULL,
	`page` integer,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`book_id`) REFERENCES `reading_books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reading_notes_user_book_idx` ON `reading_notes` (`user_id`,`book_id`);--> statement-breakpoint
CREATE TABLE `reading_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`book_id` text NOT NULL,
	`date` text NOT NULL,
	`start_page` integer NOT NULL,
	`end_page` integer NOT NULL,
	`pages_read` integer NOT NULL,
	`minutes` integer DEFAULT 0 NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`book_id`) REFERENCES `reading_books`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reading_sessions_user_book_date_idx` ON `reading_sessions` (`user_id`,`book_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `reading_sessions_user_book_date_uidx` ON `reading_sessions` (`user_id`,`book_id`,`date`);--> statement-breakpoint
ALTER TABLE `user_preferences` ADD `daily_reflection_enabled` integer DEFAULT true NOT NULL;