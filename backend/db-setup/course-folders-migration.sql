-- Carpetas para cursos + adjunto PDF/Word por curso
-- Ejecuta en phpMyAdmin una vez.

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";

CREATE TABLE IF NOT EXISTS `course_folders` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(255) NOT NULL,
  `sort_order` int(11) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `nombre` (`nombre`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Añadir columnas a courses (si ya existen, elimina esas líneas o ignora el error)
ALTER TABLE `courses`
  ADD COLUMN `folder_id` int(11) DEFAULT NULL AFTER `time_limit`,
  ADD COLUMN `attachment_url` text DEFAULT NULL AFTER `folder_id`,
  ADD COLUMN `attachment_name` varchar(255) DEFAULT NULL AFTER `attachment_url`,
  ADD COLUMN `attachment_mimetype` varchar(150) DEFAULT NULL AFTER `attachment_name`;

ALTER TABLE `courses`
  ADD KEY `idx_folder_id` (`folder_id`);

ALTER TABLE `courses`
  ADD CONSTRAINT `courses_ibfk_folder` FOREIGN KEY (`folder_id`) REFERENCES `course_folders` (`id`) ON DELETE SET NULL;
