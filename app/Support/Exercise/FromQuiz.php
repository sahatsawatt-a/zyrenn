<?php

namespace App\Support\Exercise;

use App\Mcp\Tools\Exercises\CreateExercise;
use App\Mcp\Tools\Notes\EditNote;
use App\Models\Folder;
use App\Models\Note\Note;
use App\Models\User;
use App\Support\Note\Quiz;
use Illuminate\Support\Facades\Auth;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use RuntimeException;

/**
 * A note's ```quiz made into an exercise of the Exercises app, in the same
 * hands as the note, and the quiz in the note given its place as an
 * ```exercise block: done there as before, now checked by the app and each
 * try kept. Through the same tools an agent uses (CreateExercise, EditNote),
 * so a note someone has open changes for them live.
 *
 * A right option and a wrong one are a choice (several right: choose them
 * all); "= " a number when it is one, else a written answer the doer marks
 * against it, as the quiz had them do; "> " its why. The
 * pass of so many right is the percent it is of them.
 */
final class FromQuiz
{
    /**
     * The exercise's questions and settings for a quiz read by Quiz::read.
     *
     * @param  array{title: string, pass: int, questions: list<array{text: string, options: list<array{text: string, right: bool}>, answer: string, why: string}>}  $quiz
     * @return array{questions: list<array<string, mixed>>, settings: array{pass: int}}
     */
    public static function questions(array $quiz): array
    {
        $questions = array_map(function (array $asked): array {
            $rights = count(array_filter($asked['options'], fn (array $option) => $option['right']));
            $answer = trim($asked['answer']);
            $number = str_replace([',', ' '], '', $answer);

            return [
                'prompt' => $asked['text'],
                'why' => $asked['why'],
                ...match (true) {
                    $asked['options'] !== [] => [
                        'kind' => $rights > 1 ? 'choices' : 'choice',
                        'options' => array_map(fn (array $option) => ['text' => $option['text'], 'right' => $option['right']], $asked['options']),
                    ],
                    is_numeric($number) => ['kind' => 'number', 'answer' => $number + 0],
                    // Marked by whoever does it, as the quiz did: written, then
                    // the answer shown, then "I had it" or not
                    default => ['kind' => 'written', 'answer' => $answer],
                },
            ];
        }, $quiz['questions']);

        $count = max(1, count($questions));

        return [
            'questions' => $questions,
            'settings' => ['pass' => (int) ceil(min($count, max(0, $quiz['pass'])) * 100 / $count)],
        ];
    }

    /**
     * Every quiz in `$note` made an exercise, as `$by` (who may change the
     * note): how many were. Nothing is changed with `$dry`.
     *
     * @return list<array{title: string, questions: int, ref_id: string|null}>
     */
    public static function note(Note $note, User $by, bool $dry = false): array
    {
        $project = $note->project?->ref_id;
        $owner = $note->project ?? $note->user;
        $folder = $note->folder_id !== null && $owner !== null
            ? (Folder::pathsById($owner->noteFolders()->get(), '/')[$note->folder_id] ?? '')
            : '';
        $made = [];

        foreach (self::quizzes($note->content) as [$block, $source]) {
            $quiz = Quiz::read($source);

            if ($quiz === null) {
                continue;
            }

            // Known in the Exercises list by its note: "01 · Basics · Check yourself"
            $title = mb_substr($note->title.' · '.($quiz['title'] !== Quiz::TITLE ? $quiz['title'] : 'Quiz'), 0, 255);
            $shaped = self::questions($quiz);

            if ($dry) {
                $made[] = ['title' => $title, 'questions' => count($shaped['questions']), 'ref_id' => null];

                continue;
            }

            $exercise = self::run(CreateExercise::class, $by, array_filter([
                'title' => $title,
                'questions' => $shaped['questions'],
                'settings' => $shaped['settings'],
                'folder' => $folder,
                'project' => $project,
            ], fn ($value) => $value !== null));
            $ref = $exercise['ref_id'] ?? null;

            if (! is_string($ref)) {
                throw new RuntimeException("{$note->ref_id}: the exercise was not made: ".json_encode($exercise));
            }

            self::run(EditNote::class, $by, array_filter([
                'ref_id' => $note->ref_id,
                'project' => $project,
                'changes' => [['op' => 'replace', 'block' => $block, 'markdown' => "```exercise\nref: {$ref}\ntitle: {$title}\n```"]],
            ], fn ($value) => $value !== null));

            $made[] = ['title' => $title, 'questions' => count($shaped['questions']), 'ref_id' => $ref];
        }

        return $made;
    }

    /**
     * A tool of the app's MCP server run as `$by`, as an agent would: what
     * it answers.
     *
     * @param  class-string<CreateExercise|EditNote>  $tool
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     *
     * @throws RuntimeException with what it said when it would not
     */
    private static function run(string $tool, User $by, array $arguments): array
    {
        $before = Auth::user();
        Auth::setUser($by);

        try {
            $answer = app($tool)->handle(new Request($arguments));
        } finally {
            $before === null ? Auth::forgetUser() : Auth::setUser($before);
        }

        if ($answer instanceof Response) {
            throw new RuntimeException($tool.': '.($answer->isError() ? (string) $answer->content() : 'no answer'));
        }

        return $answer->getStructuredContent() ?? [];
    }

    /**
     * The quizzes in a note's document, as [block id, source], in order.
     *
     * @param  array<string, mixed>|null  $node
     * @return list<array{string, string}>
     */
    private static function quizzes(?array $node): array
    {
        if ($node === null) {
            return [];
        }

        if (($node['type'] ?? null) === 'codeBlock' && ($node['attrs']['language'] ?? null) === 'quiz' && is_string($node['attrs']['id'] ?? null)) {
            return [[$node['attrs']['id'], implode('', array_map(fn ($text) => is_array($text) ? (string) ($text['text'] ?? '') : '', is_array($node['content'] ?? null) ? $node['content'] : []))]];
        }

        $found = [];

        foreach (is_array($node['content'] ?? null) ? $node['content'] : [] as $child) {
            if (is_array($child)) {
                array_push($found, ...self::quizzes($child));
            }
        }

        return $found;
    }
}
