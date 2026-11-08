<?php

namespace App\Support\Things;

/**
 * What is wired to a thing (#168): each part by its kind -- a servo, a relay,
 * a sensor -- on its pins, with the settings its kind takes, down to an
 * expert's (PWM frequency and pulse range, ADC resolution and attenuation,
 * pull-ups, active-low, reading interval and smoothing, rest value, the most
 * time an output may stay on, calibration, unit and decimals). Kept on the
 * thing as given, checked: what it can't be is refused; what is wired so it
 * won't work -- an input-only pin driven, two parts on one pin, an ADC2 pin
 * read with Wi-Fi on, a 5 V echo straight into a 3.3 V pin -- is said, as
 * the circuit bench says it, and kept anyway: a bench being wired is often
 * wrong for a while.
 *
 * A part: {"name": "soil", "kind": "soil", "pins": {"signal": "GPIO34"},
 *          "settings": {"unit": "%", "calibration": [{"raw": 2900, "value": 0}, ...]}}
 * Its name is what its readings and its moves are called in the thing's
 * messages ({"sensors": {"soil": 41}}, {"set": {"relay": 1}}).
 */
final class ThingParts
{
    /** The boards a thing can be. */
    public const BOARDS = ['esp32', 'uno'];

    public const MOST_PARTS = 24;

    /** How long an output may stay on unless its part says less, s ... */
    public const ON_FOR = 3;

    /** ...and the most any may, unless an expert raises the thing's cap. */
    public const ON_CAP = 10;

    /** The highest an expert may raise that cap to, s. */
    public const MOST_CAP = 600;

    /**
     * Each kind: its pins (a "?" after one: it may be left out), whether it
     * is driven (an output) or read, whether it reads volts (an ADC), and its
     * settings -- [kind, default, low, high] for a number, a list of words
     * for a choice, "bool", "text" or "calibration".
     */
    public const KINDS = [
        'servo' => [
            'label' => 'Servo', 'pins' => ['signal'], 'out' => true,
            'settings' => [
                'turn' => ['180', '360'],
                'min_us' => ['int', 500, 300, 1000],
                'max_us' => ['int', 2400, 1800, 2800],
                'frequency' => ['int', 50, 40, 400],
            ],
        ],
        'motor' => [
            'label' => 'DC motor through a driver', 'pins' => ['in1', 'in2', 'enable?'], 'out' => true,
            'settings' => ['frequency' => ['int', 1000, 100, 40000]],
        ],
        'relay' => [
            'label' => 'Relay', 'pins' => ['signal'], 'out' => true,
            'settings' => ['active' => ['low', 'high']],
        ],
        'led' => [
            'label' => 'LED', 'pins' => ['signal'], 'out' => true,
            'settings' => ['active' => ['high', 'low'], 'pwm' => 'bool', 'frequency' => ['int', 5000, 100, 40000]],
        ],
        'output' => [
            'label' => 'Output', 'pins' => ['signal'], 'out' => true,
            'settings' => ['active' => ['high', 'low'], 'pwm' => 'bool', 'frequency' => ['int', 1000, 100, 40000]],
        ],
        'analog' => [
            'label' => 'Analog sensor', 'pins' => ['signal'], 'adc' => true,
            'settings' => ['resolution' => ['int', 12, 9, 12], 'attenuation' => ['11db', '6db', '2.5db', '0db']],
        ],
        'soil' => [
            'label' => 'Soil moisture sensor', 'pins' => ['signal'], 'adc' => true,
            'settings' => ['resolution' => ['int', 12, 9, 12], 'attenuation' => ['11db', '6db', '2.5db', '0db']],
            'unit' => '%',
        ],
        'dht22' => [
            'label' => 'DHT22 temperature and humidity', 'pins' => ['data'],
            'settings' => ['module' => 'bool'],
            'interval' => 2000, 'unit' => '°C', 'decimals' => 1,
        ],
        'hcsr04' => [
            'label' => 'HC-SR04 distance', 'pins' => ['trig', 'echo'],
            'settings' => ['echo_divided' => 'bool', 'max_cm' => ['int', 400, 20, 400]],
            'unit' => 'cm', 'decimals' => 1,
        ],
        'button' => [
            'label' => 'Button', 'pins' => ['signal'],
            'settings' => ['pull' => ['up', 'down', 'none'], 'active' => ['low', 'high'], 'debounce_ms' => ['int', 30, 0, 500]],
        ],
        'i2c' => [
            'label' => 'I²C device', 'pins' => ['sda', 'scl'],
            'settings' => ['address' => 'text', 'frequency' => ['int', 100000, 10000, 1000000]],
        ],
        'input' => [
            'label' => 'Input', 'pins' => ['signal'],
            'settings' => ['pull' => ['none', 'up', 'down'], 'analog' => 'bool', 'resolution' => ['int', 12, 9, 12], 'attenuation' => ['11db', '6db', '2.5db', '0db']],
        ],
    ];

    /** Every part read has these; every one driven, the others. */
    private const READ = [
        'interval_ms' => ['int', 500, 50, 60000],
        'smoothing' => ['int', 1, 1, 50],
        'unit' => 'text',
        'decimals' => ['int', 0, 0, 4],
        'calibration' => 'calibration',
    ];

    private const DRIVEN = [
        'rest' => ['number', 0, -1000, 100000],
        'most_on' => ['number', self::ON_FOR, 0.1, self::MOST_CAP],
    ];

    /**
     * The settings a kind takes, its own then those of every part read or
     * driven, for a form: [kind, default, low, high], a choice's words, or
     * "bool", "text", "calibration".
     *
     * @param  array<string, mixed>  $def
     * @return array<string, mixed>
     */
    public static function schemaOf(array $def): array
    {
        $schema = [...$def['settings'], ...(($def['out'] ?? false) ? self::DRIVEN : self::READ)];

        foreach (['interval_ms' => 'interval', 'decimals' => 'decimals'] as $key => $own) {
            if (isset($def[$own], $schema[$key])) {
                $schema[$key][1] = $def[$own];
            }
        }

        return $schema;
    }

    // ---------------------------------------------------------------- Boards

    /**
     * A board's pins, by name: what each can be.
     *
     * @return array<string, array{in_only?: true, adc?: 1|2, strapping?: true, serial?: true, pwm?: true, dac?: true}>
     */
    public static function pins(string $board): array
    {
        if ($board === 'uno') {
            $pins = [];

            foreach (range(0, 13) as $n) {
                $pins["D{$n}"] = [
                    ...(in_array($n, [3, 5, 6, 9, 10, 11], true) ? ['pwm' => true] : []),
                    ...(in_array($n, [0, 1], true) ? ['serial' => true] : []),
                ];
            }

            foreach (range(0, 5) as $n) {
                $pins["A{$n}"] = ['adc' => 1];
            }

            return $pins;
        }

        // ESP32 DevKit (30 pins): GPIO 6 to 11 are its flash, not on the header
        $pins = [];

        foreach ([0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39] as $n) {
            $pins["GPIO{$n}"] = array_filter([
                'in_only' => in_array($n, [34, 35, 36, 39], true) ?: null,
                'adc' => in_array($n, [32, 33, 34, 35, 36, 39], true) ? 1 : (in_array($n, [0, 2, 4, 12, 13, 14, 15, 25, 26, 27], true) ? 2 : null),
                'strapping' => in_array($n, [0, 2, 5, 12, 15], true) ?: null,
                'serial' => in_array($n, [1, 3], true) ?: null,
                'dac' => in_array($n, [25, 26], true) ?: null,
                'pwm' => ! in_array($n, [34, 35, 36, 39], true) ?: null,
            ]);
        }

        return $pins;
    }

    /** A pin as written -- "4", "gpio4", "IO4", "d9", "a0" -- by its board's name for it; null when it has none. */
    public static function pin(string $board, mixed $given): ?string
    {
        $text = strtoupper(trim(is_scalar($given) ? (string) $given : ''));

        if ($text === '') {
            return null;
        }

        $name = $board === 'uno'
            ? (preg_match('/^(?:D)?(\d{1,2})$/', $text, $m) ? 'D'.(int) $m[1] : $text)
            : (preg_match('/^(?:GPIO|IO|G|D)?(\d{1,2})$/', $text, $m) ? 'GPIO'.(int) $m[1] : $text);

        return array_key_exists($name, self::pins($board)) ? $name : null;
    }

    // ---------------------------------------------------------------- Writing

    /**
     * The thing's own settings, checked: its board and the cap on how long an
     * output may stay on.
     *
     * @param  callable(string): never  $say
     * @return array{board: string, most_on_cap: int|float}
     */
    public static function settings(mixed $given, callable $say): array
    {
        $given = is_array($given) ? $given : [];
        $board = $given['board'] ?? 'esp32';

        if (! in_array($board, self::BOARDS, true)) {
            $say('"board" is '.implode(' or ', self::BOARDS).'.');
        }

        return [
            'board' => $board,
            'most_on_cap' => self::number($given['most_on_cap'] ?? self::ON_CAP, 1, self::MOST_CAP, '"most_on_cap"', $say),
        ];
    }

    /**
     * Its parts, checked and kept in one shape, each with every setting its
     * kind takes (the defaults filled in).
     *
     * @param  array{board: string, most_on_cap: int|float}  $settings
     * @param  callable(string): never  $say
     * @return list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>
     */
    public static function clean(mixed $given, array $settings, callable $say): array
    {
        if (! is_array($given) || ! array_is_list($given)) {
            $say('"parts" is a list of parts.');
        }

        if (count($given) > self::MOST_PARTS) {
            $say('a thing has '.self::MOST_PARTS.' parts at the most.');
        }

        $parts = [];
        $names = [];

        foreach ($given as $at => $part) {
            $one = self::one($part, $settings, fn (string $problem) => $say('part '.($at + 1).': '.$problem));

            if (in_array($one['name'], $names, true)) {
                $say("two parts are called \"{$one['name']}\": each needs a name of its own, its readings and moves go by it.");
            }

            $names[] = $one['name'];
            $parts[] = $one;
        }

        return $parts;
    }

    /**
     * @param  array{board: string, most_on_cap: int|float}  $settings
     * @param  callable(string): never  $say
     * @return array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}
     */
    private static function one(mixed $part, array $settings, callable $say): array
    {
        if (! is_array($part)) {
            $say('a part is {"name", "kind", "pins", "settings"}.');
        }

        $kind = $part['kind'] ?? null;

        if (! is_string($kind) || ! isset(self::KINDS[$kind])) {
            $say('"kind" is one of '.implode(', ', array_keys(self::KINDS)).'.');
        }

        $name = is_string($part['name'] ?? null) ? strtolower(trim($part['name'])) : '';

        if (! preg_match('/^[a-z][a-z0-9_]{0,23}$/', $name)) {
            $say('"name" is what its readings and moves are called: a letter, then letters, digits or _, 24 at most ("soil", "servo_a").');
        }

        $def = self::KINDS[$kind];
        $pins = [];

        $extra = array_diff(array_keys(is_array($part['pins'] ?? null) ? $part['pins'] : []), array_map(fn (string $slot) => rtrim($slot, '?'), $def['pins']));

        if ($extra !== []) {
            $say('a '.strtolower($def['label']).' has no "'.implode('", "', $extra).'" pin: its pins are '.implode(', ', array_map(fn (string $slot) => rtrim($slot, '?'), $def['pins'])).'.');
        }

        foreach ($def['pins'] as $slot) {
            $optional = str_ends_with($slot, '?');
            $slot = rtrim($slot, '?');
            $given = $part['pins'][$slot] ?? null;

            if (($given === null || $given === '') && $optional) {
                continue;
            }

            $pin = self::pin($settings['board'], $given);

            if ($given === null || $given === '') {
                $say("its \"{$slot}\" pin is missing: say which pin it is on.");
            }

            if ($pin === null) {
                $say("its \"{$slot}\" pin is none of the ".($settings['board'] === 'uno' ? 'Uno’s (D0–D13, A0–A5)' : 'ESP32’s (GPIO 0–5, 12–39)').'.');
            }

            $pins[$slot] = $pin;
        }

        $given = is_array($part['settings'] ?? null) ? $part['settings'] : [];
        $schema = [...$def['settings'], ...(($def['out'] ?? false) ? self::DRIVEN : self::READ)];
        $kept = [];

        foreach ($schema as $key => $rule) {
            $kept[$key] = self::setting($key, $rule, $given[$key] ?? null, $def, $say);
        }

        foreach (array_diff(array_keys($given), array_keys($schema)) as $unknown) {
            $say('a '.strtolower($def['label'])." has no setting \"{$unknown}\": it takes ".implode(', ', array_keys($schema)).'.');
        }

        // Driven: never longer than the thing lets any output stay on
        if (isset($kept['most_on']) && $kept['most_on'] > $settings['most_on_cap']) {
            $say('"most_on" is '.$kept['most_on'].' s, over this thing’s cap of '.$settings['most_on_cap'].' s: raise "most_on_cap" first.');
        }

        // A servo at rest is still: in the middle, or a 360° one stopped
        if ($kind === 'servo' && ! array_key_exists('rest', $given)) {
            $kept['rest'] = ($kept['turn'] ?? '180') === '360' ? 0 : 90;
        }

        if ($kind === 'dht22' && ($kept['interval_ms'] ?? 2000) < 2000) {
            $say('a DHT22 reads every 2 s at the most: "interval_ms" 2000 or more.');
        }

        return ['name' => $name, 'kind' => $kind, 'pins' => $pins, 'settings' => $kept];
    }

    /**
     * @param  array<string, mixed>  $def
     * @param  callable(string): never  $say
     */
    private static function setting(string $key, mixed $rule, mixed $value, array $def, callable $say): mixed
    {
        if ($rule === 'bool') {
            return $value === null ? false : (bool) filter_var($value, FILTER_VALIDATE_BOOL);
        }

        if ($rule === 'text') {
            $text = is_scalar($value) ? mb_substr(trim((string) $value), 0, 24) : '';

            if ($key === 'address' && $text !== '' && ! preg_match('/^0x[0-9a-fA-F]{1,2}$/', $text)) {
                $say('"address" is the I²C address in hex: "0x3C".');
            }

            return $text !== '' ? $text : ($key === 'unit' ? ($def['unit'] ?? '') : ($key === 'address' ? '0x3C' : ''));
        }

        if ($rule === 'calibration') {
            return self::calibration($value, $say);
        }

        if (is_array($rule) && in_array($rule[0], ['int', 'number'], true)) {
            $default = match ($key) {
                'interval_ms' => $def['interval'] ?? $rule[1],
                'decimals' => $def['decimals'] ?? $rule[1],
                default => $rule[1],
            };

            if ($value === null || $value === '') {
                return $default;
            }

            $number = self::number($value, $rule[2], $rule[3], "\"{$key}\"", $say);

            return $rule[0] === 'int' ? (int) round($number) : $number;
        }

        // A choice: the first is its default
        $value ??= $rule[0];

        if (! in_array((string) $value, $rule, true)) {
            $say("\"{$key}\" is ".implode(' or ', $rule).'.');
        }

        return (string) $value;
    }

    /**
     * Two points that make raw readings real ones, in a straight line between
     * them and clamped at their ends: none, or two with different raws.
     *
     * @param  callable(string): never  $say
     * @return list<array{raw: int|float, value: int|float}>
     */
    private static function calibration(mixed $given, callable $say): array
    {
        if ($given === null || $given === []) {
            return [];
        }

        $points = is_array($given) && array_is_list($given) && count($given) === 2 ? $given : null;
        $kept = [];

        foreach ($points ?? [] as $point) {
            if (! is_array($point) || ! is_numeric($point['raw'] ?? null) || ! is_numeric($point['value'] ?? null)) {
                $points = null;
                break;
            }

            $kept[] = ['raw' => $point['raw'] + 0, 'value' => $point['value'] + 0];
        }

        if ($points === null || count($kept) !== 2 || (float) $kept[0]['raw'] === (float) $kept[1]['raw']) {
            $say('"calibration" is two points, [{"raw": 2900, "value": 0}, {"raw": 1100, "value": 100}], at different raw readings.');
        }

        return $kept;
    }

    /**
     * A raw reading made real by its part's calibration: on the straight line
     * through its two points, held at their ends. As read, with none.
     *
     * @param  list<array{raw: int|float, value: int|float}>  $calibration
     */
    public static function calibrated(float $raw, array $calibration): float
    {
        $a = $calibration[0] ?? null;
        $b = $calibration[1] ?? null;

        if ($a === null || $b === null || count($calibration) !== 2 || (float) $a['raw'] === (float) $b['raw']) {
            return $raw;
        }

        $at = ($raw - $a['raw']) / ($b['raw'] - $a['raw']);

        return $a['value'] + max(0.0, min(1.0, $at)) * ($b['value'] - $a['value']);
    }

    /**
     * What a message says, reading by reading, as its parts name it (#172):
     * each number's path, the part it is of, what it is called and in what,
     * and its real value (calibrated, to its decimals) beside the raw one.
     * Numbers no part is wired for are left out.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $parts
     * @return list<array{path: string, part: string, label: string, unit: string, value: float, raw: float}>
     */
    public static function readingsOf(array $parts, mixed $message): array
    {
        $message = is_array($message) ? $message : [];
        $sensors = is_array($message['sensors'] ?? null) ? $message['sensors'] : [];
        $joints = is_array($message['joints'] ?? null) ? $message['joints'] : [];
        $readings = [];

        foreach ($parts as $part) {
            $n = $part['name'];
            $s = $part['settings'];
            $each = $part['kind'] === 'dht22'
                ? [["sensors.{$n}_temp", $sensors["{$n}_temp"] ?? null, "{$n} temperature", '°C'], ["sensors.{$n}_humidity", $sensors["{$n}_humidity"] ?? null, "{$n} humidity", '%']]
                : ((self::KINDS[$part['kind']]['out'] ?? false)
                    ? [["joints.{$n}", $joints[$n] ?? null, $n, '']]
                    : [["sensors.{$n}", $sensors[$n] ?? null, $n, (string) ($s['unit'] ?? '')]]);

            foreach ($each as [$path, $raw, $label, $unit]) {
                // Said flat by a sketch of its own -- {"soil": 2450} -- found by its name there, and
                // known by its usual path all the same, so its history and alerts are one
                $flat = substr($path, strpos($path, '.') + 1);

                if (! is_numeric($raw) && is_numeric($message[$flat] ?? null)) {
                    $raw = $message[$flat];
                }

                if (! is_numeric($raw)) {
                    continue;
                }

                // A DHT22's are real already; the others through their calibration, if any
                $value = $part['kind'] === 'dht22' ? (float) $raw : self::calibrated((float) $raw, $s['calibration'] ?? []);
                $readings[] = [
                    'path' => $path,
                    'part' => $n,
                    'label' => $label,
                    'unit' => $unit,
                    'value' => round($value, (int) ($s['decimals'] ?? ($part['kind'] === 'dht22' ? 1 : 0))),
                    'raw' => (float) $raw,
                ];
            }
        }

        return $readings;
    }

    /** @param  callable(string): never  $say */
    private static function number(mixed $value, int|float $low, int|float $high, string $what, callable $say): int|float
    {
        if (! is_numeric($value) || (float) $value < $low || (float) $value > $high) {
            $say("{$what} is a number from {$low} to {$high}.");
        }

        return $value + 0;
    }

    // ---------------------------------------------------------------- Checking

    /**
     * What is wired so it won't work, or may not: "problems" it won't work
     * with, "cautions" it may. Each a sentence naming the part and pin.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $parts
     * @param  array{board: string, most_on_cap: int|float}  $settings
     * @return array{problems: list<string>, cautions: list<string>}
     */
    public static function check(array $parts, array $settings): array
    {
        $board = $settings['board'];
        $pins = self::pins($board);
        $problems = [];
        $cautions = [];
        $taken = [];
        $esp32 = $board === 'esp32';

        foreach ($parts as $part) {
            $def = self::KINDS[$part['kind']];
            $driven = $def['out'] ?? false;
            $reads = ($def['adc'] ?? false) || ($part['kind'] === 'input' && ($part['settings']['analog'] ?? false));

            foreach ($part['pins'] as $slot => $pin) {
                $what = $pins[$pin] ?? [];
                $said = "{$part['name']} ({$slot}) on {$pin}";
                // The pins a part drives: a driven part's, HC-SR04's trigger, I²C's clock and data
                $drives = $driven || ($part['kind'] === 'hcsr04' && $slot === 'trig') || $part['kind'] === 'i2c';

                // Two parts on one pin: but I²C devices share their bus
                $other = $taken[$pin] ?? null;

                if ($other !== null && ! ($part['kind'] === 'i2c' && $other['kind'] === 'i2c' && $other['slot'] === $slot)) {
                    $problems[] = "{$said}: {$other['name']} is on {$pin} too. One part to a pin.";
                }

                $taken[$pin] ??= ['name' => $part['name'], 'kind' => $part['kind'], 'slot' => $slot];

                if ($drives && ($what['in_only'] ?? false)) {
                    $problems[] = "{$said}: {$pin} only reads. It can't drive anything: use another pin.";
                }

                if ($reads && $slot === 'signal' && ! isset($what['adc'])) {
                    $problems[] = "{$said}: {$pin} can't read volts. ".($esp32 ? 'Use GPIO 32 to 39.' : 'Use A0 to A5.');
                }

                if ($esp32 && $reads && $slot === 'signal' && ($what['adc'] ?? null) === 2) {
                    $problems[] = "{$said}: {$pin} is on ADC2, which can't read while Wi-Fi is on. Use GPIO 32 to 39.";
                }

                if (! $esp32 && $part['kind'] === 'motor' && $slot === 'enable' && ! ($what['pwm'] ?? false)) {
                    $problems[] = "{$said}: an Uno sets speed only on D3, D5, D6, D9, D10 and D11.";
                }

                if (! $esp32 && in_array($part['kind'], ['led', 'output'], true) && ($part['settings']['pwm'] ?? false) && ! ($what['pwm'] ?? false)) {
                    $problems[] = "{$said}: an Uno gives a share of its 5 V only on D3, D5, D6, D9, D10 and D11.";
                }

                if ($what['strapping'] ?? false) {
                    $cautions[] = $pin === 'GPIO12'
                        ? "{$said}: held HIGH as the board starts, GPIO12 sets its flash to 1.8 V and it won't boot. Another pin is safer."
                        : "{$said}: {$pin} is read as the board starts. A part holding it HIGH or LOW then can stop it starting or being flashed.";
                }

                if ($what['serial'] ?? false) {
                    $cautions[] = "{$said}: {$pin} carries the USB serial. Flashing and the serial monitor use it too.";
                }

                if ($esp32 && $part['kind'] === 'hcsr04' && $slot === 'echo' && ! ($part['settings']['echo_divided'] ?? false)) {
                    $problems[] = "{$said}: ECHO answers at 5 V, more than an ESP32 pin takes (3.6 V). Bring it down with 1 kΩ from ECHO to the pin and 2 kΩ from the pin to GND, then tick “ECHO divided”.";
                }

                if ($part['kind'] === 'dht22' && ! ($part['settings']['module'] ?? false)) {
                    $cautions[] = "{$said}: a bare DHT22 needs a 10 kΩ pull-up from DATA to VCC. A 3-pin module has it on its board: tick “module”.";
                }
            }

            if ($part['kind'] === 'servo' && ($part['settings']['turn'] ?? '180') === '360' && ($part['settings']['most_on'] ?? self::ON_FOR) > self::ON_FOR) {
                $cautions[] = "{$part['name']}: a 360° servo keeps turning for as long as it's told. It stops after {$part['settings']['most_on']} s.";
            }
        }

        return ['problems' => array_values(array_unique($problems)), 'cautions' => array_values(array_unique($cautions))];
    }
}
