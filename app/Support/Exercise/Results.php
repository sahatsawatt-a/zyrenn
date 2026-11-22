<?php

namespace App\Support\Exercise;

use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use Illuminate\Support\Str;

/**
 * How everyone has done at an exercise, for its owners and editors: each
 * person's best and how many tries they handed in -- members and guests
 * through its shared link alike, a guest by the name they gave -- and for
 * each question how many people had it right in their best try; for blanks,
 * how many had each blank right, and in the spreadsheet what each typed.
 */
final class Results
{
    /**
     * @return array{people: list<array<string, mixed>>, questions: list<array<string, mixed>>, attempts: int, partial: bool}
     */
    public static function of(Exercise $exercise): array
    {
        $done = $exercise->attempts()
            ->whereNotNull('finished_at')
            // Practice of the ones missed isn't a try at it
            ->whereNull('choices->focus')
            ->with('user:id,name,email')
            ->orderBy('id')
            ->get();

        $people = [];
        $bests = [];
        // Blanks questions, as each person's best was asked them
        $blanks = array_values(array_filter($exercise->live(), fn (array $question) => $question['kind'] === 'blanks'));

        // A person by their account, a guest by their browser's secret
        foreach ($done->groupBy(fn (ExerciseAttempt $attempt) => $attempt->user_id !== null ? 'u'.$attempt->user_id : 'g'.$attempt->guest_key) as $whose => $tries) {
            /** @var ExerciseAttempt $best */
            $best = $tries->sortByDesc(fn (ExerciseAttempt $attempt) => [$attempt->percent, $attempt->id])->first();
            /** @var ExerciseAttempt $last */
            $last = $tries->sortByDesc('finished_at')->first();
            $bests[] = $best;

            $guest = $best->user_id === null;

            $people[] = [
                // Their name as they last gave it
                'name' => $guest ? ($last->guest_name ?: 'A guest') : ($best->user->name ?? 'Someone who has left'),
                'email' => $best->user?->email,
                'guest' => $guest,
                // Tells two guests of one name apart, without giving away their secret
                'key' => substr(hash('sha256', (string) $whose), 0, 12),
                'attempts' => $tries->count(),
                'best' => $best->shown(),
                // And how their tries went on the whole, not only at their best
                'average' => Doing::average($tries->avg('percent')),
                // Which questions they had right in it, for the spreadsheet
                'marks' => array_map(fn (array $mark) => $mark['right'], $best->questionMarks()),
                // And what each came to, part of its points too
                'earned' => array_map(fn (array $mark) => PartialMarks::tidy($mark['points']), $best->questionMarks()),
                // Regraded, and what their best was before
                'was' => ($regraded = $best->regraded()) !== null ? ['percent' => $regraded['was']['percent'], 'at' => $regraded['at'], 'by' => $regraded['by_name']] : null,
                'last_at' => $last->finished_at?->toIso8601String(),
                // What they typed in each blank, and which were right
                ...($blanks !== [] ? ['blanks' => self::blanksOf($best, $blanks)] : []),
            ];
        }

        usort($people, fn (array $a, array $b) => [$b['best']['percent'], $a['name']] <=> [$a['best']['percent'], $b['name']]);

        $questions = array_map(function (array $question, int $at) use ($bests, $people) {
            $answered = array_filter($bests, fn (ExerciseAttempt $attempt) => isset(($attempt->marks ?? [])[$question['id']]));

            return [
                'id' => $question['id'],
                'number' => $at + 1,
                'kind' => $question['kind'],
                'prompt' => Str::limit(trim((string) preg_replace('/\s+/', ' ', $question['prompt'])), 140),
                'right' => count(array_filter($answered, fn (ExerciseAttempt $attempt) => (bool) ($attempt->marks[$question['id']]['right'] ?? false))),
                // Not wholly right, and given part of its points
                'partly' => count(array_filter($answered, fn (ExerciseAttempt $attempt) => ! ($attempt->marks[$question['id']]['right'] ?? false) && ($attempt->marks[$question['id']]['points'] ?? 0) > 0)),
                'points' => (int) $question['points'],
                'of' => count($answered),
                // What it is about, for how each topic went
                ...(isset($question['topic']) ? ['topic' => $question['topic']] : []),
                // How many had each blank right
                ...($question['kind'] === 'blanks' ? ['blanks' => array_map(
                    fn (int $at) => ['right' => count(array_filter($people, fn (array $person) => $person['blanks'][$question['id']]['right'][$at] ?? false))],
                    array_keys(Blanks::settings($question)),
                )] : []),
            ];
        }, $exercise->live(), array_keys($exercise->live()));

        return [
            'people' => $people,
            'questions' => $questions,
            'attempts' => $done->count(),
            // Some question gives part of its points, or some best has part of one
            'partial' => array_any($exercise->live(), fn (array $question) => isset($question['partial']))
                || array_any($bests, fn (ExerciseAttempt $attempt) => PartialMarks::hasFraction($attempt->questionMarks())),
        ];
    }

    /**
     * The same as a spreadsheet, a person a row and a question a column, for
     * a gradebook. 1 for right, 0 for wrong, nothing when their best try never
     * came to it. When questions give part of their points, each column is the
     * points it came to instead, its heading saying out of how many.
     */
    public static function csv(Exercise $exercise): string
    {
        $results = self::of($exercise);
        $questions = array_column($results['questions'], 'id');
        $kinds = array_column($results['questions'], 'kind', 'id');
        $points = $results['partial'];
        // Each topic's questions, when they are about more than one, for a
        // percent of each by person: their weak lessons at a glance
        $topics = [];

        foreach ($results['questions'] as $question) {
            if (isset($question['topic'])) {
                $topics[$question['topic']][] = $question;
            }
        }

        $topics = count($topics) > 1 ? $topics : [];

        $rows = [[
            'Name', 'Email', 'Guest', 'Tries', 'Score', 'Out of', 'Percent', 'Average (%)', 'Passed', 'Last handed in',
            ...array_map(fn (string $topic) => $topic.' (%)', array_keys($topics)),
            // Blanks have what was typed in each beside their mark
            ...array_merge(...array_map(fn (array $question) => [
                'Q'.$question['number'].($points ? ' (of '.$question['points'].')' : ''),
                ...($question['kind'] === 'blanks' ? ['Q'.$question['number'].' blanks'] : []),
            ], $results['questions']) ?: [[]]),
        ]];

        foreach ($results['people'] as $person) {
            $rows[] = [
                $person['name'],
                (string) $person['email'],
                $person['guest'] ? 'yes' : 'no',
                $person['attempts'],
                $person['best']['score'],
                $person['best']['total'],
                $person['best']['percent'],
                $person['average'],
                $person['best']['passed'] ? 'yes' : 'no',
                (string) $person['last_at'],
                ...array_map(fn (array $questions) => self::topicPercent($person, $questions), array_values($topics)),
                ...array_merge(...array_map(
                    fn (string $id) => [
                        match (true) {
                            ! isset($person['marks'][$id]) => '',
                            $points => $person['earned'][$id],
                            default => (int) $person['marks'][$id],
                        },
                        ...($kinds[$id] === 'blanks' ? [$person['blanks'][$id]['typed'] ?? ''] : []),
                    ],
                    $questions,
                ) ?: [[]]),
            ];
        }

        return implode("\r\n", array_map(
            fn (array $row) => implode(',', array_map(self::cell(...), $row)),
            $rows,
        ));
    }

    /**
     * What a try typed in each blanks question it came to, as it was asked
     * them: which blanks were right, and the words for a cell.
     *
     * @param  list<array<string, mixed>>  $questions  its blanks questions
     * @return array<string, array{right: list<bool>, typed: string}>
     */
    private static function blanksOf(ExerciseAttempt $attempt, array $questions): array
    {
        $marks = $attempt->questionMarks();
        $answers = $attempt->answers ?? [];
        $found = [];

        foreach ($questions as $question) {
            if (! isset($marks[$question['id']])) {
                continue;
            }

            $asked = Values::asked($question, $attempt->seed, ($attempt->drawn ?? [])[$question['id']] ?? null);
            $given = $answers[$question['id']] ?? null;
            $found[$question['id']] = ['right' => Blanks::each($asked, $given), 'typed' => Blanks::typed($asked, $given)];
        }

        return $found;
    }

    /**
     * One value as a cell. A guest's name is whatever they typed, and a
     * spreadsheet would run one starting = + - or @ as a formula: it goes in
     * as words. Numbers stay numbers.
     */
    /**
     * What a person's best came to on one topic's questions, as a percent
     * rounded down, over those it asked; nothing when it asked none.
     *
     * @param  array<string, mixed>  $person
     * @param  list<array<string, mixed>>  $questions
     */
    private static function topicPercent(array $person, array $questions): string
    {
        $asked = array_values(array_filter($questions, fn (array $question) => isset($person['marks'][$question['id']])));
        $out = array_sum(array_column($asked, 'points'));

        if ($out === 0) {
            return '';
        }

        $earned = array_sum(array_map(fn (array $question) => (float) $person['earned'][$question['id']], $asked));

        return (string) (int) floor(round($earned * 100 / $out, 6));
    }

    private static function cell(int|float|string|null $value): string
    {
        $text = (string) $value;

        if (is_string($value) && preg_match('/^[=+\-@\t\r]/', $text)) {
            $text = "'".$text;
        }

        return preg_match('/[",\r\n]/', $text) ? '"'.str_replace('"', '""', $text).'"' : $text;
    }
}
