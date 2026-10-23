<?php

namespace App\Support\Design;

use App\Models\Design\Design;
use App\Models\User;
use Illuminate\Support\Facades\Gate;

/**
 * The designs a design uses whole ("board: component 7n08wwyz3o"), and the
 * ones inside those, as the page builds them: each by its ref_id with its
 * text as saved. Only those the person looking may see; for nobody (the
 * renderer, a command) those that belong where the design itself does.
 * One that can't be seen is left out, and the page says so on its line.
 */
final class Components
{
    /** Designs used in one design, all told, at most. */
    public const MOST = 50;

    /**
     * @return array<string, array{title: string, source: string, revision: int}>
     */
    public static function of(Design $design, ?User $viewer): array
    {
        $found = [];
        $looked = [$design->ref_id => true];
        $waiting = self::refs($design->source);

        while ($waiting !== [] && count($found) < self::MOST) {
            $refs = array_values(array_diff(array_unique($waiting), array_keys($looked)));
            $waiting = [];

            foreach ($refs as $ref) {
                $looked[$ref] = true;
            }

            $designs = Design::query()->whereIn('ref_id', $refs)->get();

            foreach ($designs as $used) {
                if (count($found) >= self::MOST || ! self::seen($used, $design, $viewer)) {
                    continue;
                }

                $found[$used->ref_id] = ['title' => $used->title, 'source' => $used->source, 'revision' => $used->revision];
                array_push($waiting, ...self::refs($used->source));
            }
        }

        return $found;
    }

    /**
     * The ref_ids a design's text uses as components.
     *
     * @return list<string>
     */
    public static function refs(string $source): array
    {
        if (! str_contains($source, 'component')) {
            return [];
        }

        $refs = [];

        foreach (DesignText::read($source)['parts'] as $part) {
            if ($part['ref'] !== null) {
                $refs[] = $part['ref'];
            }
        }

        return array_values(array_unique($refs));
    }

    private static function seen(Design $used, Design $in, ?User $viewer): bool
    {
        if ($viewer !== null) {
            return Gate::forUser($viewer)->allows('view', $used);
        }

        return $used->user_id === $in->user_id && $used->project_id === $in->project_id;
    }
}
