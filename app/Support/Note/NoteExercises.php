<?php

namespace App\Support\Note;

use App\Models\Exercise\Exercise;
use App\Models\User;
use App\Support\Exercise\Portable;
use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Support\Facades\Gate;

/**
 * An exercise shown in a note: a ```exercise block naming it by its
 * ref_id, "ref: k3x9m2p7qa", and its title for whoever reads the Markdown,
 * "title: Ohm's law" (resources/js/features/notes/components/ExerciseBlock.vue
 * reads and writes the same lines). The exercise itself lives in the
 * Exercises app; the note only says which.
 */
final class NoteExercises
{
    public const LANGUAGE = 'exercise';

    /** The exercise a block's text names, or null. */
    public static function refOf(string $source): ?string
    {
        return preg_match('/^\s*ref\s*:\s*([A-Za-z0-9]{4,16})\s*$/mi', $source, $match) === 1 ? $match[1] : null;
    }

    /**
     * A block's exercise as its questions, then -- for whoever may change
     * it -- their answers, as a note exported or written out as text shows
     * it; null, to keep the block as it is, when there is no such exercise
     * for `$user` to see.
     *
     * @param  array<string, mixed>  $node
     * @return list<array<string, mixed>>|null
     */
    public static function writtenOut(array $node, User $user): ?array
    {
        $ref = self::refOf(TiptapMarkdown::codeText($node));
        $exercise = $ref === null ? null : Exercise::query()->where('ref_id', $ref)->first();

        if (! $exercise || Gate::forUser($user)->denies('view', $exercise)) {
            return null;
        }

        return Portable::blocks($exercise, Gate::forUser($user)->allows('update', $exercise));
    }

    /**
     * Every exercise a note's content shows, by ref_id.
     *
     * @param  array<string, mixed>|null  $node
     * @return list<string>
     */
    public static function refsIn(?array $node): array
    {
        if ($node === null) {
            return [];
        }

        if (($node['type'] ?? '') === 'codeBlock' && ($node['attrs']['language'] ?? null) === self::LANGUAGE) {
            $ref = self::refOf(TiptapMarkdown::codeText($node));

            return $ref === null ? [] : [$ref];
        }

        $refs = [];

        foreach ($node['content'] ?? [] as $child) {
            if (is_array($child)) {
                array_push($refs, ...self::refsIn($child));
            }
        }

        return array_values(array_unique($refs));
    }
}
