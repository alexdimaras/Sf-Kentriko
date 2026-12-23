<?php
/*
 * SF Κέντρο — the hands of run.js inside a LOCAL WordPress + WooCommerce (never a real shop: see run.js).
 *   php shop.php <wordpress folder> seed <brands|attributes>   products of every kind → JSON { name: id }
 *   php shop.php <wordpress folder> show                       every product, every field → JSON { id: {...} }
 *   php shop.php <wordpress folder> import <file.csv> [new]     the importer of the admin screen, «update existing» ticked (new: not)
 *   php shop.php <wordpress folder> clear                      no products
 */
[, $root, $what] = $argv;
$_SERVER['HTTP_HOST'] = getenv('WOO_HOST') ?: '127.0.0.1'; $_SERVER['REQUEST_URI'] = '/';
require $root . '/wp-load.php';
if (strpos(home_url(), 'http://127.0.0.1') !== 0) { fwrite(STDERR, "Μόνο σε τοπικό κατάστημα (127.0.0.1).\n"); exit(2); }
wp_set_current_user(1);
require_once WC_ABSPATH . 'includes/import/class-wc-product-csv-importer.php';
require_once WC_ABSPATH . 'includes/admin/importers/class-wc-product-csv-importer-controller.php';
$out = fn($x) => print("\n@@" . json_encode($x, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n");
$term = function ($name, $tax, $parent = 0) { $t = term_exists($name, $tax, $parent) ?: wp_insert_term($name, $tax, ['parent' => $parent]); return (int) $t['term_id']; };

if ($what === 'seed' || $what === 'clear') {
  foreach (get_posts(['post_type' => ['product', 'product_variation'], 'post_status' => 'any', 'numberposts' => -1, 'fields' => 'ids']) as $id) wp_delete_post($id, true);
  if ($what === 'clear') { $out(1); exit; }
  $brandsTax = $argv[3] === 'brands';
  $attr = function ($label, $slug, $values, $variation) use ($term) {
    $id = wc_attribute_taxonomy_id_by_name($slug) ?: wc_create_attribute(['name' => $label, 'slug' => $slug]);
    if (!taxonomy_exists("pa_$slug")) register_taxonomy("pa_$slug", 'product');
    $a = new WC_Product_Attribute(); $a->set_id($id); $a->set_name("pa_$slug"); $a->set_options(array_map(fn($v) => $term($v, "pa_$slug"), $values)); $a->set_visible(true); $a->set_variation($variation); return $a;
  };
  $lights = $term('ΦΑΚΟΙ', 'product_cat'); $head = $term('ΦΑΚΟΙ ΚΕΦΑΛΗΣ', 'product_cat', $lights); $wear = $term('ΡΟΥΧΙΣΜΟΣ', 'product_cat'); $term('ΠΑΝΤΕΛΟΝΙΑ', 'product_cat', $wear);
  $ids = [];
  $n = 0;
  $fill = function ($p, $name) use ($term, $lights, &$n) {
    $n++; $p->set_name($name); $p->set_status('publish'); $p->set_sku(sprintf('WOO-%04d', $n)); $p->set_description("<p>Η περιγραφή του προϊόντος $name με αρκετό κείμενο για να μετράει.</p>"); $p->set_short_description("Σύντομη περιγραφή $n");
    $p->set_category_ids([$lights]); $p->set_tag_ids([$term('φακός', 'product_tag')]); $p->set_featured(true); $p->update_meta_data('_wc_gla_visibility', 'sync-and-show'); $p->update_meta_data('_yoast_wpseo_metadesc', "meta $n");
  };
  foreach (['name', 'desc', 'short', 'cats', 'tags', 'gtin', 'sku', 'brand', 'price', 'published', 'featured', 'gla', 'two', 'none'] as $k) {
    $p = new WC_Product_Simple(); $fill($p, 'ΦΑΚΟΣ FENIX ' . strtoupper($k)); $p->set_regular_price('100'); $p->set_sale_price('80');
    $as = [$attr('Υλικό', 'yliko', ['Αλουμίνιο'], false)]; if (!$brandsTax) $as[] = $attr('Κατασκευαστής', 'kataskeyastis', ['FENIX'], false);
    if ($k === 'none') $p->set_category_ids([$head]); // (the public API lists only categories that have products)
    $p->set_attributes($as); $ids[$k] = $p->save();
    if ($brandsTax) wp_set_object_terms($ids[$k], [$term('FENIX', 'product_brand')], 'product_brand');
  }
  $v = new WC_Product_Variable(); $fill($v, 'ΠΑΝΤΕΛΟΝΙ PENTAGON BDU'); $v->set_category_ids([$wear]);
  $as = [$attr('Μέγεθος', 'megethos', ['M', 'L'], true), $attr('Υλικό', 'yliko', ['Βαμβάκι'], false)]; if (!$brandsTax) $as[] = $attr('Κατασκευαστής', 'kataskeyastis', ['PENTAGON'], false);
  $v->set_attributes($as); $ids['variable'] = $v->save(); if ($brandsTax) wp_set_object_terms($ids['variable'], [$term('PENTAGON', 'product_brand')], 'product_brand');
  foreach (['M', 'L'] as $i => $size) { $x = new WC_Product_Variation(); $x->set_parent_id($ids['variable']); $x->set_attributes(['pa_megethos' => sanitize_title($size)]); $x->set_regular_price((string) (50 + $i)); $x->set_sku('WOO-V-' . $size); $x->set_status('publish'); $ids["var$size"] = $x->save(); }
  WC_Product_Variable::sync($ids['variable']);
  $out($ids);
} elseif ($what === 'show') {
  $all = [];
  foreach (get_posts(['post_type' => ['product', 'product_variation'], 'post_status' => 'any', 'numberposts' => -1, 'fields' => 'ids', 'orderby' => 'ID', 'order' => 'ASC']) as $id) {
    $p = wc_get_product($id); $names = fn($ids, $tax) => array_values(array_map(fn($t) => get_term($t, $tax)->name, $ids));
    $at = []; foreach ($p->get_attributes('edit') as $k => $a) $at[] = is_object($a) ? $a->get_name() . '=' . implode('|', (function ($v) { sort($v); return $v; })($a->is_taxonomy() ? $names($a->get_options(), $a->get_name()) : $a->get_options())) . ($a->get_variation() ? ' (παραλλαγή)' : '') : "$k=$a"; sort($at);
    $all[$id] = ['status' => $p->get_status('edit'), 'name' => $p->is_type('variation') ? '' : $p->get_name('edit'), 'desc' => $p->get_description('edit'), 'short' => $p->get_short_description('edit'), 'sku' => $p->get_sku('edit'), 'regular' => $p->get_regular_price('edit'), 'sale' => $p->get_sale_price('edit'),
      'cats' => $names($p->get_category_ids('edit'), 'product_cat'), 'tags' => $names($p->get_tag_ids('edit'), 'product_tag'), 'brand' => wp_list_pluck(wp_get_object_terms($id, 'product_brand') ?: [], 'name'), 'gtin' => $p->get_global_unique_id('edit'), 'featured' => $p->get_featured('edit'), 'attrs' => $at, 'gla' => $p->get_meta('_wc_gla_visibility'), 'yoast' => $p->get_meta('_yoast_wpseo_metadesc')];
  }
  $out($all);
} elseif ($what === 'import') {
  $file = $argv[3];
  $heads = (new WC_Product_CSV_Importer($file, ['lines' => 1, 'delimiter' => ',']))->get_raw_keys();
  $c = (new ReflectionClass('WC_Product_CSV_Importer_Controller'))->newInstanceWithoutConstructor();
  $m = new ReflectionMethod($c, 'auto_map_columns'); $m->setAccessible(true); $map = $m->invoke($c, $heads); // (the mapping the admin screen offers by itself)
  $im = new WC_Product_CSV_Importer($file, ['parse' => true, 'delimiter' => ',', 'update_existing' => ($argv[4] ?? '') !== 'new', 'lines' => -1, 'mapping' => ['from' => array_values($heads), 'to' => array_map(fn($h, $i) => $map[$i] ?? $map[$h] ?? '', array_values($heads), array_keys(array_values($heads)))]]);
  $r = $im->import();
  $out(['mapped' => $im->get_mapped_keys(), 'updated' => count($r['updated']), 'imported' => count($r['imported']), 'variations' => count($r['imported_variations'] ?? []), 'failed' => array_map(fn($e) => $e->get_error_message(), $r['failed']), 'skipped' => array_map(fn($e) => $e->get_error_message(), $r['skipped'])]);
}
