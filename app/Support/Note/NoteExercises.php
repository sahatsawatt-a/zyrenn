<?php

namespace App\Support\Note;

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
            $ref = self::refOf(implode('', array_map(fn ($child) => is_array($child) ? (string) ($child['text'] ?? '') : '', $node['content'] ?? [])));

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
