<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\BoardTool;
use App\Models\Board\Board;
use App\Support\Board\BoardItemProblem;
use App\Support\Board\Breadboard;
use App\Support\Live\Collab;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
Run a circuit on its bench, as the Circuits app does: what is built on its breadboard worked out
with its Arduino's pins driven as you say, its buttons held and its knobs turned. Nothing is kept.

"pins": an Arduino pin by part and pin, "U1.D9", to "high" (5 V), "low" (0 V), "input" (driving
nothing), "pullup" (an input pulled up to 5 V), or volts from 0 to 5 -- a share of 5 V is PWM, as
analogWrite gives: 2.5 is half the time on. Pins left out are inputs. "pressed": push buttons held
down, by name ("SW1") or item id. "knobs": how far each potentiometer is turned, 0 to 1.

The answer: each part's "voltage" and "current", an LED's "glow" (0 to 1), a motor's "speed" (of its
full speed, signed by direction), a transistor's "state" (on, off, part way), and "trouble" -- what
is wrong with it, "danger" or "caution", on one of its pins or the whole part; each wired Arduino pin
and the current it is asked for; and "warnings", said as to someone wiring it.
TEXT)]
class GetCircuitBench extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'pins' => $schema->object()->description('Arduino pins by "U1.D9": "high", "low", "input", "pullup", or volts 0 to 5 (PWM).'),
            'pressed' => $schema->array()->items($schema->string())->max(50)->description('Push buttons held down, by name or item id.'),
            'knobs' => $schema->object()->description('Potentiometers by name or item id: how far turned, 0 to 1.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'pins' => ['nullable', 'array', 'max:80'],
            'pins.*' => ['required', function (string $attribute, mixed $value, \Closure $fail) {
                $volts = is_numeric($value) && $value >= 0 && $value <= 5;

                if (! $volts && ! in_array(is_string($value) ? mb_strtolower(trim($value)) : null, Breadboard::DRIVES, true)) {
                    $fail('A pin is "high", "low", "input", "pullup", or volts from 0 to 5.');
                }
            }],
            'pressed' => ['nullable', 'array', 'max:50'],
            'pressed.*' => ['string', 'max:64'],
            'knobs' => ['nullable', 'array', 'max:50'],
            'knobs.*' => ['numeric', 'between:0,1'],
        ]);

        /** @var Board|null $board */
        $board = $this->find($owner, $validated['ref_id']);

        if (! $board) {
            return $this->notFound($validated['ref_id']);
        }

        // Open and being wired: run what everyone has built
        Collab::flush($board);
        $board->refresh();

        $pins = array_map(fn (mixed $drive) => is_numeric($drive) ? (float) $drive : mb_strtolower(trim((string) $drive)), (array) ($validated['pins'] ?? []));

        try {
            $bench = Breadboard::bench(
                array_values(array_filter($board->content['items'] ?? [], 'is_array')),
                $pins,
                array_values($validated['pressed'] ?? []),
                array_map('floatval', (array) ($validated['knobs'] ?? [])),
            );
        } catch (BoardItemProblem $problem) {
            return Response::error($problem->getMessage());
        }

        return Response::structured([...$this->summary($board), ...$bench]);
    }
}
