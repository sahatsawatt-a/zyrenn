<?php

namespace App\Support\FloorPlan;

use Illuminate\Support\Arr;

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

    /**
     * How a piece is laid: "run" along a line (a fence), "area" sized to a
     * box (paving), or null, put by its middle.
     */
    public static function drawOf(string $piece): ?string
    {
        $draw = Arr::get(self::all(), $piece.'.draw');

        return is_string($draw) ? $draw : null;
    }

    /**
     * The pieces laid one way.
     *
     * @return list<string>
     */
    public static function drawn(string $draw): array
    {
        return array_values(array_filter(self::ids(), fn ($id) => self::drawOf($id) === $draw));
    }

    /**
     * The turn that makes a piece face a way: unturned, its front (the side
     * one stands or sits at, a sign's face) looks south; 90 west, 180 north,
     * 270 east -- as features/floorplans/furniture.ts turnFacing has it.
     */
    public static function turnFacing(mixed $facing): int
    {
        $turns = ['south' => 0, 'west' => 90, 'north' => 180, 'east' => 270];
        $way = strtolower(trim((string) $facing));

        if (! isset($turns[$way])) {
            Metres::fail('"facing" is north, east, south or west, the way its front looks.');
        }

        return $turns[$way];
    }
}
