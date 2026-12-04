<?php

namespace App\Support\Note;

use App\Support\Lines;

/**
 * A quiz in a note (a ```quiz block), read from its text as the note reads
 * it (resources/js/features/notes/quiz/quiz.ts; keep the two in step): a
 * "title:" and a "pass:", then questions -- "? " asks, "+ " is a right
 * option and "- " a wrong one, "= " is a written question's answer, "> "
 * says why. A line starting with none of them goes on the one before.
 *
 * Out of the app it is written as any viewer reads it: the questions, then
 * their answers after them, as a printed quiz has them.
 */
final class Quiz
{
    public const TITLE = 'Quiz';

    /**
     * The quiz in the text, or null when it asks nothing.
     *
     * @return array{title: string, pass: int, questions: list<array{text: string, options: list<array{text: string, right: bool}>, answer: string, why: string}>}|null
     */
    public static function read(string $source): ?array
    {
        $title = self::TITLE;
        $pass = null;
        $questions = [];
        // The question being written, and what of it a line that starts
        // with nothing goes on
        $asking = null;
        $last = 'text';

        foreach (Lines::of($source) as $raw) {
            $line = trim($raw);

            if ($line === '') {
                continue;
            }

            if ($asking === null && $questions === [] && preg_match('/^title:/i', $line)) {
                $title = trim(substr($line, 6)) ?: self::TITLE;
            } elseif ($asking === null && $questions === [] && preg_match('/^pass:\s*(\d+)/i', $line, $match)) {
                $pass = (int) $match[1];
            } elseif (str_starts_with($line, '?')) {
                if ($asking !== null) {
                    $questions[] = $asking;
                }

                $asking = ['text' => trim(substr($line, 1)), 'options' => [], 'answer' => '', 'why' => ''];
                $last = 'text';
            } elseif ($asking === null) {
                continue;
            } elseif (preg_match('/^([+-])\s(.*)$/', $line, $match)) {
                $asking['options'][] = ['text' => trim($match[2]), 'right' => $match[1] === '+'];
                $last = 'option';
            } elseif (str_starts_with($line, '=')) {
                $asking['answer'] = trim(substr($line, 1));
                $last = 'answer';
            } elseif (str_starts_with($line, '>')) {
                $why = trim(substr($line, 1));
                // Each "> " line a paragraph of its own
                $asking['why'] = $asking['why'] === '' ? $why : $asking['why']."\n".$why;
                $last = 'why';
            } elseif ($last === 'option' && $asking['options'] !== []) {
                $option = array_pop($asking['options']);
                $asking['options'][] = ['text' => $option['text'].' '.$line, 'right' => $option['right']];
            } elseif ($last === 'answer') {
                $asking['answer'] .= ' '.$line;
            } elseif ($last === 'why') {
                $asking['why'] .= ' '.$line;
            } else {
                $asking['text'] .= ' '.$line;
            }
        }

        if ($asking !== null) {
            $questions[] = $asking;
        }

        if ($questions === []) {
            return null;
        }

        return [
            'title' => $title,
            'pass' => min(count($questions), max(1, $pass ?? count($questions))),
            'questions' => $questions,
        ];
    }

    /**
     * The quiz as blocks any Markdown viewer shows: its title and pass mark,
     * the questions with their options, then the answers -- the right
     * options or the written answer, and why. Null when it asks nothing, so
     * it stays as its code.
     *
     * @return list<array<string, mixed>>|null
     */
    public static function portable(string $source): ?array
    {
        $quiz = self::read($source);

        if ($quiz === null) {
            return null;
        }

        $total = count($quiz['questions']);
        $asked = [];
        $answered = [];

        foreach ($quiz['questions'] as $question) {
            $asking = [self::paragraph([self::text($question['text'])])];

            if ($question['options'] !== []) {
                $asking[] = self::list('bulletList', array_map(
                    fn (array $option) => [self::paragraph([self::text($option['text'])])],
                    $question['options'],
                ));
            }

            $asked[] = $asking;

            $right = $question['options'] === []
                ? $question['answer']
                : implode('; ', array_column(array_filter($question['options'], fn (array $option) => $option['right']), 'text'));

            $answered[] = [self::paragraph(array_values(array_filter([
                self::text($right !== '' ? $right : '(no answer given)', 'bold'),
                $question['why'] !== '' ? self::text(' -- '.$question['why']) : null,
            ])))];
        }

        return [
            self::paragraph([
                self::text($quiz['title'], 'bold'),
                self::text(' -- '.$quiz['pass'].' of '.$total.' right to pass'),
            ]),
            self::list('orderedList', $asked),
            self::paragraph([self::text('Answers', 'bold')]),
            self::list('orderedList', $answered),
        ];
    }

    /**
     * @param  list<list<array<string, mixed>>>  $items  each item's blocks
     * @return array<string, mixed>
     */
    private static function list(string $type, array $items): array
    {
        return [
            'type' => $type,
            'content' => array_map(fn (array $blocks) => ['type' => 'listItem', 'content' => $blocks], $items),
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $content
     * @return array<string, mixed>
     */
    private static function paragraph(array $content): array
    {
        return ['type' => 'paragraph', 'content' => $content];
    }

    /** @return array<string, mixed> */
    private static function text(string $text, ?string $mark = null): array
    {
        return ['type' => 'text', 'text' => $text, ...($mark !== null ? ['marks' => [['type' => $mark]]] : [])];
    }
}
