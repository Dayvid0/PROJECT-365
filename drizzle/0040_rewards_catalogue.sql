CREATE TABLE `rewards_catalogue` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`details` text NOT NULL,
	`icon` text NOT NULL,
	`availability` text DEFAULT 'coming_soon' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`resolve_price` integer,
	`feature_key` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "rewards_catalogue_category_check" CHECK("rewards_catalogue"."category" in ('insights', 'ai', 'themes', 'challenges')),
	CONSTRAINT "rewards_catalogue_availability_check" CHECK("rewards_catalogue"."availability" in ('draft', 'coming_soon', 'early_access', 'available', 'sold_out', 'retired'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rewards_catalogue_slug_uidx` ON `rewards_catalogue` (`slug`);--> statement-breakpoint
INSERT OR IGNORE INTO `rewards_catalogue` (`id`,`slug`,`category`,`name`,`description`,`details`,`icon`,`availability`,`sort_order`,`resolve_price`,`feature_key`,`created_at`,`updated_at`) VALUES
	('vault_advanced_insights','advanced-insights','insights','Advanced Insights','Go beyond the numbers. Discover deeper patterns in your habits, understand your consistency and gain a clearer picture of your personal progress.','Unlock more powerful ways to understand your journey through ETHOS.','advanced-insights','coming_soon',0,NULL,NULL,1767225600000,1767225600000),
	('vault_ethos_ai','ethos-ai','ai','ETHOS AI','Get a more personal perspective on your growth. Explore AI-powered progress reviews, guided reflection and recommendations informed by your activity.','Intelligent support built around your own journey.','ethos-ai','coming_soon',1,NULL,NULL,1767225600000,1767225600000),
	('vault_exclusive_themes','exclusive-themes','themes','Exclusive Themes','Make ETHOS your own with exclusive visual experiences, additional customisation and themes reserved for the rewards collection.','Your workspace. Your identity.','exclusive-themes','coming_soon',2,NULL,NULL,1767225600000,1767225600000),
	('vault_exclusive_challenges','exclusive-challenges','challenges','Exclusive Challenges','Take on structured challenges designed to help you pursue meaningful goals, develop consistency and explore new dimensions of personal growth.','New challenges. New experiences. New opportunities to grow.','exclusive-challenges','coming_soon',3,NULL,NULL,1767225600000,1767225600000);
