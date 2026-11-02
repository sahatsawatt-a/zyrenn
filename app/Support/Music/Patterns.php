<?php

namespace App\Support\Music;

/**
 * Drum patterns to start from, written into a range of bars as the page
 * writes them (resources/js/features/music/lib/patterns.ts), from the same
 * patterns.json: a bar of sixteenths each, the last bar a fill if asked.
 */
final class Patterns
{
    /** @var array{fill: array<int, string>, patterns: list<array{name: string, drums: array<int, string>}>}|null */
    private static ?array $data = null;

    /** @return array{fill: array<int, string>, patterns: list<array{name: string, drums: array<int, string>}>} */
    private static function data(): array
    {
        return self::$data ??= json_decode((string) file_get_contents(resource_path('js/features/music/lib/patterns.json')), true);
    }

    /** @return list<string> */
    public static function names(): array
    {
        return array_column(self::data()['patterns'], 'name');
    }

    /**
     * The pattern named `$name` (any case) in bars `$from` to `$to` (from 1,
     * both in), or null when there is no such pattern.
     *
     * @return list<array{p: int, t: float, d: float, v: float}>|null
     */
    public static function notes(string $name, int $beats, int $from, int $to, bool $fill): ?array
    {
        $pattern = collect(self::data()['patterns'])->first(fn (array $one) => strcasecmp($one['name'], trim($name)) === 0);

        if ($pattern === null) {
            return null;
        }

        $notes = [];

        for ($at = $from - 1; $at < $to; $at++) {
            $drums = $fill && $at === $to - 1 && $to > $from
                // Keyed by pitch: joined, not renumbered
                ? [42 => $pattern['drums'][42] ?? ''] + self::data()['fill']
                : $pattern['drums'];

            foreach ($drums as $p => $line) {
                for ($step = 0; $step < $beats * 4; $step++) {
                    $hit = $line === '' ? '.' : $line[$step % strlen($line)];

                    if ($hit === 'x' || $hit === 'X') {
                        $notes[] = ['p' => (int) $p, 't' => $at * $beats + $step / 4, 'd' => 0.25, 'v' => $hit === 'X' ? 1.0 : 0.8];
                    }
                }
            }
        }

        return $notes;
    }
}
