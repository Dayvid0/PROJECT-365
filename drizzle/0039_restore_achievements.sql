CREATE TABLE `achievements` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`threshold` integer NOT NULL,
	`icon` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `achievements_code_uidx` ON `achievements` (`code`);--> statement-breakpoint
CREATE TABLE `restore_baseline` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`restored_at` integer NOT NULL,
	`restored_date` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `restore_baseline_user_habit_uidx` ON `restore_baseline` (`user_id`,`habit_id`);--> statement-breakpoint
CREATE TABLE `user_achievements` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`habit_id` text NOT NULL,
	`achievement_code` text NOT NULL,
	`habit_name_snapshot` text NOT NULL,
	`earned_date` text NOT NULL,
	`earned_at` integer NOT NULL,
	`streak_at_award` integer NOT NULL,
	`rule_version` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_achievements_user_habit_code_uidx` ON `user_achievements` (`user_id`,`habit_id`,`achievement_code`);--> statement-breakpoint
CREATE INDEX `user_achievements_user_earned_idx` ON `user_achievements` (`user_id`,`earned_date`);--> statement-breakpoint
INSERT OR IGNORE INTO `achievements` (`id`,`code`,`name`,`description`,`threshold`,`icon`,`sort_order`,`is_active`,`created_at`,`updated_at`) VALUES
	('ach_first_mark','first-mark','First Mark','You have started building consistency.',5,'first-mark',1,1,1767225600000,1767225600000),
	('ach_building_rhythm','building-rhythm','Building Rhythm','Your repeated effort is becoming a pattern.',10,'building-rhythm',2,1,1767225600000,1767225600000),
	('ach_rooted','rooted','Rooted','You have established a meaningful practice.',25,'rooted',3,1,1767225600000,1767225600000),
	('ach_resilient','resilient','Resilient','You have continued showing up over time.',50,'resilient',4,1,1767225600000,1767225600000),
	('ach_unshakeable','unshakeable','Unshakeable','You have demonstrated sustained commitment.',100,'unshakeable',5,1,1767225600000,1767225600000);