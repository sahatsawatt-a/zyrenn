<?php

namespace App\Support\Design\OpenScad;

use App\Support\Design\DesignText;
use App\Support\Design\OpenScad;

/**
 * OpenScad: the parts written out as a design's own text, a part a line.
 *
 * @phpstan-import-type Part from OpenScad
 */
trait WritesDesign
{
    /** @param  list<Part>  $parts */
    private function written(array $parts): string
    {
        $lines = ['// Read from OpenSCAD'];

        foreach (array_unique($this->notes) as $note) {
            $lines[] = '// Note: '.$note;
        }

        foreach ($this->sizes as $size) {
            $range = $size['range'];
            $lines[] = "let {$size['name']} = {$size['formula']}".($range === null ? '' : ' from '.Formula::format($range[0]).' to '.Formula::format($range[1]).($range[2] === null ? '' : ' step '.Formula::format($range[2])));
        }

        $lines[] = '';
        $taken = array_fill_keys(array_keys($this->sizes), true);

        foreach ($parts as $part) {
            $base = preg_replace('/[^A-Za-z0-9_]/', '_', $part['base']) ?: 'part';
            $base = in_array($base, DesignText::KEYWORDS, true) ? $base.'_' : $base;
            $name = $base;

            for ($n = 2; isset($taken[$name]); $n++) {
                $name = "{$base}_{$n}";
            }

            $taken[$name] = true;
            $lines[] = $name.': '.self::line($part);
        }

        return implode("\n", $lines)."\n";
    }

    /** @param  Part  $part */
    private static function line(array $part): string
    {
        $words = $part['hole'] ? 'hole ' : '';
        $words .= match ($part['shape']) {
            'prism' => 'prism '.implode('; ', array_map(fn (array $p) => "{$p[0]}, {$p[1]}", $part['points'])).' height '.$part['args'][0],
            'text' => "text \"{$part['text']}\" size {$part['options']['size']} depth {$part['options']['depth']}",
            default => $part['shape'].' '.implode(', ', $part['args']),
        };

        if (isset($part['options']['sides'])) {
            $words .= ' sides '.$part['options']['sides'];
        }

        if ($part['at'] !== ['0', '0', '0']) {
            $words .= ' at '.implode(', ', $part['at']);
        }

        if ($part['turn'] !== [0.0, 0.0, 0.0]) {
            $words .= ' turn '.implode(', ', array_map(Formula::format(...), $part['turn']));
        }

        if ($part['color'] !== null) {
            $words .= ' color '.$part['color'];
        }

        return $words;
    }

    /**
     * @param  list<mixed>  $items
     * @param  callable(mixed): bool  $test
     */
    private static function all(array $items, callable $test): bool
    {
        foreach ($items as $item) {
            if (! $test($item)) {
                return false;
            }
        }

        return true;
    }
}
