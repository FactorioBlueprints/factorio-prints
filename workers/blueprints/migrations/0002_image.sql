ALTER TABLE `imgur_image` RENAME TO `image`;--> statement-breakpoint
ALTER TABLE `image` RENAME COLUMN "imgur_id" TO "id";--> statement-breakpoint
ALTER TABLE `image` RENAME COLUMN "imgur_type" TO "content_type";--> statement-breakpoint
ALTER TABLE `image` RENAME COLUMN "delete_hash" TO "imgur_delete_hash";--> statement-breakpoint
ALTER TABLE `blueprint` RENAME COLUMN "imgur_image_id" TO "image_id";--> statement-breakpoint
ALTER TABLE `image` ADD `uploaded_by_id` text;--> statement-breakpoint
ALTER TABLE `image` ADD `byte_size` integer;--> statement-breakpoint
ALTER TABLE `image` ADD `sha256` text;--> statement-breakpoint
DROP INDEX `imgur_image_system_from_idx`;--> statement-breakpoint
DROP INDEX `imgur_image_idx_system_to_from`;--> statement-breakpoint
CREATE UNIQUE INDEX `image_system_from_idx` ON `image` (`id`,`system_from`);--> statement-breakpoint
CREATE INDEX `image_idx_uploaded_by` ON `image` (`uploaded_by_id`,`system_to`);--> statement-breakpoint
CREATE INDEX `image_idx_system_to_from` ON `image` (`system_to`,`system_from`);--> statement-breakpoint
DROP INDEX `blueprint_idx_imgur_image`;--> statement-breakpoint
CREATE INDEX `blueprint_idx_image` ON `blueprint` (`image_id`,`system_to`);
