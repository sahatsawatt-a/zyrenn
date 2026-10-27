<?php

namespace App\Support\Code;

/**
 * Pieces alike enough to be copies of one another, found among many without
 * comparing each with every other: their signatures cut in bands, and only
 * pieces sharing a band compared (locality-sensitive hashing). Pairs alike
 * enough are joined into groups: a piece and every copy of it.
 */
final class Similar
{
    /** Bins in a band: 16 bands of 4 find pairs from about 50% alike up. */
    private const BAND = 4;

    /** Pieces in one band's bucket compared at most: boilerplate everyone shares. */
    private const MOST_IN_BUCKET = 200;

    /**
     * Groups of pieces each alike to another in it at least `$least`, the
     * largest repeat first: each group's pieces, how alike they are at the
     * least and on average, and the lines its copies repeat.
     *
     * @param  list<array{id: int, path: string, start: int, end: int, lines: int, signature: list<int>}>  $pieces
     * @return list<array{alike: float, least: float, copies: int, lines: int, repeated: int, pieces: list<array{id: int, path: string, start: int, end: int, lines: int}>}>
     */
    public static function groups(array $pieces, float $least = 0.8, bool $sameFile = true): array
    {
        $buckets = [];

        foreach ($pieces as $at => $piece) {
            foreach (array_chunk($piece['signature'], self::BAND) as $band => $values) {
                // A band of empty bins says nothing
                if (count(array_filter($values, fn (int $value) => $value !== -1)) === 0) {
                    continue;
                }

                $buckets[$band.':'.implode(',', $values)][] = $at;
            }
        }

        $parent = array_keys($pieces);
        $find = function (int $at) use (&$parent, &$find): int {
            return $parent[$at] === $at ? $at : ($parent[$at] = $find($parent[$at]));
        };
        $seen = [];
        $scores = [];

        foreach ($buckets as $members) {
            $members = array_slice($members, 0, self::MOST_IN_BUCKET);
            $count = count($members);

            for ($i = 0; $i < $count; $i++) {
                for ($j = $i + 1; $j < $count; $j++) {
                    [$a, $b] = [$members[$i], $members[$j]];
                    $key = $a < $b ? "{$a}-{$b}" : "{$b}-{$a}";

                    if (isset($seen[$key]) || self::overlap($pieces[$a], $pieces[$b]) || (! $sameFile && $pieces[$a]['path'] === $pieces[$b]['path'])) {
                        continue;
                    }

                    $seen[$key] = true;
                    $alike = Fingerprint::alike($pieces[$a]['signature'], $pieces[$b]['signature']);

                    if ($alike >= $least) {
                        $parent[$find($a)] = $find($b);
                        $scores[] = [$a, $b, $alike];
                    }
                }
            }
        }

        $grouped = [];

        foreach ($scores as [$a, $b, $alike]) {
            $root = $find($a);
            $grouped[$root]['members'][$a] = true;
            $grouped[$root]['members'][$b] = true;
            $grouped[$root]['scores'][] = $alike;
        }

        $groups = [];

        foreach ($grouped as $group) {
            $members = array_map(fn (int $at) => [
                'id' => $pieces[$at]['id'],
                'path' => $pieces[$at]['path'],
                'start' => $pieces[$at]['start'],
                'end' => $pieces[$at]['end'],
                'lines' => $pieces[$at]['lines'],
            ], array_keys($group['members']));
            usort($members, fn (array $a, array $b) => [$a['path'], $a['start']] <=> [$b['path'], $b['start']]);
            $members = self::merged($members);

            // Windows of one stretch of one file, merged: no copies of anything else
            if (count($members) < 2) {
                continue;
            }
            $lines = (int) round(array_sum(array_column($members, 'lines')) / count($members));

            $groups[] = [
                'alike' => round(array_sum($group['scores']) / count($group['scores']), 2),
                'least' => round(min($group['scores']), 2),
                'copies' => count($members),
                'lines' => $lines,
                // What would go were the copies made one
                'repeated' => $lines * (count($members) - 1),
                'pieces' => $members,
            ];
        }

        usort($groups, fn (array $a, array $b) => [$b['repeated'], $b['alike']] <=> [$a['repeated'], $a['alike']]);

        return $groups;
    }

    /**
     * Groups said for a person or a model to read: the largest first, each
     * copy by where it is.
     *
     * @param  list<array<string, mixed>>  $groups
     */
    public static function report(array $groups, int $most = 20): string
    {
        if ($groups === []) {
            return 'No piece of code is alike enough to another to be a copy of it.';
        }

        $repeated = array_sum(array_column($groups, 'repeated'));
        $lines = [count($groups).' '.(count($groups) === 1 ? 'group' : 'groups')." of alike code, about {$repeated} lines repeated.", ''];

        foreach (array_slice($groups, 0, $most) as $at => $group) {
            $lines[] = ($at + 1).'. '.round($group['alike'] * 100)."% alike, {$group['copies']} copies of about {$group['lines']} lines";

            foreach ($group['pieces'] as $piece) {
                $lines[] = "   - {$piece['path']}:{$piece['start']}-{$piece['end']}";
            }
        }

        if (count($groups) > $most) {
            $lines[] = '';
            $lines[] = 'And '.(count($groups) - $most).' smaller groups.';
        }

        return implode("\n", $lines);
    }

    /**
     * Pieces of one file that overlap -- windows of one stretch -- made one,
     * from the first's start to the last's end.
     *
     * @param  list<array{id: int, path: string, start: int, end: int, lines: int}>  $members  in order of path and start
     * @return list<array{id: int, path: string, start: int, end: int, lines: int}>
     */
    private static function merged(array $members): array
    {
        $merged = [];

        foreach ($members as $member) {
            $last = count($merged) - 1;

            if ($last >= 0 && $merged[$last]['path'] === $member['path'] && $member['start'] <= $merged[$last]['end']) {
                $merged[$last]['end'] = max($merged[$last]['end'], $member['end']);
                $merged[$last]['lines'] = max($merged[$last]['lines'], $member['lines']) + max(0, $member['end'] - $merged[$last]['end']);

                continue;
            }

            $merged[] = $member;
        }

        return $merged;
    }

    /**
     * Whether two pieces are partly the same lines of one file -- windows
     * that overlap -- and so no copy of each other.
     *
     * @param  array{path: string, start: int, end: int}  $a
     * @param  array{path: string, start: int, end: int}  $b
     */
    private static function overlap(array $a, array $b): bool
    {
        return $a['path'] === $b['path'] && $a['start'] <= $b['end'] && $b['start'] <= $a['end'];
    }
}
