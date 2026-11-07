<?php

namespace Tests\Feature;

use App\Models\Exercise\Exercise;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * A question's formula as it is typed, worked out on one draw of its values:
 * what it comes to with which values, the same for the same draw, what is
 * wrong in plain words, an "Only when" kept to -- and only for its writer.
 */
class ExerciseFormulaCheckTest extends TestCase
{
    use RefreshDatabase;

    private const VARS = ['V' => ['from' => 2, 'to' => 12, 'step' => 2], 'R' => ['pick' => [4, 8]]];

    private function exercise(User $owner): Exercise
    {
        $exercise = (new Exercise(['title' => 'Ohm']))->ownedBy($owner, $owner);
        $exercise->questions = [];
        $exercise->save();

        return $exercise;
    }

    public function test_a_formula_is_worked_out_on_a_draw_of_its_values()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $this->actingAs($user);

        $one = $this->postJson(route('exercises.formula-check', $exercise), ['expression' => 'V / R', 'vars' => self::VARS])
            ->assertOk()->json();

        $this->assertNull($one['problem']);
        $this->assertMatchesRegularExpression('/^R = (4|8), V = (2|4|6|8|10|12)$/', $one['values']);
        preg_match('/R = (\d+), V = (\d+)/', $one['values'], $drawn);
        $this->assertEquals($drawn[2] / $drawn[1], (float) $one['value']);
        $this->assertSame('sqrt(number)', $one['functions']['sqrt']);

        // The same draw, the same values; a true or false stays one
        $again = $this->postJson(route('exercises.formula-check', $exercise), ['expression' => 'V / R', 'vars' => self::VARS])->json();
        $this->assertSame($one['values'], $again['values']);
        $truth = $this->postJson(route('exercises.formula-check', $exercise), ['expression' => 'V > 1', 'vars' => self::VARS])->json();
        $this->assertTrue($truth['value']);
    }

    public function test_only_when_is_kept_to_and_what_is_wrong_is_said()
    {
        $user = User::factory()->create();
        $exercise = $this->exercise($user);
        $this->actingAs($user);
        $check = fn (array $body) => $this->postJson(route('exercises.formula-check', $exercise), ['vars' => self::VARS, ...$body])->assertOk()->json();

        foreach (range(1, 5) as $draw) {
            $this->assertStringContainsString('V = 12', $check(['expression' => 'V', 'where' => 'V > 10', 'draw' => $draw])['values']);
        }

        $this->assertStringContainsString('No values drawn pass', $check(['expression' => 'V', 'where' => 'V > 100'])['problem']);
        $this->assertStringContainsString('nope', $check(['expression' => 'V * nope'])['problem']);
        $this->assertNotNull($check(['expression' => 'V *'])['problem']);
        $this->assertStringStartsWith('Its values:', $check(['expression' => 'V', 'vars' => ['V' => ['from' => 9, 'to' => 1]]])['problem']);
        $this->assertNull($check(['expression' => ''])['problem']);
    }

    public function test_only_its_writer_may_ask()
    {
        $exercise = $this->exercise(User::factory()->create());

        $this->actingAs(User::factory()->create())
            ->postJson(route('exercises.formula-check', $exercise), ['expression' => 'V', 'vars' => self::VARS])
            ->assertForbidden();
    }
}
