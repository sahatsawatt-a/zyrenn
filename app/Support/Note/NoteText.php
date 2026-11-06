<?php

namespace App\Support\Note;

use App\Models\Exercise\Exercise;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Exercise\Portable;
use App\Support\Formula\NoteValues;
use App\Support\Markdown\TiptapToMarkdown;
use Illuminate\Support\Facades\Gate;

/**
 * A note as a plain text file, to read anywhere: its title, then its words
 * with no marks -- headings underlined, a link's address after its words, a
 * picture or video by its name, a value as it comes to now, a quiz or an
 * exercise as its questions then their answers, and diagrams as their code.
 */
final class NoteText
{
    private function __construct(private User $user) {}

    public static function of(Note $note, User $user): string
    {
        $doc = $note->content ?? ['type' => 'doc', 'content' => []];
        $expressions = NoteValues::expressions($doc);
        $values = $expressions === [] ? [] : NoteValues::of($note, $expressions);
        // Its table of contents as the headings' words, once they are words
        $doc = NoteToc::expand((new self($user))->rewrite($doc, $values), links: false);

        $title = trim($note->title) !== '' ? trim($note->title) : 'Untitled';
        $words = (new TiptapToMarkdown(plain: true))->convert($doc);

        return $title."\n".str_repeat('=', max(3, mb_strwidth($title)))."\n\n".$words;
    }

    /**
     * Its values as they come to, its quizzes and exercises as their
     * questions and answers.
     *
     * @param  array<string, mixed>  $node
     * @param  array<string, array<string, mixed>>  $values
     * @return array<string, mixed>
     */
    private function rewrite(array $node, array $values): array
    {
        if (($node['type'] ?? '') === 'formula') {
            $expression = (string) ($node['attrs']['expression'] ?? '');
            $answer = $values[$expression] ?? ['error' => ''];

            return ['type' => 'text', 'text' => isset($answer['error']) ? '{{ '.$expression.' }}' : (string) ($answer['text'] ?? '')];
        }

        if (! isset($node['content']) || ! is_array($node['content'])) {
            return $node;
        }

        $content = [];

        foreach ($node['content'] as $child) {
            if (! is_array($child)) {
                continue;
            }

            $language = ($child['type'] ?? '') === 'codeBlock' ? ($child['attrs']['language'] ?? null) : null;
            $blocks = match ($language) {
                'quiz' => Quiz::portable(self::textOf($child)),
                NoteExercises::LANGUAGE => $this->exercise($child),
                default => null,
            };

            if ($blocks !== null) {
                array_push($content, ...$blocks);
            } else {
                $content[] = $this->rewrite($child, $values);
            }
        }

        $node['content'] = $content;

        return $node;
    }

    /**
     * An exercise's questions, and their answers for one who may change it.
     *
     * @param  array<string, mixed>  $node
     * @return list<array<string, mixed>>|null
     */
    private function exercise(array $node): ?array
    {
        $ref = NoteExercises::refOf(self::textOf($node));
        $exercise = $ref === null ? null : Exercise::query()->where('ref_id', $ref)->first();

        if (! $exercise || Gate::forUser($this->user)->denies('view', $exercise)) {
            return null;
        }

        return Portable::blocks($exercise, Gate::forUser($this->user)->allows('update', $exercise));
    }

    /**
     * The words a code block holds.
     *
     * @param  array<string, mixed>  $node
     */
    private static function textOf(array $node): string
    {
        return implode('', array_map(fn ($child) => is_array($child) ? (string) ($child['text'] ?? '') : '', $node['content'] ?? []));
    }
}
