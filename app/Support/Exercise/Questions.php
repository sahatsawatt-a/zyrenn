<?php

namespace App\Support\Exercise;

use App\Support\Formula\Parser;
use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Support\Str;

/**
 * An exercise's questions: how each kind is kept, with its right answer
 * (clean), what a person doing it is sent before they answer -- never the
 * answer itself, and an order or pairs shuffled so their order gives
 * nothing away (shown) -- and the answer, sent once they have answered
 * (solution).
 *
 * Every question has an id that stays as it is changed, and so does each
 * option, item and pair: answers and attempts name them. The ids of what is
 * chosen from are made up at random, so they say nothing of the right order.
 *
 * The editor saves as it goes, so a question still being written is kept as
 * a draft -- "draft" says what it lacks -- and left out of doing it, its
 * score and its export until it is whole (live).
 */
final class Questions
{
    public const KINDS = ['choice', 'choices', 'truefalse', 'number', 'text', 'order', 'match', 'written', 'blanks', 'robot'];

    /** The most an exercise holds, and a question offers. */
    public const MAX = 200;

    /** The longest a question's topic is. */
    public const TOPIC_LONGEST = 80;

    public const MAX_OPTIONS = 12;

    public const TOLERANCES = ['amount', 'percent'];

    private const ID = '/^[A-Za-z0-9_-]{2,24}$/';

    /**
     * Questions as given -- by the editor or MCP -- checked and kept in one
     * shape. Those with an id keep it; new ones are given one. Throws an
     * ExerciseProblem naming the question at fault.
     *
     * @param  array<array-key, mixed>  $questions
     * @param  bool  $drafts  keep one written wrong as a draft, rather than refuse them all
     * @return list<array<string, mixed>>
     */
    public static function clean(array $questions, bool $drafts = false): array
    {
        if (count($questions) > self::MAX) {
            throw new ExerciseProblem('An exercise holds at most '.self::MAX.' questions.');
        }

        $kept = [];
        $ids = [];
        $samples = Values::samplesFor($questions);

        foreach (array_values($questions) as $at => $question) {
            $number = $at + 1;

            if (! is_array($question)) {
                throw new ExerciseProblem("Question {$number}: not a question.");
            }

            try {
                $one = self::one($question, $number, $samples);
            } catch (ExerciseProblem $problem) {
                if (! $drafts) {
                    throw $problem;
                }

                $one = self::draft($question, (string) preg_replace('/^Question \d+: /', '', $problem->getMessage()));
            }

            if (isset($ids[$one['id']])) {
                $one['id'] = self::newId();
            }

            $ids[$one['id']] = true;
            $kept[] = $one;
        }

        return $kept;
    }

    /**
     * The questions whole enough to be done: drafts left out.
     *
     * @param  list<array<string, mixed>>|null  $questions
     * @return list<array<string, mixed>>
     */
    public static function live(?array $questions): array
    {
        return array_values(array_filter($questions ?? [], fn (array $question) => ! isset($question['draft'])));
    }

    /**
     * A question still being written, kept as near as it is given as its
     * kind allows, with what it lacks.
     *
     * @param  array<array-key, mixed>  $question
     * @return array<string, mixed>
     */
    private static function draft(array $question, string $lacks): array
    {
        $kind = in_array($question['kind'] ?? null, self::KINDS, true) ? $question['kind'] : 'choice';
        $list = fn (string $key, array $fields) => array_values(array_map(
            fn ($one) => array_map(fn (string $field) => match ($field) {
                'id', 'rid' => self::idOr(is_array($one) ? ($one[$field] ?? null) : null),
                'right' => (bool) (is_array($one) ? ($one['right'] ?? false) : false),
                default => self::words(is_array($one) ? ($one[$field] ?? '') : $one, 1000),
            }, array_combine($fields, $fields)),
            array_slice(is_array($question[$key] ?? null) ? $question[$key] : [], 0, self::MAX_OPTIONS),
        ));

        return [
            'id' => self::idOr($question['id'] ?? null),
            'kind' => $kind,
            'prompt' => self::words($question['prompt'] ?? '', 5000),
            'points' => max(0, min(100, (int) (is_numeric($question['points'] ?? null) ? $question['points'] : 1))),
            'hint' => self::words($question['hint'] ?? '', 2000),
            'why' => self::words($question['why'] ?? '', 5000),
            ...self::topic($question),
            ...self::changingDraft($question),
            ...match ($kind) {
                'choice', 'choices' => ['options' => $list('options', ['id', 'text', 'right']), ...self::optionOrder($question)],
                // A formula half written stays, in a question that has values to work from
                'truefalse' => ['answer' => is_string($question['answer'] ?? null) && Values::changes($question) && filter_var($question['answer'], FILTER_VALIDATE_BOOL, FILTER_NULL_ON_FAILURE) === null
                    ? self::words($question['answer'], Parser::MAX_LENGTH)
                    : (bool) filter_var($question['answer'] ?? true, FILTER_VALIDATE_BOOL)],
                'number' => [
                    'answer' => is_numeric($question['answer'] ?? null)
                        ? $question['answer'] + 0
                        : (is_string($question['answer'] ?? null) && Values::changes($question) ? self::words($question['answer'], Parser::MAX_LENGTH) : 0),
                    'tolerance' => is_numeric($question['tolerance'] ?? null) ? abs($question['tolerance'] + 0) : 0,
                    'tolerance_kind' => in_array($question['tolerance_kind'] ?? null, self::TOLERANCES, true) ? $question['tolerance_kind'] : 'amount',
                    'unit' => self::words($question['unit'] ?? '', 32),
                ],
                'text' => ['accepted' => array_values(array_map(fn ($one) => self::words($one, 500), array_slice(is_array($question['accepted'] ?? null) ? $question['accepted'] : [], 0, 20)))],
                'order' => ['items' => $list('items', ['id', 'text'])],
                'match' => ['pairs' => $list('pairs', ['id', 'left', 'right', 'rid'])],
                'written' => ['answer' => self::words($question['answer'] ?? '', 5000)],
                'blanks' => ['blanks' => Blanks::draft($question['blanks'] ?? null)],
                'robot' => ['challenge' => RobotQuestion::draft($question['challenge'] ?? null)],
            },
            ...PartialMarks::draft($question['partial'] ?? null, $kind),
            'draft' => $lacks,
        ];
    }

    /**
     * What a draft's values were written as, kept as near as they can be.
     *
     * @param  array<array-key, mixed>  $question
     * @return array<string, mixed>
     */
    private static function changingDraft(array $question): array
    {
        if (! Values::changes($question)) {
            return [];
        }

        $vars = [];

        foreach (array_slice($question['vars'], 0, Values::MAX_VARS, true) as $name => $var) {
            $vars[$name] = is_array($var) ? array_intersect_key($var, ['from' => true, 'to' => true, 'step' => true, 'pick' => true]) : [];
        }

        return [
            'vars' => $vars,
            ...(is_string($question['where'] ?? null) ? ['where' => self::words($question['where'], Parser::MAX_LENGTH)] : []),
        ];
    }

    /**
     * Whether this question's options stay as written or shuffle, when it says
     * so itself; otherwise it follows its exercise.
     *
     * @param  array<array-key, mixed>  $question
     * @return array{shuffle?: bool}
     */
    private static function optionOrder(array $question): array
    {
        return is_bool($question['shuffle'] ?? null) ? ['shuffle' => $question['shuffle']] : [];
    }

    /**
     * One question, cleaned.
     *
     * @param  array<array-key, mixed>  $question
     * @param  int  $samples  how many draws to try, for one whose values change
     * @return array<string, mixed>
     */
    public static function one(array $question, int $number = 1, int $samples = Values::SAMPLES): array
    {
        $kind = $question['kind'] ?? null;
        $say = fn (string $problem) => throw new ExerciseProblem("Question {$number}: {$problem}");

        if (! in_array($kind, self::KINDS, true)) {
            $say('"kind" is one of '.implode(', ', self::KINDS).'.');
        }

        $prompt = self::words($question['prompt'] ?? '', 5000);

        if ($prompt === '') {
            $say('it asks nothing: give it a "prompt".');
        }

        $points = $question['points'] ?? 1;

        if (! is_numeric($points) || (int) $points < 0 || (int) $points > 100) {
            $say('"points" is a whole number from 0 to 100.');
        }

        $kept = [
            'id' => self::idOr($question['id'] ?? null),
            'kind' => $kind,
            'prompt' => $prompt,
            'points' => (int) $points,
            'hint' => self::words($question['hint'] ?? '', 2000),
            'why' => self::words($question['why'] ?? '', 5000),
            ...self::topic($question),
        ];

        $changes = Values::changes($question);

        // Judged in the physics, the same every try
        if ($kind === 'robot' && $changes) {
            $say('a robot challenge has no values that change: leave out "vars".');
        }

        if (isset($question['where']) && ! $changes && trim((string) (is_scalar($question['where']) ? $question['where'] : '')) !== '') {
            $say('"where" says which values to use, and it has no "vars".');
        }

        if ($changes) {
            $kept['vars'] = Values::clean($question['vars'], $say);

            $where = self::words($question['where'] ?? '', Parser::MAX_LENGTH);

            if ($where !== '') {
                $kept['where'] = $where;
            }
        }

        $one = match ($kind) {
            'choice', 'choices' => [...$kept, 'options' => self::options($question['options'] ?? null, $kind, $say), ...self::optionOrder($question)],
            'truefalse' => [...$kept, 'answer' => self::truth($question['answer'] ?? null, $say, $changes)],
            'number' => [...$kept, ...self::number($question, $say, $changes)],
            'text' => [...$kept, 'accepted' => self::accepted($question, $say)],
            'order' => [...$kept, 'items' => self::items($question['items'] ?? null, $say)],
            'match' => [...$kept, 'pairs' => self::pairs($question['pairs'] ?? null, $say)],
            'written' => [...$kept, 'answer' => self::model($question['answer'] ?? null, $say)],
            'blanks' => [...$kept, 'blanks' => Blanks::clean($prompt, $question['blanks'] ?? null, $say, $changes)],
            'robot' => [...$kept, 'challenge' => RobotQuestion::clean($question['challenge'] ?? null, $say)],
        };

        // Part of its points for an answer not wholly right, when asked for
        $one = [...$one, ...PartialMarks::clean($question['partial'] ?? null, $one, $say)];

        if ($changes) {
            Values::check($one, $samples, $say);
        }

        return $one;
    }

    /**
     * A written question's model answer, Markdown: what the doer checks
     * theirs against.
     *
     * @param  callable(string): never  $say
     */
    private static function model(mixed $answer, callable $say): string
    {
        $model = self::words($answer, 5000);

        if ($model === '') {
            $say('it has no model answer: give it an "answer" to check against.');
        }

        return $model;
    }

    /**
     * @param  callable(string): never  $say
     * @return list<array<string, mixed>>
     */
    private static function options(mixed $options, string $kind, callable $say): array
    {
        if (! is_array($options) || count($options) < 2 || count($options) > self::MAX_OPTIONS) {
            $say('"options" is a list of 2 to '.self::MAX_OPTIONS.', each {"text", "right"}.');
        }

        $kept = [];

        foreach (array_values($options) as $option) {
            $option = is_string($option) ? ['text' => $option] : $option;
            $text = is_array($option) ? self::words($option['text'] ?? '', 1000) : '';

            if ($text === '') {
                $say('an option has no "text".');
            }

            $kept[] = ['id' => self::idOr($option['id'] ?? null), 'text' => $text, 'right' => (bool) ($option['right'] ?? false)];
        }

        $right = count(array_filter($kept, fn (array $option) => $option['right']));

        if ($kind === 'choice' && $right !== 1) {
            $say('a "choice" has one right option; for several, make it "choices".');
        }

        if ($kind === 'choices' && $right === 0) {
            $say('mark at least one option "right".');
        }

        return self::unique($kept);
    }

    /**
     * @param  callable(string): never  $say
     * @param  bool  $changes  its values change, so it may be a formula
     */
    private static function truth(mixed $answer, callable $say, bool $changes = false): bool|string
    {
        $read = filter_var($answer, FILTER_VALIDATE_BOOL, FILTER_NULL_ON_FAILURE);

        if ($read === null || (is_string($answer) && trim($answer) === '')) {
            if ($changes && is_string($answer) && trim($answer) !== '') {
                return self::words($answer, Parser::MAX_LENGTH);
            }

            $say($changes ? '"answer" is true, false or a formula that comes to one of them.' : '"answer" is true or false.');
        }

        return $read;
    }

    /**
     * @param  array<array-key, mixed>  $question
     * @param  callable(string): never  $say
     * @param  bool  $changes  its values change, so it may be a formula
     * @return array{answer: float|int|string, tolerance: float|int, tolerance_kind: string, unit: string}
     */
    private static function number(array $question, callable $say, bool $changes = false): array
    {
        $answer = $question['answer'] ?? null;

        if (! is_numeric($answer) && ! ($changes && is_string($answer) && trim($answer) !== '')) {
            $say($changes ? '"answer" is a number or a formula.' : '"answer" is a number.');
        }

        $tolerance = $question['tolerance'] ?? 0;

        if (! is_numeric($tolerance) || (float) $tolerance < 0) {
            $say('"tolerance" is a number, 0 or more.');
        }

        $kind = $question['tolerance_kind'] ?? 'amount';

        if (! in_array($kind, self::TOLERANCES, true)) {
            $say('"tolerance_kind" is "amount" or "percent".');
        }

        return [
            'answer' => is_numeric($answer) ? $answer + 0 : self::words($answer, Parser::MAX_LENGTH),
            'tolerance' => $tolerance + 0,
            'tolerance_kind' => $kind,
            'unit' => self::words($question['unit'] ?? '', 32),
        ];
    }

    /**
     * @param  array<array-key, mixed>  $question
     * @param  callable(string): never  $say
     * @return list<string>
     */
    private static function accepted(array $question, callable $say): array
    {
        $given = $question['accepted'] ?? $question['answer'] ?? null;
        $given = is_string($given) ? [$given] : $given;

        if (! is_array($given)) {
            $say('"accepted" is a list of the answers taken as right.');
        }

        $kept = [];

        foreach ($given as $one) {
            $words = is_scalar($one) ? self::words((string) $one, 500) : '';

            if ($words !== '' && Marking::normal($words) !== '') {
                $kept[] = $words;
            }
        }

        if ($kept === [] || count($kept) > 20) {
            $say('"accepted" holds 1 to 20 answers, each with something besides spaces and marks.');
        }

        return array_values(array_unique($kept));
    }

    /**
     * @param  callable(string): never  $say
     * @return list<array<string, mixed>>
     */
    private static function items(mixed $items, callable $say): array
    {
        if (! is_array($items) || count($items) < 2 || count($items) > self::MAX_OPTIONS) {
            $say('"items" is a list of 2 to '.self::MAX_OPTIONS.', in the right order.');
        }

        $kept = [];

        foreach (array_values($items) as $item) {
            $item = is_string($item) ? ['text' => $item] : $item;
            $text = is_array($item) ? self::words($item['text'] ?? '', 1000) : '';

            if ($text === '') {
                $say('an item has no "text".');
            }

            $kept[] = ['id' => self::idOr($item['id'] ?? null), 'text' => $text];
        }

        return self::unique($kept);
    }

    /**
     * @param  callable(string): never  $say
     * @return list<array<string, mixed>>
     */
    private static function pairs(mixed $pairs, callable $say): array
    {
        if (! is_array($pairs) || count($pairs) < 2 || count($pairs) > self::MAX_OPTIONS) {
            $say('"pairs" is a list of 2 to '.self::MAX_OPTIONS.', each {"left", "right"}.');
        }

        $kept = [];

        foreach (array_values($pairs) as $pair) {
            $left = is_array($pair) ? self::words($pair['left'] ?? '', 1000) : '';
            $right = is_array($pair) ? self::words($pair['right'] ?? '', 1000) : '';

            if ($left === '' || $right === '') {
                $say('each pair has a "left" and a "right".');
            }

            $kept[] = ['id' => self::idOr($pair['id'] ?? null), 'left' => $left, 'right' => $right, 'rid' => self::idOr($pair['rid'] ?? null)];
        }

        $kept = self::unique($kept);

        // The right-hand ids are chosen between too: none may be another's id
        $taken = array_flip(array_column($kept, 'id'));

        foreach ($kept as $at => $pair) {
            while (isset($taken[$pair['rid']])) {
                $pair['rid'] = self::newId();
            }

            $taken[$pair['rid']] = true;
            $kept[$at] = $pair;
        }

        return $kept;
    }

    /**
     * Ids made unique within one question's list: a copy pasted twice gets a new one.
     *
     * @param  list<array<string, mixed>>  $list
     * @return list<array<string, mixed>>
     */
    private static function unique(array $list): array
    {
        $seen = [];

        foreach ($list as $at => $one) {
            while (isset($seen[$one['id']])) {
                $one['id'] = self::newId();
            }

            $seen[$one['id']] = true;
            $list[$at] = $one;
        }

        return $list;
    }

    private static function idOr(mixed $id): string
    {
        return is_string($id) && preg_match(self::ID, $id) ? $id : self::newId();
    }

    public static function newId(): string
    {
        return Str::lower(Str::random(8));
    }

    /**
     * What it is about, when its writer says: a lesson or a skill, for a
     * score by topic once a try is handed in.
     *
     * @param  array<string, mixed>  $question
     * @return array{topic?: string}
     */
    private static function topic(array $question): array
    {
        $topic = self::words($question['topic'] ?? '', self::TOPIC_LONGEST);

        return $topic === '' ? [] : ['topic' => $topic];
    }

    private static function words(mixed $text, int $max): string
    {
        return is_scalar($text) ? Str::limit(trim((string) $text), $max, '') : '';
    }

    // ------------------------------------------------------------- Showing

    /**
     * A question as someone doing it is sent it: what it asks and what to
     * choose from, not which is right. What to put in order and the right-
     * hand side of pairs always come shuffled; the options of a choice when
     * the question says so, or else when the exercise shuffles. The same seed
     * shuffles the same way. One whose values change comes here filled in
     * (Values::asked), as a fixed question.
     *
     * @param  array<string, mixed>  $question
     * @return array<string, mixed>
     */
    public static function shown(array $question, int $seed, bool $shuffle): array
    {
        $shown = [
            'id' => $question['id'],
            'kind' => $question['kind'],
            // Blanks drawn as gaps, their answers left out
            'prompt' => $question['kind'] === 'blanks' ? Blanks::doc($question['prompt']) : self::doc($question['prompt']),
            'points' => $question['points'],
            'hint' => self::doc($question['hint'] ?? ''),
            'asked' => self::asked($question),
            ...(isset($question['topic']) ? ['topic' => $question['topic']] : []),
        ];

        return match ($question['kind']) {
            'choice', 'choices' => [...$shown, 'options' => self::each(
                ($question['shuffle'] ?? $shuffle) ? self::shuffled($question['options'], $seed, $question['id']) : $question['options'],
                fn (array $option) => ['id' => $option['id'], 'text' => self::doc($option['text'])],
            ),
                // What a wrong choice takes off, said before they choose
                ...(($question['partial']['penalty'] ?? 0) > 0 ? ['penalty' => $question['partial']['penalty']] : []),
            ],
            'number' => [...$shown, 'unit' => $question['unit']],
            'blanks' => [...$shown, 'blanks' => Blanks::shown($question)],
            // Which challenge, and what of it is changed: judged on the server
            'robot' => [...$shown, 'challenge' => $question['challenge']],
            'order' => [...$shown, 'items' => self::each(
                self::outOfOrder($question['items'], $seed, $question['id']),
                fn (array $item) => ['id' => $item['id'], 'text' => self::doc($item['text'])],
            )],
            'match' => [
                ...$shown,
                'lefts' => self::each($question['pairs'], fn (array $pair) => ['id' => $pair['id'], 'text' => self::doc($pair['left'])]),
                'rights' => self::each(
                    self::outOfOrder($question['pairs'], $seed, $question['id']),
                    fn (array $pair) => ['id' => $pair['rid'], 'text' => self::doc($pair['right'])],
                ),
            ],
            default => $shown,
        };
    }

    /**
     * What a question asks, as a short mark the page sends back with its
     * answer: changed, the page was showing something else. Only what is shown
     * goes into it, whatever order it is shown in -- and each side of a pair
     * apart, so it says nothing of which goes with which.
     *
     * @param  array<string, mixed>  $question  as it is asked (Values::asked)
     */
    public static function asked(array $question): string
    {
        $sorted = function (array $list, string ...$fields): array {
            $read = array_map(fn (array $one) => implode(':', array_map(fn (string $field) => (string) $one[$field], $fields)), $list);
            sort($read);

            return $read;
        };

        $blanks = $question['kind'] === 'blanks';

        return substr(hash('sha256', (string) json_encode([
            $question['kind'],
            // Blanks without their answers, and what each is in place of a unit
            $blanks ? Blanks::hidden($question['prompt']) : $question['prompt'],
            $blanks ? Blanks::shown($question) : $question['unit'] ?? '',
            $sorted($question['options'] ?? [], 'id', 'text'),
            $sorted($question['items'] ?? [], 'id', 'text'),
            $sorted($question['pairs'] ?? [], 'id', 'left'),
            $sorted($question['pairs'] ?? [], 'rid', 'right'),
            // (only a robot challenge's: every other question's mark stays as it was)
            ...($question['kind'] === 'robot' ? [$question['challenge']] : []),
        ])), 0, 16);
    }

    /**
     * The right answer, as an answer is given (Marking reads the same), and
     * in words; and why -- what someone is sent once they have answered. A
     * written question's model answer comes drawn too, being Markdown.
     *
     * @param  array<string, mixed>  $question
     * @return array{right: mixed, words: string, why: array<string, mixed>|null, model?: array<string, mixed>|null}
     */
    public static function solution(array $question): array
    {
        return [
            'right' => self::rightAnswer($question),
            'words' => self::answerWords($question),
            'why' => self::doc($question['why'] ?? ''),
            ...($question['kind'] === 'written' ? ['model' => self::modelAnswer($question)] : []),
        ];
    }

    /**
     * A written question's model answer drawn, as the doer is sent it once
     * they have written theirs.
     *
     * @param  array<string, mixed>  $question
     * @return array<string, mixed>|null
     */
    public static function modelAnswer(array $question): ?array
    {
        return self::doc((string) ($question['answer'] ?? ''));
    }

    /**
     * The right answer in the shape an answer is given in.
     *
     * @param  array<string, mixed>  $question
     */
    public static function rightAnswer(array $question): mixed
    {
        return match ($question['kind']) {
            'choice' => array_values(array_filter($question['options'], fn (array $option) => $option['right']))[0]['id'] ?? null,
            'choices' => (array_column(array_filter($question['options'], fn (array $option) => $option['right']), 'id')),
            'truefalse' => $question['answer'],
            'number' => $question['answer'],
            'text' => $question['accepted'][0] ?? '',
            'order' => array_column($question['items'], 'id'),
            'match' => array_column($question['pairs'], 'rid', 'id'),
            'written' => ['text' => $question['answer'], 'had' => true],
            'blanks' => Blanks::rightAnswer($question),
            default => null,
        };
    }

    /**
     * The right answer as words, for a printed exercise and an export:
     * "4.7 kΩ (± 5%)", "True", "A; C", "1. Read, 2. Add", "Anode → +".
     *
     * @param  array<string, mixed>  $question
     */
    public static function answerWords(array $question): string
    {
        return match ($question['kind']) {
            'choice', 'choices' => implode('; ', array_column(array_filter($question['options'], fn (array $option) => $option['right']), 'text')),
            'truefalse' => $question['answer'] ? 'True' : 'False',
            'number' => trim(self::figure($question['answer']).' '.$question['unit'])
                .((float) $question['tolerance'] > 0
                    ? ' (± '.self::figure($question['tolerance']).($question['tolerance_kind'] === 'percent' ? '%' : ($question['unit'] !== '' ? ' '.$question['unit'] : '')).')'
                    : '')
                .self::bandWords($question),
            'text' => implode(' / ', $question['accepted']),
            'order' => implode(', ', array_map(fn (array $item, int|string $at) => ((int) $at + 1).'. '.$item['text'], $question['items'], array_keys($question['items']))),
            'match' => implode('; ', array_map(fn (array $pair) => $pair['left'].' → '.$pair['right'], $question['pairs'])),
            'written' => $question['answer'],
            'blanks' => Blanks::answerWords($question),
            'robot' => RobotQuestion::answerWords($question),
            default => '',
        };
    }

    /**
     * A number's bands of part of its points, in words: "; 50% of the points
     * within 5%".
     *
     * @param  array<string, mixed>  $question
     */
    private static function bandWords(array $question): string
    {
        return implode('', array_map(
            fn (array $band) => '; '.self::figure($band['share']).'% of the points within '.self::figure($band['within'])
                .($question['tolerance_kind'] === 'percent' ? '%' : ($question['unit'] !== '' ? ' '.$question['unit'] : '')),
            $question['partial']['bands'] ?? [],
        ));
    }

    /** A number as it is written: 0.1 rather than 0.10000000000000001. */
    public static function figure(int|float $number): string
    {
        return rtrim(rtrim(sprintf('%.10F', $number), '0'), '.') ?: '0';
    }

    /**
     * Markdown as the document a page draws (TiptapMarkdown, as a note reads
     * it: pictures, formulas); null for none.
     *
     * @return array<string, mixed>|null
     */
    public static function doc(string $markdown): ?array
    {
        return trim($markdown) === '' ? null : TiptapMarkdown::toDoc($markdown);
    }

    /**
     * @param  array<array-key, mixed>  $list
     * @param  callable(array<string, mixed>): array<string, mixed>  $make
     * @return list<array<string, mixed>>
     */
    private static function each(array $list, callable $make): array
    {
        return array_values(array_map(fn (mixed $one) => $make((array) $one), $list));
    }

    /**
     * The list in an order the seed and the salt always give: a small
     * generator of its own, so nothing else's random numbers are touched.
     *
     * @param  array<array-key, mixed>  $list
     * @return list<mixed>
     */
    public static function shuffled(array $list, int $seed, string $salt): array
    {
        $list = array_values($list);

        $state = crc32($seed.':'.$salt) ?: 1;

        for ($i = count($list) - 1; $i > 0; $i--) {
            // xorshift32
            $state ^= ($state << 13) & 0xFFFFFFFF;
            $state ^= $state >> 17;
            $state ^= ($state << 5) & 0xFFFFFFFF;
            $j = $state % ($i + 1);
            [$list[$i], $list[$j]] = [$list[$j], $list[$i]];
        }

        return array_values($list);
    }

    /**
     * Shuffled, and never in the order it is kept in, which is the answer.
     *
     * @param  array<array-key, mixed>  $list
     * @return list<mixed>
     */
    private static function outOfOrder(array $list, int $seed, string $salt): array
    {
        $shuffled = self::shuffled($list, $seed, $salt);

        if (count($list) > 1 && $shuffled === array_values($list)) {
            $shuffled[] = array_shift($shuffled);
        }

        return $shuffled;
    }
}
