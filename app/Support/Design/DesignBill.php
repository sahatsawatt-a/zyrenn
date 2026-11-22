<?php

namespace App\Support\Design;

use App\Support\Formula\Formula;
use App\Support\Formula\FormulaError;
use App\Support\Formula\Scope;
use Throwable;

/**
 * The parts a design's text says to buy (#151), for an agent over MCP: each
 * of the system's parts by its size, counted through repeats and mirrors.
 * The page's own bill (resources/js/features/designs/system/bill.ts) also
 * opens the designs used whole and measures what is made; this reads the
 * text alone.
 */
final class DesignBill
{
    /**
     * @return list<array{part: string, size: string, count: int}>
     */
    public static function of(string $source): array
    {
        $read = DesignText::read($source);
        $values = ['pi' => M_PI, 'e' => M_E];
        $scope = new class($values) implements Scope
        {
            public function __construct(
                /** @var array<string, float> */
                public array $values,
            ) {}

            public function lookup(string $name): mixed
            {
                foreach ($this->values as $key => $value) {
                    if (strcasecmp($key, $name) === 0) {
                        return $value;
                    }
                }

                throw new FormulaError("\"{$name}\" is not a size");
            }
        };
        $number = function (string $formula) use ($scope): float {
            try {
                $value = Formula::evaluate($formula, $scope);

                return is_numeric($value) ? (float) $value : 0.0;
            } catch (Throwable) {
                return 0.0;
            }
        };

        foreach ($read['sizes'] as $size) {
            $value = $number($size['value']);

            if ($size['from'] !== null && $size['to'] !== null) {
                [$low, $high] = [$number($size['from']), $number($size['to'])];
                $value = max(min($low, $high), min(max($low, $high), $value));
            }

            $scope->values[$size['name']] = $value;
        }

        $bill = [];

        foreach ($read['parts'] as $part) {
            if ($part['hole'] || ! str_starts_with((string) $part['ref'], 'system:')) {
                continue;
            }

            $count = 2 ** count($part['mirror']);

            foreach ($part['repeat'] as $repeat) {
                $count *= max(1, (int) round($number($repeat['count'])));
            }

            $sized = [];

            foreach (DesignText::withSizes($part['options']['with'] ?? '') ?? [] as [$name, $formula]) {
                $sized[$name] = round($number($formula), 2);
            }

            $name = substr((string) $part['ref'], 7);
            $size = self::sizeLabel($name, $sized);
            $key = "{$name}|{$size}";
            $bill[$key] ??= ['part' => self::title($name), 'size' => $size, 'count' => 0];
            $bill[$key]['count'] += $count;
        }

        return array_values($bill);
    }

    /** A system part's name, from its design's first line. */
    private static function title(string $name): string
    {
        $file = resource_path("parts/{$name}/model.design");
        $first = is_file($file) ? (file($file) ?: [''])[0] : '';

        return preg_match('/^\s*\/\/\s*(.+)$/', $first, $m) ? trim($m[1]) : $name;
    }

    /**
     * "M3 × 10" when the part's record offers this size by name, else its
     * sizes said; "" for none.
     *
     * @param  array<string, float>  $sized
     */
    private static function sizeLabel(string $name, array $sized): string
    {
        if ($sized === []) {
            return '';
        }

        $file = resource_path("parts/{$name}/part.json");
        $record = is_file($file) ? json_decode((string) file_get_contents($file), true) : [];

        foreach ($record['sizes'] ?? [] as $offered) {
            $with = array_map('floatval', $offered['with'] ?? []);

            if ($with == $sized) {
                return (string) $offered['label'];
            }
        }

        return implode(', ', array_map(fn ($key, $value) => "{$key} ".(float) $value, array_keys($sized), $sized));
    }
}
