<?php

namespace App\Support\Exercise;

use App\Models\Exercise\Exercise;
use App\Support\Markdown\TiptapMarkdown;

/**
 * An exercise written as any Markdown viewer reads it, for a note's export:
 * its title (a link to it in the app) and pass mark, its intro, the
 * questions with what to choose from, then their answers and why -- as a
 * note's quiz goes out (Note\Quiz::portable). The answers only for whoever
 * may change the exercise: a student's own export has the questions alone.
 */
final class Portable
{
    /**
     * The exercise as note blocks.
     *
     * @return list<array<string, mixed>>
     */
    public static function blocks(Exercise $exercise, bool $withAnswers): array
    {
        return array_values(TiptapMarkdown::toDoc(self::markdown($exercise, $withAnswers))['content']);
    }

    public static function markdown(Exercise $exercise, bool $withAnswers): string
    {
        $rules = $exercise->rules();
        $title = str_replace(['[', ']'], '', $exercise->title !== '' ? $exercise->title : 'Exercise');
        $lines = ['**['.$title.']('.route('exercises.show', $exercise).')** -- '.$rules['pass'].'% to pass', ''];

        if (trim($exercise->intro) !== '') {
            $lines[] = trim($exercise->intro);
            $lines[] = '';
        }

        $questions = $exercise->live();

        foreach ($questions as $at => $question) {
            $lines[] = ($at + 1).'. '.self::indented($question['prompt'], 3);

            foreach (self::choices($question) as $choice) {
                $lines[] = '   - '.self::indented($choice, 5);
            }
        }

        if ($withAnswers && $questions !== []) {
            $lines[] = '';
            $lines[] = '**Answers**';
            $lines[] = '';

            foreach ($questions as $at => $question) {
                $why = trim($question['why'] ?? '');
                // A model answer is Markdown of its own, perhaps several lines: as written, not bold
                $answer = $question['kind'] === 'written'
                    ? self::indented($question['answer'], 3)
                    : '**'.str_replace('*', '\*', Questions::answerWords($question)).'**';
                $lines[] = ($at + 1).'. '.$answer.($why !== '' ? ' -- '.self::indented($why, 3) : '');
            }
        }

        return implode("\n", $lines)."\n";
    }

    /**
     * What a question gives to choose from, as lines under it.
     *
     * @param  array<string, mixed>  $question
     * @return array<int, string>
     */
    private static function choices(array $question): array
    {
        // Paper keeps one order for everyone, never the right one
        $shown = Questions::shown($question, 1, false);

        return match ($question['kind']) {
            'choice', 'choices' => array_column($question['options'], 'text'),
            'truefalse' => ['True', 'False'],
            'number' => $question['unit'] !== '' ? ['(in '.$question['unit'].')'] : [],
            'order' => array_map(
                fn (array $item) => (string) (array_column($question['items'], 'text', 'id')[$item['id']] ?? ''),
                $shown['items'],
            ),
            'match' => [
                'Match: '.implode(' · ', array_column($question['pairs'], 'left')),
                'with: '.implode(' · ', array_map(
                    fn (array $right) => (string) (array_column($question['pairs'], 'right', 'rid')[$right['id']] ?? ''),
                    $shown['rights'],
                )),
            ],
            default => [],
        };
    }

    /** Markdown of several lines kept inside the list item it starts. */
    private static function indented(string $markdown, int $by): string
    {
        return str_replace("\n", "\n".str_repeat(' ', $by), trim($markdown));
    }
}
