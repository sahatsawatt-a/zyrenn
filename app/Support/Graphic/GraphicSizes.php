<?php

namespace App\Support\Graphic;

/**
 * The sizes a design starts at, by name, as the page offers them:
 * lib/graphic/sizes.json, read by both.
 */
final class GraphicSizes
{
    /** @var array<string, array{label: string, width: int, height: int}>|null */
    private static ?array $all = null;

    /** @return array<string, array{label: string, width: int, height: int}> */
    public static function all(): array
    {
        if (self::$all === null) {
            /** @var list<array{id: string, label: string, width: int, height: int}> $read */
            $read = json_decode((string) file_get_contents(resource_path('js/lib/graphic/sizes.json')), true);
            self::$all = array_column($read, null, 'id');
        }

        return self::$all;
    }
}
