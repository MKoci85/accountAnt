ALTER TABLE `conversaciones_ia` ADD `canal` text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE `conversaciones_ia` ADD `numero_whatsapp` text;--> statement-breakpoint
CREATE INDEX `conversaciones_ia_whatsapp_idx` ON `conversaciones_ia` (`numero_whatsapp`,`actualizada_en`);