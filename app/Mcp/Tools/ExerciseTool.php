<?php

namespace App\Mcp\Tools;

use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Owner;
use App\Support\Exercise\Blanks;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Settings;
use App\Support\Exercise\Values;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;
use Laravel\Mcp\Response;

/**
 * Base for the exercise tools shared by both MCP servers. Finding, listing
 * and folders are FiledTool's; exercises add their questions, checked by
 * Questions::clean as the editor's are, and settings.
 *
 * @extends FiledTool<ExerciseFolder, Exercise>
 */
abstract class ExerciseTool extends FiledTool
{
    /** How a question is written, for the tools that write them. */
    public const QUESTION = <<<'TEXT'
A question is {"kind", "prompt", ...}: "prompt" is Markdown (pictures, $formulas$); "points" (default 1),
"hint" and "why" (shown once it is answered) are optional; "id" keeps one you are changing. "topic"
(optional, e.g. the lesson it is from) gives a score for each topic once a try is handed in. By kind:
  choice    "options": [{"text": "...", "right": true}, {"text": "..."}]   one right
  choices   "options" as above, several right (all of them, and no others, to be right)
  truefalse "answer": true
  number    "answer": 4.7, "tolerance": 5, "tolerance_kind": "percent" (or "amount"), "unit": "kΩ"
  text      "accepted": ["Ohm's law", "กฎของโอห์ม"]  (case, spaces and punctuation don't count)
  written   "answer": "model answer, Markdown"   the doer writes theirs, sees this, says if they had it
  order     "items": ["first", "second", "third"]   written in the right order; shown shuffled
  match     "pairs": [{"left": "LED", "right": "Light"}, ...]   right-hand side shown shuffled
  blanks    the prompt holds each blank where it goes, with its answer: "V = [[I]] × [[R | resistance]],
            so 2 A through 5 Ω gives [[10]] V."; other answers after "|". "blanks" (optional) says how
            each is marked, in order: {"kind": "text"} (matched as "text" is) or {"kind": "number",
            "tolerance": 0.5, "tolerance_kind": "amount" or "percent", "unit": "V"}; left out, a blank
            whose answers are all numbers is a number with no tolerance, any other words. A literal "[["
            is written "\[["; inside a blank "\|" and "\]" are | and ]. Blanks go among plain words, not
            in a $formula$, link or code. The answer to one is a list, a string per blank, in order.
  robot     "challenge": {"from": "lap" | "stop" | "stack", "title", "task", "seconds" (5 to 300),
            "within" (cm, a stop's only)}: a robot challenge from the robots page, its own words and
            limits where given. The doer hands in programs (up to 10 a try); each is run in the physics
            on the server and judged there, and its best is what the question comes to. No "vars".
"choice"/"choices" may add "shuffle": true or false, its options shuffled or as written whatever the
exercise's settings say.
Part of its points for an answer not wholly right ("partial"; left out, all or nothing):
  choices   "partial": {"each": 1, "penalty": 0.5}   points per right choice ("each" left out: its points
            shared evenly) less "penalty" per wrong one, never below 0 nor above its points
  number    "partial": {"bands": [{"within": 5, "share": 50}]}   50% of its points within 5 of the answer,
            in its "tolerance_kind"; each band wider than "tolerance", a wider one earning less
  match     "partial": {"each": 1}   points per pair right (or true: shared evenly)
  blanks    "partial": true   each blank right earns its share of the points (or {"each": 1})
  robot     "partial": true   its points times how far its best program got (half way round: half)
Values that change each try: "vars" names ranges {"from": 3, "to": 24, "step": 1} and lists
{"pick": [1, 2.2, "Mali"]}; "where" (optional) is a formula saying which draws to use. Then {{V}} and
{{= V / R}} work in the prompt, hint, why, unit, options, items, pairs, accepted and a model answer, and
a number's or truefalse's "answer" may be a formula: "answer": "V / R", "answer": "V > 12"; so may a
blank's: "[[{{= V / R}}]]", checked against the values that try was asked. Formulas have
+ - * / % ^, = != < <= > >=, and or not, if, round, floor, ceil, abs, min, max, sum, sqrt, exp, ln, log,
sin cos tan (radians), sind cosd tand (degrees), asin asind and so on, gcd, lcm, fact, comb, perm, pi, e.
Each try draws its own, kept for that try; only the filled-in question reaches the page. Draws whose
options come out alike are skipped. Without "vars" a question is fixed and its words stay as written.
On saving it is drawn many times and refused by number on a formula error, an impossible "where", or an
answer too long to type with no "tolerance" ("tolerance" stays a number; round() the formula or give one).
TEXT;

    protected function noun(): string
    {
        return 'exercise';
    }

    /**
     * @return HasMany<ExerciseFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->exerciseFolders();
    }

    /**
     * @return HasMany<Exercise, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->exercises();
    }

    protected function searchIn(): array
    {
        return ['title' => 'title', 'intro' => 'intro'];
    }

    /**
     * @param  Exercise  $thing
     */
    protected function details(Model $thing): array
    {
        return ['questions' => count($thing->questions ?? [])];
    }

    protected function questionsArgument(JsonSchema $schema, string $description): Type
    {
        return $schema->array()->max(Questions::MAX)->items($schema->object())->description($description);
    }

    protected function settingsArgument(JsonSchema $schema): Type
    {
        return $schema->object([
            'pass' => $schema->integer()->min(0)->max(100)->description('Percent of the points that passes; 70 unless set.'),
            'attempts' => $schema->integer()->min(1)->max(100)->description('Tries each person has; null for as many as they like (the default).'),
            'reveal' => $schema->string()->enum(Settings::REVEALS)->description('When right answers and "why" show: "each" as each is answered (default), "end" once handed in, "never".'),
            'choose' => $schema->boolean()->description('Let the one doing it choose, as a try starts, whether answers show after each question or at the end ("reveal" is then what is picked for them); off unless set, and never with "reveal": "never". Leave it off for an exam.'),
            'draw' => $schema->integer()->min(1)->max(Questions::MAX)->description('A question bank: each try asks only this many of its questions, drawn afresh for each try and kept with it; null for all (the default). Results and regrades count only what each try asked.'),
            'draw_even' => $schema->boolean()->description('With "draw": as many from each question "topic" as from the others (an exam of six lessons asks each alike); off unless set.'),
            'shuffle' => $schema->boolean()->description('The questions in a shuffled order for each try; off unless set.'),
            'shuffle_options' => $schema->boolean()->description('Each choice question\'s options in a shuffled order for each try; follows "shuffle" unless set. Order and match questions are always shown shuffled.'),
            'minutes' => $schema->integer()->min(1)->max(Settings::LONGEST)->description('How long one try has, in minutes; null for no limit (the default). The questions stay hidden until the person starts, and a try past its time is handed in with what was kept.'),
            'opens_at' => $schema->string()->description('When it opens, as ISO 8601 with a zone ("2026-11-20T09:00:00+07:00"); null for any time.'),
            'closes_at' => $schema->string()->description('When it closes, the same way; a try still going is handed in then. Null for never.'),
        ])->description('Settings to change; the rest stay.');
    }

    /**
     * Questions checked, or the refusal saying which is wrong.
     *
     * @param  array<array-key, mixed>  $questions
     * @return list<array<string, mixed>>|Response
     */
    protected function cleaned(array $questions): array|Response
    {
        try {
            return Questions::clean($questions);
        } catch (ExerciseProblem $problem) {
            return Response::error('Nothing was kept. '.$problem->getMessage());
        }
    }

    /**
     * The questions as an agent reads them: with their answers for those who
     * may change it, without for those who may only do it.
     *
     * @return list<array<string, mixed>>
     */
    protected function written(Exercise $exercise, bool $withAnswers): array
    {
        if ($withAnswers) {
            return array_map(fn (array $question) => array_filter(
                // The right-hand ids are the app's own: nothing for an agent to keep
                $question['kind'] === 'match'
                    ? [...$question, 'pairs' => array_map(fn (array $pair) => array_diff_key($pair, ['rid' => true]), $question['pairs'])]
                    : $question,
                fn ($value) => $value !== '',
            ), $exercise->questions ?? []);
        }

        return array_map(fn (array $question) => array_filter([
            'id' => $question['id'],
            'kind' => $question['kind'],
            // Blanks as numbered gaps, never their answers
            'prompt' => $question['kind'] === 'blanks' ? Blanks::hidden($question['prompt']) : $question['prompt'],
            'blanks' => $question['kind'] === 'blanks' ? Blanks::shown($question) : null,
            'points' => $question['points'],
            'hint' => $question['hint'] ?? '',
            'topic' => $question['topic'] ?? null,
            'options' => isset($question['options']) ? array_column($question['options'], 'text') : null,
            'unit' => $question['unit'] ?? null,
            'items' => isset($question['items']) ? array_column(Questions::shuffled($question['items'], 1, $question['id']), 'text') : null,
            'left' => isset($question['pairs']) ? array_column($question['pairs'], 'left') : null,
            'right' => isset($question['pairs']) ? array_column(Questions::shuffled($question['pairs'], 1, $question['id']), 'right') : null,
            // A robot challenge: which, and what of it the question changes
            'challenge' => $question['challenge'] ?? null,
            // One draw of any whose values change: never a formula
        ], fn ($value) => $value !== null && $value !== ''), Values::allAsked($exercise->live(), 1));
    }
}
