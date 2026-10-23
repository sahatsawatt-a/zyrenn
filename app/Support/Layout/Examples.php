<?php

namespace App\Support\Layout;

use Illuminate\Support\Facades\File;

/**
 * The example pages of the document-layout test (#86) and what every method
 * made of each, kept on this machine by `php artisan lab:documents` from a
 * run of docker/layout (run.py, score.py):
 *
 *   manifest.json                     every page: {id, set, scenario, lang, image, pdf?, answer}
 *   set/<image>                       the pages
 *   results/<method>[.<variant>]/     <page id>.json each, and _about.json {key, variant, name, about}
 *   results/scores.json               {method: {page id: {cer, found, regions, order, table_cells, ...}}}
 *
 * Read-only: the Lab shows them beside a page of your own.
 */
final class Examples
{
    /** The measures, best first by which way: true where higher is better. */
    public const MEASURES = [
        'cer' => false, 'cer_spaced' => false, 'found' => true, 'regions' => true, 'regions_any' => true, 'order' => true,
        'table_cells' => true, 'table_shape' => true, 'ms' => false,
    ];

    public static function dir(): string
    {
        return (string) config('services.layout.examples');
    }

    public static function there(): bool
    {
        return File::exists(self::dir().'/manifest.json');
    }

    /**
     * Every page, without its answer: [{id, set, scenario, lang, image}].
     *
     * @return list<array<string, mixed>>
     */
    public static function pages(): array
    {
        return array_map(fn (array $p) => [
            'id' => $p['id'], 'set' => $p['set'], 'scenario' => $p['scenario'], 'lang' => $p['lang'], 'pdf' => isset($p['pdf']),
        ], self::manifest());
    }

    /**
     * Every method that was run: [{key (dir name), method, variant, name, about}].
     *
     * @return list<array{key: string, method: string, variant: string|null, name: string, about: string}>
     */
    public static function methods(): array
    {
        $out = [];

        foreach (File::directories(self::dir().'/results') as $dir) {
            $about = self::json($dir.'/_about.json');
            $key = basename($dir);
            $out[] = [
                'key' => $key,
                'method' => (string) ($about['key'] ?? strtok($key, '.')),
                'variant' => isset($about['variant']) ? (string) $about['variant'] : null,
                'name' => (string) ($about['name'] ?? $key),
                'about' => (string) ($about['about'] ?? ''),
            ];
        }

        return $out;
    }

    /**
     * Each method's mean of each measure, over all pages and by test set:
     * {method key: {all: {measure: mean}, <set>: {...}, pages, errors}}.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function summary(): array
    {
        $sets = array_column(self::manifest(), 'set', 'id');
        $out = [];

        foreach (self::scores() as $method => $pages) {
            /** @var array<string, array<string, list<float>>> $sums */
            $sums = [];
            $errors = 0;

            foreach ((array) $pages as $id => $s) {
                if (isset($s['error'])) {
                    $errors++;

                    continue;
                }

                foreach (array_keys(self::MEASURES) as $m) {
                    if (is_numeric($s[$m] ?? null)) {
                        $sums['all'][$m][] = (float) $s[$m];
                        $sums[$sets[$id] ?? 'other'][$m][] = (float) $s[$m];
                    }
                }
            }

            $means = ['pages' => count((array) $pages), 'errors' => $errors];

            foreach ($sums as $set => $measures) {
                $means[$set] = array_map(fn (array $values) => round(array_sum($values) / count($values), 4), $measures);
            }

            $out[$method] = $means;
        }

        return $out;
    }

    /**
     * One page: itself with its answer, and each method's reading of it with
     * its scores. Null when there is no such page.
     *
     * @return array{page: array<string, mixed>, results: array<string, array<string, mixed>>}|null
     */
    public static function page(string $id): ?array
    {
        $page = collect(self::manifest())->firstWhere('id', $id);

        if (! is_array($page)) {
            return null;
        }

        $scores = self::scores();
        $results = [];

        foreach (self::methods() as $method) {
            $got = self::json(self::dir()."/results/{$method['key']}/{$id}.json");

            if ($got === [] || isset($got['skip'])) {
                continue;
            }

            unset($got['trace']);
            $results[$method['key']] = [...$got, 'scores' => $scores[$method['key']][$id] ?? null];
        }

        return ['page' => $page, 'results' => $results];
    }

    /** The page's picture on this machine, or null. */
    public static function picture(string $id): ?string
    {
        $page = collect(self::manifest())->firstWhere('id', $id);
        $path = is_array($page) ? self::dir().'/set/'.basename((string) $page['image']) : null;

        return $path !== null && File::exists($path) ? $path : null;
    }

    /** @return list<array<string, mixed>> */
    private static function manifest(): array
    {
        return array_values(self::json(self::dir().'/manifest.json'));
    }

    /**
     * Every method's scores on every page: {method key: {page id: {measure: value}}}.
     *
     * @return array<string, array<string, array<string, mixed>>>
     */
    public static function scores(): array
    {
        return self::json(self::dir().'/results/scores.json');
    }

    /** @return array<array-key, mixed> */
    private static function json(string $path): array
    {
        if (! File::exists($path)) {
            return [];
        }

        $data = json_decode((string) File::get($path), true);

        return is_array($data) ? $data : [];
    }
}
