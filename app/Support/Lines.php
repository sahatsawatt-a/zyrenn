<?php

namespace App\Support;

/**
 * Text as its lines. Not by a regex's `\R` without `u`: that also breaks at
 * the byte 0x85, which is inside letters of most languages (酒, ฅ, Å), and
 * leaves halves of them. With `u`, text that isn't all UTF-8 has no lines.
 */
final class Lines
{
    /** @return list<string> */
    public static function of(string $text): array
    {
        return explode("\n", str_replace(["\r\n", "\r"], "\n", $text));
    }
}
