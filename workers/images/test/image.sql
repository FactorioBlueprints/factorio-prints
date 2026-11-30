-- The `image` table of the factorio-prints D1 database, as the blueprints Worker's migrations leave it. That Worker
-- owns the schema; this copy exists so the image Worker's statements can be run against it in tests.
CREATE TABLE `image` (
	`id` text NOT NULL,
	`system_from` integer NOT NULL,
	`system_to` integer DEFAULT 253402300799999 NOT NULL,
	`content_type` text NOT NULL,
	`imgur_delete_hash` text,
	`height` integer NOT NULL,
	`width` integer NOT NULL,
	`system_from_text` text GENERATED ALWAYS AS (strftime('%Y-%m-%d %H:%M:%f', system_from / 1000.0, 'unixepoch')) VIRTUAL,
	`system_to_text` text GENERATED ALWAYS AS (strftime('%Y-%m-%d %H:%M:%f', system_to / 1000.0, 'unixepoch')) VIRTUAL,
	`uploaded_by_id` text,
	`byte_size` integer,
	`sha256` text,
	PRIMARY KEY(`id`, `system_to`)
);
CREATE UNIQUE INDEX `image_system_from_idx` ON `image` (`id`,`system_from`);
CREATE INDEX `image_idx_uploaded_by` ON `image` (`uploaded_by_id`,`system_to`);
CREATE INDEX `image_idx_system_to_from` ON `image` (`system_to`,`system_from`);
