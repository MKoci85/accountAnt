ALTER TABLE `items_catalogo` ADD `unidad` text DEFAULT 'un' NOT NULL;--> statement-breakpoint
UPDATE `items_catalogo` SET `unidad` = (
  SELECT CASE WHEN lower(gi.`unidad`) = 'kg' THEN 'kg' WHEN lower(gi.`unidad`) = 'l' THEN 'L' ELSE 'un' END AS u
  FROM `gasto_items` gi
  JOIN `gastos` g ON g.`id` = gi.`gasto_id`
  WHERE gi.`item_catalogo_id` = `items_catalogo`.`id`
  GROUP BY u
  ORDER BY count(*) DESC, max(g.`fecha`) DESC
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1 FROM `gasto_items` gi WHERE gi.`item_catalogo_id` = `items_catalogo`.`id`
);
