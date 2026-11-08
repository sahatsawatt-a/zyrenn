<?php

namespace Tests\Feature;

use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\User;
use App\Support\Exercise\Results;
use App\Support\Exercise\Settings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * How long a try has and the dates it can be done between, kept by the server:
 * nothing on the page can be reloaded or left to gain more time. And the
 * results as a spreadsheet.
 */
class ExerciseWindowTest extends TestCase
{
    use RefreshDatabase;

    private function exercise(User $owner, array $settings): Exercise
    {
        return Exercise::factory()->for($owner)->create(['settings' => $settings]);
    }

    /** The owner, so the student can see it: shared by its link for them. */
    private function doing(Exercise $exercise, User $student): array
    {
        return $this->actingAs($student)->getJson(route('exercises.doing', $exercise))->assertOk()->json();
    }

    public function test_settings_are_kept_in_one_zone_and_within_bounds()
    {
        $rules = Settings::of(['minutes' => 99999, 'opens_at' => '2026-11-20T09:00:00+07:00', 'closes_at' => 'not a date']);

        $this->assertSame(Settings::LONGEST, $rules['minutes']);
        $this->assertSame('2026-11-20T02:00:00+00:00', $rules['opens_at']);
        $this->assertNull($rules['closes_at']);
        $this->assertNull(Settings::of(['minutes' => 0])['minutes']);
    }

    public function test_a_timed_exercise_shows_nothing_until_started_and_the_clock_is_the_servers()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, ['minutes' => 10]);

        // Its writer sees the questions; it asks to be started
        $own = $this->doing($exercise, $owner);
        $this->assertNotEmpty($own['questions']);
        $this->assertTrue($own['window']['must_start']);

        // Starting begins the clock, and hands the questions over
        $started = $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->assertOk()->json();
        $this->assertFalse($started['doing']['window']['must_start']);
        $this->assertEqualsWithDelta(600, $started['doing']['window']['seconds_left'], 5);
        $attempt = ExerciseAttempt::sole();
        $question = $started['doing']['questions'][0];

        // Reloading gains nothing
        $this->travel(6)->minutes();
        $this->assertEqualsWithDelta(240, $this->doing($exercise, $owner)['window']['seconds_left'], 5);

        // Answered in time: kept
        $this->actingAs($owner)->putJson(route('exercises.attempts.answer', [$exercise, $attempt, $question['id']]), ['answer' => $question['options'][0]['id']])->assertOk();

        // Too late: refused, and handed in with what was kept
        $this->travel(5)->minutes();
        $this->actingAs($owner)
            ->putJson(route('exercises.attempts.answer', [$exercise, $attempt, $started['doing']['questions'][1]['id']]), ['answer' => 10])
            ->assertUnprocessable()
            ->assertJsonPath('message', 'Time is up: this try was handed in with the answers kept so far.');
        $this->assertNotNull($attempt->fresh()->finished_at);
        $this->assertCount(2, $attempt->fresh()->marks);
    }

    public function test_a_try_left_past_its_time_is_handed_in_when_next_looked_at()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, ['minutes' => 10]);
        $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->assertOk();

        $this->travel(11)->minutes();
        $doing = $this->doing($exercise, $owner);

        $this->assertNull($doing['attempt']);
        $this->assertTrue($doing['window']['must_start']);
        $this->assertNotNull(ExerciseAttempt::sole()->finished_at);
        $this->assertCount(1, $doing['mine']['attempts']);
    }

    public function test_handing_in_as_time_runs_out_is_still_taken()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, ['minutes' => 10]);
        $started = $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->json();
        $attempt = ExerciseAttempt::sole();
        $question = $started['doing']['questions'][1];

        $this->travel(10)->minutes();
        $this->travel(10)->seconds();
        $this->actingAs($owner)->putJson(route('exercises.attempts.answer', [$exercise, $attempt, $question['id']]), ['answer' => 10])->assertOk();
    }

    public function test_it_cant_be_started_before_it_opens_or_after_it_closes()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, ['opens_at' => now()->addDay()->toIso8601String(), 'closes_at' => now()->addDays(2)->toIso8601String()]);

        $this->assertSame('before', $this->doing($exercise, $owner)['window']['state']);
        $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))
            ->assertUnprocessable()->assertJsonPath('message', 'This exercise hasn’t opened yet.');

        $this->travel(25)->hours();
        $this->assertSame('open', $this->doing($exercise, $owner)['window']['state']);
        $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->assertOk();

        // Closing ends a try still going, whatever its own time
        $this->travel(26)->hours();
        $doing = $this->doing($exercise, $owner);
        $this->assertSame('after', $doing['window']['state']);
        $this->assertNotNull(ExerciseAttempt::sole()->finished_at);
        $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))
            ->assertUnprocessable()->assertJsonPath('message', 'This exercise has closed.');
    }

    public function test_a_try_ends_when_the_exercise_closes_if_that_comes_first()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, ['minutes' => 60, 'closes_at' => now()->addMinutes(5)->toIso8601String()]);

        $started = $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->json();

        $this->assertEqualsWithDelta(300, $started['doing']['window']['seconds_left'], 5);
    }

    public function test_a_guest_sees_no_questions_before_starting_a_timed_one_and_can_start_it()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, ['minutes' => 10]);
        $exercise->forceFill(['share_token' => str_repeat('a', 40)])->saveQuietly();

        $this->get(route('exercises.public', $exercise->share_token))->assertOk()
            ->assertInertia(fn ($page) => $page->has('doing.questions', 0)->where('doing.window.must_start', true));
    }

    public function test_settings_save_through_the_editor_and_an_untimed_exercise_is_as_it_was()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, []);

        $doing = $this->doing($exercise, $owner);
        $this->assertSame('open', $doing['window']['state']);
        $this->assertFalse($doing['window']['must_start']);
        $this->assertNull($doing['window']['seconds_left']);

        $this->actingAs($owner)->patchJson(route('exercises.update', $exercise), [
            'settings' => ['minutes' => 45, 'opens_at' => '2026-11-20T09:00:00+07:00', 'closes_at' => null],
        ])->assertOk();

        $rules = $exercise->fresh()->rules();
        $this->assertSame(45, $rules['minutes']);
        $this->assertSame('2026-11-20T02:00:00+00:00', $rules['opens_at']);
    }

    public function test_results_come_out_as_a_spreadsheet_for_those_who_may_see_them()
    {
        $owner = User::factory()->create(['name' => 'Ada, Lovelace']);
        $exercise = $this->exercise($owner, []);
        $started = $this->actingAs($owner)->postJson(route('exercises.attempts.store', $exercise))->json();
        $attempt = ExerciseAttempt::sole();
        $number = $started['doing']['questions'][1];

        $this->actingAs($owner)->putJson(route('exercises.attempts.answer', [$exercise, $attempt, $number['id']]), ['answer' => 10])->assertOk();
        $this->actingAs($owner)->postJson(route('exercises.attempts.finish', [$exercise, $attempt]))->assertOk();

        $this->actingAs(User::factory()->create())->get(route('exercises.results.csv', $exercise))->assertForbidden();

        $response = $this->actingAs($owner)->get(route('exercises.results.csv', $exercise))->assertOk()
            ->assertHeader('Content-Type', 'text/csv; charset=utf-8');
        $lines = explode("\r\n", substr((string) $response->getContent(), 3));

        $this->assertSame('Name,Email,Guest,Tries,Score,Out of,Percent,Average (%),Passed,"Last handed in",Q1,Q2', str_replace('Last handed in', '"Last handed in"', $lines[0]));
        $this->assertStringStartsWith('"Ada, Lovelace",'.$owner->email.',no,1,', $lines[1]);
        $this->assertStringEndsWith(',0,1', $lines[1]);
    }

    public function test_a_name_typed_as_a_formula_goes_into_the_spreadsheet_as_words()
    {
        $owner = User::factory()->create();
        $exercise = $this->exercise($owner, []);

        (new ExerciseAttempt)->forceFill([
            'exercise_id' => $exercise->id,
            'guest_key' => str_repeat('k', 40),
            'guest_name' => '=HYPERLINK("http://evil","click")',
            'seed' => 1,
            'total' => 2,
            'score' => 0,
            'percent' => 0,
            'passed' => false,
            'marks' => [],
            'started_at' => now(),
            'finished_at' => now(),
        ])->save();

        $this->assertStringContainsString('"\'=HYPERLINK(""http://evil"",""click"")"', Results::csv($exercise));
    }
}
