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

"pins": a board's pin by part and pin, "U1.D9", to "high" (5 V on an Uno; 3.3 V on an ESP32, whose
pins are "U2.GPIO4" or "U2.4"), "low" (0 V), "input" (driving nothing), "pullup" (an input pulled up
inside), or volts -- a share of what it gives HIGH is PWM, as analogWrite gives: 2.5 on an Uno is
half the time on. Pins left out are inputs. An ESP32's GPIO 34 to 39 only read, and more than 3.6 V
on any of its pins (a 5 V sensor) is warned about with the resistors to bring it down. "pressed": push buttons held
down, by name ("SW1") or item id. "knobs": how far each potentiometer is turned, 0 to 1 -- and the slider of a light sensor (how light), a distance sensor (how far) and a soil sensor (how wet, 0 dry to 1 in water). "after":
seconds since it was switched on, every capacitor flat to begin with -- how far each has charged,
and what that does (an LED fading out behind one); left out, as it stands once all is settled.

The answer: each part's "voltage" and "current", an LED's "glow" (0 to 1) and a bulb's (its light
against its rating's: 1 at its volts, more over them), a motor's "speed" (of its full speed, signed
by direction), a transistor's "state" (on, off, part way) and a relay module's (on, off), a battery's volts as they sag across its
own resistance and "lasts" (hours at this draw), and "trouble" -- what is wrong with it, "danger" or
"caution", on one of its pins or the whole part; a potentiometer's "voltage" from end to end and
its "wiper" volts; each wired board pin: "volts" as the sketch drives it (null, an input), "level"
(the volts on it -- what an input reads) and the current it is asked for; and "warnings", said as to someone wiring it -- a motor's start, when it draws several times
its running current for a moment, and a bulb's, cold, ten times, among them. A bulb ("6V 0.1A") is a
filament: its resistance grows as it heats, it glows dull red to warm white with its volts, and over
them it wears out sooner, then blows.

On AC -- an AC adapter ("9V 50Hz", the safe low voltage from a transformer; never the mains) --
it is worked out step by step through each cycle until it settles, and each part read as a meter on
AC reads it, in "ac": "rms" volts, "current" (rms amps), "peak" volts, "mean" volts (what is left
once smoothed) and "ripple" (how far it swings). Parts are held to their rms current and mean heat;
an LED with more than 5 V across it backwards is said, with the diode that guards it. "after" counts
whole cycles. Inductors ("10m", 10 mH) hold back AC by their reactance, 2πfL.

Resistors are only so near their value: ±5% (the gold band) unless their value says "1%". Each
reading carries its "spread" (lowest and highest current and voltage, its resistors anywhere within
that), and what could harm something, or leave an input reading either way, at the edge of their
tolerance is said too ("If R1 is 5% under its 104 Ω (98.8 Ω), as a ±5% resistor may be: ..."), with
a 1% resistor offered when that is enough.

"fixes": what to do about a warning ("problem", word for word), worked out from the circuit and its
parts' records -- "Make R1 560 Ω in place of 100" rather than "a bigger resistor". One that is a
change to the board carries it as "change": its "label" and "edits", each an item's "id" ("item")
and the fields that change of it ("patch"), to send as they are in update-board's "update_items".
Make them and run the bench again to see the warning gone.

"breaks": what this pushes past what it survives -- an LED burnt out, a bulb blown, a resistor
burnt, a backwards electrolytic burst, a transistor failed shorted, an Arduino pin dead ("pin"). Run
on the page, each breaks and stays broken, kept on its item as "broken" (get-board), acting so -- an
LED dark, a transistor's load always on -- until replaced. A broken one is warned about with what
broke it and a "Replace" fix: put the cause right first, or the new one breaks too.
TEXT)]
class GetCircuitBench extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'pins' => $schema->object()->description('Arduino pins by "U1.D9": "high", "low", "input", "pullup", or volts 0 to 5 (PWM).'),
            'pressed' => $schema->array()->items($schema->string())->max(50)->description('Push buttons held down, by name or item id.'),
            'knobs' => $schema->object()->description('Potentiometers by name or item id: how far turned, 0 to 1; a light, distance or soil sensor\'s slider likewise (soil: 0 dry, 1 in water).'),
            'after' => $schema->number()->min(0)->max(3600)->description('Seconds since it was switched on, capacitors flat to begin with. Left out: once settled.'),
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
            'after' => ['nullable', 'numeric', 'between:0,3600'],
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
                (float) ($validated['after'] ?? 0),
            );
        } catch (BoardItemProblem $problem) {
            return Response::error($problem->getMessage());
        }

        return Response::structured([...$this->summary($board), ...$bench]);
    }
}
