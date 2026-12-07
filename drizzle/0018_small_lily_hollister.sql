CREATE TABLE `task_recurrence_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`notes` text,
	`priority` text DEFAULT 'medium' NOT NULL,
	`energy` text DEFAULT 'medium' NOT NULL,
	`start_minute` integer,
	`end_minute` integer,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`due_offset_days` integer,
	`frequency` text NOT NULL,
	`interval` integer DEFAULT 1 NOT NULL,
	`weekdays` text DEFAULT '[]' NOT NULL,
	`day_of_month` integer,
	`starts_on` text NOT NULL,
	`ends_on` text,
	`max_occurrences` integer,
	`tags` text DEFAULT '[]' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "task_recurrence_interval_check" CHECK("task_recurrence_rules"."interval" >= 1 AND "task_recurrence_rules"."interval" <= 365)
);--> statement-breakpoint
CREATE INDEX `task_recurrence_rules_user_active_idx` ON `task_recurrence_rules` (`user_id`,`is_active`);--> statement-breakpoint
CREATE INDEX `task_recurrence_rules_user_starts_idx` ON `task_recurrence_rules` (`user_id`,`starts_on`);--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`parent_task_id` text,
	`title` text NOT NULL,
	`notes` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`priority` text DEFAULT 'medium' NOT NULL,
	`energy` text DEFAULT 'medium' NOT NULL,
	`due_on` text,
	`scheduled_on` text,
	`start_minute` integer,
	`end_minute` integer,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`recurrence_rule_id` text,
	`occurrence_on` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`completed_at` integer,
	`cancelled_at` integer,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recurrence_rule_id`) REFERENCES `task_recurrence_rules`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`parent_task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "tasks_parent_not_self_check" CHECK("tasks"."parent_task_id" IS NULL OR "tasks"."parent_task_id" <> "tasks"."id"),
	CONSTRAINT "tasks_start_minute_check" CHECK("tasks"."start_minute" IS NULL OR ("tasks"."start_minute" >= 0 AND "tasks"."start_minute" <= 1439)),
	CONSTRAINT "tasks_end_minute_check" CHECK("tasks"."end_minute" IS NULL OR ("tasks"."end_minute" >= 0 AND "tasks"."end_minute" <= 1439)),
	CONSTRAINT "tasks_time_order_check" CHECK("tasks"."start_minute" IS NULL OR "tasks"."end_minute" IS NULL OR "tasks"."end_minute" > "tasks"."start_minute")
);--> statement-breakpoint
CREATE INDEX `tasks_user_status_due_idx` ON `tasks` (`user_id`,`status`,`due_on`);--> statement-breakpoint
CREATE INDEX `tasks_user_scheduled_idx` ON `tasks` (`user_id`,`scheduled_on`);--> statement-breakpoint
CREATE INDEX `tasks_user_parent_idx` ON `tasks` (`user_id`,`parent_task_id`);--> statement-breakpoint
CREATE INDEX `tasks_user_archived_idx` ON `tasks` (`user_id`,`archived_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_user_rule_occurrence_uidx` ON `tasks` (`user_id`,`recurrence_rule_id`,`occurrence_on`);--> statement-breakpoint
CREATE TABLE `task_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`from_value` text,
	`to_value` text,
	`occurred_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX `task_events_user_task_occurred_idx` ON `task_events` (`user_id`,`task_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `task_events_user_occurred_idx` ON `task_events` (`user_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `calendar_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`location` text,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`start_minute` integer,
	`end_minute` integer,
	`is_all_day` integer DEFAULT false NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`color` text,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "calendar_events_date_order_check" CHECK("calendar_events"."end_date" >= "calendar_events"."start_date"),
	CONSTRAINT "calendar_events_start_minute_check" CHECK("calendar_events"."start_minute" IS NULL OR ("calendar_events"."start_minute" >= 0 AND "calendar_events"."start_minute" <= 1439)),
	CONSTRAINT "calendar_events_end_minute_check" CHECK("calendar_events"."end_minute" IS NULL OR ("calendar_events"."end_minute" >= 0 AND "calendar_events"."end_minute" <= 1439)),
	CONSTRAINT "calendar_events_time_order_check" CHECK("calendar_events"."start_minute" IS NULL OR "calendar_events"."end_minute" IS NULL OR "calendar_events"."end_minute" > "calendar_events"."start_minute"),
	CONSTRAINT "calendar_events_all_day_check" CHECK("calendar_events"."is_all_day" = 0 OR ("calendar_events"."start_minute" IS NULL AND "calendar_events"."end_minute" IS NULL)),
	CONSTRAINT "calendar_events_multiday_timed_check" CHECK("calendar_events"."start_date" = "calendar_events"."end_date" OR "calendar_events"."is_all_day" = 1)
);--> statement-breakpoint
CREATE INDEX `calendar_events_user_range_idx` ON `calendar_events` (`user_id`,`start_date`,`end_date`);--> statement-breakpoint
CREATE INDEX `calendar_events_user_archived_idx` ON `calendar_events` (`user_id`,`archived_at`);
