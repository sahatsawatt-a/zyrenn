<?php

namespace App\Support\Things;

use App\Jobs\EndThingTestStep;
use App\Models\Thing\Thing;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * A guided test for each of a thing's parts (#171): it says what to do --
 * "turn it end to end", "your hand at 10 cm, then 30" -- and checks what
 * the thing then says; an output is moved by the board's own test (the
 * sketch Zyrenn makes: {"test": "<part>"}), time-limited and ending at
 * rest. A failure says its likely cause, as found on the owner's bench.
 *
 * A test is steps, each with how long it has. What the thing says while
 * one is running is heard (ThingBrokerController::heard), and a step that
 * has seen what it needs ends at once; one whose time is up is ended by a
 * job (EndThingTestStep), so nothing waits. Kept on the thing, in
 * settings.tests: the one running, if any, the parts still to test after
 * it, and its runs, newest first. A soil sensor's dry and wet readings
 * become its calibration.
 */
final class ThingTests
{
    /** The runs kept, newest first. */
    public const KEPT = 40;

    /** How long a board has to say it has begun an output's test, s. */
    public const BEGIN_WITHIN = 3;

    /** The readings kept of a step, the latest. */
    private const MOST_SEEN = 120;

    /**
     * What a part's test is, step by step: what to do, how long it has, and
     * whether the board moves it.
     *
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @return array{steps: list<array{key: string, say: string, seconds: int}>, moves: bool, water: bool}
     */
    public static function planOf(array $part): array
    {
        $s = $part['settings'];
        $moves = (bool) (ThingParts::KINDS[$part['kind']]['out'] ?? false);
        $step = fn (string $key, string $say, int $seconds) => compact('key', 'say', 'seconds');

        $steps = match ($part['kind']) {
            'analog' => [$step('turn', 'Turn it to one end and hold it there a moment, then all the way to the other end.', 12)],
            'input' => ($s['analog'] ?? false)
                ? [$step('turn', 'Take it from one end of its range to the other.', 12)]
                : [$step('change', 'Change it: press, switch or trigger it, then let it go.', 10)],
            'button' => [$step('press', 'Press it, then let go.', 10)],
            'soil' => [
                $step('dry', 'Hold it in the air, dry.', 6),
                $step('wet', 'Now put it in water, up to its line.', 10),
            ],
            'dht22' => [$step('read', 'Leave it be: it should give a reading within 5 s.', 6)],
            'hcsr04' => [
                $step('near', 'Hold your hand flat 10 cm above it.', 8),
                $step('far', 'Now 30 cm above it.', 8),
            ],
            'servo' => ($s['turn'] ?? '180') === '360'
                ? [$step('move', 'It turns for 3 s, then stops.', 6)]
                : [$step('move', 'It goes to 45°, then 135°, 3 s each, then back to rest.', 9)],
            'motor' => [$step('move', 'It runs at half speed for 3 s, then stops.', 6)],
            'relay' => [$step('move', 'It clicks on for 2 s, then off.', 5)],
            'led', 'output' => [$step('move', 'It comes on for 2 s, then goes off.', 5)],
            'i2c' => [$step('move', 'Its address is asked whether anything answers there.', 4)],
            default => [],
        };

        return [
            'steps' => $steps,
            'moves' => $moves,
            // Water is involved: asked first whatever moves it
            'water' => $moves && (bool) preg_match('/pump|water|valve|spray|mist/i', $part['name'].' '.($s['unit'] ?? '')),
        ];
    }

    /**
     * Tests begun: these parts, one after another (all of them when none
     * named). Moving one needs `ready`: what it moves is clear, and with
     * water, its outlet somewhere to go.
     *
     * @param  list<string>  $names
     * @return array<string, mixed> the run begun
     *
     * @throws ThingProblem
     */
    public static function start(Thing $thing, array $names, ?User $by, bool $ready): array
    {
        $parts = collect($thing->partsOf())->keyBy('name');
        $names = $names === [] ? $parts->keys()->all() : array_values(array_unique($names));

        if ($names === []) {
            throw new ThingProblem('It has nothing wired to it to test: add its parts on Wired to it first.');
        }

        foreach ($names as $name) {
            $part = $parts->get($name);

            if ($part === null) {
                throw new ThingProblem("It has no part called \"{$name}\".");
            }

            $plan = self::planOf($part);

            if ($plan['moves'] && ! $ready) {
                throw new ThingProblem($plan['water']
                    ? "Testing \"{$name}\" runs it, and water is involved: put its outlet in a pot or a cup, then say it is ready."
                    : "Testing \"{$name}\" moves it: make sure it is clear of hands and things, then say it is ready.");
            }
        }

        if (! $thing->online) {
            throw new ThingProblem('It isn\'t on: plug it in, and check its Wi-Fi with status in its serial monitor.');
        }

        return self::locked($thing, function (array $tests) use ($thing, $names, $by) {
            if ($tests['running'] !== null) {
                throw new ThingProblem('A test of "'.$tests['running']['part'].'" is running: wait for it, or stop it.');
            }

            $tests['running'] = self::begin($thing, $names[0], $by?->id);
            $tests['next'] = array_slice($names, 1);

            return [$tests, $tests['running']];
        });
    }

    /**
     * Something the thing said, heard by a test running on it: kept, and a
     * step with what it needs ended at once.
     *
     * @param  array<string, mixed>  $message
     */
    public static function heard(Thing $thing, array $message): void
    {
        $settings = $thing->getAttribute('settings');

        // Most of what it says comes while nothing is being tested: nothing locked for that
        if (! is_array($settings) || empty($settings['tests']['running'])) {
            return;
        }

        self::locked($thing, function (array $tests) use ($thing, $message) {
            $run = $tests['running'];

            if ($run === null) {
                return [$tests, null];
            }

            $part = self::partOf($thing, $run['part']);
            $run = self::hear($run, $part, $message);
            [$run, $done] = self::judge($run, $part, false);
            $tests['running'] = $run;

            return [$done ? self::advance($thing, $tests, $run) : $tests, null];
        });
    }

    /**
     * A step's time up (EndThingTestStep): ended, as it stands, unless it
     * ended already.
     */
    public static function timeUp(Thing $thing, string $id, int $step): void
    {
        self::locked($thing, function (array $tests) use ($thing, $id, $step) {
            $run = $tests['running'];

            if ($run === null || $run['id'] !== $id || $run['step'] !== $step) {
                return [$tests, null];
            }

            $part = self::partOf($thing, $run['part']);
            [$run] = self::judge($run, $part, true);
            $tests['running'] = $run;

            return [self::advance($thing, $tests, $run), null];
        });
    }

    /** The test running stopped, and those after it let go; everything rested. */
    public static function stop(Thing $thing): void
    {
        self::locked($thing, function (array $tests) {
            if ($tests['running'] !== null) {
                $run = [...$tests['running'], 'state' => 'stopped', 'said' => 'Stopped.', 'ended_at' => now()->toIso8601String()];
                $tests['running'] = null;
                $tests['next'] = [];
                $tests['runs'] = array_slice([$run, ...$tests['runs']], 0, self::KEPT);
            }

            return [$tests, null];
        });

        self::tell($thing, ['stop' => true], must: false);
    }

    /**
     * What is kept of its tests: the one running, the parts still to test,
     * each part's last result, and its runs, newest first.
     *
     * @return array{running: array<string, mixed>|null, next: list<string>, last: array<string, array<string, mixed>>, runs: list<array<string, mixed>>}
     */
    public static function of(Thing $thing): array
    {
        $tests = self::kept($thing);
        $last = [];

        foreach ($tests['runs'] as $run) {
            $last[$run['part']] ??= $run;
        }

        return [...$tests, 'last' => $last];
    }

    // ------------------------------------------------------------- Within

    /**
     * @return array<string, mixed>
     */
    private static function begin(Thing $thing, string $name, ?int $by): array
    {
        $part = self::partOf($thing, $name);
        $plan = self::planOf($part);
        $run = [
            'id' => Str::lower(Str::random(10)),
            'part' => $name,
            'kind' => $part['kind'],
            'state' => 'running',
            'step' => 0,
            'steps' => $plan['steps'],
            'until' => now()->addSeconds($plan['steps'][0]['seconds'])->toIso8601String(),
            'moves' => $plan['moves'],
            'started_at' => now()->toIso8601String(),
            'seen' => [],
            'events' => [],
            'by' => $by,
        ];

        if ($plan['moves']) {
            self::tell($thing, ['test' => $name], must: true);
        }

        EndThingTestStep::dispatch($thing->id, $run['id'], 0)->delay(now()->addSeconds($plan['steps'][0]['seconds']));

        return $run;
    }

    /**
     * What it said that this test is looking for, kept by step.
     *
     * @param  array<string, mixed>  $run
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @param  array<string, mixed>  $message
     * @return array<string, mixed>
     */
    private static function hear(array $run, array $part, array $message): array
    {
        $name = $part['name'];
        $key = $run['steps'][$run['step']]['key'];

        if (isset($message['event'])) {
            if (($message['part'] ?? null) === $name || $message['event'] === 'stopped') {
                $run['events'][] = (string) $message['event'];
            }

            return $run;
        }

        $sensors = is_array($message['sensors'] ?? null) ? $message['sensors'] : [];
        $value = $part['kind'] === 'dht22'
            ? (isset($sensors["{$name}_temp"]) ? ['temp' => $sensors["{$name}_temp"], 'humidity' => $sensors["{$name}_humidity"] ?? null] : null)
            : ($run['moves'] ? ($message['joints'][$name] ?? null) : ($sensors[$name] ?? null));

        // Every other part's readings too, to tell a power dip from a loose wire
        $run['others'] = array_values(array_filter($sensors, 'is_numeric'));

        if ($value !== null) {
            $run['seen'][$key] = array_slice([...($run['seen'][$key] ?? []), $value], -self::MOST_SEEN);
        }

        return $run;
    }

    /**
     * Whether the step running has what it needs; at its time's end, it
     * passes or fails as it stands.
     *
     * @param  array<string, mixed>  $run
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @return array{0: array<string, mixed>, 1: bool} the run, and whether the step is done
     */
    private static function judge(array $run, array $part, bool $timeUp): array
    {
        $key = $run['steps'][$run['step']]['key'];
        $seen = array_values(array_filter($run['seen'][$key] ?? [], fn (mixed $value) => is_numeric($value) || is_array($value)));
        $numbers = array_values(array_map('floatval', array_filter($seen, 'is_numeric')));
        $s = $part['settings'];
        $passed = null;
        $values = [];

        switch ($part['kind']) {
            case 'analog':
            case 'input':
                if ($key === 'change') {
                    $values = ['seen' => array_values(array_unique(array_map(fn (float $n) => $n > 0 ? 1 : 0, $numbers)))];
                    $passed = count($values['seen']) === 2 ?: null;
                    break;
                }

                $full = $part['kind'] === 'analog' || ($s['resolution'] ?? null) ? (2 ** (int) ($s['resolution'] ?? 12)) - 1 : 1023;
                $values = $numbers ? ['lowest' => min($numbers), 'highest' => max($numbers), 'full' => $full] : [];
                // Not yet, rather than failed, until its time is up
                $passed = $numbers && max($numbers) - min($numbers) >= 0.6 * $full ?: null;
                break;
            case 'button':
                $values = ['pressed' => in_array(1.0, $numbers, true), 'let_go' => in_array(0.0, $numbers, true)];
                $passed = $values['pressed'] && $values['let_go'] ?: null;
                break;
            case 'soil':
                // Each step's middle reading; passed at the end of its time, once it has settled
                $reading = self::middle($numbers);
                $values = $numbers ? ['reading' => $reading] : [];
                $passed = $timeUp ? count($numbers) >= 2 : null;

                if ($key === 'wet' && $passed) {
                    $dry = self::middle(array_values(array_map('floatval', array_filter($run['seen']['dry'] ?? [], 'is_numeric'))));
                    $passed = abs($dry - $reading) >= 300;
                    $values['dry'] = $dry;
                }

                break;
            case 'dht22':
                $good = array_values(array_filter($seen, fn (mixed $value) => is_array($value)
                    && is_numeric($value['temp'] ?? null) && $value['temp'] >= -40 && $value['temp'] <= 80
                    && is_numeric($value['humidity'] ?? null) && $value['humidity'] >= 0 && $value['humidity'] <= 100));
                $values = $good ? end($good) : [];
                $passed = $good !== [] ?: null;
                break;
            case 'hcsr04':
                [$low, $high] = $key === 'near' ? [5, 16] : [22, 40];
                $within = array_values(array_filter($numbers, fn (float $cm) => $cm >= $low && $cm <= $high));
                $values = ['cm' => $within ? end($within) : ($numbers ? end($numbers) : null)];
                $passed = $within !== [] ?: null;
                break;
            default:
                // An output, by the board's own test: begun, then done
                $events = $run['events'];
                $values = ['said' => $events, 'at' => array_values(array_unique($numbers))];
                $passed = in_array('not answering', $events, true) || in_array('no such part', $events, true)
                    ? false
                    : (in_array('tested', $events, true) ? true : null);
        }

        $run['values'][$key] = $values;

        if ($passed === true) {
            return [$run, true];
        }

        // A board that hasn't begun an output's test by now never will
        $late = $run['moves'] && $run['events'] === [] && now()->greaterThan(Carbon::parse($run['started_at'])->addSeconds(self::BEGIN_WITHIN));

        if ($passed === false || $timeUp || $late) {
            $run['failed'] = self::cause($run, $part, $key, $numbers, $late && ! $timeUp);

            return [$run, true];
        }

        return [$run, false];
    }

    /**
     * The step done: the next of this test begun, or this test ended and
     * the next part's begun.
     *
     * @param  array<string, mixed>  $tests
     * @param  array<string, mixed>  $run
     * @return array<string, mixed>
     */
    private static function advance(Thing $thing, array $tests, array $run): array
    {
        if (! isset($run['failed']) && count($run['steps']) > $run['step'] + 1) {
            $run['step']++;
            $seconds = $run['steps'][$run['step']]['seconds'];
            $run['until'] = now()->addSeconds($seconds)->toIso8601String();
            EndThingTestStep::dispatch($thing->id, $run['id'], $run['step'])->delay(now()->addSeconds($seconds));
            $tests['running'] = $run;

            return $tests;
        }

        $part = self::partOf($thing, $run['part']);
        $run = [
            ...array_diff_key($run, ['until' => true, 'others' => true]),
            'state' => isset($run['failed']) ? 'failed' : 'passed',
            'said' => $run['failed'] ?? self::passedSaid($run, $part),
            'ended_at' => now()->toIso8601String(),
        ];
        unset($run['failed']);

        if ($run['moves']) {
            // Belt and braces: whatever it was doing, at rest now
            self::tell($thing, ['stop' => true], must: false);
        }

        if ($run['state'] === 'passed' && $part['kind'] === 'soil') {
            self::calibrate($thing, $part, $run);
        }

        $tests['runs'] = array_slice([$run, ...$tests['runs']], 0, self::KEPT);
        $tests['running'] = null;

        if ($tests['next'] !== []) {
            $name = array_shift($tests['next']);
            $tests['running'] = self::begin($thing, $name, $run['by']);
        }

        return $tests;
    }

    /**
     * Its likely cause, as found on the bench.
     *
     * @param  array<string, mixed>  $run
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @param  list<float>  $numbers
     */
    private static function cause(array $run, array $part, string $key, array $numbers, bool $late): string
    {
        $pin = implode(', ', array_map(fn (string $slot, string $pin) => "{$slot} on {$pin}", array_keys($part['pins']), $part['pins']));

        if ($run['moves']) {
            if ($late || $run['events'] === []) {
                return 'The board didn\'t take the test: is it running its program from the Program tab? (Set up puts it on.)';
            }

            if (in_array('no such part', $run['events'], true)) {
                return 'Its program doesn\'t know this part yet: Set up again on the Program tab, so it has its parts as they are now.';
            }

            if ($part['kind'] === 'i2c') {
                return "Nothing answers at its address: check its SDA and SCL wires ({$pin}), its power, and its address.";
            }

            return 'It began but didn\'t say it was done: the board may have restarted. If the servo kept turning, it\'s a 360° one: set its turn to 360 on Wired to it.';
        }

        if ($numbers === []) {
            return "No reading from it: check its 3V3, GND and signal wires ({$pin}).";
        }

        $others = $run['others'] ?? [];

        $loudest = array_reduce($others, fn (float $most, mixed $value) => max($most, abs((float) $value)), 0.0);

        if (max($numbers) == 0.0 && $others !== [] && $loudest == 0.0) {
            return 'It reads 0, and so does everything else: the power dipped. Check for a short between 3V3 and GND.';
        }

        return match ($part['kind']) {
            'analog', 'input' => $key === 'change'
                ? 'It never changed: check it is on the pin it says, and its pull-up or pull-down.'
                : 'It didn\'t go far enough: turn it all the way to each end. If it still doesn\'t, its attenuation may be too low (Expert settings).',
            'button' => 'It wasn\'t seen pressed and let go: check its wires, and whether it is active low or high.',
            'soil' => $key === 'wet'
                ? 'It read about the same in water as in the air: put it in deeper, or check its signal wire.'
                : 'It gave too few readings: check its wires.',
            'hcsr04' => ($part['settings']['echo_divided'] ?? false)
                ? "It didn't see your hand at ".($key === 'near' ? '10' : '30').' cm: hold it flat and still above it, and check its trig and echo wires.'
                : 'Its echo goes straight into a GPIO: add the divider (two resistors), then tick Echo divided on Wired to it.',
            'dht22' => ($part['settings']['module'] ?? false)
                ? 'No reading in range: check its wires, and give it 2 s between readings.'
                : 'No reading in range: a bare DHT22 needs a 10 kΩ pull-up from its data pin to 3V3.',
            default => 'It didn\'t pass.',
        };
    }

    /**
     * @param  array<string, mixed>  $run
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     */
    private static function passedSaid(array $run, array $part): string
    {
        $v = $run['values'] ?? [];

        return match ($part['kind']) {
            'analog', 'input' => isset($v['turn']) ? "It went from {$v['turn']['lowest']} to {$v['turn']['highest']}." : 'It changed.',
            'button' => 'It was seen pressed and let go.',
            'soil' => "Dry it read {$v['wet']['dry']}, in water {$v['wet']['reading']}: kept as its calibration.",
            'dht22' => "It read {$v['read']['temp']} °C, {$v['read']['humidity']} %.",
            'hcsr04' => "It saw your hand at {$v['near']['cm']} cm, then {$v['far']['cm']} cm.",
            default => 'The board did its test and put it back at rest.',
        };
    }

    /**
     * A soil sensor's dry and wet readings kept as its calibration: dry is
     * 0 %, in water 100 %.
     *
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @param  array<string, mixed>  $run
     */
    private static function calibrate(Thing $thing, array $part, array $run): void
    {
        $dry = (int) round($run['values']['wet']['dry']);
        $wet = (int) round($run['values']['wet']['reading']);
        $parts = array_map(fn (array $each) => $each['name'] === $part['name']
            ? [...$each, 'settings' => [...$each['settings'], 'calibration' => [['raw' => $dry, 'value' => 0], ['raw' => $wet, 'value' => 100]]]]
            : $each, $thing->partsOf());

        $thing->forceFill(['parts' => ThingParts::clean($parts, $thing->settingsOf(), fn (string $problem) => throw new ThingProblem($problem))]);
    }

    /**
     * Something told to the thing; when it must get there and can't, said.
     *
     * @param  array<string, mixed>  $message
     *
     * @throws ThingProblem
     */
    private static function tell(Thing $thing, array $message, bool $must): void
    {
        try {
            Broker::publish($thing, $message);
        } catch (ThingUnreached $problem) {
            if ($must) {
                throw new ThingProblem($problem->getMessage());
            }
        }
    }

    /** @param  list<float>  $numbers */
    private static function middle(array $numbers): float
    {
        sort($numbers);

        return $numbers === [] ? 0.0 : $numbers[intdiv(count($numbers), 2)];
    }

    /**
     * @return array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}
     */
    private static function partOf(Thing $thing, string $name): array
    {
        foreach ($thing->partsOf() as $part) {
            if ($part['name'] === $name) {
                return $part;
            }
        }

        throw new ThingProblem("It has no part called \"{$name}\" any more.");
    }

    /**
     * @return array{running: array<string, mixed>|null, next: list<string>, runs: list<array<string, mixed>>}
     */
    private static function kept(Thing $thing): array
    {
        $settings = $thing->getAttribute('settings');
        $tests = is_array($settings) && is_array($settings['tests'] ?? null) ? $settings['tests'] : [];

        return [
            'running' => is_array($tests['running'] ?? null) ? $tests['running'] : null,
            'next' => array_values(array_filter((array) ($tests['next'] ?? []), 'is_string')),
            'runs' => array_values(array_filter((array) ($tests['runs'] ?? []), 'is_array')),
        ];
    }

    /**
     * Its tests changed with the thing held, so what it hears and a step's
     * time up don't cross.
     *
     * @template T
     *
     * @param  callable(array{running: array<string, mixed>|null, next: list<string>, runs: list<array<string, mixed>>}): array{0: array<string, mixed>, 1: T}  $change
     * @return T
     */
    private static function locked(Thing $thing, callable $change): mixed
    {
        return DB::transaction(function () use ($thing, $change) {
            $held = Thing::query()->whereKey($thing->getKey())->lockForUpdate()->firstOrFail();
            [$tests, $answer] = $change(self::kept($held));
            $settings = $held->getAttribute('settings');
            $held->forceFill(['settings' => [...(is_array($settings) ? $settings : []), 'tests' => $tests]]);

            // A soil sensor's calibration, set on the thing given
            if ($thing->isDirty('parts')) {
                $held->forceFill(['parts' => $thing->getAttribute('parts')]);
            }

            $held->save();
            $thing->setRawAttributes($held->getAttributes(), true);

            return $answer;
        });
    }
}
