<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Exercises\CreateExercise;
use App\Mcp\Tools\Exercises\GetExercise;
use App\Mcp\Tools\Exercises\UpdateExercise;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\Blanks;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Marking;
use App\Support\Exercise\PartialMarks;
use App\Support\Exercise\Portable;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Regrade;
use App\Support\Exercise\Results;
use App\Support\Exercise\Values;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Illuminate\Testing\Fluent\AssertableJson;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * Fill in the blanks (#138): blanks written in a question's words with their
 * answers, each marked as words or a number within a tolerance; all right for
 * its points, or each its share with part marks on. Never sent with its
 * answers, filled in with the values a try was asked, regraded, in results and
 * the spreadsheet, and written by MCP. The kinds before it mark as they did.
 */
class ExerciseBlanksTest extends TestCase
{
    use RefreshDatabase;

    private const OHM = [
        'id' => 'q-ohm', 'kind' => 'blanks', 'points' => 3,
        'prompt' => "Ohm's law says V = [[I | current]] × [[R]], so 2 A through 5 Ω gives [[10]] V.",
        'blanks' => [['kind' => 'text'], ['kind' => 'text'], ['kind' => 'number', 'tolerance' => 0.5]],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    /** @param  list<array<string, mixed>>  $questions */
    private function exercise(User|Project $owner, array $questions, array $settings = []): Exercise
    {
        $by = $owner instanceof User ? $owner : User::factory()->create();
        $exercise = (new Exercise(['title' => 'Blanks']))->ownedBy($owner, $by);
        $exercise->questions = Questions::clean($questions);
        $exercise->settings = $settings;
        $exercise->save();

        return $exercise;
    }

    private function handedIn(Exercise $exercise, User $who, array $answers): ExerciseAttempt
    {
        $attempt = Attempts::start($exercise, $who);
        $attempt->answers = $answers;
        $attempt->save();
        Attempts::finish($attempt, $exercise);

        return $attempt->refresh();
    }

    // ------------------------------------------------------------- Reading

    public function test_its_words_are_read_as_the_page_reads_them()
    {
        $cases = json_decode((string) file_get_contents(base_path('tests/fixtures/blanks.json')), true);

        foreach ($cases as $case) {
            $this->assertSame($case['parts'], Blanks::parts($case['words']), $case['about']);
            $this->assertSame($case['numbers'], array_map(Blanks::looksNumber(...), Blanks::answers($case['words'])), $case['about']);
        }
    }

    public function test_it_is_kept_with_how_each_blank_is_marked()
    {
        $kept = Questions::one([...self::OHM, 'blanks' => [[], 'text', ['tolerance' => 5, 'tolerance_kind' => 'percent', 'unit' => 'V']]]);

        // Left out, a blank of numbers is a number; one said is kept as said
        $this->assertSame([
            ['kind' => 'text'],
            ['kind' => 'text'],
            ['kind' => 'number', 'tolerance' => 5, 'tolerance_kind' => 'percent', 'unit' => 'V'],
        ], $kept['blanks']);
        $this->assertSame(['I', 'R', '10'], Questions::rightAnswer($kept));
        $this->assertSame('1. I / current; 2. R; 3. 10 V (± 5%)', Questions::answerWords($kept));
    }

    /** @return array<string, array{array<string, mixed>, string}> */
    public static function writtenWrong(): array
    {
        return [
            'no blanks' => [['prompt' => 'Nothing to fill.'], 'it has no blanks'],
            'an empty blank' => [['prompt' => 'V = [[ ]] × [[R]]'], 'blank 1 has no answer'],
            'words for a number' => [['prompt' => 'V = [[ten]]', 'blanks' => [['kind' => 'number']]], 'blank 1 is a number, and "ten" isn\'t one'],
            'in a formula' => [['prompt' => 'Say [[V]]: $x = [[2]]$'], 'blank 2 is inside a formula'],
            'in code' => [['prompt' => "[[V]]\n\n```\n[[2]]\n```"], 'blank 2 is inside a formula, a link, a picture or code'],
            'a kind it has not' => [['prompt' => '[[V]]', 'blanks' => [['kind' => 'choice']]], '"kind" is "text" or "number"'],
            'a tolerance below nothing' => [['prompt' => '[[2]]', 'blanks' => [['tolerance' => -1]]], '"tolerance" is a number, 0 or more'],
            'part marks of the wrong shape' => [['prompt' => '[[2]]', 'partial' => ['each' => 0]], '"each" is what a blank earns'],
        ];
    }

    #[DataProvider('writtenWrong')]
    public function test_written_wrong_it_is_refused_saying_why_and_kept_as_a_draft(array $question, string $why)
    {
        try {
            Questions::clean([['kind' => 'blanks', ...$question]]);
            $this->fail('It was kept.');
        } catch (ExerciseProblem $problem) {
            $this->assertStringContainsString($why, $problem->getMessage());
        }

        $draft = Questions::clean([['kind' => 'blanks', ...$question]], drafts: true)[0];
        $this->assertSame('blanks', $draft['kind']);
        $this->assertStringContainsString($why, $draft['draft']);
        $this->assertSame([], Questions::live([$draft]));
    }

    // ------------------------------------------------------------- Showing

    public function test_someone_doing_it_gets_gaps_never_its_answers()
    {
        $question = Questions::one(self::OHM);
        $shown = Questions::shown($question, 1, false);
        $sent = (string) json_encode($shown, JSON_UNESCAPED_UNICODE);

        $this->assertStringNotContainsString('current', $sent);
        $this->assertStringNotContainsString('[[', $sent);
        $this->assertStringNotContainsString('"10"', $sent);
        $this->assertSame([['kind' => 'text'], ['kind' => 'text'], ['kind' => 'number']], $shown['blanks']);

        // Each blank a gap in the words, marked for a box: a page that knows
        // no blanks shows the gap as words
        $texts = $shown['prompt']['content'][0]['content'];
        $this->assertSame("Ohm's law says V = ", $texts[0]['text']);
        $this->assertSame(['text' => Blanks::GAP, 'marks' => [['type' => 'blank', 'attrs' => ['n' => 0]]]], array_diff_key($texts[1], ['type' => true]));
        $this->assertSame(2, $texts[5]['marks'][0]['attrs']['n']);
        $this->assertSame(' V.', $texts[6]['text']);

        // What it asks says nothing of the answers: fixing one leaves it as it was
        $fixed = Questions::one([...self::OHM, 'prompt' => str_replace('[[10]]', '[[12]]', self::OHM['prompt'])]);
        $this->assertSame(Questions::asked($question), Questions::asked($fixed));
        $reworded = Questions::one([...self::OHM, 'prompt' => str_replace('gives', 'makes', self::OHM['prompt'])]);
        $this->assertNotSame(Questions::asked($question), Questions::asked($reworded));

        // "\[[" is words, shown as "[["; a bold blank keeps its bold
        $other = Questions::shown(Questions::one(['kind' => 'blanks', 'prompt' => 'Write \[[ for **[[two]]**']), 1, false);
        $this->assertSame('Write [[ for ', $other['prompt']['content'][0]['content'][0]['text']);
        $this->assertSame([['type' => 'bold'], ['type' => 'blank', 'attrs' => ['n' => 0]]], $other['prompt']['content'][0]['content'][1]['marks']);
    }

    public function test_paper_and_an_agent_without_answers_get_numbered_gaps()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::OHM]);

        $questions = Portable::markdown($exercise, withAnswers: false);
        $this->assertStringContainsString('V = \_\_(1)\_\_ × \_\_(2)\_\_, so 2 A through 5 Ω gives \_\_(3)\_\_ V.', $questions);
        $this->assertStringNotContainsString('current', $questions);
        $this->assertStringContainsString('**1. I / current; 2. R; 3. 10 (± 0.5)**', Portable::markdown($exercise, withAnswers: true));
    }

    // ------------------------------------------------------------- Marking

    /** @return array<string, array{list<string>|mixed, list<bool>}> */
    public static function answers(): array
    {
        return [
            'all right' => [['I', 'R', '10'], [true, true, true]],
            'another answer, case and spaces' => [['  CURRENT ', ' r', '10'], [true, true, true]],
            'within the tolerance' => [['i', 'R', '10.5'], [true, true, true]],
            'just past it' => [['i', 'R', '10.51'], [true, true, false]],
            'with the unit written after it' => [['I', 'R', '9.6 V'], [true, true, true]],
            'a comma for a point' => [['I', 'R', '9,8'], [true, true, true]],
            'wrong words' => [['V', 'R', '10'], [false, true, true]],
            'one left empty' => [['I', '', '10'], [true, false, true]],
            'a number in words' => [['I', 'R', 'ten'], [true, true, false]],
            'too few' => [['I', 'R'], [false, false, false]],
            'not a list' => ['I R 10', [false, false, false]],
            'nothing' => [null, [false, false, false]],
        ];
    }

    #[DataProvider('answers')]
    public function test_each_blank_is_marked_on_its_own(mixed $answer, array $each)
    {
        $question = Questions::one(self::OHM);

        $this->assertSame($each, Blanks::each($question, $answer));
        $this->assertSame(! in_array(false, $each, true), Marking::right($question, $answer));
        // All or nothing without part marks
        $this->assertSame(['right' => ! in_array(false, $each, true), 'points' => in_array(false, $each, true) ? 0 : 3], Marking::mark($question, $answer));
        // Its share for each with them
        $this->assertSame(PartialMarks::tidy(count(array_filter($each))), Marking::mark([...$question, 'partial' => ['each' => null]], $answer)['points']);
    }

    public function test_a_tolerance_in_percent_and_words_in_thai()
    {
        $question = Questions::one(['kind' => 'blanks', 'prompt' => 'กฎของ[[โอห์ม]] gives [[4.7k]] Ω', 'blanks' => [[], ['kind' => 'number', 'tolerance' => 5, 'tolerance_kind' => 'percent']]]);

        $this->assertSame([true, true], Blanks::each($question, ['โอห์ม', '4900']));
        $this->assertSame([true, false], Blanks::each($question, [' โอห์ม ', '4950']));
        $this->assertSame([true, true], Blanks::each($question, ['โอห์ม', '4.5 kΩ']));
    }

    public function test_part_marks_add_up_to_the_points_and_never_more()
    {
        // Two points over three blanks: two right is 1.33, all three all of it
        $question = Questions::one([...self::OHM, 'points' => 2, 'partial' => true]);
        $this->assertSame(['each' => null], $question['partial']);
        $this->assertSame(['right' => false, 'points' => 1.33], Marking::mark($question, ['I', 'R', '12']));
        $this->assertSame(['right' => false, 'points' => 0.67], Marking::mark($question, ['I', 'x', '12']));
        $this->assertSame(['right' => true, 'points' => 2], Marking::mark($question, ['I', 'R', '10']));

        // So much each, never above its points
        $each = Questions::one([...self::OHM, 'points' => 2, 'partial' => ['each' => 1.5]]);
        $this->assertSame(1.5, Marking::mark($each, ['I', 'x', '12'])['points']);
        $this->assertSame(2, Marking::mark($each, ['I', 'R', '12'])['points']);

        // A try's score adds up in hundredths, whole points in its score column
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [[...self::OHM, 'points' => 2, 'partial' => true], ['kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true]]);
        $attempt = $this->handedIn($exercise, $owner, ['q-ohm' => ['I', 'R', '12'], $exercise->questions[1]['id'] => true]);
        $this->assertSame(2.33, $attempt->earned());
        $this->assertSame(2, $attempt->score);
        $this->assertSame(77, $attempt->percent);
    }

    public function test_answered_on_the_page_each_blank_says_whether_it_was_right_once_answers_show()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [[...self::OHM, 'partial' => true]]);
        $attempt = Attempts::start($exercise, $owner);
        $answer = fn (mixed $given) => $this->actingAs($owner)->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $attempt, 'question' => 'q-ohm']), ['answer' => $given]);

        $answer('I R 10')->assertUnprocessable();
        $answer(['I', 'R'])->assertUnprocessable();
        $answer(['I', 'x', '10'])->assertOk()
            ->assertJsonPath('right', false)
            ->assertJsonPath('points', 2)
            ->assertJsonPath('blanks', [true, false, true])
            ->assertJsonPath('solution.right', ['I', 'R', '10'])
            ->assertJsonPath('solution.words', '1. I / current; 2. R; 3. 10 (± 0.5)');

        // Never shown, nothing of which
        $hidden = $this->exercise($owner, [self::OHM], ['reveal' => 'never']);
        $try = Attempts::start($hidden, $owner);
        $this->actingAs($owner)->putJson(route('exercises.attempts.answer', ['exercise' => $hidden, 'attempt' => $try, 'question' => 'q-ohm']), ['answer' => ['I', 'x', '10']])->assertOk();
        $this->actingAs($owner)->postJson(route('exercises.attempts.finish', ['exercise' => $hidden, 'attempt' => $try]))->assertOk()
            ->assertJsonPath('marks.q-ohm.right', false)
            ->assertJsonMissingPath('marks.q-ohm.blanks')
            ->assertJsonMissingPath('marks.q-ohm.solution');
    }

    // ------------------------------------------------------- Changing values

    public function test_a_blank_worked_out_from_values_is_checked_against_those_that_try_was_asked()
    {
        $class = Project::factory()->create();
        $question = [
            'id' => 'q-amps', 'kind' => 'blanks', 'points' => 2, 'partial' => true,
            'prompt' => '{{V}} V across {{R}} Ω: the current is [[{{= V / R}}]] A, through a [[resistor]].',
            'vars' => ['V' => ['from' => 2, 'to' => 24, 'step' => 2], 'R' => ['pick' => [1, 2]]],
        ];
        $exercise = $this->exercise($class, [$question]);
        $this->assertSame([['kind' => 'number', 'tolerance' => 0, 'tolerance_kind' => 'amount', 'unit' => ''], ['kind' => 'text']], $exercise->questions[0]['blanks']);

        $people = [User::factory()->create(), User::factory()->create(), User::factory()->create()];
        $amps = [];

        foreach ($people as $who) {
            $class->members()->attach($who, ['role' => Project::VIEWER]);
            $attempt = Attempts::start($exercise, $who);
            $drawn = $attempt->drawn['q-amps'];
            $amps[] = $drawn['V'] / $drawn['R'];

            // What is shown is the filled-in sentence, never a formula
            $shown = $this->actingAs($who)->getJson(route('exercises.doing', $exercise))->json('questions.0');
            $this->assertStringContainsString("{$drawn['V']} V across {$drawn['R']} Ω", (string) json_encode($shown, JSON_UNESCAPED_UNICODE));
            $this->assertStringNotContainsString('V / R', (string) json_encode($shown));

            $this->actingAs($who)->putJson(route('exercises.attempts.answer', ['exercise' => $exercise, 'attempt' => $attempt, 'question' => 'q-amps']), [
                'answer' => [Questions::figure($drawn['V'] / $drawn['R']).' A', 'Resistor'],
                'asked' => $shown['asked'],
            ])->assertOk()->assertJsonPath('right', true)->assertJsonPath('blanks', [true, true]);
        }

        $this->assertGreaterThan(1, count(array_unique($amps)));

        // Someone else's value is wrong for this try
        $other = User::factory()->create();
        $attempt = Attempts::start($exercise, $other);
        $mine = $attempt->drawn['q-amps']['V'] / $attempt->drawn['q-amps']['R'];
        $wrong = Questions::figure($mine + 1);
        $asked = Values::asked($exercise->questions[0], $attempt->seed, $attempt->drawn['q-amps']);
        $this->assertSame([false, true], Blanks::each($asked, [$wrong, 'resistor']));
        $this->assertSame(1, Marking::mark($asked, [$wrong, 'resistor'])['points']);
    }

    public function test_a_formula_that_comes_out_too_long_to_type_or_not_a_number_is_refused()
    {
        $base = ['kind' => 'blanks', 'vars' => ['V' => ['from' => 1, 'to' => 20]]];

        try {
            Questions::one([...$base, 'prompt' => '{{V}} / 3 is [[{{= V / 3}}]]']);
            $this->fail('Kept.');
        } catch (ExerciseProblem $problem) {
            $this->assertStringContainsString('too long to type exactly', $problem->getMessage());
        }

        // Given a tolerance, or rounded, it is kept
        Questions::one([...$base, 'prompt' => '{{V}} / 3 is [[{{= V / 3}}]]', 'blanks' => [['kind' => 'number', 'tolerance' => 0.01]]]);
        Questions::one([...$base, 'prompt' => '{{V}} / 3 is [[{{= round(V / 3, 2)}}]]']);

        try {
            Questions::one([...$base, 'prompt' => '{{V}} is [[{{= V > 3}}]]', 'blanks' => [['kind' => 'number']]]);
            $this->fail('Kept.');
        } catch (ExerciseProblem $problem) {
            $this->assertStringContainsString('not a number', $problem->getMessage());
        }
    }

    // ------------------------------------------------------------- Regrade

    public function test_a_blanks_answer_fixed_regrades_past_tries()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [[...self::OHM, 'prompt' => 'V = [[I]] × [[R]], so 2 A through 5 Ω gives [[12]] V.', 'partial' => true]]);
        $tries = [
            $this->handedIn($exercise, User::factory()->create(), ['q-ohm' => ['I', 'R', '10']]),
            $this->handedIn($exercise, User::factory()->create(), ['q-ohm' => ['I', 'x', '12']]),
        ];
        $this->assertSame([2, 2], [$tries[0]->score, $tries[1]->score]);

        // 10, not 12: the first all right, the second one blank less
        $exercise->questions = Questions::clean([[...self::OHM, 'partial' => true]]);
        $exercise->save();
        $preview = Regrade::preview($exercise);
        $this->assertSame(2, $preview['changes']);
        Regrade::apply($exercise, $owner, $preview['key']);

        $this->assertSame([3, 1], [$tries[0]->refresh()->score, $tries[1]->refresh()->score]);
        $this->assertSame(['q-ohm' => ['I', 'R', '10']], $tries[0]->answers);
    }

    // ------------------------------------------------------- Results, sheet

    public function test_results_count_each_blank_and_the_spreadsheet_shows_what_was_typed()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::OHM, ['id' => 'q-tf', 'kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true]]);
        $this->handedIn($exercise, User::factory()->create(['name' => 'Ann']), ['q-ohm' => ['current', 'r', '10'], 'q-tf' => true]);
        $this->handedIn($exercise, User::factory()->create(['name' => 'Ben']), ['q-ohm' => ['V', '', '10.4'], 'q-tf' => false]);
        $this->handedIn($exercise, User::factory()->create(['name' => 'Cal']), ['q-tf' => true]);

        $results = Results::of($exercise);
        $this->assertSame([['right' => 1], ['right' => 1], ['right' => 2]], $results['questions'][0]['blanks']);
        $this->assertArrayNotHasKey('blanks', $results['questions'][1]);

        $rows = array_map(str_getcsv(...), explode("\r\n", Results::csv($exercise)));
        $this->assertSame(['Q1', 'Q1 blanks', 'Q2'], array_slice($rows[0], 10));
        $byName = array_column(array_map(fn (array $row) => [$row[0], array_slice($row, 10)], array_slice($rows, 1)), 1, 0);
        $this->assertSame(['1', 'current ✓ · r ✓ · 10 ✓', '1'], $byName['Ann']);
        $this->assertSame(['0', 'V ✗ · — ✗ · 10.4 ✓', '0'], $byName['Ben']);
        $this->assertSame(['0', '— ✗ · — ✗ · — ✗', '1'], $byName['Cal']);

        // An exercise without blanks has its sheet as it was
        $plain = $this->exercise($owner, [['kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true]]);
        $this->handedIn($plain, $owner, [$plain->questions[0]['id'] => true]);
        $this->assertSame('Q1', explode(',', explode("\r\n", Results::csv($plain))[0])[10]);
        $this->assertArrayNotHasKey('blanks', Results::of($plain)['people'][0]);
    }

    // ---------------------------------------------------------- Shared links

    public function test_done_in_a_shared_note_through_its_shared_link_and_its_folders()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, [self::OHM]);

        // A note's public link: checked, nothing kept
        $token = Str::random(40);
        Note::factory()->for($owner)->create([
            'share_token' => $token,
            'content' => ['type' => 'doc', 'content' => [
                ['type' => 'codeBlock', 'attrs' => ['language' => 'exercise'], 'content' => [['type' => 'text', 'text' => "ref: {$exercise->ref_id}"]]],
            ]],
        ]);
        $at = ['token' => $token, 'exercise' => $exercise];
        $page = $this->getJson(route('notes.public.exercises.show', $at))->assertOk();
        $this->assertStringNotContainsString('current', (string) $page->getContent());
        $this->assertSame('blank', $page->json('questions.0.prompt.content.0.content.1.marks.0.type'));
        $this->postJson(route('notes.public.exercises.check', $at), ['answers' => ['q-ohm' => ['I', 'R', '10']], 'finished' => true])
            ->assertOk()->assertJsonPath('attempt.score', 3)->assertJsonPath('marks.q-ohm.blanks', [true, true, true]);
        $this->assertSame(0, ExerciseAttempt::query()->count());

        // Its own shared link, signed in
        $exercise->forceFill(['share_token' => Str::random(40)])->saveQuietly();
        $doer = User::factory()->create();
        $doing = $this->actingAs($doer)->getJson(route('exercises.public.doing', $exercise->share_token))->assertOk();
        $this->assertStringNotContainsString('current', (string) $doing->getContent());
        $attempt = $this->actingAs($doer)->postJson(route('exercises.public.attempts.store', $exercise->share_token))->assertOk()->json('attempt.id');
        $this->actingAs($doer)->putJson(route('exercises.public.attempts.answer', [$exercise->share_token, $attempt, 'q-ohm']), ['answer' => ['I', 'R', '11']])
            ->assertOk()->assertJsonPath('blanks', [true, true, false]);

        // A folder's link, to a guest
        $folder = new ExerciseFolder(['name' => 'Physics']);
        $folder->ownedBy($owner, $owner)->save();
        $exercise->forceFill(['folder_id' => $folder->id])->saveQuietly();
        $folderToken = (string) $this->actingAs($owner)->postJson(route('exercise-folders.share.store', $folder))->assertOk()->json('url');
        $folderToken = (string) Str::afterLast($folderToken, '/');
        auth()->logout();
        $page = $this->get(route('exercises.public', "{$folderToken}-{$exercise->ref_id}"))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('exercises/Shared')
                ->where('doing.questions.0.kind', 'blanks')
                ->where('doing.questions.0.blanks.2.kind', 'number'));
        $this->assertStringNotContainsString('current', (string) $page->getContent());
    }

    // ------------------------------------------------------------------ MCP

    public function test_written_and_fixed_by_mcp_and_read_without_answers_by_a_viewer()
    {
        $teacher = User::factory()->create();
        $student = User::factory()->create();
        $project = Project::factory()->create(['name' => 'Physics']);
        $project->members()->attach($teacher, ['role' => Project::OWNER]);
        $project->members()->attach($student, ['role' => Project::VIEWER]);

        UserServer::actingAs($teacher)->tool(CreateExercise::class, [
            'title' => 'Ohm', 'project' => 'Physics',
            'questions' => [[
                'kind' => 'blanks', 'prompt' => 'V = [[I | current]] × [[R]], so 2 A through 5 Ω gives [[10]] V.',
                'blanks' => [['kind' => 'text'], ['kind' => 'text'], ['kind' => 'number', 'tolerance' => 0.1, 'unit' => 'V']], 'partial' => true,
            ]],
        ])->assertOk();

        $exercise = $project->exercises()->sole();
        $id = $exercise->questions[0]['id'];
        $this->assertSame('number', $exercise->questions[0]['blanks'][2]['kind']);
        $this->assertSame(['each' => null], $exercise->questions[0]['partial']);

        UserServer::actingAs($teacher)->tool(UpdateExercise::class, [
            'ref_id' => $exercise->ref_id, 'project' => 'Physics',
            'replace' => [['id' => $id, 'kind' => 'blanks', 'prompt' => 'V = [[I]] × [[R]] gives [[12]] V.']],
        ])->assertOk();
        $this->assertSame(['I', 'R', '12'], Questions::rightAnswer($exercise->refresh()->questions[0]));

        UserServer::actingAs($teacher)->tool(CreateExercise::class, ['title' => 'Bad', 'questions' => [['kind' => 'blanks', 'prompt' => 'None here']]])
            ->assertHasErrors(['Question 1: it has no blanks']);

        UserServer::actingAs($student)->tool(GetExercise::class, ['ref_id' => $exercise->ref_id, 'project' => 'Physics'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('answers_included', false)
                ->where('questions.0.prompt', 'V = \_\_(1)\_\_ × \_\_(2)\_\_ gives \_\_(3)\_\_ V.')
                ->where('questions.0.blanks', [['kind' => 'text'], ['kind' => 'text'], ['kind' => 'number']])
                ->etc());
    }

    // ------------------------------------------------------ The kinds before

    public function test_the_kinds_before_it_ask_and_mark_as_they_did()
    {
        $questions = Questions::clean([
            ['id' => 'q-one', 'kind' => 'choice', 'prompt' => 'One [[x]]', 'options' => [['id' => 'o-a', 'text' => 'A', 'right' => true], ['id' => 'o-b', 'text' => 'B']]],
            ['id' => 'q-many', 'kind' => 'choices', 'prompt' => 'Many', 'points' => 3, 'options' => [['id' => 'm-a', 'text' => 'A', 'right' => true], ['id' => 'm-b', 'text' => 'B']], 'partial' => ['penalty' => 1]],
            ['id' => 'q-tf', 'kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true],
            ['id' => 'q-num', 'kind' => 'number', 'prompt' => 'Ten?', 'answer' => 10, 'unit' => 'V', 'tolerance' => 1],
            ['id' => 'q-text', 'kind' => 'text', 'prompt' => 'Ohm?', 'accepted' => ['Ohm']],
            ['id' => 'q-order', 'kind' => 'order', 'prompt' => 'Order', 'items' => [['id' => 'i-1', 'text' => 'One'], ['id' => 'i-2', 'text' => 'Two']]],
            ['id' => 'q-match', 'kind' => 'match', 'prompt' => 'Match', 'partial' => true, 'pairs' => [['id' => 'p-1', 'left' => 'L1', 'right' => 'R1', 'rid' => 'r-1'], ['id' => 'p-2', 'left' => 'L2', 'right' => 'R2', 'rid' => 'r-2']]],
            ['id' => 'q-written', 'kind' => 'written', 'prompt' => 'Why?', 'answer' => 'Because.'],
        ]);

        foreach ($questions as $question) {
            // Nothing new kept on them
            $this->assertArrayNotHasKey('blanks', $question);
            $this->assertArrayNotHasKey('blanks', Questions::shown($question, 1, false));

            // What a page sends back as what it was showing is the mark it always was
            $this->assertSame(substr(hash('sha256', (string) json_encode([
                $question['kind'], $question['prompt'], $question['unit'] ?? '',
                self::sorted($question['options'] ?? [], 'id', 'text'), self::sorted($question['items'] ?? [], 'id', 'text'),
                self::sorted($question['pairs'] ?? [], 'id', 'left'), self::sorted($question['pairs'] ?? [], 'rid', 'right'),
            ])), 0, 16), Questions::asked($question), $question['id']);
        }

        // A prompt with [[ ]] in it is words, as it was, in every other kind
        $this->assertSame('One [[x]]', $questions[0]['prompt']);
        $this->assertSame(['right' => false, 'points' => 2], Marking::mark($questions[1], ['m-a', 'm-b']));
        $this->assertSame(['right' => true, 'points' => 1], Marking::mark($questions[3], '10.8 V'));
        $this->assertSame(['right' => false, 'points' => 0.5], Marking::mark($questions[6], ['p-1' => 'r-1', 'p-2' => 'r-1']));
    }

    /** @return list<string> */
    private static function sorted(array $list, string ...$fields): array
    {
        $read = array_map(fn (array $one) => implode(':', array_map(fn (string $field) => (string) $one[$field], $fields)), $list);
        sort($read);

        return $read;
    }
}
