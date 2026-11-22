<?php

namespace App\Support\FloorPlan;

/**
 * The furniture and fittings a floor plan offers (#140), each at its real
 * size in centimetres: as the page has them, from the same list
 * (resources/js/features/floorplans/pieces.json).
 */
class Furniture
{
    /** @var array<string, array{id: string, label: string, group: string, width: int|float, depth: int|float, height: int|float, lift?: int|float, colour: string, ifc: string}>|null */
    private static ?array $pieces = null;

    /**
     * @return array<string, array{id: string, label: string, group: string, width: int|float, depth: int|float, height: int|float, lift?: int|float, colour: string, ifc: string}>
     */
    public static function all(): array
    {
        if (self::$pieces === null) {
            $list = json_decode((string) file_get_contents(resource_path('js/features/floorplans/pieces.json')), true);
            self::$pieces = array_column(is_array($list) ? $list : [], null, 'id');
        }

        return self::$pieces;
    }

    /** @return list<string> */
    public static function ids(): array
    {
        return array_keys(self::all());
    }

    /**
     * A piece's size, or null for one there isn't.
     *
     * @return array{width: int|float, depth: int|float, height: int|float, lift?: int|float}|null
     */
    public static function size(string $id): ?array
    {
        $piece = self::all()[$id] ?? null;

        return $piece === null ? null : array_intersect_key($piece, array_flip(['width', 'depth', 'height', 'lift']));
    }
}
