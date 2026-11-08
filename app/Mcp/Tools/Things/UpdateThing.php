<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Models\Board\Board;
use App\Support\Things\ThingParts;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingSetup;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change a thing: its name, its settings, and what is wired to it -- sending only what changes. Its
parts can be read off a Circuits drawing ("from_circuit": the circuit's ref_id, its board an ESP32 or
an Uno: every part wired to the board's pins, replacing those it had), then "remove" some by name,
"change" some (by name: what is given of their pins and settings goes over theirs) and "add" new
ones. A part is {"name", "kind", "pins", "settings"}; its name is what its readings and moves are
called ({"sensors": {"soil": 41}}, {"set": {"relay": 1}}): a letter, then letters, digits or _.
Kinds and their pins: servo (signal), motor (in1, in2, enable optional; through a driver), relay
(signal), led (signal), output (signal), analog (signal), soil (signal), dht22 (data), hcsr04
(trig, echo), button (signal), i2c (sda, scl), input (signal). Pins as the board names them --
"GPIO4" (or 4) on an ESP32, "D9" or "A0" on an Uno.
Settings, each left out keeps its default: servo "turn" "180"|"360", "min_us" 500, "max_us" 2400,
"frequency" 50; motor/led/output "frequency"; relay/led/output "active" "low"|"high" (a relay is
active-low unless said); led/output "pwm"; analog/soil/input "resolution" 9-12, "attenuation"
"11db"|"6db"|"2.5db"|"0db"; input "analog", "pull" "none"|"up"|"down"; button "pull", "active",
"debounce_ms"; dht22 "module" (a 3-pin board with its own pull-up); hcsr04 "echo_divided" (ECHO
brought down to 3.3 V), "max_cm"; i2c "address" ("0x3C"), "frequency". Every part read takes
"interval_ms", "smoothing" (samples averaged), "unit", "decimals" and "calibration" (two points,
[{"raw": 2900, "value": 0}, {"raw": 1100, "value": 100}]: raw readings made real on the line through
them, held at its ends). Every part driven takes "rest" (where it goes back to: a servo 90, or 0 for
a 360° one) and "most_on" (seconds it may stay on, 3 unless said, at most the thing's "most_on_cap",
10 unless an expert raises it, to 600). The thing's settings: "board" "esp32"|"uno", "most_on_cap".
The answer is the thing as get-thing gives it, with its "checks": what is wired so it won't work
is said, not refused, as a bench being wired is often wrong for a while.
TEXT)]
class UpdateThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'name' => $schema->string()->max(80)->description('A new name for it.'),
            'settings' => $schema->object()->description('Its settings: "board", "most_on_cap".'),
            'from_circuit' => $schema->string()->max(16)->description('A Circuits drawing\'s ref_id: its board\'s wired parts become this thing\'s.'),
            'remove' => $schema->array()->items($schema->string())->description('Parts to take off, by name.'),
            'change' => $schema->array()->items($schema->object())->description('Parts to change, by "name": what is given of "pins" and "settings" goes over theirs; "rename" gives a new name.'),
            'add' => $schema->array()->items($schema->object())->description('New parts: {"name", "kind", "pins", "settings"}.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'name' => ['sometimes', 'string', 'max:80'],
            'settings' => ['sometimes', 'array'],
            'from_circuit' => ['sometimes', 'string', 'max:16'],
            'remove' => ['sometimes', 'array', 'max:'.ThingParts::MOST_PARTS],
            'remove.*' => ['string', 'max:24'],
            'change' => ['sometimes', 'array', 'max:'.ThingParts::MOST_PARTS],
            'change.*' => ['array'],
            'add' => ['sometimes', 'array', 'max:'.ThingParts::MOST_PARTS],
            'add.*' => ['array'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        try {
            $settings = [...$thing->settingsOf(), ...(array) ($validated['settings'] ?? [])];
            $parts = $thing->partsOf();
            $left = null;

            if (isset($validated['from_circuit'])) {
                $circuit = Board::query()->of($owner)->where('kind', Board::CIRCUIT)->where('ref_id', $validated['from_circuit'])->first();

                if ($circuit === null) {
                    return Response::error("Circuit {$validated['from_circuit']} was not found (list-boards, kind circuit).");
                }

                $read = ThingSetup::fromCircuit($circuit, $thing);
                $settings = [...$settings, 'board' => $read['settings']['board']];
                $parts = array_map(fn (array $part) => array_diff_key($part, ['from' => true]), $read['parts']);
                $left = $read['left'];
            }

            // Asked of the list as it is now, each time: one taken off moves those after it
            $byName = function (string $name) use (&$parts): int|false {
                $at = array_search(strtolower($name), array_column($parts, 'name'), true);

                return is_int($at) ? $at : false;
            };

            foreach ($validated['remove'] ?? [] as $name) {
                $at = $byName($name);

                if ($at === false) {
                    return Response::error("It has no part called \"{$name}\".");
                }

                array_splice($parts, $at, 1);
            }

            foreach ($validated['change'] ?? [] as $change) {
                $at = $byName((string) ($change['name'] ?? ''));

                if ($at === false) {
                    return Response::error('It has no part called "'.($change['name'] ?? '').'".');
                }

                $parts[$at] = [
                    ...$parts[$at],
                    ...(isset($change['rename']) ? ['name' => $change['rename']] : []),
                    ...(isset($change['kind']) ? ['kind' => $change['kind']] : []),
                    'pins' => [...($parts[$at]['pins'] ?? []), ...(array) ($change['pins'] ?? [])],
                    'settings' => [...($parts[$at]['settings'] ?? []), ...(array) ($change['settings'] ?? [])],
                ];
            }

            $parts = [...$parts, ...($validated['add'] ?? [])];

            if (isset($validated['name'])) {
                $thing->name = trim($validated['name']);
            }

            ThingSetup::save($thing, array_values($parts), $settings);
        } catch (ThingProblem $problem) {
            return Response::error($problem->getMessage());
        }

        return Response::structured([
            ...$this->described($thing->refresh(), whole: true),
            ...($left !== null ? ['left_out' => $left] : []),
        ]);
    }
}
