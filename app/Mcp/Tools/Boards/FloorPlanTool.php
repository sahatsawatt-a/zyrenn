<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\BoardTool;
use App\Models\Board\Board;
use App\Models\Owner;
use App\Support\FloorPlan\FromRooms;
use App\Support\FloorPlan\Furniture;
use App\Support\FloorPlan\PlanItems;
use App\Support\FloorPlan\PlanSettings;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;

/**
 * What the floor plan tools share (#140): a house drawn to scale is a board of
 * kind floor_plan. They speak in metres, x east and y north, as a house is
 * described -- the board keeps centimetres with y down the screen.
 */
abstract class FloorPlanTool extends BoardTool
{
    protected function noun(): string
    {
        return 'floor plan';
    }

    /**
     * @return HasMany<Board, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->floorPlans();
    }

    /**
     * @param  Board  $thing
     */
    protected function urlOf(Model $thing): string
    {
        return route('floorplans.show', $thing);
    }

    /** The parts of a storey get-floor-plan reads, each a table. */
    public const PARTS = ['walls', 'openings', 'rooms', 'stairs', 'furniture', 'fences', 'gates'];

    /** Each part's columns, in the order its rows give them. */
    public const COLUMNS = [
        'walls' => ['id', 'a', 'b', 'thick_cm', 'outside', 'height_cm', 'piers'],
        'openings' => ['id', 'kind', 'wall', 'at', 'width', 'height', 'style', 'sill'],
        'rooms' => ['id', 'name', 'use', 'at', 'floor', 'ceiling_cm', 'open', 'void'],
        'stairs' => ['id', 'at', 'length', 'width', 'turn', 'to', 'risers'],
        'furniture' => ['id', 'at', 'turn', 'width', 'depth'],
        'fences' => ['id', 'a', 'b', 'style', 'height_cm', 'thick_cm'],
        'gates' => ['id', 'fence', 'at', 'width', 'style', 'height'],
    ];

    /** The kinds of piece in each part. */
    private const KINDS_OF = [
        'walls' => ['wall'],
        'openings' => ['door', 'window'],
        'rooms' => ['room'],
        'stairs' => ['stair'],
        'furniture' => ['furniture'],
        'fences' => ['fence'],
        'gates' => ['gate'],
    ];

    /** How the tables read, for the tools' descriptions. */
    public const TABLES = <<<'TEXT'
Each part is {"columns": [...], "rows": [[...], ...]} (furniture's rows grouped by piece: {"columns", "pieces": {"bed-queen": [[...]]}}); a row's trailing nulls are left out. In metres to 0.01, x east and y north; a null is the usual: outside/open/void not so, height_cm as its storey, a door's style single and a window's sliding, sill 0, turn 0 (degrees clockwise), floor tile, ceiling_cm as its storey, a piece's width and depth its catalogue size, a fence's style mesh and its height_cm and thick_cm its style's usual (mesh 240 and 10, palisade 200 and 10, hedge 120 and 60), a gate's style sliding and height 2. A wall's or a fence's "a" and "b" are its centre line's ends; an opening's or a gate's "at" its middle on its wall or fence; a room's "at" where its name is; a stair's or a piece's "at" its middle.
TEXT;

    /**
     * How a house is described, for create-floor-plan and update-floor-plan.
     */
    protected function houseArgument(JsonSchema $schema, string $description): Type
    {
        return $schema->object()->description($description.<<<'TEXT'
 In metres, x east and y north (the front is usually to the south, y 0). {"storeys": [{"id"?: "ground",
"name": "Ground floor", "height": 3.0 (floor to floor), "rooms": [{"name": "Living room", "use": living|bedroom|
kitchen|dining|bathroom|toilet|hall|office|laundry|storage|garage|balcony|other, "floor": tile|wood|vinyl|marble|
stone|concrete|polished|carpet|carpet-tile, "rect": [x1, y1, x2, y2] -- its box on its walls' centre lines, "outdoor"?: "balcony" (a
railing, not walls), "open"?: true (no ceiling, open to the roof), "void"?: true (no floor, open to the storey below: a
mezzanine's void over a double-height hall), "furniture"?: [...pieces in this room...]}], "open"?: [[x1, y1, x2, y2]] -- an edge two rooms share with no wall (an open-plan kitchen),
"doors"?: [{"at": [x, y] -- its middle, on a room's edge, "width": 0.8, "height"?: 2.05, "into"?: room name it
swings into, "style"?: single|double|sliding|double-sliding|folding|opening}], "windows"?: [{"at": [x, y],
"width": 1.2, "sill"?: 0.9, "height"?: (2.1 - sill), "style"?: sliding|casement|double-casement|awning|fixed}],
"stairs"?: [{"rect": [x1, y1, x2, y2], "climbs": N|S|E|W, "risers"?: 16}] -- to the storey above,
"fences"?: [{"path": [[x, y], [x, y], ...], "style"?: mesh|palisade|hedge, "height"?: m (its style's usual: 2.4, 2.0,
1.2), "closed"?: true (the last point joined to the first)}] -- a fence a leg, joined where they meet; they close no
room, "gates"?: [{"at": [x, y] -- on a fence (within 1 m), "width": 4, "style"?: sliding|swing, "height"?: 2}],
"furniture"?: [
  Declarative (recommended, snaps flush to walls):
  {"piece": "bed-queen", "in"?: room name, "against": north|south|east|west, "align"?: center|left|right, "offset"?: m}
  {"piece": "nightstand", "beside": "bed-queen", "side"?: both|left|right}
  {"piece": "coffee-table", "in_front_of": "sofa-3"}
  {"piece": "counter", "against": "east", "chain": ["stove", "sink"]}
  Or coordinate placement:
  {"piece": "bed-queen", "at": [x, y], "facing"?: north|east|south|west (unturned faces south), "turn"?: degrees}
  | {"piece": "fence"|"hedge", "path": [[x, y], ...]} | {"piece": "parking-lot", "rect": [x1, y1, x2, y2]}
]}],
"roof"?: {"kind": hip|gable|shed|flat|none, "pitch": 30, "overhang": 60 (cm), "finish": tile|metal|shingle|concrete,
"along": x|y|auto}, "north"?: degrees clockwise from up the plan, "site"?: {"lat", "lng"}}. Walls come from the
rooms: an outside wall (20 cm) where only one room is, an inside one (10 cm) where two meet, none along "open".
Common sizes (W x D, cm): bed-queen 152x198, bed-king 180x200, bed-single 100x200, nightstand 45x40, wardrobe 120x60; sofa-3 210x90, sofa-2 160x90, tv-unit 180x40, coffee-table 110x60, bookshelf 90x30; dining-4 140x80, dining-6 180x90; counter 180x60, sink 100x60, stove 60x60, fridge 80x70; toilet 40x70, vanity 160x55, basin 60x45, shower 90x90, bathtub 170x75; desk 140x70, office-chair 60x60.
Pieces of furniture (run: by "path", as fences; area: by "rect"):
TEXT.self::catalogue().'.');
    }

    /** The catalogue's ids by group, a run's and an area's said so. */
    private static function catalogue(): string
    {
        $groups = [];

        foreach (Furniture::ids() as $id) {
            $draw = FromRooms::drawOf($id);
            $groups[Furniture::all()[$id]['group']][] = $id.($draw !== null ? " ({$draw})" : '');
        }

        return implode('; ', array_map(fn ($group, $ids) => $group.': '.implode(', ', $ids), array_keys($groups), $groups));
    }

    /**
     * A plan's pieces as the tools read them: metres, x east, y north, each
     * part of a storey a table of columns and rows, the usual left null.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>  $settings
     * @param  array{storey?: string|null, parts?: list<string>|null, within?: list<float>|null, pieces?: list<string>|null, ids?: list<string>|null}  $only  one storey, some parts, pieces whose middle is in a box [x1, y1, x2, y2], furniture of some pieces, pieces by id
     * @return list<array<string, mixed>>
     */
    protected function described(array $items, array $settings, array $only = []): array
    {
        $parts = $only['parts'] ?? self::PARTS;
        $within = isset($only['within']) ? [min($only['within'][0], $only['within'][2]), min($only['within'][1], $only['within'][3]), max($only['within'][0], $only['within'][2]), max($only['within'][1], $only['within'][3])] : null;
        $pieces = isset($only['pieces']) ? array_flip($only['pieces']) : null;
        $ids = isset($only['ids']) ? array_flip($only['ids']) : null;
        // The walls and fences, for where their doors, windows and gates are
        $walls = [];

        foreach ($items as $item) {
            if (in_array($item['kind'] ?? null, ['wall', 'fence'], true)) {
                $walls[$item['id']] = $item['plan'];
            }
        }

        $storeys = [];

        foreach ($settings['storeys'] as $storey) {
            if (isset($only['storey']) && $storey['id'] !== $only['storey']) {
                continue;
            }

            $on = array_values(array_filter($items, fn ($item) => in_array($item['kind'] ?? null, PlanItems::KINDS, true)
                && ($item['plan']['storey'] ?? null) === $storey['id']
                && ($ids === null || isset($ids[$item['id']]))));
            $tables = [];

            foreach ($parts as $part) {
                $rows = [];

                foreach ($on as $item) {
                    if (! in_array($item['kind'], self::KINDS_OF[$part], true) || ($part === 'furniture' && $pieces !== null && ! isset($pieces[$item['plan']['piece'] ?? '']))) {
                        continue;
                    }

                    [$row, $where] = $this->row($item, $walls);

                    if ($within !== null && ($where === null || $where[0] < $within[0] || $where[0] > $within[2] || $where[1] < $within[1] || $where[1] > $within[3])) {
                        continue;
                    }

                    // Trailing nulls left out
                    while ($row !== [] && end($row) === null) {
                        array_pop($row);
                    }

                    if ($part === 'furniture') {
                        $rows[(string) ($item['plan']['piece'] ?? '')][] = $row;
                    } else {
                        $rows[] = $row;
                    }
                }

                if ($rows !== []) {
                    $tables[$part] = ['columns' => self::COLUMNS[$part], ($part === 'furniture' ? 'pieces' : 'rows') => $rows];
                }
            }

            if ($ids !== null && $tables === []) {
                continue;
            }

            $storeys[] = [
                'id' => $storey['id'],
                'name' => $storey['name'],
                'elevation' => self::m($storey['elevation']),
                'height' => self::m($storey['height']),
                ...$tables,
            ];
        }

        return $storeys;
    }

    /**
     * The cheap first read: each storey's rooms, how many of each kind of
     * piece and of each piece of furniture, and where its walls reach.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, mixed>  $settings
     * @return list<array<string, mixed>>
     */
    protected function summarised(array $items, array $settings, ?string $only = null): array
    {
        $storeys = [];

        foreach ($settings['storeys'] as $storey) {
            if ($only !== null && $storey['id'] !== $only) {
                continue;
            }

            $on = array_values(array_filter($items, fn ($item) => in_array($item['kind'] ?? null, PlanItems::KINDS, true) && ($item['plan']['storey'] ?? null) === $storey['id']));
            $ends = [];
            $furniture = [];
            $rooms = [];

            foreach ($on as $item) {
                if ($item['kind'] === 'wall') {
                    $ends[] = self::point($item['plan']['a']);
                    $ends[] = self::point($item['plan']['b']);
                } elseif ($item['kind'] === 'furniture') {
                    $piece = (string) ($item['plan']['piece'] ?? '');
                    $furniture[$piece] = ($furniture[$piece] ?? 0) + 1;
                } elseif ($item['kind'] === 'room') {
                    $rooms[] = [$item['id'], $item['text'] ?? '', $item['plan']['use'] ?? 'other'];
                }
            }

            arsort($furniture);

            $storeys[] = array_filter([
                'id' => $storey['id'],
                'name' => $storey['name'],
                'elevation' => self::m($storey['elevation']),
                'height' => self::m($storey['height']),
                // Where its walls reach, [x1, y1, x2, y2]
                'extent' => $ends === [] ? null : [min(array_column($ends, 0)), min(array_column($ends, 1)), max(array_column($ends, 0)), max(array_column($ends, 1))],
                'counts' => array_count_values(array_column($on, 'kind')),
                'rooms' => $rooms === [] ? null : ['columns' => ['id', 'name', 'use'], 'rows' => $rooms],
                'furniture' => $furniture ?: null,
            ], fn ($value) => $value !== null);
        }

        return $storeys;
    }

    /**
     * The roof, north and the site: the whole house's, not a storey's.
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    protected function wholeOf(array $settings): array
    {
        return ['roof' => $settings['roof'], 'north' => $settings['north'], 'site' => $settings['site']];
    }

    /**
     * A piece's row, and the point in metres a box finds it by.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, array<string, mixed>>  $walls
     * @return array{0: list<mixed>, 1: array{float, float}|null}
     */
    private function row(array $item, array $walls): array
    {
        $plan = $item['plan'] ?? [];
        $turn = (int) round($item['rotation'] ?? 0);

        switch ($item['kind']) {
            case 'wall':
                $a = self::point($plan['a']);
                $b = self::point($plan['b']);

                return [[$item['id'], $a, $b, $plan['thickness'], ! empty($plan['exterior']) ? true : null, $plan['height'] ?? null, $plan['piers'] ?? null], [($a[0] + $b[0]) / 2, ($a[1] + $b[1]) / 2]];
            case 'fence':
                $a = self::point($plan['a']);
                $b = self::point($plan['b']);
                $style = $plan['style'] ?? 'mesh';
                $usual = PlanItems::FENCE_STYLES[$style] ?? PlanItems::FENCE_STYLES['mesh'];

                return [[$item['id'], $a, $b, $style === 'mesh' ? null : $style, $plan['height'] ?? null, abs($plan['thickness'] - $usual[0]) < 0.01 ? null : $plan['thickness']], [($a[0] + $b[0]) / 2, ($a[1] + $b[1]) / 2]];
            case 'gate':
                $at = self::along($walls[$plan['wall']] ?? null, $plan['at']);

                return [[$item['id'], $plan['wall'], $at, self::m($plan['width']), ($plan['style'] ?? 'sliding') === 'sliding' ? null : $plan['style'], abs($plan['height'] - 200) < 0.01 ? null : self::m($plan['height'])], $at];
            case 'door':
            case 'window':
                $at = self::along($walls[$plan['wall']] ?? null, $plan['at']);
                $usual = $item['kind'] === 'door' ? 'single' : 'sliding';

                return [[$item['id'], $item['kind'], $plan['wall'], $at, self::m($plan['width']), self::m($plan['height']), ($plan['style'] ?? $usual) === $usual ? null : $plan['style'], empty($plan['sill']) ? null : self::m($plan['sill'])], $at];
            case 'room':
                $at = self::point(['x' => $item['x'] + $item['width'] / 2, 'y' => $item['y'] + $item['height'] / 2]);
                $floor = $plan['floor'] ?? 'tile';

                return [[$item['id'], $item['text'] ?? '', $plan['use'] ?? 'other', $at, $floor === 'tile' ? null : $floor, $plan['ceiling'] ?? null, ! empty($plan['open']) ? true : null, ! empty($plan['void']) ? true : null], $at];
            case 'stair':
                $at = self::middle($item);

                return [[$item['id'], $at, self::m($item['width']), self::m($item['height']), $turn ?: null, $plan['to'] ?? null, $plan['risers'] ?? null], $at];
            default:
                $at = self::middle($item);
                $size = Furniture::size((string) ($plan['piece'] ?? ''));
                $width = $size !== null && abs($item['width'] - $size['width']) < 0.5 ? null : self::m($item['width']);
                $depth = $size !== null && abs($item['height'] - $size['depth']) < 0.5 ? null : self::m($item['height']);

                return [[$item['id'], $at, $turn ?: null, $width, $depth], $at];
        }
    }

    /**
     * The point so far along a wall or a fence from its a end, in metres.
     *
     * @param  array<string, mixed>|null  $wall
     * @return array{float, float}|null
     */
    private static function along(?array $wall, float|int $at): ?array
    {
        if ($wall === null) {
            return null;
        }

        $length = hypot($wall['b']['x'] - $wall['a']['x'], $wall['b']['y'] - $wall['a']['y']) ?: 1;

        return self::point(['x' => $wall['a']['x'] + ($wall['b']['x'] - $wall['a']['x']) / $length * $at, 'y' => $wall['a']['y'] + ($wall['b']['y'] - $wall['a']['y']) / $length * $at]);
    }

    /** Centimetres as metres to the centimetre (never -0). */
    private static function m(float|int $cm): float
    {
        return round($cm / 100, 2) + 0.0;
    }

    /**
     * A board point (cm, y down) as [x, y] in metres, y north.
     *
     * @param  array<string, mixed>  $point
     * @return array{float, float}
     */
    private static function point(array $point): array
    {
        return [self::m($point['x']), self::m(-$point['y'])];
    }

    /**
     * A piece's middle, as it is turned about its corner.
     *
     * @param  array<string, mixed>  $item
     * @return array{float, float}
     */
    private static function middle(array $item): array
    {
        $turn = deg2rad($item['rotation'] ?? 0);

        return self::point([
            'x' => $item['x'] + $item['width'] / 2 * cos($turn) - $item['height'] / 2 * sin($turn),
            'y' => $item['y'] + $item['width'] / 2 * sin($turn) + $item['height'] / 2 * cos($turn),
        ]);
    }

    /**
     * Its settings made whole.
     *
     * @return array<string, mixed>
     */
    protected function settingsOf(Board $board): array
    {
        return PlanSettings::merge($board->plan);
    }
}
