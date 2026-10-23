<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Arduino sketches compiled for the board simulator (#105) by the `arduino`
 * service, which is faked: the program comes back, or what is wrong by line.
 */
class ArduinoCompileTest extends TestCase
{
    use RefreshDatabase;

    // Its first line blank, as the lines the compiler's errors give count it
    private const BLINK = "\nvoid setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, !digitalRead(13)); delay(500); }\n";

    public function test_a_sketch_comes_back_as_its_program()
    {
        config(['services.arduino.url' => 'http://arduino:3000']);
        Http::fake(['arduino:3000/compile' => Http::response(['hex' => ":00000001FF\n", 'flash' => 924, 'ram' => 9, 'ms' => 812])]);

        $this->actingAs(User::factory()->create())
            ->postJson(route('arduino.compile'), ['sketch' => self::BLINK])
            ->assertOk()
            ->assertExactJson(['hex' => ":00000001FF\n"]);

        Http::assertSent(fn (Request $request) => $request->url() === 'http://arduino:3000/compile'
            && json_decode($request->body(), true) === ['sketch' => self::BLINK]);
    }

    public function test_what_is_wrong_comes_back_by_the_sketchs_own_line()
    {
        config(['services.arduino.url' => 'http://arduino:3000']);
        Http::fake(['arduino:3000/compile' => Http::response(['errors' => [
            ['line' => 2, 'message' => "'digitalWrit' was not declared in this scope"],
            ['line' => 0, 'message' => "undefined reference to 'foo()'"],
        ], 'ms' => 640])]);

        $this->actingAs(User::factory()->create())
            ->postJson(route('arduino.compile'), ['sketch' => "void setup() {}\nvoid loop() { digitalWrit(13, 1); }\n"])
            ->assertOk()
            ->assertExactJson(['errors' => [
                ['line' => 2, 'message' => "'digitalWrit' was not declared in this scope"],
                ['line' => 0, 'message' => "undefined reference to 'foo()'"],
            ]]);
    }

    public function test_it_says_plainly_when_the_compiler_is_not_there()
    {
        $user = User::factory()->create();

        // Not set up on this machine
        $this->actingAs($user)->postJson(route('arduino.compile'), ['sketch' => self::BLINK])
            ->assertStatus(503)
            ->assertJsonPath('message', 'Compiling Arduino sketches is not set up on this machine.');

        // Set up, but its container is not running; then running, but busy with another
        config(['services.arduino.url' => 'http://arduino:3000']);
        Http::fake(['arduino:3000/compile' => Http::sequence()
            ->pushFailedConnection()
            ->push(['error' => 'Another sketch is being compiled; try again in a moment'], 503)]);
        $this->actingAs($user)->postJson(route('arduino.compile'), ['sketch' => self::BLINK])
            ->assertStatus(503)
            ->assertJsonPath('message', 'The Arduino compiler is not running.');
        $this->actingAs($user)->postJson(route('arduino.compile'), ['sketch' => self::BLINK])
            ->assertStatus(503)
            ->assertJsonPath('message', 'Another sketch is being compiled; try again in a moment.');
    }

    public function test_only_people_signed_in_with_a_sketch_of_a_sensible_size()
    {
        config(['services.arduino.url' => 'http://arduino:3000']);
        Http::fake();

        $this->postJson(route('arduino.compile'), ['sketch' => self::BLINK])->assertUnauthorized();

        $user = User::factory()->create();
        $this->actingAs($user)->postJson(route('arduino.compile'), ['sketch' => ''])->assertJsonValidationErrors('sketch');
        $this->actingAs($user)->postJson(route('arduino.compile'), ['sketch' => str_repeat('/', 64 * 1024 + 1)])
            ->assertJsonValidationErrors(['sketch' => 'A sketch can be at most 64 KB.']);

        Http::assertNothingSent();
    }
}
