<?php

namespace App\Support\Whisper;

/**
 * What Whisper says more than once, taken out. A large model now and then
 * falls into saying the same words over: in a piece ("ABCABC"), by starting
 * its sentence again, or as piece after piece of the same words. Measured on
 * 100 Thai sentences (#81), cutting these took Pathumma from 9.6% to 7.6%
 * errors and made no sentence worse.
 */
final class Repeats
{
    /** How much of a piece's opening, come round again, means it is starting over. */
    private const OPENING = 20;

    /**
     * The pieces with what they say over taken out, and a piece that only says
     * again what one of the three before it said left out.
     *
     * @param  list<array{from: int|null, to: int|null, text: string}>  $segments
     * @return list<array{from: int|null, to: int|null, text: string}>
     */
    public static function tidy(array $segments): array
    {
        $kept = [];

        foreach ($segments as $segment) {
            $text = self::overAgain(self::once($segment['text']));

            if (self::saidBefore($text, array_slice(array_column($kept, 'text'), -3))) {
                continue;
            }

            $kept[] = ['from' => $segment['from'], 'to' => $segment['to'], 'text' => $text];
        }

        return $kept;
    }

    /** A run of words said again and again, kept once: "ABCABC" -> "ABC". */
    public static function once(string $text): string
    {
        for ($pass = 0; $pass < 3; $pass++) {
            $text = preg_replace('/(.{4,}?)(?:\s*\1)+/u', '$1', $text) ?? $text;
        }

        return $text;
    }

    /** A piece that starts its words again, cut where its opening comes round. */
    public static function overAgain(string $text): string
    {
        $text = trim($text);

        if (mb_strlen($text) < 2 * self::OPENING) {
            return $text;
        }

        $at = mb_strpos($text, mb_substr($text, 0, self::OPENING), self::OPENING);

        return $at === false ? $text : trim(mb_substr($text, 0, $at));
    }

    /** @param  list<string>  $before */
    private static function saidBefore(string $text, array $before): bool
    {
        if (mb_strlen($text) <= 8) {
            return false;
        }

        foreach ($before as $said) {
            if ($text === $said || (mb_strlen($text) > 20 && str_contains($said, $text))) {
                return true;
            }
        }

        return false;
    }
}
