<?php

namespace App\Support;

/**
 * What is kept as JSON: jsonb gives its keys back in an order of its own, so
 * whether two copies hold the same is asked whatever the order of their keys.
 */
final class Json
{
    /** Whether two values hold the same, whatever order their keys are in. */
    public static function same(mixed $one, mixed $other): bool
    {
        return self::sorted($one) === self::sorted($other);
    }

    private static function sorted(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }

        $value = array_map(self::sorted(...), $value);

        if (! array_is_list($value)) {
            ksort($value);
        }

        return $value;
    }
}
