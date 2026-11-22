<?php

namespace App\Support\Exercise;

use Illuminate\Support\Str;

/**
 * A fill-in-the-blanks question: its words hold the blanks, each written where
 * it goes with the answers it takes,
 *
 *     Ohm's law says V = [[I]] × [[R | resistance]], so 2 A through 5 Ω gives [[10]] V.
 *
 * and "blanks" says how each is marked, in the order they come: words, matched
 * as a "text" question's are (case, spaces and punctuation don't count), or a
 * number within a tolerance, as a "number" question's is. Other answers come
 * after a "|". "\[[" is a "[[" that starts no blank (Markdown shows it as
 * "[["); inside one, "\|" and "\]" are a | and a ] in an answer. A blank ends
 * on its line: "[[" with no "]]" before the line ends is words.
 *
 * Read the same way by features/exercises/lib/blanks.ts: both are tested on
 * tests/fixtures/blanks.json. An answer is a list of what was typed, a blank
 * each, in order. Someone doing it is never sent the answers: they get the
 * words drawn with each blank a gap ("_____" marked "blank", which a page that
 * knows no blanks shows as the gap it is), and what kind each blank is.
 *
 * @phpstan-type Setting array{kind: 'text'}|array{kind: 'number', tolerance: int|float, tolerance_kind: string, unit?: string}
 */
final class Blanks
{
    public const KINDS = ['text', 'number'];

    /** Blanks in one question, answers in one blank. */
    public const MAX = 20;

    public const MAX_ANSWERS = 10;

    /** What a blank shows as among words. */
    public const GAP = '_____';

    /** A blank's place in words being drawn: characters nothing else uses. */
    private const OPEN = "\u{E002}";

    private const CLOSE = "\u{E003}";

    private const MARKED = "/\u{E002}(\\d+)\u{E003}/u";

    // ------------------------------------------------------------- Reading

    /**
     * Words read into what they say and their blanks, in order: each part
     * {"text": Markdown} or {"blank": its number from 0, "answers": [...]}.
     *
     * @return list<array{text: string}|array{blank: int, answers: list<string>}>
     */
    public static function parts(string $words): array
    {
        /** @var list<array{text: string}|array{blank: int, answers: list<string>}> $parts */
        $parts = [];
        $buffer = '';
        $count = 0;
        $length = strlen($words);
        $at = 0;

        while ($at < $length) {
            // Written to be words
            if (substr($words, $at, 3) === '\\[[') {
                $buffer .= '\\[[';
                $at += 3;

                continue;
            }

            if (substr($words, $at, 2) === '[[' && ($end = self::closing($words, $at + 2)) !== null) {
                if ($buffer !== '') {
                    $parts[] = ['text' => $buffer];
                    $buffer = '';
                }

                $parts[] = ['blank' => $count++, 'answers' => self::answersIn(substr($words, $at + 2, $end - $at - 2))];
                $at = $end + 2;

                continue;
            }

            $buffer .= $words[$at];
            $at++;
        }

        if ($buffer !== '') {
            $parts[] = ['text' => $buffer];
        }

        return $parts;
    }

    /**
     * Where the blank opened before $from ends: its "]]", on the same line.
     */
    private static function closing(string $words, int $from): ?int
    {
        $length = strlen($words);

        for ($at = $from; $at < $length; $at++) {
            if ($words[$at] === "\n") {
                return null;
            }

            if ($words[$at] === '\\') {
                $at++;

                continue;
            }

            if (substr($words, $at, 2) === ']]') {
                return $at;
            }
        }

        return null;
    }

    /**
     * A blank's answers: split at each "|", "\|" "\]" and "\\" read as the
     * character, each trimmed, the empty ones left out.
     *
     * @return list<string>
     */
    private static function answersIn(string $inside): array
    {
        $answers = [];
        $one = '';
        $length = strlen($inside);

        for ($at = 0; $at < $length; $at++) {
            $character = $inside[$at];

            if ($character === '\\' && in_array($inside[$at + 1] ?? '', ['|', ']', '\\'], true)) {
                $one .= $inside[++$at];

                continue;
            }

            if ($character === '|') {
                $answers[] = $one;
                $one = '';

                continue;
            }

            $one .= $character;
        }

        $answers[] = $one;

        return array_values(array_unique(array_filter(array_map(trim(...), $answers), fn (string $answer) => $answer !== '')));
    }

    /**
     * Each blank's answers, in order.
     *
     * @return list<list<string>>
     */
    public static function answers(string $words): array
    {
        return array_values(array_map(
            fn (array $part) => $part['answers'],
            array_filter(self::parts($words), fn (array $part) => isset($part['blank'])),
        ));
    }

    /**
     * The words with each blank made what $make gives for its number.
     *
     * @param  callable(int): string  $make
     */
    private static function swapped(string $words, callable $make): string
    {
        return implode('', array_map(
            fn (array $part) => isset($part['blank']) ? $make($part['blank']) : $part['text'],
            self::parts($words),
        ));
    }

    /**
     * The words without their answers, as Markdown, each blank a numbered gap:
     * "V = \_\_(1)\_\_ × \_\_(2)\_\_". For paper, and an agent who may not see
     * the answers.
     */
    public static function hidden(string $words): string
    {
        return self::swapped($words, fn (int $blank) => '\_\_('.($blank + 1).')\_\_');
    }

    /**
     * Whether a blank's answer is written as a number, or a formula filled in
     * as one: a blank is a number unless it is said otherwise, when all its
     * answers are.
     *
     * @param  list<string>  $answers
     */
    public static function looksNumber(array $answers): bool
    {
        return $answers !== [] && array_all($answers, fn (string $answer) => is_numeric($answer) || str_starts_with($answer, '{{'));
    }

    // ------------------------------------------------------------- Writing

    /**
     * How each blank is marked, as given, checked and kept in one shape: one
     * for each blank in its words, in order, kind and all. Throws, saying
     * which blank is at fault.
     *
     * @param  callable(string): never  $say
     * @param  bool  $changes  its values change, so an answer may be {{= a formula}}
     * @return list<array<string, mixed>>
     */
    public static function clean(string $prompt, mixed $given, callable $say, bool $changes = false): array
    {
        $answers = self::answers($prompt);

        if ($answers === []) {
            $say('it has no blanks: write each in the question where it goes, with its answer, as [[answer]].');
        }

        if (count($answers) > self::MAX) {
            $say('it has '.count($answers).' blanks: at most '.self::MAX.'.');
        }

        if ($given !== null && ! is_array($given)) {
            $say('"blanks" is a list, one for each blank in order: {"kind": "text"} or {"kind": "number", "tolerance": 0.5}.');
        }

        $given = array_values($given ?? []);
        $kept = [];

        foreach ($answers as $at => $theirs) {
            $number = $at + 1;
            $setting = $given[$at] ?? [];
            $setting = is_string($setting) ? ['kind' => $setting] : $setting;

            if (! is_array($setting)) {
                $say("blank {$number}: write how it is marked as {\"kind\": \"text\"} or {\"kind\": \"number\"}.");
            }

            if ($theirs === []) {
                $say("blank {$number} has no answer: write it between the brackets, as [[answer]].");
            }

            if (count($theirs) > self::MAX_ANSWERS) {
                $say("blank {$number} takes at most ".self::MAX_ANSWERS.' answers.');
            }

            $kind = $setting['kind'] ?? (self::looksNumber($theirs) ? 'number' : 'text');

            if (! in_array($kind, self::KINDS, true)) {
                $say("blank {$number}: \"kind\" is \"text\" or \"number\".");
            }

            if ($kind === 'text') {
                foreach ($theirs as $answer) {
                    if (Marking::normal($answer) === '' && ! ($changes && str_contains($answer, '{{'))) {
                        $say("blank {$number}: \"{$answer}\" has nothing besides spaces and marks to match.");
                    }
                }

                $kept[] = ['kind' => 'text'];

                continue;
            }

            foreach ($theirs as $answer) {
                if (Marking::number($answer) === null && ! ($changes && str_contains($answer, '{{'))) {
                    $say("blank {$number} is a number, and \"{$answer}\" isn't one".($changes ? ' (nor a {{= formula}})' : '').': make it words with "kind": "text".');
                }
            }

            $tolerance = $setting['tolerance'] ?? 0;

            if (! is_numeric($tolerance) || (float) $tolerance < 0) {
                $say("blank {$number}: \"tolerance\" is a number, 0 or more.");
            }

            $toleranceKind = $setting['tolerance_kind'] ?? 'amount';

            if (! in_array($toleranceKind, Questions::TOLERANCES, true)) {
                $say("blank {$number}: \"tolerance_kind\" is \"amount\" or \"percent\".");
            }

            $kept[] = [
                'kind' => 'number',
                'tolerance' => $tolerance + 0,
                'tolerance_kind' => $toleranceKind,
                'unit' => self::limit($setting['unit'] ?? '', 32),
            ];
        }

        if (($problem = self::placement($prompt)) !== null) {
            $say($problem);
        }

        return $kept;
    }

    /**
     * What is written so far of a question still being written, kept as near
     * as it can be.
     *
     * @return list<array<string, mixed>>
     */
    public static function draft(mixed $given): array
    {
        $kept = [];

        foreach (array_slice(is_array($given) ? array_values($given) : [], 0, self::MAX) as $setting) {
            $setting = is_array($setting) ? $setting : [];

            $kept[] = ($setting['kind'] ?? 'text') === 'number'
                ? [
                    'kind' => 'number',
                    'tolerance' => is_numeric($setting['tolerance'] ?? null) ? abs($setting['tolerance'] + 0) : 0,
                    'tolerance_kind' => in_array($setting['tolerance_kind'] ?? null, Questions::TOLERANCES, true) ? $setting['tolerance_kind'] : 'amount',
                    'unit' => self::limit($setting['unit'] ?? '', 32),
                ]
                : ['kind' => 'text'];
        }

        return $kept;
    }

    /**
     * Why a blank can't be given a box to type in, if one can't: drawn, each
     * must land among words, not in a formula, a link's address, a picture or
     * a block of code.
     */
    private static function placement(string $prompt): ?string
    {
        $count = count(self::answers($prompt));
        $found = [];

        self::walk(Questions::doc(self::marked($prompt)) ?? [], function (array $text) use (&$found) {
            preg_match_all(self::MARKED, (string) $text['text'], $matches);

            foreach ($matches[1] as $blank) {
                $found[(int) $blank] = true;
            }

            return [$text];
        });

        for ($blank = 0; $blank < $count; $blank++) {
            if (! isset($found[$blank])) {
                return 'blank '.($blank + 1).' is inside a formula, a link, a picture or code, where nothing can be typed: put each blank among plain words.';
            }
        }

        return null;
    }

    /**
     * Whether a question filled in for a try can be asked: every blank still
     * has its answers, each number one a number. A {{= formula}} that comes to
     * something else says so.
     *
     * @param  array<string, mixed>  $question  filled in (Values::filled)
     */
    public static function problem(array $question): ?string
    {
        $answers = self::answers((string) $question['prompt']);

        if (count($answers) !== count($question['blanks'] ?? [])) {
            return 'its values change how many blanks it has.';
        }

        foreach ($question['blanks'] as $at => $setting) {
            $number = $at + 1;

            if ($answers[$at] === []) {
                return "blank {$number}'s answer comes out empty.";
            }

            foreach ($answers[$at] as $answer) {
                if ($setting['kind'] === 'number' && Marking::number($answer) === null) {
                    return "blank {$number}'s answer comes to \"{$answer}\", not a number.";
                }

                if ($setting['kind'] === 'text' && Marking::normal($answer) === '') {
                    return "blank {$number}'s answer comes out empty.";
                }
            }
        }

        return null;
    }

    // ------------------------------------------------------------- Showing

    /**
     * The words as someone doing it is sent them: drawn, each blank a gap
     * marked {"type": "blank", "attrs": {"n": 0}} for a box to go in, its
     * answers gone.
     *
     * @return array<string, mixed>|null
     */
    public static function doc(string $prompt): ?array
    {
        $doc = Questions::doc(self::marked($prompt));

        return $doc === null ? null : self::walk($doc, fn (array $text) => self::gaps($text));
    }

    /**
     * What each blank is, for a page to give it the right box.
     *
     * @param  array<string, mixed>  $question
     * @return list<array{kind: string}>
     */
    public static function shown(array $question): array
    {
        return array_map(fn (array $setting) => ['kind' => $setting['kind']], self::settings($question));
    }

    /** The words with each blank a mark of its place. */
    private static function marked(string $prompt): string
    {
        return self::swapped($prompt, fn (int $blank) => self::OPEN.$blank.self::CLOSE);
    }

    /**
     * A text node cut at the blanks in it.
     *
     * @param  array<string, mixed>  $text
     * @return list<array<string, mixed>>
     */
    private static function gaps(array $text): array
    {
        $parts = [];

        foreach (preg_split(self::MARKED, (string) $text['text'], flags: PREG_SPLIT_DELIM_CAPTURE) ?: [] as $at => $part) {
            if ($at % 2 === 1) {
                $parts[] = [...$text, 'text' => self::GAP, 'marks' => [...($text['marks'] ?? []), ['type' => 'blank', 'attrs' => ['n' => (int) $part]]]];
            } elseif ($part !== '') {
                $parts[] = [...$text, 'text' => $part];
            }
        }

        return $parts;
    }

    /**
     * Every text node of a drawn document made what $change gives, but those
     * in a block of code, which are left as they are.
     *
     * @param  array<string, mixed>  $node
     * @param  callable(array<string, mixed>): list<array<string, mixed>>  $change
     * @return array<string, mixed>
     */
    private static function walk(array $node, callable $change): array
    {
        if (($node['type'] ?? '') === 'codeBlock' || ! is_array($node['content'] ?? null)) {
            return $node;
        }

        $node['content'] = array_merge(...array_map(
            fn (array $child) => ($child['type'] ?? '') === 'text' ? $change($child) : [self::walk($child, $change)],
            $node['content'],
        ) ?: [[]]);

        return $node;
    }

    // ------------------------------------------------------------- Marking

    /**
     * How each of a question's blanks is marked, in order, as clean() keeps them.
     *
     * @param  array<string, mixed>  $question
     * @return list<Setting>
     */
    public static function settings(array $question): array
    {
        /** @var list<Setting> */
        return $question['blanks'] ?? [];
    }

    /**
     * Whether an answer has a blank's shape: what was typed in each, in order.
     *
     * @param  array<string, mixed>  $question
     */
    public static function fits(array $question, mixed $answer): bool
    {
        return is_array($answer) && array_is_list($answer) && count($answer) === count($question['blanks'] ?? [])
            && array_all($answer, fn (mixed $one) => is_string($one) && mb_strlen($one) <= 500);
    }

    /**
     * Which blanks are right, in order; none given, none are.
     *
     * @param  array<string, mixed>  $question  as it is asked (Values::asked)
     * @return list<bool>
     */
    public static function each(array $question, mixed $answer): array
    {
        $parts = self::parts((string) $question['prompt']);
        $answers = [];
        $after = [];

        foreach ($parts as $at => $part) {
            if (isset($part['blank'])) {
                $answers[] = $part['answers'];
                // The word written after it: "[[10]] V" takes "10 V" too
                $after[] = preg_match('/^ ?([\p{L}Ω°%]{1,8})(?=[\s\p{P}]|$)/u', $parts[$at + 1]['text'] ?? '', $match) ? $match[1] : '';
            }
        }

        $given = self::fits($question, $answer) ? $answer : [];

        return array_map(
            fn (array $setting, int $at) => self::right($setting, $answers[$at] ?? [], $given[$at] ?? null, $after[$at] ?? ''),
            $settings = self::settings($question),
            array_keys($settings),
        );
    }

    /**
     * One blank: words matched as a "text" question's are, a number within its
     * tolerance of any of its answers, its unit typed after it or not -- the
     * one it is given, or else the word that follows it.
     *
     * @param  array<string, mixed>  $setting
     * @param  list<string>  $answers
     */
    private static function right(array $setting, array $answers, mixed $given, string $after = ''): bool
    {
        if (! is_string($given) || trim($given) === '') {
            return false;
        }

        if ($setting['kind'] === 'text') {
            return in_array(Marking::normal($given), array_map(Marking::normal(...), $answers), true);
        }

        $number = Marking::number($given, (string) ($setting['unit'] ?? ''))
            ?? ($after !== '' ? Marking::number($given, $after) : null);

        return $number !== null && array_any($answers, fn (string $answer) => ($right = Marking::number($answer)) !== null
            && Marking::near($number, $right, (float) $setting['tolerance'], $setting['tolerance_kind']));
    }

    private static function limit(mixed $text, int $max): string
    {
        return is_scalar($text) ? Str::limit(trim((string) $text), $max, '') : '';
    }

    // ------------------------------------------------------------- Saying

    /**
     * The right answers in the shape an answer is given: the first of each blank's.
     *
     * @param  array<string, mixed>  $question
     * @return list<string>
     */
    public static function rightAnswer(array $question): array
    {
        return array_map(fn (array $answers) => $answers[0] ?? '', self::answers((string) $question['prompt']));
    }

    /**
     * The answers in words: "1. I / current; 2. R; 3. 10 V (± 5%)".
     *
     * @param  array<string, mixed>  $question
     */
    public static function answerWords(array $question): string
    {
        $answers = self::answers((string) $question['prompt']);

        return implode('; ', array_map(function (array $setting, int $at) use ($answers) {
            $unit = (string) ($setting['unit'] ?? '');
            $words = ($at + 1).'. '.implode(' / ', array_map(fn (string $answer) => trim($answer.' '.($setting['kind'] === 'number' ? $unit : '')), $answers[$at] ?? []));

            if ($setting['kind'] === 'number' && (float) $setting['tolerance'] > 0) {
                $words .= ' (± '.Questions::figure($setting['tolerance']).($setting['tolerance_kind'] === 'percent' ? '%' : ($unit !== '' ? ' '.$unit : '')).')';
            }

            return $words;
        }, $settings = self::settings($question), array_keys($settings)));
    }

    /**
     * What someone typed in each blank, and whether it was right, for a
     * spreadsheet's cell: "I ✓ · R ✓ · 12 ✗"; one left empty is "—".
     *
     * @param  array<string, mixed>  $question  as it was asked
     */
    public static function typed(array $question, mixed $answer): string
    {
        $given = self::fits($question, $answer) ? $answer : [];

        return implode(' · ', array_map(
            fn (bool $right, int $at) => (trim((string) ($given[$at] ?? '')) !== '' ? trim(preg_replace('/\s+/u', ' ', (string) $given[$at]) ?? '') : '—').($right ? ' ✓' : ' ✗'),
            self::each($question, $answer),
            array_keys(self::settings($question)),
        ));
    }
}
