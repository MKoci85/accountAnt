CREATE TABLE `registro_chat` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`conversacion_id` integer NOT NULL,
	`mensaje_respuesta_id` integer,
	`modelo` text NOT NULL,
	`pregunta` text NOT NULL,
	`con_adjunto` integer DEFAULT false NOT NULL,
	`inicio` text NOT NULL,
	`duracion_ms` integer,
	`resultado` text DEFAULT 'en_curso' NOT NULL,
	`error` text,
	`vueltas` integer DEFAULT 0 NOT NULL,
	`tokens_estimados` integer DEFAULT 0 NOT NULL,
	`tokens_entrada` integer,
	`tokens_salida` integer,
	FOREIGN KEY (`conversacion_id`) REFERENCES `conversaciones_ia`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`mensaje_respuesta_id`) REFERENCES `mensajes_ia`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `registro_chat_conversacion_idx` ON `registro_chat` (`conversacion_id`,`inicio`);--> statement-breakpoint
CREATE INDEX `registro_chat_inicio_idx` ON `registro_chat` (`inicio`);--> statement-breakpoint
CREATE INDEX `registro_chat_mensaje_idx` ON `registro_chat` (`mensaje_respuesta_id`);--> statement-breakpoint
CREATE TABLE `registro_chat_pasos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`registro_id` integer NOT NULL,
	`orden` integer NOT NULL,
	`tipo` text NOT NULL,
	`duracion_ms` integer NOT NULL,
	`status` integer,
	`finish_reason` text,
	`tokens_entrada` integer,
	`tokens_salida` integer,
	`texto` text,
	`llamadas` text,
	`herramienta` text,
	`parametros` text,
	`resultado` text,
	`error` text,
	FOREIGN KEY (`registro_id`) REFERENCES `registro_chat`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `registro_chat_pasos_registro_idx` ON `registro_chat_pasos` (`registro_id`,`orden`);