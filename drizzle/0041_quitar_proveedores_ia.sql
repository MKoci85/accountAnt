-- Gemini queda como único proveedor de IA: se borra lo que Anthropic, OpenAI,
-- Groq y OpenRouter dejaron en `configuracion` (API keys, modelos, respaldos,
-- cuotas, URL y catálogo) y en `uso_ia`. Las conversaciones del chat no se
-- tocan: son del usuario, y se siguen pudiendo leer.
--
-- La key global vieja (`ia_api_key`) pertenece al proveedor que diga
-- `ia_proveedor`. Pasa a ser la de Gemini sólo si era de Gemini; si no, se
-- borra, porque adoptarla le mandaría a Google la key de otro proveedor.
INSERT INTO `configuracion` (`clave`, `valor`)
SELECT 'ia_api_key_gemini', `valor` FROM `configuracion`
WHERE `clave` = 'ia_api_key'
  AND EXISTS (SELECT 1 FROM `configuracion` WHERE `clave` = 'ia_proveedor' AND `valor` = 'gemini')
  AND NOT EXISTS (SELECT 1 FROM `configuracion` WHERE `clave` = 'ia_api_key_gemini');
--> statement-breakpoint
DELETE FROM `configuracion`
WHERE `clave` IN ('ia_api_key', 'ia_proveedor', 'ia_openrouter_http_referer');
--> statement-breakpoint
WITH `quitados` (`id`) AS (VALUES ('anthropic'), ('openai'), ('groq'), ('openrouter'))
DELETE FROM `configuracion`
WHERE EXISTS (
  SELECT 1 FROM `quitados`
  WHERE `configuracion`.`clave` IN (
      'ia_api_key_' || `id`,
      'ia_modelo_' || `id`,
      'ia_modelos_' || `id`,
      'ia_respaldo_' || `id`,
      'ia_cantidad_respaldos_' || `id`,
      'ia_url_' || `id`,
      'ia_rpd_' || `id`
    )
    OR instr(`configuracion`.`clave`, 'ia_tpm_' || `id` || '_') = 1
);
--> statement-breakpoint
DELETE FROM `uso_ia` WHERE `proveedor` IN ('anthropic', 'openai', 'groq', 'openrouter');
