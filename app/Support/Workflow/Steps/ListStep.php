<?php

namespace App\Support\Workflow\Steps;

use Illuminate\Support\Arr;

/**
 * A list worked on without code: only the items that match, in an order, the
 * first few, only some of each item's parts, or added up -- each a record or a
 * plain value, a part named by its dotted name.
 */
final class ListStep implements Step
{
    /** The most items worked on, so a huge list can't hold a worker. */
    private const MOST_ITEMS = 20000;

    public function run(StepContext $step): StepResult
    {
        $given = $step->formula('items');

        if (! is_array($given)) {
            throw new StepFailed('Its items are not a list.');
        }

        $items = array_slice(array_values($given), 0, self::MOST_ITEMS);

        return new StepResult(match ($step->setting('do')) {
            'sort' => $this->listed($this->sorted($items, $step)),
            'first' => $this->listed(array_slice($items, 0, max(0, (int) $step->setting('count')))),
            'pick' => $this->listed($this->picked($items, $step)),
            'total' => $this->total($items, $step),
            default => $this->listed($this->matching($items, $step)),
        });
    }

    /**
     * @param  list<mixed>  $items
     * @return array{items: list<mixed>, count: int}
     */
    private function listed(array $items): array
    {
        return ['items' => $items, 'count' => count($items)];
    }

    /** A part of an item, or the item itself when no part is named. */
    private function part(mixed $item, string $name): mixed
    {
        return $name === '' ? $item : (is_array($item) ? Arr::get($item, $name) : null);
    }

    /**
     * @param  list<mixed>  $items
     * @return list<mixed>
     */
    private function matching(array $items, StepContext $step): array
    {
        $name = trim((string) $step->setting('by'));
        $test = (string) $step->setting('test');
        $wanted = $step->template('value');

        return array_values(array_filter($items, function (mixed $item) use ($name, $test, $wanted) {
            $value = $this->part($item, $name);
            $empty = $value === null || $value === '' || $value === [];

            return match ($test) {
                'empty' => $empty,
                'filled' => ! $empty,
                'not' => ! $this->same($value, $wanted),
                'has' => ! $empty && is_scalar($value) && str_contains(mb_strtolower((string) $value), mb_strtolower((string) $wanted)),
                'more' => is_numeric($value) && is_numeric($wanted) && (float) $value > (float) $wanted,
                'less' => is_numeric($value) && is_numeric($wanted) && (float) $value < (float) $wanted,
                default => $this->same($value, $wanted),
            };
        }));
    }

    /** The same, as a person means it: 5 is "5", and capitals don't count. */
    private function same(mixed $value, mixed $wanted): bool
    {
        if (is_numeric($value) && is_numeric($wanted)) {
            return (float) $value === (float) $wanted;
        }

        if (is_bool($value)) {
            $value = $value ? 'true' : 'false';
        }

        return is_scalar($value) && is_scalar($wanted)
            && mb_strtolower((string) $value) === mb_strtolower((string) $wanted);
    }

    /**
     * Numbers by size, the rest by letter, items with nothing there last.
     *
     * @param  list<mixed>  $items
     * @return list<mixed>
     */
    private function sorted(array $items, StepContext $step): array
    {
        $name = trim((string) $step->setting('by'));
        $sign = $step->setting('direction') === 'down' ? -1 : 1;

        usort($items, function (mixed $one, mixed $other) use ($name, $sign) {
            [$a, $b] = [$this->part($one, $name), $this->part($other, $name)];

            if ($a === null || $b === null) {
                return ($a === null) <=> ($b === null);
            }

            // Numbers before words, whichever way it goes: "none" isn't a size
            if (is_numeric($a) !== is_numeric($b)) {
                return is_numeric($a) ? -1 : 1;
            }

            return $sign * (is_numeric($a)
                ? (float) $a <=> (float) $b
                : strnatcasecmp(is_scalar($a) ? (string) $a : '', is_scalar($b) ? (string) $b : ''));
        });

        return $items;
    }

    /**
     * @param  list<mixed>  $items
     * @return list<mixed>
     */
    private function picked(array $items, StepContext $step): array
    {
        $names = array_values(array_filter(array_map('trim', explode(',', (string) $step->setting('parts')))));

        if ($names === []) {
            throw new StepFailed('Say which parts to keep.');
        }

        return array_map(function (mixed $item) use ($names) {
            $kept = [];

            foreach ($names as $name) {
                $kept[$name] = $this->part($item, $name);
            }

            return $kept;
        }, $items);
    }

    /**
     * The numbers added up, how many, and, when grouped, the same for each group.
     *
     * @param  list<mixed>  $items
     * @return array<string, mixed>
     */
    private function total(array $items, StepContext $step): array
    {
        $name = trim((string) $step->setting('by'));
        $groupBy = trim((string) $step->setting('group'));
        $groups = [];
        $total = 0.0;

        foreach ($items as $item) {
            $value = $this->part($item, $name);
            $number = is_numeric($value) ? (float) $value : 0.0;
            $total += $number;

            if ($groupBy !== '') {
                $part = $this->part($item, $groupBy);
                $group = is_scalar($part) ? (string) $part : '';
                $groups[$group] ??= ['group' => $group, 'total' => 0.0, 'count' => 0];
                $groups[$group]['total'] += $number;
                $groups[$group]['count']++;
            }
        }

        return [
            'total' => $total,
            'count' => count($items),
            'average' => $items === [] ? 0 : $total / count($items),
            'groups' => array_values($groups),
        ];
    }
}
