<?php

namespace App\Support\Exercise;

use App\Jobs\GradeRobotTry;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\User;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Doing an exercise, as a person signed in or as a guest through its shared
 * link: a try started (or the one left unfinished taken up
 * again, never more than it allows), each answer kept as it is given --
 * checked at once, and the right answer sent back, when answers show after
 * each question -- and the try handed in, every question marked and the
 * score kept. The right answers reach the page only with a mark, and only
 * when the exercise shows them -- but for a written answer's model answer,
 * sent once they have written theirs, as they mark it themselves.
 */
final class Attempts
{
    /**
     * Their tries at it: a person's by their account, a guest's by the
     * secret their browser keeps.
     *
     * @return HasMany<ExerciseAttempt, Exercise>
     */
    public static function theirs(Exercise $exercise, User|Guest $who): HasMany
    {
        return $who instanceof User
            ? $exercise->attempts()->where('user_id', $who->id)
            : $exercise->attempts()->whereNull('user_id')->where('guest_key', $who->key);
    }

    /** Whether a try is theirs. */
    public static function isTheirs(ExerciseAttempt $attempt, User|Guest $who): bool
    {
        return $who instanceof User
            ? $attempt->user_id === $who->id
            : $attempt->user_id === null && $attempt->guest_key !== null && hash_equals($attempt->guest_key, $who->key);
    }

    /**
     * Their try still going, if they left one. One past its time isn't: it is
     * handed in with what was kept.
     */
    public static function open(Exercise $exercise, User|Guest $who): ?ExerciseAttempt
    {
        /** @var ExerciseAttempt|null $attempt */
        $attempt = self::theirs($exercise, $who)->whereNull('finished_at')->latest('id')->first();

        if ($attempt !== null && Window::over($attempt, $exercise->rules())) {
            self::finish($attempt, $exercise);

            return null;
        }

        return $attempt;
    }

    /** How many tries they have handed in. */
    public static function used(Exercise $exercise, User|Guest $who): int
    {
        return self::theirs($exercise, $who)->whereNotNull('finished_at')->count();
    }

    /** How many more they may start; null for as many as they like. */
    public static function left(Exercise $exercise, User|Guest $who): ?int
    {
        $allowed = $exercise->rules()['attempts'];

        return $allowed === null ? null : max(0, $allowed - self::used($exercise, $who));
    }

    /**
     * The order their next try shows things in: the same before it starts as
     * once it has, so starting it by answering moves nothing; another for
     * each try after.
     */
    public static function seed(Exercise $exercise, User|Guest $who): int
    {
        $whose = $who instanceof User ? $who->id : 'guest:'.$who->key;

        return (crc32($exercise->id.':'.$whose.':'.self::used($exercise, $who)) % 2_000_000_000) + 1;
    }

    /**
     * Their try: the one still going, or a new one if they have tries left.
     * Where the exercise lets them choose, a new one shows its answers as
     * they said (`$reveal`, after "each" question or at the "end"). Given
     * `$only`, a new one asks only those questions -- the ones they missed,
     * practised again -- and counts as practice, not as a try at it.
     *
     * @param  list<string>|null  $only
     */
    public static function start(Exercise $exercise, User|Guest $who, ?string $reveal = null, ?array $only = null): ExerciseAttempt
    {
        return DB::transaction(function () use ($exercise, $who, $reveal, $only) {
            // One at a time per person, even from two tabs at once; guests,
            // who have no row of their own, wait on the exercise's
            $who instanceof User
                ? User::query()->whereKey($who->id)->lockForUpdate()->first()
                : Exercise::query()->whereKey($exercise->id)->lockForUpdate()->first();

            if ($open = self::open($exercise, $who)) {
                return $open;
            }

            if (self::left($exercise, $who) === 0) {
                throw new ExerciseProblem('You have used every try this exercise allows.');
            }

            match (Window::state($exercise->rules())) {
                'before' => throw new ExerciseProblem('This exercise hasn’t opened yet.'),
                'after' => throw new ExerciseProblem('This exercise has closed.'),
                default => null,
            };

            $attempt = new ExerciseAttempt;
            $attempt->exercise_id = $exercise->id;

            if ($who instanceof User) {
                $attempt->user_id = $who->id;
            } else {
                $attempt->guest_key = $who->key;
                $attempt->guest_name = $who->name;
            }

            $attempt->seed = self::seed($exercise, $who);
            $attempt->drawn = Values::drawnFor($exercise->live(), $attempt->seed) ?: null;
            // When its answers show, as they chose; the questions it asks, when
            // only some; and whether it is practice of the ones they missed
            $focus = $only !== null ? self::focus($exercise, $only) : null;
            $picked = $focus ?? self::picked($exercise, $attempt->seed);
            $attempt->choices = array_filter([
                'reveal' => $exercise->rules()['choose'] && in_array($reveal, Settings::CHOICES, true) ? $reveal : null,
                'picked' => $picked,
                'focus' => $focus !== null ? true : null,
            ], fn (mixed $one) => $one !== null) ?: null;
            $attempt->total = self::total(self::only($exercise->live(), $picked));
            $attempt->started_at = Carbon::now();
            $attempt->save();

            return $attempt;
        });
    }

    /**
     * The questions a try asks, by id, when it asks only some ("draw"): that
     * many, drawn by its seed -- the same before it starts as once it has --
     * and kept with it, so questions added later don't change what it asked.
     * Drawn evenly ("draw_even"), each topic gives as many as the others --
     * one from each in turn, those without a topic counted as one more, a
     * topic run out passed over -- so an exam of six lessons asks each alike.
     * Null for all of them.
     *
     * @return list<string>|null
     */
    public static function picked(Exercise $exercise, int $seed): ?array
    {
        $draw = $exercise->rules()['draw'];
        $ids = array_column($exercise->live(), 'id');

        if ($draw === null || $draw >= count($ids)) {
            return null;
        }

        if (! $exercise->rules()['draw_even']) {
            return array_slice(Questions::shuffled($ids, $seed, 'draw'), 0, $draw);
        }

        $topics = [];

        foreach ($exercise->live() as $question) {
            $topics[$question['topic'] ?? ''][] = $question['id'];
        }

        // Each topic's own draw, and which of them gives first
        $piles = array_map(fn (string $topic) => Questions::shuffled($topics[$topic], $seed, 'draw:'.$topic), Questions::shuffled(array_map('strval', array_keys($topics)), $seed, 'topics'));
        $picked = [];

        while (count($picked) < $draw) {
            foreach ($piles as &$pile) {
                if ($pile !== [] && count($picked) < $draw) {
                    $picked[] = array_shift($pile);
                }
            }
            unset($pile);
        }

        return $picked;
    }

    /**
     * The questions asked again for practice, in the exercise's order: only
     * where tries and time aren't limited, so practice can't stand in for a
     * try, and only questions it has.
     *
     * @param  list<string>  $only
     * @return list<string>
     */
    private static function focus(Exercise $exercise, array $only): array
    {
        $rules = $exercise->rules();

        if ($rules['attempts'] !== null || $rules['minutes'] !== null) {
            throw new ExerciseProblem('Practising the ones you missed needs an exercise with no limit on tries or time.');
        }

        $ids = array_values(array_filter(array_column($exercise->live(), 'id'), fn (string $id) => in_array($id, $only, true)));

        if ($ids === []) {
            throw new ExerciseProblem('None of those questions are in this exercise now.');
        }

        return $ids;
    }

    /**
     * Only the questions picked, in their own order; all, when none were.
     *
     * @param  list<array<string, mixed>>  $questions
     * @param  list<string>|null  $picked
     * @return list<array<string, mixed>>
     */
    public static function only(array $questions, ?array $picked): array
    {
        return $picked === null ? $questions : array_values(array_filter($questions, fn (array $question) => in_array($question['id'], $picked, true)));
    }

    /**
     * What questions are worth together.
     *
     * @param  list<array<string, mixed>>  $questions
     */
    public static function total(array $questions): int
    {
        return array_sum(array_map(fn (array $question) => (int) ($question['points'] ?? 1), $questions));
    }

    /**
     * When a try's answers show: as its maker chose when it started, where
     * the exercise lets them (and still does), else as the exercise says.
     */
    public static function reveal(ExerciseAttempt $attempt, Exercise $exercise): string
    {
        $rules = $exercise->rules();
        $chosen = ($attempt->choices ?? [])['reveal'] ?? null;

        return $rules['choose'] && in_array($chosen, Settings::CHOICES, true) ? $chosen : $rules['reveal'];
    }

    /**
     * An answer to one question, kept. When answers show after each
     * question, it is marked at once and can't be changed; what it came to
     * goes back with the right answer and why. Otherwise it can be changed
     * until the try is handed in, and nothing is said of it yet. Given what the
     * page was showing, an answer to something else is refused and not kept.
     *
     * @param  string|null  $asked  the mark of what the page was showing (Questions::asked)
     * @return array<string, mixed> what the page is told of it
     *
     * @throws QuestionChanged
     */
    public static function answer(ExerciseAttempt $attempt, Exercise $exercise, string $questionId, mixed $answer, ?string $asked = null): array
    {
        if ($attempt->finished()) {
            throw new ExerciseProblem('This try has been handed in.');
        }

        if (Window::over($attempt, $exercise->rules())) {
            self::finish($attempt, $exercise);

            throw new ExerciseProblem('Time is up: this try was handed in with the answers kept so far.');
        }

        // One answer at a time for a try: two kept at once would each keep
        // only their own, the other lost
        return DB::transaction(function () use ($attempt, $exercise, $questionId, $answer, $asked) {
            ExerciseAttempt::query()->whereKey($attempt->id)->lockForUpdate()->first();
            $attempt->refresh();

            if ($attempt->finished()) {
                throw new ExerciseProblem('This try has been handed in.');
            }

            return self::answerNow($attempt, $exercise, $questionId, $answer, $asked);
        });
    }

    /**
     * An answer kept, the try held by its caller.
     *
     * @return array<string, mixed>
     *
     * @throws QuestionChanged
     */
    private static function answerNow(ExerciseAttempt $attempt, Exercise $exercise, string $questionId, mixed $answer, ?string $asked): array
    {
        $question = self::question(self::asked($attempt, $exercise), $questionId);

        if ($asked !== null && ! hash_equals(Questions::asked($question), $asked)) {
            throw new QuestionChanged;
        }

        if ($question['kind'] === 'robot') {
            return self::robot($attempt, $question, $answer);
        }

        if (! Marking::fits($question, $answer)) {
            throw new ExerciseProblem('That isn\'t an answer this question takes.');
        }

        if ($question['kind'] === 'written') {
            return self::written($attempt, $exercise, $question, $answer);
        }

        $reveal = self::reveal($attempt, $exercise);
        $marks = $attempt->marks ?? [];

        if ($reveal === 'each' && isset($marks[$questionId])) {
            throw new ExerciseProblem('That question has been answered.');
        }

        $attempt->answers = [...($attempt->answers ?? []), $questionId => $answer];

        if ($reveal !== 'each') {
            $attempt->save();

            return ['kept' => true];
        }

        $mark = Marking::mark($question, $answer);
        $attempt->marks = [...$marks, $questionId => $mark];
        $attempt->save();

        return self::feedback($question, $mark, 'each', answer: $answer);
    }

    /**
     * A written answer, in two steps. First what they wrote, kept, and the
     * model answer sent back whatever the exercise shows, as they can't judge
     * theirs without it; then whether they had it, kept with the words they
     * wrote before they saw it, and marked when answers show after each
     * question. Once they have said, it stays said.
     *
     * @param  array<string, mixed>  $question
     * @param  array{text: string, had?: bool}  $answer
     * @return array<string, mixed>
     */
    private static function written(ExerciseAttempt $attempt, Exercise $exercise, array $question, array $answer): array
    {
        $id = $question['id'];
        $kept = ($attempt->answers ?? [])[$id] ?? null;
        $kept = is_array($kept) && is_string($kept['text'] ?? null) ? $kept : null;

        if (isset($kept['had']) || isset(($attempt->marks ?? [])[$id])) {
            throw new ExerciseProblem('That question has been answered.');
        }

        $answer = ['text' => $kept['text'] ?? $answer['text'], ...(isset($answer['had']) ? ['had' => $answer['had']] : [])];
        $attempt->answers = [...($attempt->answers ?? []), $id => $answer];

        if (! isset($answer['had'])) {
            $attempt->save();

            return self::asks($question);
        }

        if (self::reveal($attempt, $exercise) !== 'each') {
            $attempt->save();

            return ['kept' => true];
        }

        $mark = Marking::mark($question, $answer);
        $attempt->marks = [...($attempt->marks ?? []), $id => $mark];
        $attempt->save();

        return self::feedback($question, $mark, 'each');
    }

    /**
     * A program handed in for a robot challenge: one more try, kept and run
     * in the physics on the server (GradeRobotTry), never judged here. One
     * at a time for each question, so many at the most; its best try is what
     * the question comes to when the exercise is handed in.
     *
     * @param  array<string, mixed>  $question
     * @return array{tries: list<array<string, mixed>>}
     */
    private static function robot(ExerciseAttempt $attempt, array $question, mixed $answer): array
    {
        if (! RobotQuestion::handedIn($answer)) {
            throw new ExerciseProblem('That isn\'t a program this question takes.');
        }

        $id = $question['id'];
        $kept = ($attempt->answers ?? [])[$id] ?? null;
        $tries = RobotQuestion::fits($kept) ? $kept['tries'] : [];

        if (RobotQuestion::checking($kept)) {
            throw new ExerciseProblem('Your last program is still being run: wait for what came of it.');
        }

        if (count($tries) >= RobotQuestion::MOST_TRIES) {
            throw new ExerciseProblem('That is as many programs as this question takes in one try ('.RobotQuestion::MOST_TRIES.').');
        }

        $tries[] = ['blocks' => $answer['blocks'], 'at' => Carbon::now()->toIso8601String(), 'checking' => true, 'outcome' => null];
        $attempt->answers = [...($attempt->answers ?? []), $id => ['tries' => $tries]];
        $attempt->save();

        GradeRobotTry::dispatch($attempt->id, $id, count($tries) - 1);

        return ['tries' => RobotQuestion::tries(['tries' => $tries])];
    }

    /**
     * A robot question's tries in a try of the exercise, as judged so far:
     * what its page asks for while one is being run.
     *
     * @return array{tries: list<array<string, mixed>>}
     */
    public static function tries(ExerciseAttempt $attempt, Exercise $exercise, string $questionId): array
    {
        $question = self::question(self::asked($attempt, $exercise), $questionId);

        if ($question['kind'] !== 'robot') {
            throw new ExerciseProblem('That question takes no programs.');
        }

        // Never "being run" for ever: one waiting far too long is given up on
        foreach (RobotQuestion::stuck(($attempt->answers ?? [])[$questionId] ?? null, Carbon::now()) as $index) {
            self::judged($attempt, $exercise, $questionId, $index, RobotQuestion::failed('it waited too long to be run'));
            $attempt->refresh();
        }

        return ['tries' => RobotQuestion::tries(($attempt->answers ?? [])[$questionId] ?? null)];
    }

    /**
     * What the server's run of a robot program came to, kept with its try.
     * One handed in before it was judged is marked again with it, its score
     * what it would have been.
     *
     * @param  array<string, mixed>  $outcome
     */
    public static function judged(ExerciseAttempt $attempt, Exercise $exercise, string $questionId, int $index, array $outcome): void
    {
        DB::transaction(function () use ($attempt, $exercise, $questionId, $index, $outcome) {
            $attempt = ExerciseAttempt::query()->lockForUpdate()->find($attempt->id);

            if ($attempt === null) {
                return;
            }

            $answers = $attempt->answers ?? [];
            $answer = $answers[$questionId] ?? null;

            if (! RobotQuestion::fits($answer) || ! isset($answer['tries'][$index])) {
                return;
            }

            $answer['tries'][$index] = [...$answer['tries'][$index], 'checking' => false, 'outcome' => $outcome];
            $attempt->answers = [...$answers, $questionId => $answer];

            if ($attempt->finished()) {
                $question = self::question(self::asked($attempt, $exercise), $questionId);
                $marks = [...($attempt->marks ?? []), $questionId => Marking::mark($question, $answer)];
                $score = PartialMarks::sum($marks);

                $attempt->marks = $marks;
                $attempt->score = (int) floor($score);
                $attempt->percent = self::percent($score, (int) $attempt->total);
                $attempt->passed = $attempt->percent >= $exercise->rules()['pass'];
            }

            $attempt->save();
        });
    }

    /**
     * A written answer seen by the server, not yet marked: the model answer,
     * and that they are to say whether they had it.
     *
     * @param  array<string, mixed>  $question
     * @return array{asks: string, model: array<string, mixed>|null}
     */
    private static function asks(array $question): array
    {
        return ['asks' => 'had', 'model' => Questions::modelAnswer($question)];
    }

    /**
     * The try handed in: every question marked, those left unanswered as
     * wrong, and the score kept.
     *
     * @return array<string, mixed> its result, as the page is told it
     */
    public static function finish(ExerciseAttempt $attempt, Exercise $exercise): array
    {
        if (! $attempt->finished()) {
            $answers = $attempt->answers ?? [];
            $marks = [];

            foreach (self::asked($attempt, $exercise) as $question) {
                $marks[$question['id']] = Marking::mark($question, $answers[$question['id']] ?? null);
            }

            $score = PartialMarks::sum($marks);
            $total = self::total(self::asked($attempt, $exercise));

            $attempt->marks = $marks;
            // Whole points: part of one is in its marks (ExerciseAttempt::earned)
            $attempt->score = (int) floor($score);
            $attempt->total = $total;
            $attempt->percent = self::percent($score, $total);
            $attempt->passed = $attempt->percent >= $exercise->rules()['pass'];
            $attempt->finished_at = Carbon::now();
            $attempt->save();
        }

        return self::result($attempt, $exercise);
    }

    /**
     * What a handed-in try came to, for its maker: the score, and for each
     * question whether it was right -- with the right answer and why, unless
     * the exercise never shows them.
     *
     * @return array<string, mixed>
     */
    public static function result(ExerciseAttempt $attempt, Exercise $exercise): array
    {
        $reveal = self::reveal($attempt, $exercise);
        $marks = $attempt->marks ?? [];
        $byId = [];

        foreach (self::asked($attempt, $exercise) as $question) {
            if (isset($marks[$question['id']])) {
                $byId[$question['id']] = self::feedback($question, $marks[$question['id']], $reveal, finished: true, answer: ($attempt->answers ?? [])[$question['id']] ?? null);
            }
        }

        return [
            'attempt' => $attempt->shown(),
            'marks' => $byId,
        ];
    }

    /**
     * What the page is told of a try still going: its answers, what each
     * marked one came to, and the model answer of each written one they
     * have already been sent it for, and when its answers show.
     *
     * @return array{id: int, answers: object, marks: object, models: object, reveal: string}
     */
    public static function going(ExerciseAttempt $attempt, Exercise $exercise): array
    {
        $answers = $attempt->answers ?? [];
        $marks = $attempt->marks ?? [];
        $byId = [];
        $models = [];
        $reveal = self::reveal($attempt, $exercise);

        foreach (self::asked($attempt, $exercise) as $question) {
            if (isset($marks[$question['id']])) {
                $byId[$question['id']] = self::feedback($question, $marks[$question['id']], $reveal, answer: $answers[$question['id']] ?? null);
            }

            if ($question['kind'] === 'written' && is_array($answers[$question['id']] ?? null)) {
                $models[$question['id']] = Questions::modelAnswer($question);
            }
        }

        return ['id' => $attempt->id, 'answers' => (object) $answers, 'marks' => (object) $byId, 'models' => (object) $models, 'reveal' => $reveal];
    }

    /**
     * Answers checked without keeping anything: for a note read through its
     * public link, by someone who may not be signed in. Each answer given is
     * marked; once `finished`, the rest are too, and the score said. With no
     * try to keep its values, the page says which seed it was sent: nothing
     * here is kept, so nothing is gained by naming another. An answer to
     * something other than what is asked now is refused. Where the exercise
     * lets them choose, answers show as `$reveal` says.
     *
     * @param  array<array-key, mixed>  $answers  by question id
     * @param  array<array-key, mixed>  $shown  the mark of what the page was showing, by question id
     * @return array<string, mixed>
     *
     * @throws QuestionChanged
     */
    public static function check(Exercise $exercise, array $answers, bool $finished, int $seed = 1, array $shown = [], ?string $reveal = null): array
    {
        $rules = $exercise->rules();
        $reveal = $rules['choose'] && in_array($reveal, Settings::CHOICES, true) ? $reveal : $rules['reveal'];

        // Nothing is kept here, so no clock can be
        if ($rules['minutes'] !== null || Window::state($rules) !== 'open') {
            throw new ExerciseProblem('This exercise can’t be done here right now.');
        }

        $marks = [];
        $came = [];

        $questions = self::only(Values::allAsked($exercise->live(), $seed), self::picked($exercise, $seed));

        foreach ($questions as $question) {
            $given = $answers[$question['id']] ?? null;

            if ($given !== null && is_string($shown[$question['id']] ?? null) && ! hash_equals(Questions::asked($question), $shown[$question['id']])) {
                throw new QuestionChanged;
            }

            if (! $finished && $given === null) {
                continue;
            }

            // Written, not yet said whether they had it: the model answer to judge by
            if (! $finished && $question['kind'] === 'written' && Marking::fits($question, $given) && ! isset($given['had'])) {
                $marks[$question['id']] = self::asks($question);

                continue;
            }

            $mark = Marking::mark($question, $given);
            $came[] = $mark;
            // Before the end, only what shows after each question is said
            $marks[$question['id']] = $finished || $reveal === 'each'
                ? self::feedback($question, $mark, $reveal, $finished, $given)
                : ['kept' => true];
        }

        if (! $finished) {
            return ['marks' => (object) $marks];
        }

        $score = PartialMarks::sum($came);
        $total = self::total($questions);
        $percent = self::percent($score, $total);

        return [
            'attempt' => ['id' => null, 'score' => $score, 'total' => $total, 'percent' => $percent, 'passed' => $percent >= $rules['pass'], 'started_at' => null, 'finished_at' => now()->toIso8601String()],
            'marks' => (object) $marks,
        ];
    }

    /**
     * What one marked answer came to, with the right answer and why when
     * they may be shown now -- and for blanks, which of them were right.
     *
     * @param  array<string, mixed>  $question
     * @param  array{right: bool, points: int|float}  $mark
     * @param  mixed  $answer  what was answered, for blanks
     * @return array<string, mixed>
     */
    private static function feedback(array $question, array $mark, string $reveal, bool $finished = false, mixed $answer = null): array
    {
        $shows = $reveal === 'each' || ($reveal === 'end' && $finished);

        return [
            'right' => (bool) $mark['right'],
            // Part of its points, when it gives them (PartialMarks)
            'points' => is_float($mark['points']) ? PartialMarks::tidy($mark['points']) : (int) $mark['points'],
            ...($shows ? ['solution' => Questions::solution($question)] : []),
            ...($shows && $question['kind'] === 'blanks' ? ['blanks' => Blanks::each($question, $answer)] : []),
        ];
    }

    /**
     * The questions as this try asks them, with the values it came out with.
     *
     * @return list<array<string, mixed>>
     */
    private static function asked(ExerciseAttempt $attempt, Exercise $exercise): array
    {
        $picked = ($attempt->choices ?? [])['picked'] ?? null;

        return self::only(Values::allAsked($exercise->live(), $attempt->seed, $attempt->drawn ?? []), is_array($picked) ? $picked : null);
    }

    /**
     * @param  list<array<string, mixed>>  $questions
     * @return array<string, mixed>
     */
    private static function question(array $questions, string $id): array
    {
        foreach ($questions as $question) {
            if ($question['id'] === $id) {
                return $question;
            }
        }

        throw new ExerciseProblem('There is no such question in this exercise.');
    }

    /**
     * The percent a score is, rounded down. One with part of a point in it
     * goes in hundredths, so 2.97 of 3 is 99 and never 98.99999.
     */
    public static function percent(int|float $score, int $total): int
    {
        if ($total === 0) {
            return 100;
        }

        return is_int($score) ? (int) floor($score * 100 / $total) : intdiv((int) round($score * 100), $total);
    }
}
