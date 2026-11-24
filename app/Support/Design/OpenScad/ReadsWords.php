<?php

namespace App\Support\Design\OpenScad;

/**
 * OpenScad: an OpenSCAD file cut into its words -- names, numbers, strings
 * and marks, each with its line -- for the Parser to read.
 */
trait ReadsWords
{
    /** @return list<array{0: string, 1: string, 2: int}> kind, text, line */
    private function tokens(string $scad): array
    {
        $tokens = [];
        $line = 1;
        $at = 0;
        $length = strlen($scad);

        while ($at < $length) {
            $c = $scad[$at];

            if ($c === "\n") {
                $line++;
                $at++;

                continue;
            }

            if (ctype_space($c)) {
                $at++;

                continue;
            }

            if (substr($scad, $at, 2) === '//') {
                $end = strpos($scad, "\n", $at);
                $comment = substr($scad, $at + 2, ($end === false ? $length : $end) - $at - 2);

                // The customizer's slider: "w = 60; // [30:150]" or "[30:5:150]", from, step, to
                if (preg_match('/^\s*\[\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)\s*(?::\s*(-?[\d.]+)\s*)?\]/', $comment, $m)) {
                    $this->ranges[$line] = isset($m[3])
                        ? [(float) $m[1], (float) $m[3], (float) $m[2]]
                        : [(float) $m[1], (float) $m[2], null];
                }

                $at = $end === false ? $length : $end;

                continue;
            }

            if (substr($scad, $at, 2) === '/*') {
                $end = strpos($scad, '*/', $at + 2);
                $body = substr($scad, $at, ($end === false ? $length : $end + 2) - $at);
                $line += substr_count($body, "\n");
                $at = $end === false ? $length : $end + 2;

                continue;
            }

            if (preg_match('/\G(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/', $scad, $m, 0, $at)) {
                $tokens[] = ['num', $m[1], $line];
                $at += strlen($m[1]);

                continue;
            }

            if (preg_match('/\G(\$?[A-Za-z_][A-Za-z0-9_]*)/', $scad, $m, 0, $at)) {
                $tokens[] = ['id', $m[1], $line];
                $at += strlen($m[1]);

                continue;
            }

            if ($c === '"') {
                $end = $at + 1;
                $text = '';

                while ($end < $length && $scad[$end] !== '"') {
                    if ($scad[$end] === '\\' && $end + 1 < $length) {
                        $end++;
                    }

                    $text .= $scad[$end];
                    $end++;
                }

                $tokens[] = ['str', $text, $line];
                $at = $end + 1;

                continue;
            }

            $two = substr($scad, $at, 2);

            if (in_array($two, ['<=', '>=', '==', '!=', '&&', '||'], true)) {
                $tokens[] = ['op', $two, $line];
                $at += 2;

                continue;
            }

            if (str_contains('+-*/%^<>!?:=()[]{},;.#', $c)) {
                $tokens[] = ['op', $c, $line];
                $at++;

                continue;
            }

            if ($c === '<' || $c === '>') {
                $tokens[] = ['op', $c, $line];
                $at++;

                continue;
            }

            throw new Failed("\"{$c}\" means nothing in OpenSCAD", $line);
        }

        $tokens[] = ['eof', '', $line];

        return $tokens;
    }
}
