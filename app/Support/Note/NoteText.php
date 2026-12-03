<?php

namespace App\Support\Note;

use App\Models\Note\Note;
use App\Models\User;
use App\Support\Formula\NoteValues;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Markdown\TiptapToMarkdown;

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
        $doc = $note->openedContent($user) ?? ['type' => 'doc', 'content' => []];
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
                'quiz' => Quiz::portable(TiptapMarkdown::codeText($child)),
                NoteExercises::LANGUAGE => NoteExercises::writtenOut($child, $this->user),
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
}
