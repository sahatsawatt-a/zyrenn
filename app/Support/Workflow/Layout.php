<?php

namespace App\Support\Workflow;

/**
 * A draft's steps laid out left to right: what starts it on the left, each
 * step a column further than the longest way to it, and the steps a step
 * leads to stacked in the order of its ways out -- so a Switch's "approved"
 * sits above its "merged", and their lines don't cross. A step that several
 * lead to sits between them; steps not joined to anything go below. Steps
 * are lined up by their middles, not their tops: a step with several ways
 * out is taller. The first trigger stays where it was, the rest are placed
 * from it.
 *
 * @phpstan-import-type Shape from Definition
 */
final class Layout
{
    /** How far apart steps are placed, across and down. */
    public const ACROSS = 320;

    public const DOWN = 160;

    /** A step's height on the canvas, as StepNode.vue draws it: one way out. */
    private const HEIGHT = 54;

    /**
     * A step's height on the canvas: taller with each way out past the
     * first, as StepNode.vue makes room for them (30px each, and 16).
     *
     * @param  array{type: string, config?: array<string, mixed>, onError?: string}  $node
     */
    public static function heightOf(array $node): float
    {
        $ways = count(NodeTypes::waysOutOf($node));

        return (float) max(self::HEIGHT, $ways > 1 ? $ways * 30 + 16 : 0);
    }

    /**
     * The draft with every step placed anew.
     *
     * @param  Shape  $draft
     * @return Shape
     */
    public static function arrange(array $draft): array
    {
        $nodes = collect($draft['nodes'])->keyBy('id')->all();

        if ($nodes === []) {
            return $draft;
        }

        $columns = self::columns($nodes, $draft['edges']);
        $rows = self::rows($nodes, $draft['edges'], $columns);
        $first = self::starts($nodes, $draft['edges'])[0];
        $anchor = $nodes[$first]['position'];
        $middle = $anchor['y'] + self::heightOf($nodes[$first]) / 2;

        foreach ($draft['nodes'] as $i => $node) {
            $draft['nodes'][$i]['position'] = [
                'x' => round($anchor['x'] + ($columns[$node['id']] - $columns[$first]) * self::ACROSS, 1),
                'y' => round($middle + ($rows[$node['id']] - $rows[$first]) * self::DOWN - self::heightOf($node) / 2, 1),
            ];
        }

        return $draft;
    }

    /**
     * Whether the steps sit as arrange() would put them: laid out by the
     * app, not by hand -- so a change may lay them out anew.
     *
     * @param  Shape  $draft
     */
    public static function isArranged(array $draft): bool
    {
        $arranged = collect(self::arrange($draft)['nodes'])->keyBy('id');

        return collect($draft['nodes'])->every(fn (array $node) => abs($node['position']['x'] - $arranged[$node['id']]['position']['x']) < 1
            && abs($node['position']['y'] - $arranged[$node['id']]['position']['y']) < 1);
    }

    /**
     * Where to start from: triggers, then steps nothing leads to, then --
     * for a loop nothing leads into -- whatever is left, in the draft's order.
     *
     * @param  array<string, array<string, mixed>>  $nodes
     * @param  list<array<string, string>>  $edges
     * @return list<string>
     */
    private static function starts(array $nodes, array $edges): array
    {
        $led = array_flip(array_column($edges, 'target'));
        $trigger = fn (string $id) => (bool) (NodeTypes::get((string) $nodes[$id]['type'])['trigger'] ?? false);
        $ids = array_keys($nodes);

        return [
            ...array_values(array_filter($ids, fn (string $id) => $trigger($id))),
            ...array_values(array_filter($ids, fn (string $id) => ! $trigger($id) && ! isset($led[$id]))),
        ] ?: [$ids[0]];
    }

    /**
     * Each step's ways out, in the order its kind gives them, to the steps
     * they lead to.
     *
     * @param  array<string, array<string, mixed>>  $nodes
     * @param  list<array<string, string>>  $edges
     * @return array<string, list<string>>
     */
    private static function next(array $nodes, array $edges): array
    {
        $next = [];

        foreach ($nodes as $id => $node) {
            /** @var array{type: string, config?: array<string, mixed>, onError?: string} $node */
            $ways = array_flip(NodeTypes::waysOutOf($node));
            $out = array_values(array_filter($edges, fn (array $edge) => $edge['source'] === $id && isset($nodes[$edge['target']])));
            usort($out, fn (array $a, array $b) => ($ways[$a['sourceHandle']] ?? PHP_INT_MAX) <=> ($ways[$b['sourceHandle']] ?? PHP_INT_MAX));
            $next[$id] = array_values(array_unique(array_column($out, 'target')));
        }

        return $next;
    }

    /**
     * The joins that go forward, found from where it starts: one that leads
     * back to a step already on the way there (a loop) is left out.
     *
     * @param  array<string, array<string, mixed>>  $nodes
     * @param  list<array<string, string>>  $edges
     * @return array{0: array<string, list<string>>, 1: array<string, int>} the steps each leads to, and each step's place in the order first reached
     */
    private static function forward(array $nodes, array $edges): array
    {
        $next = self::next($nodes, $edges);
        $forward = array_fill_keys(array_keys($nodes), []);
        $order = [];
        $onTheWay = [];

        $visit = function (string $id) use (&$visit, &$forward, &$order, &$onTheWay, $next): void {
            $order[$id] = count($order);
            $onTheWay[$id] = true;

            foreach ($next[$id] as $to) {
                if (isset($onTheWay[$to])) {
                    continue;
                }

                $forward[$id][] = $to;

                if (! isset($order[$to])) {
                    $visit($to);
                }
            }

            unset($onTheWay[$id]);
        };

        foreach ([...self::starts($nodes, $edges), ...array_keys($nodes)] as $id) {
            if (! isset($order[$id])) {
                $visit($id);
            }
        }

        return [$forward, $order];
    }

    /**
     * Each step's column: one further than the furthest that leads to it.
     *
     * @param  array<string, array<string, mixed>>  $nodes
     * @param  list<array<string, string>>  $edges
     * @return array<string, int>
     */
    private static function columns(array $nodes, array $edges): array
    {
        [$forward, $order] = self::forward($nodes, $edges);
        $column = array_fill_keys(array_keys($nodes), 0);
        $byOrder = array_keys($order);

        // Forward joins only, so a few rounds settle it: as many as there are steps at most
        for ($round = 0, $moved = true; $moved && $round <= count($nodes); $round++) {
            $moved = false;

            foreach ($byOrder as $id) {
                foreach ($forward[$id] as $to) {
                    if ($column[$to] < $column[$id] + 1) {
                        $column[$to] = $column[$id] + 1;
                        $moved = true;
                    }
                }
            }
        }

        return $column;
    }

    /**
     * Each step's row, in steps of one (fractions where a step sits between
     * others): wanted beside the steps it is joined to -- those a step leads
     * to spread round it in the order of its ways -- and then, column by
     * column, kept a row apart in that order, as near to where each is
     * wanted as can be.
     *
     * @param  array<string, array<string, mixed>>  $nodes
     * @param  list<array<string, string>>  $edges
     * @param  array<string, int>  $columns
     * @return array<string, float>
     */
    private static function rows(array $nodes, array $edges, array $columns): array
    {
        [$forward, $order] = self::forward($nodes, $edges);
        $before = array_fill_keys(array_keys($nodes), []);

        foreach ($forward as $id => $tos) {
            foreach ($tos as $to) {
                $before[$to][] = $id;
            }
        }

        $layers = [];

        foreach ($order as $id => $reached) {
            $layers[$columns[$id]][] = $id;
        }

        ksort($layers);
        // To start with, in the order first reached: a step's ways out in their order
        $row = [];

        foreach ($layers as $ids) {
            foreach ($ids as $i => $id) {
                $row[$id] = (float) $i;
            }
        }

        // Where a step's place among those it leads to puts it, from that step
        $spread = function (string $from, string $to) use ($forward, &$row): float {
            $tos = $forward[$from];

            return $row[$from] + array_search($to, $tos, true) - (count($tos) - 1) / 2;
        };

        // And where those it leads to put it: amid them
        $amid = function (string $id) use ($forward, &$row): array {
            $tos = $forward[$id];

            return array_map(fn (string $to) => $row[$to] - array_search($to, $tos, true) + (count($tos) - 1) / 2, $tos);
        };

        $sweeps = [
            // Left to right: beside what leads to it
            [array_keys($layers), fn (string $id) => array_map(fn (string $from) => $spread($from, $id), $before[$id])],
            // Right to left: amid what it leads to
            [array_reverse(array_keys($layers)), $amid],
        ];

        for ($pass = 0; $pass < 4; $pass++) {
            foreach ($sweeps as [$columnsInTurn, $wanted]) {
                foreach ($columnsInTurn as $c) {
                    $ids = $layers[$c];
                    $want = [];

                    foreach ($ids as $id) {
                        $near = $wanted($id);
                        $want[$id] = $near === [] ? $row[$id] : array_sum($near) / count($near);
                    }

                    // In the order wanted; ties as first reached
                    usort($ids, fn (string $a, string $b) => [$want[$a], $order[$a]] <=> [$want[$b], $order[$b]]);
                    $layers[$c] = $ids;

                    foreach (self::apart(array_map(fn (string $id) => $want[$id], $ids)) as $i => $at) {
                        $row[$ids[$i]] = $at;
                    }
                }
            }
        }

        return $row;
    }

    /**
     * Places wanted in order, moved as little as can be (least squares) so
     * that each is at least one below the one before: those that would
     * overlap are moved as a block, centred on where they were wanted.
     *
     * @param  list<float>  $wanted
     * @return list<float>
     */
    private static function apart(array $wanted): array
    {
        // Each block: its first place, and how many it holds
        $blocks = [];

        foreach ($wanted as $i => $want) {
            $blocks[] = ['sum' => $want, 'count' => 1, 'at' => $want];

            while (count($blocks) > 1) {
                $last = array_pop($blocks);
                $prev = array_pop($blocks);

                if ($last['at'] >= $prev['at'] + $prev['count']) {
                    array_push($blocks, $prev, $last);

                    break;
                }

                // Merged: the i-th of a block is wanted at want - i, so its start is their mean
                $sum = $prev['sum'] + $last['sum'] - $last['count'] * $prev['count'];
                $count = $prev['count'] + $last['count'];
                $blocks[] = ['sum' => $sum, 'count' => $count, 'at' => $sum / $count];
            }
        }

        $at = [];

        foreach ($blocks as $block) {
            for ($i = 0; $i < $block['count']; $i++) {
                $at[] = $block['at'] + $i;
            }
        }

        return $at;
    }
}
