<?php

namespace App\Support\ThaiPay;

/**
 * The EMVCo way a Thai QR code is written: fields of a two-digit tag, a
 * two-digit length and the value, some holding fields of their own, the
 * whole ending in a CRC-16/CCITT-FALSE of everything before it. A PromptPay
 * QR to pay by and a slip's QR to look a transfer up by are both written so.
 */
final class Emv
{
    public static function field(string $tag, string $value): string
    {
        return $tag.str_pad((string) strlen($value), 2, '0', STR_PAD_LEFT).$value;
    }

    /**
     * Fields in order, a field named twice keeping its first; null when the
     * text is not written so. Keyed by tag -- PHP makes "29" the key 29.
     *
     * @return array<int|string, string>|null
     */
    public static function read(string $text): ?array
    {
        $fields = [];
        $at = 0;
        $length = strlen($text);

        while ($at < $length) {
            if ($at + 4 > $length || ! ctype_digit(substr($text, $at, 4))) {
                return null;
            }

            $tag = substr($text, $at, 2);
            $size = (int) substr($text, $at + 2, 2);

            if ($at + 4 + $size > $length) {
                return null;
            }

            $fields[$tag] ??= substr($text, $at + 4, $size);
            $at += 4 + $size;
        }

        return $fields;
    }

    /** CRC-16/CCITT-FALSE, as four upper-case hex digits. */
    public static function crc(string $text): string
    {
        $crc = 0xFFFF;

        foreach (str_split($text) as $char) {
            $crc ^= ord($char) << 8;

            for ($bit = 0; $bit < 8; $bit++) {
                $crc = ($crc & 0x8000) !== 0 ? (($crc << 1) ^ 0x1021) & 0xFFFF : ($crc << 1) & 0xFFFF;
            }
        }

        return sprintf('%04X', $crc);
    }

    /** Whether text ends in the CRC of everything before it, under `$tag`. */
    public static function checks(string $text, string $tag): bool
    {
        if (strlen($text) < 8 || substr($text, -8, 4) !== $tag.'04') {
            return false;
        }

        return strcasecmp(substr($text, -4), self::crc(substr($text, 0, -4))) === 0;
    }
}
