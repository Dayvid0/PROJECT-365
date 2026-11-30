CREATE TABLE `platform_browser_consents` (
	`visitor` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `platform_consents_expiry_idx` ON `platform_browser_consents` (`expires_at`);