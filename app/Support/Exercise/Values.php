<?php

namespace App\Support\Exercise;

use App\Support\Formula\Evaluator;
use App\Support\Formula\Formula;
use App\Support\Formula\FormulaError;
use App\Support\Formula\NamedValues;
use Random\Engine\Mt19937;
use Random\Randomizer;

/**
 * Questions whose numbers or names change each try. A question with "vars" has
 * ranges and lists to draw from, written into its words as {{V}} or
 * {{= V / R}}, and may work out its answer by a formula:
 *
 *     {"kind": "number", "vars": {"V": {"from": 3, "to": 24}, "who": {"pick": ["Mali", "Niran"]}},
 *      "where": "V % 2 = 0", "prompt": "{{who}} has {{V}} V...", "answer": "V / 2"}
 *
 * The values are drawn on the server from the try's seed, and the question is
 * filled in before anything else sees it: what comes out is an ordinary fixed
 * question, so marking, showing and solutions need know nothing of this, and
 * no formula reaches a page. A question without "vars" is left exactly as it
 * is, whatever its words say.
 */
final class Values
{
    public const MAX_VARS = 12;

    public const MAX_PICK = 100;

    /** Draws tried on saving a question. */
    public const SAMPLES = 200;

    /** All the draws one save may try, shared out when an exercise has many such questions. */
    private const BUDGET = 8000;

    /** Draws tried for a usable one when a try starts. */
    private const TRIES = 200;

    /** At least so much of the draws must come out usable: 1 in 20. */
    private const LEAST_USABLE = 0.05;

    /** Past this many places a number can't be typed exactly. */
    private const TYPED_PLACES = 6;

    private const NAME = '/^[\p{L}_][\p{L}\p{N}_]*$/u';

    private const RESERVED = ['true', 'false', 'and', 'or', 'not', 'pi', 'e'];

    private const TEMPLATE = '/\{\{\s*=?\s*([^{}]*?)\s*\}\}/u';

    /** Round a value's place in words being drawn by name: characters nothing else uses. */
    private const MARK_OPEN = "\u{E000}";

    private const MARK_CLOSE = "\u{E001}";

    private const MARKED = "/0\u{E000}(\\d+)\u{E001}/u";

    /**
     * @param  array<array-key, mixed>  $question
     */
    public static function changes(array $question): bool
    {
        return is_array($question['vars'] ?? null) && $question['vars'] !== [];
    }

    /**
     * How many draws to try for each such question in one save.
     *
     * @param  array<array-key, mixed>  $questions
     */
    public static function samplesFor(array $questions): int
    {
        $changing = count(array_filter($questions, fn ($question) => is_array($question) && self::changes($question)));

        return $changing === 0 ? self::SAMPLES : max(20, min(self::SAMPLES, (int) floor(self::BUDGET / $changing)));
    }

    // ------------------------------------------------------------- Writing

    /**
     * "vars" as given, checked and kept in one shape.
     *
     * @param  callable(string): never  $say
     * @return array<string, array<string, mixed>>
     */
    public static function clean(mixed $vars, callable $say): array
    {
        if (! is_array($vars) || array_is_list($vars) || count($vars) > self::MAX_VARS) {
            $say('"vars" names up to '.self::MAX_VARS.' values, each {"from", "to", "step"} or {"pick": [...]}.');
        }

        $kept = [];
        $lower = [];

        foreach ($vars as $name => $var) {
            $name = (string) $name;

            if (! preg_match(self::NAME, $name) || in_array(mb_strtolower($name), self::RESERVED, true)) {
                $say("\"{$name}\" can't name a value: a name is letters, digits and _, not ".implode(', ', self::RESERVED).'.');
            }

            if (isset($lower[mb_strtolower($name)])) {
                $say("two values are called \"{$name}\": capitals don't tell names apart.");
            }

            $lower[mb_strtolower($name)] = true;
            $kept[$name] = self::cleanVar($name, $var, $say);
        }

        return $kept;
    }

    /**
     * @param  callable(string): never  $say
     * @return array<string, mixed>
     */
    private static function cleanVar(string $name, mixed $var, callable $say): array
    {
        if (is_array($var) && array_key_exists('pick', $var)) {
            $pick = $var['pick'];

            if (! is_array($pick) || $pick === [] || count($pick) > self::MAX_PICK) {
                $say("\"{$name}\": \"pick\" is a list of 1 to ".self::MAX_PICK.' numbers or words.');
            }

            $kept = [];

            foreach ($pick as $one) {
                if (is_int($one) || is_float($one)) {
                    $kept[] = $one;
                } elseif (is_string($one) && trim($one) !== '') {
                    $kept[] = mb_substr(trim($one), 0, 200);
                } else {
                    $say("\"{$name}\": \"pick\" is a list of numbers or words.");
                }
            }

            return ['pick' => $kept];
        }

        $from = is_array($var) ? ($var['from'] ?? null) : null;
        $to = is_array($var) ? ($var['to'] ?? null) : null;
        $step = is_array($var) ? ($var['step'] ?? 1) : null;

        if (! is_numeric($from) || ! is_numeric($to) || ! is_numeric($step)) {
            $say("\"{$name}\" is {\"from\": 1, \"to\": 9} with a \"step\" if not 1, or {\"pick\": [...]}.");
        }

        if ($step + 0 <= 0 || $from + 0 > $to + 0) {
            $say("\"{$name}\": \"from\" is no more than \"to\", and \"step\" is above 0.");
        }

        return ['from' => $from + 0, 'to' => $to + 0, 'step' => $step + 0];
    }

    /**
     * A question being kept: every formula in it read, then drawn many times
     * over. A draw that fails says which values did it. Draws it would never
     * show -- "where" false, two options alike -- are skipped, as when a try
     * starts, but too few left is refused. The same draws each time, so the
     * same question is always kept or always refused.
     *
     * @param  array<string, mixed>  $question  as kept
     * @param  callable(string): never  $say
     */
    public static function check(array $question, int $samples, callable $say): void
    {
        self::checkFormulas($question, $say);

        $usable = 0;
        $alike = 0;
        $seen = [];

        for ($sample = 1; $sample <= $samples; $sample++) {
            $values = self::draw($question['vars'], "{$sample}:{$question['id']}:0");

            try {
                if (! self::passes($question, $values)) {
                    continue;
                }

                $filled = self::filled($question, $values);
            } catch (FormulaError $problem) {
                $say('with '.self::said($values).': '.$problem->getMessage());
            }

            if (self::alike($filled)) {
                $alike++;

                continue;
            }

            if (($filled['kind'] === 'number') && (float) $filled['tolerance'] === 0.0 && round($filled['answer'], self::TYPED_PLACES) !== round($filled['answer'], 10)) {
                $say('with '.self::said($values).' its answer is '.Questions::figure($filled['answer']).', too long to type exactly: give it a "tolerance", or round() it.');
            }

            if ($filled['kind'] === 'blanks' && ($long = self::tooLong($filled)) !== null) {
                $say('with '.self::said($values).' '.$long);
            }

            $usable++;
            $seen[json_encode([$filled['prompt'], array_column($filled['options'] ?? [], 'text')])] = true;
        }

        if ($usable === 0) {
            $say($alike > 0 ? 'its options come out alike in every draw.' : 'its "where" was never true in '.$samples.' draws.');
        }

        if ($usable < ceil($samples * self::LEAST_USABLE)) {
            $say("only {$usable} of {$samples} draws can be used: widen its values or loosen its \"where\".");
        }

        if (count($seen) === 1) {
            $say('it comes out the same every time: write its values into its "prompt", as {{'.array_key_first($question['vars']).'}}.');
        }
    }

    /**
     * Every formula read, and naming only what the question has.
     *
     * @param  array<string, mixed>  $question
     * @param  callable(string): never  $say
     */
    private static function checkFormulas(array $question, callable $say): void
    {
        $known = [...array_map(mb_strtolower(...), array_map('strval', array_keys($question['vars']))), 'pi', 'e'];

        foreach (self::formulas($question) as $formula) {
            try {
                $unknown = array_diff(Formula::names($formula), $known);
            } catch (FormulaError $problem) {
                $say('"'.$formula.'": '.$problem->getMessage());
            }

            if ($unknown !== []) {
                $say('"'.$formula.'" names "'.reset($unknown).'", which is not one of its "vars" ('.implode(', ', array_keys($question['vars'])).').');
            }
        }
    }

    /**
     * @param  array<string, mixed>  $question
     * @return list<string>
     */
    private static function formulas(array $question): array
    {
        $found = [];

        self::eachWords($question, function (string $words) use (&$found) {
            preg_match_all(self::TEMPLATE, $words, $matches);
            array_push($found, ...$matches[1]);

            return $words;
        });

        if (isset($question['where'])) {
            $found[] = $question['where'];
        }

        if (is_string($question['answer'] ?? null) && in_array($question['kind'], ['number', 'truefalse'], true)) {
            $found[] = $question['answer'];
        }

        return array_values(array_unique($found));
    }

    // ------------------------------------------------------------- Drawing

    /**
     * Values drawn by a small generator of their own, so nothing else's random
     * numbers are touched, and the same salt always draws the same.
     *
     * @param  array<string, array<string, mixed>>  $vars
     * @return array<string, mixed>
     */
    private static function draw(array $vars, string $salt): array
    {
        $random = new Randomizer(new Mt19937(crc32($salt)));
        // jsonb reorders keys: the order written must not change what is drawn
        ksort($vars);
        $values = [];

        foreach ($vars as $name => $var) {
            if (isset($var['pick'])) {
                $values[$name] = $var['pick'][$random->getInt(0, count($var['pick']) - 1)];

                continue;
            }

            $steps = (int) floor(($var['to'] - $var['from']) / $var['step'] + 1e-9);
            $values[$name] = round($var['from'] + $random->getInt(0, $steps) * $var['step'], 10);
        }

        return $values;
    }

    /**
     * @param  array<string, mixed>  $question
     * @param  array<string, mixed>  $values
     *
     * @throws FormulaError
     */
    private static function passes(array $question, array $values): bool
    {
        return ! isset($question['where']) || Evaluator::truthy(Formula::evaluate($question['where'], self::scope($values)));
    }

    /**
     * The first draw for this seed that can be used, and the question it makes.
     *
     * @param  array<string, mixed>  $question
     * @return array{values: array<string, mixed>, question: array<string, mixed>}|null
     */
    private static function firstFor(array $question, int $seed): ?array
    {
        for ($try = 0; $try < self::TRIES; $try++) {
            $values = self::draw($question['vars'], "{$seed}:{$question['id']}:{$try}");

            try {
                if (! self::passes($question, $values)) {
                    continue;
                }

                $filled = self::filled($question, $values);
            } catch (FormulaError) {
                continue;
            }

            if (! self::alike($filled)) {
                return ['values' => $values, 'question' => $filled];
            }
        }

        return null;
    }

    /**
     * A formula being written, worked out on one draw of the values: the first
     * its "where" lets through, the same for the same `draw`. For the formula
     * box's example under what its writer types; nothing is kept.
     *
     * @param  array<string, array<string, mixed>>  $vars  as cleaned
     * @return array{values: array<string, mixed>, value: mixed}
     *
     * @throws FormulaError
     */
    public static function tried(array $vars, ?string $where, string $formula, int $draw): array
    {
        $where = $where !== null && trim($where) !== '' ? $where : null;

        for ($try = 0; $try < self::TRIES; $try++) {
            $values = self::draw($vars, "{$draw}:box:{$try}");

            if ($where !== null && ! Evaluator::truthy(Formula::evaluate($where, self::scope($values)))) {
                continue;
            }

            return ['values' => $values, 'value' => Formula::evaluate($formula, self::scope($values))];
        }

        throw new FormulaError('No values drawn pass its "Only when" test.');
    }

    /**
     * The values each changing question draws for this seed, to keep on a try.
     *
     * @param  list<array<string, mixed>>  $questions
     * @return array<string, array<string, mixed>>
     */
    public static function drawnFor(array $questions, int $seed): array
    {
        $drawn = [];

        foreach ($questions as $question) {
            if (self::changes($question) && ($first = self::firstFor($question, $seed)) !== null) {
                $drawn[$question['id']] = $first['values'];
            }
        }

        return $drawn;
    }

    /**
     * The question as this try asks it: filled in with the values kept on the
     * try, while they still suit it, otherwise those its seed draws. Never
     * fails on someone doing it, whatever has been done to the question.
     *
     * @param  array<string, mixed>  $question
     * @param  array<string, mixed>|null  $kept
     * @return array<string, mixed>
     */
    public static function asked(array $question, int $seed, ?array $kept = null): array
    {
        if (! self::changes($question)) {
            return $question;
        }

        if ($kept !== null && self::sameNames($question['vars'], $kept)) {
            try {
                return self::filled($question, $kept);
            } catch (FormulaError) {
                // Changed since they were drawn so that they no longer work: draw again
            }
        }

        return self::firstFor($question, $seed)['question'] ?? self::unworkable($question);
    }

    /**
     * The question filled in with exactly the values a try kept, or null when
     * they no longer suit it -- never others drawn instead: for marking a try
     * again against what it was asked (Regrade).
     *
     * @param  array<string, mixed>  $question
     * @param  array<string, mixed>  $kept
     * @return array<string, mixed>|null
     */
    public static function askedExactly(array $question, array $kept): ?array
    {
        if (! self::changes($question) || ! self::sameNames($question['vars'], $kept)) {
            return null;
        }

        try {
            return self::filled($question, $kept);
        } catch (FormulaError) {
            return null;
        }
    }

    /**
     * @param  list<array<string, mixed>>  $questions
     * @param  array<string, array<string, mixed>>  $kept  by question id
     * @return list<array<string, mixed>>
     */
    public static function allAsked(array $questions, int $seed, array $kept = []): array
    {
        return array_map(fn (array $question) => self::asked($question, $seed, $kept[$question['id']] ?? null), $questions);
    }

    /**
     * @param  array<string, array<string, mixed>>  $vars
     * @param  array<string, mixed>  $values
     */
    private static function sameNames(array $vars, array $values): bool
    {
        $names = array_map('strval', array_keys($vars));
        $have = array_map('strval', array_keys($values));
        sort($names);
        sort($have);

        return $names === $have;
    }

    /**
     * No draw could be used, against all that a save checks: said so, rather
     * than showing a page its formulas, and worth its points to whoever says so.
     *
     * @param  array<string, mixed>  $question
     * @return array<string, mixed>
     */
    private static function unworkable(array $question): array
    {
        return [
            'id' => $question['id'],
            'kind' => 'written',
            'prompt' => 'This question could not be worked out this time. Tell whoever wrote it.',
            'points' => $question['points'],
            'hint' => '',
            'why' => '',
            'answer' => 'Nothing to check: say you had it.',
        ];
    }

    // ------------------------------------------------------------- Filling

    /**
     * The question as a fixed one: its words filled in and its answer worked out.
     *
     * @param  array<string, mixed>  $question
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     *
     * @throws FormulaError
     */
    public static function filled(array $question, array $values): array
    {
        $scope = self::scope($values);

        $filled = self::eachWords($question, fn (string $words) => (string) preg_replace_callback(
            self::TEMPLATE,
            fn (array $match) => Evaluator::text(Formula::evaluate($match[1], $scope)),
            $words,
        ));

        unset($filled['vars'], $filled['where']);

        if (is_string($question['answer'] ?? null) && $question['kind'] === 'number') {
            $answer = Formula::evaluate($question['answer'], $scope);

            if (! is_int($answer) && ! is_float($answer) && ! (is_string($answer) && is_numeric($answer))) {
                throw new FormulaError('its "answer" comes to '.Evaluator::kind($answer).', not a number.');
            }

            if (! is_finite((float) $answer)) {
                throw new FormulaError('its "answer" is not a number.');
            }

            // Without floating point's noise: 0.1 + 0.2 is 0.3
            $filled['answer'] = (float) sprintf('%.12g', (float) $answer);
        }

        if (is_string($question['answer'] ?? null) && $question['kind'] === 'truefalse') {
            $answer = Formula::evaluate($question['answer'], $scope);

            if (! is_bool($answer)) {
                throw new FormulaError('its "answer" comes to '.Evaluator::kind($answer).', not true or false.');
            }

            $filled['answer'] = $answer;
        }

        // A blank's answer may be {{= a formula}}: it must come to one it can take
        if ($question['kind'] === 'blanks' && ($problem = Blanks::problem($filled)) !== null) {
            throw new FormulaError($problem);
        }

        if ($question['kind'] === 'text') {
            $filled['accepted'] = array_values(array_unique(array_filter($filled['accepted'], fn (string $one) => Marking::normal($one) !== '')));

            if ($filled['accepted'] === []) {
                throw new FormulaError('its "accepted" answers come out empty.');
            }
        }

        return $filled;
    }

    /**
     * A number blank's answer too long to type exactly, with no tolerance, said.
     *
     * @param  array<string, mixed>  $filled
     */
    private static function tooLong(array $filled): ?string
    {
        foreach (Blanks::answers($filled['prompt']) as $at => $answers) {
            $setting = $filled['blanks'][$at] ?? [];

            if (($setting['kind'] ?? '') !== 'number' || (float) $setting['tolerance'] !== 0.0) {
                continue;
            }

            foreach ($answers as $answer) {
                $number = (float) Marking::number($answer);

                if (round($number, self::TYPED_PLACES) !== round($number, 10)) {
                    return 'blank '.($at + 1).'\'s answer is '.$answer.', too long to type exactly: give it a "tolerance", or round() it.';
                }
            }
        }

        return null;
    }

    /**
     * Whether what is chosen from has come out alike, or empty: nobody could
     * tell two options that read the same apart.
     *
     * @param  array<string, mixed>  $filled
     */
    private static function alike(array $filled): bool
    {
        $lists = match ($filled['kind']) {
            'choice', 'choices' => [array_column($filled['options'], 'text')],
            'order' => [array_column($filled['items'], 'text')],
            'match' => [array_column($filled['pairs'], 'left'), array_column($filled['pairs'], 'right')],
            default => [],
        };

        foreach ($lists as $list) {
            $read = array_map(fn (string $text) => is_numeric(trim($text)) ? 'n'.((float) trim($text)) : 't'.mb_strtolower(trim($text)), $list);

            if (count(array_unique($read)) !== count($read) || in_array('t', $read, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Every piece of words in a question, changed.
     *
     * @param  array<string, mixed>  $question
     * @param  callable(string): string  $change
     * @return array<string, mixed>
     */
    private static function eachWords(array $question, callable $change): array
    {
        foreach (['prompt', 'hint', 'why', 'unit'] as $field) {
            if (is_string($question[$field] ?? null)) {
                $question[$field] = $change($question[$field]);
            }
        }

        foreach (['options' => ['text'], 'items' => ['text'], 'pairs' => ['left', 'right']] as $list => $fields) {
            foreach ($question[$list] ?? [] as $at => $one) {
                foreach ($fields as $field) {
                    $question[$list][$at][$field] = $change($one[$field]);
                }
            }
        }

        foreach ($question['accepted'] ?? [] as $at => $one) {
            $question['accepted'][$at] = $change($one);
        }

        if ($question['kind'] === 'written' && is_string($question['answer'] ?? null)) {
            $question['answer'] = $change($question['answer']);
        }

        return $question;
    }

    /**
     * @param  array<string, mixed>  $values
     */
    private static function scope(array $values): NamedValues
    {
        return new NamedValues($values, new Maths);
    }

    // ------------------------------------------------------------ By name

    /**
     * Words drawn as they will be, with each value showing its name and each
     * formula itself, marked to stand out: {{a}} is a, {{= V / R}} is V / R. For
     * whoever is writing them, to read what they wrote and see what changes.
     * What names nothing it has keeps its braces, unmarked, so a slip shows.
     *
     * Marked first and swapped once they are read, so a formula's stars aren't
     * taken as Markdown nor its % as LaTeX. A mark starts with a digit, as a
     * number filled in would: "${{a}}-${{b}}" is money, not maths, either way.
     *
     * @param  list<string>  $names  the values the question has
     * @return array<string, mixed>|null
     */
    public static function drawnByName(string $words, array $names): ?array
    {
        $known = [...array_map(mb_strtolower(...), $names), 'pi', 'e'];
        $shown = [];

        $marked = (string) preg_replace_callback(self::TEMPLATE, function (array $match) use (&$shown, $known) {
            $value = self::namesOnly($match[1], $known);
            $shown[] = ['words' => $value ? $match[1] : $match[0], 'value' => $value];

            return '0'.self::MARK_OPEN.(count($shown) - 1).self::MARK_CLOSE;
        }, $words);

        $doc = Questions::doc($marked);

        return $doc === null || $shown === [] ? $doc : self::swapped($doc, $shown);
    }

    /**
     * A drawn node with the marks in it swapped for what they stand for: words
     * apart from the words round them, to carry a mark of their own.
     *
     * @param  array<string, mixed>  $node
     * @param  list<array{words: string, value: bool}>  $shown
     * @return array<string, mixed>
     */
    private static function swapped(array $node, array $shown): array
    {
        foreach (['attrs', 'marks'] as $part) {
            if (is_array($node[$part] ?? null)) {
                array_walk_recursive($node[$part], function (mixed &$value, int|string $key) use ($shown) {
                    if (is_string($value)) {
                        $value = (string) preg_replace_callback(
                            self::MARKED,
                            fn (array $match) => $key === 'latex' ? self::inLatex($shown[(int) $match[1]]) : $shown[(int) $match[1]]['words'],
                            $value,
                        );
                    }
                });
            }
        }

        if (is_array($node['content'] ?? null)) {
            $node['content'] = array_merge(...array_map(
                fn (array $child) => ($child['type'] ?? '') === 'text' ? self::textParts($child, $shown) : [self::swapped($child, $shown)],
                $node['content'],
            ) ?: [[]]);
        }

        return $node;
    }

    /**
     * @param  array<string, mixed>  $text
     * @param  list<array{words: string, value: bool}>  $shown
     * @return list<array<string, mixed>>
     */
    private static function textParts(array $text, array $shown): array
    {
        $text = self::swapped($text, $shown);
        $parts = [];

        foreach (preg_split(self::MARKED, (string) $text['text'], flags: PREG_SPLIT_DELIM_CAPTURE) ?: [] as $at => $part) {
            $one = $at % 2 === 1 ? $shown[(int) $part] : ['words' => $part, 'value' => false];

            if ($one['words'] !== '') {
                $parts[] = [
                    ...$text,
                    'text' => $one['words'],
                    ...($one['value'] ? ['marks' => [...($text['marks'] ?? []), ['type' => 'value']]] : []),
                ];
            }
        }

        return $parts;
    }

    /**
     * Whether a formula reads, and names only what it may.
     *
     * @param  list<string>  $known  lower case
     */
    private static function namesOnly(string $formula, array $known): bool
    {
        if ($formula === '') {
            return false;
        }

        try {
            return array_diff(Formula::names($formula), $known) === [];
        } catch (FormulaError) {
            return false;
        }
    }

    /**
     * One letter as maths writes it (2^a), anything longer as words whatever it
     * holds; a value marked to stand out as it does among words.
     *
     * @param  array{words: string, value: bool}  $shown
     */
    private static function inLatex(array $shown): string
    {
        $latex = preg_match('/^[A-Za-z]$/', $shown['words']) ? $shown['words'] : '\text{'.strtr($shown['words'], [
            '\\' => '\textbackslash{}',
            '{' => '\{',
            '}' => '\}',
            '%' => '\%',
            '&' => '\&',
            '#' => '\#',
            '_' => '\_',
            '$' => '\$',
            '^' => '\textasciicircum{}',
            '~' => '\textasciitilde{}',
        ]).'}';

        return $shown['value'] ? '\htmlClass{chat-doc-value}{'.$latex.'}' : $latex;
    }

    // -------------------------------------------------------------- Saying

    /**
     * Values as a message writes them: "V = 3, who = Mali".
     *
     * @param  array<string, mixed>  $values
     */
    public static function said(array $values): string
    {
        return implode(', ', array_map(fn (string $name, mixed $value) => $name.' = '.Evaluator::text($value), array_keys($values), $values));
    }

    /**
     * How it changes, for whoever may see its answers on paper: "`V` 3 to 24;
     * `R` one of 1, 2.2; answer `V / R`".
     *
     * @param  array<string, mixed>  $question
     */
    public static function described(array $question): string
    {
        $parts = [];

        foreach ($question['vars'] as $name => $var) {
            $parts[] = '`'.$name.'` '.(isset($var['pick'])
                ? 'one of '.implode(', ', array_map(Evaluator::text(...), $var['pick']))
                : Evaluator::text($var['from']).' to '.Evaluator::text($var['to']).((float) $var['step'] !== 1.0 ? ' by '.Evaluator::text($var['step']) : ''));
        }

        if (isset($question['where'])) {
            $parts[] = 'where `'.$question['where'].'`';
        }

        if (is_string($question['answer'] ?? null) && in_array($question['kind'], ['number', 'truefalse'], true)) {
            $parts[] = 'answer `'.$question['answer'].'`';
        }

        return implode('; ', $parts);
    }
}
