<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;
use App\Support\Arduino\Arduino;
use App\Support\Things\Sketch\WritesFrame;
use App\Support\Things\Sketch\WritesParts;

/**
 * A thing's program, made from its parts (#169): for an ESP32 its Wi-Fi
 * (joined over USB, kept on the board), its link to the app's broker (found
 * by the server's name on the network, its address only when it can't be),
 * each part read at its interval and said raw (calibration is the app's),
 * each output moved for its time and then back to rest, "stop" and "test";
 * for an Uno the same over USB, a JSON message a line. An expert's own code
 * goes between marks that are kept when it is made again, or the whole
 * sketch is their own.
 *
 * The link, for one's own sketch:
 *   - logs in to the broker as its ref, with its secret as the password;
 *   - says {"sensors": {<reading>: number}, "joints": {<output>: number}} on
 *     things/<ref>/out, a few times a second; anything else it says (with an
 *     "event") is news;
 *   - is told on things/<ref>/in: {"set": {<output>: value}, "for": seconds},
 *     {"stop": true}, {"test": "<part>"}; every move ends at rest by itself.
 *
 * Here are an expert's own code, kept and read back, and the whole sketch
 * put together; what goes in it is in Sketch/: each part's code
 * (WritesParts) and the frame round it -- Wi-Fi, serial commands, setup()
 * and loop() (WritesFrame).
 */
final class ThingSketch
{
    use WritesFrame;
    use WritesParts;

    /** The places an expert's own code goes, kept when the sketch is made again. */
    public const OWN = ['includes', 'globals', 'setup', 'loop', 'told'];

    /** The most an expert's own code may come to, all of it. */
    public const MOST_OWN = 32_000;

    /** The most a sketch of their own may be. */
    public const MOST_WHOLE = 64_000;

    /**
     * An expert's own parts of the sketch, checked: each place's lines, a
     * whole sketch of their own in place of the made one (or none), and the
     * libraries it uses beyond the compiler's own, from the Arduino library
     * list ("Name" or "Name@version").
     *
     * @param  callable(string): never  $say
     * @return array{own: array<string, string>, whole: string|null, libraries: list<string>}
     */
    public static function clean(mixed $given, callable $say): array
    {
        $given = is_array($given) ? $given : [];
        $own = [];

        foreach (self::OWN as $place) {
            $text = $given['own'][$place] ?? '';

            if (! is_string($text)) {
                $say("\"own.{$place}\" is the code that goes there, as text.");
            }

            if (str_contains($text, '// ---- ')) {
                $say("\"own.{$place}\" can't hold a \"// ---- \" mark: those are where the kept code begins and ends.");
            }

            if (trim($text) !== '') {
                $own[$place] = rtrim(str_replace("\r\n", "\n", $text))."\n";
            }
        }

        if (strlen(implode('', $own)) > self::MOST_OWN) {
            $say('your own code is '.(self::MOST_OWN / 1000).' KB at the most, all of it.');
        }

        $whole = $given['whole'] ?? null;

        if ($whole !== null && (! is_string($whole) || strlen($whole) > self::MOST_WHOLE)) {
            $say('"whole" is a sketch of your own, '.(self::MOST_WHOLE / 1000).' KB at the most, or null for the one made from its parts.');
        }

        $libraries = $given['libraries'] ?? [];

        if (! is_array($libraries) || count($libraries) > Arduino::MOST_LIBRARIES) {
            $say('"libraries" is a list of up to '.Arduino::MOST_LIBRARIES.' libraries.');
        }

        $libraries = array_values(array_unique(array_map(fn (mixed $name) => is_string($name) ? trim($name) : '', $libraries)));

        foreach ($libraries as $name) {
            if (! preg_match(Arduino::LIBRARY, $name)) {
                $say("\"{$name}\" isn't a library's name as the Arduino library list has it (\"Adafruit SSD1306\", or \"Adafruit SSD1306@2.5.13\").");
            }
        }

        // Its last line ended, as a page's form may have trimmed it
        return ['libraries' => $libraries, 'own' => $own, 'whole' => is_string($whole) && trim($whole) !== '' ? rtrim(str_replace("\r\n", "\n", $whole))."\n" : null];
    }

    /**
     * Its own code read back out of a sketch made from its parts, place by
     * place, as it was edited there.
     *
     * @return array<string, string>
     */
    public static function ownIn(string $sketch): array
    {
        $own = [];

        foreach (self::OWN as $place) {
            if (preg_match('/^\/\/ ---- your own: '.$place." ----\n(.*?)^\/\/ ---- end of your own: ".$place.' ----$/ms', $sketch, $m) && trim($m[1]) !== '') {
                $own[$place] = $m[1];
            }
        }

        return $own;
    }

    /**
     * Its program: its own sketch when it has one, else the one made from its
     * parts, with the expert's own code in its places.
     *
     * @param  bool  $secret  its secret written in; shown, it is left out
     */
    public static function for(Thing $thing, Network $network, bool $secret = false): string
    {
        $mine = self::mineOf($thing);
        $code = $mine['whole'] ?? self::made($thing, $network, $mine['own']);
        $hidden = $secret ? $thing->secret : ThingProgram::HIDDEN;

        // Its link's details written in wherever they are asked for
        return strtr($code, [
            '{{THING_REF}}' => $thing->ref_id,
            '{{THING_SECRET}}' => $hidden,
            '{{THING_MDNS}}' => $network->name,
            '{{THING_HOST}}' => $network->address,
            '{{THING_PORT}}' => (string) $network->port,
        ]);
    }

    /**
     * What an expert keeps of its sketch, from its settings.
     *
     * @return array{own: array<string, string>, whole: string|null, libraries: list<string>}
     */
    public static function mineOf(Thing $thing): array
    {
        $settings = $thing->getAttribute('settings');

        return self::clean(is_array($settings) ? ($settings['sketch'] ?? null) : null, fn (string $problem) => throw new ThingProblem($problem));
    }

    /**
     * An expert's own code kept on the thing: each place's, a whole sketch
     * of their own or none, and its libraries; what isn't given stays as it
     * was.
     *
     * @param  array{own?: mixed, whole?: mixed, libraries?: mixed}  $given
     *
     * @throws ThingProblem
     */
    public static function keep(Thing $thing, array $given): void
    {
        $mine = self::mineOf($thing);
        $kept = self::clean([
            'own' => array_key_exists('own', $given) ? $given['own'] : $mine['own'],
            'whole' => array_key_exists('whole', $given) ? $given['whole'] : $mine['whole'],
            'libraries' => array_key_exists('libraries', $given) ? $given['libraries'] : $mine['libraries'],
        ], fn (string $problem) => throw new ThingProblem($problem));
        $settings = $thing->getAttribute('settings');
        $settings = is_array($settings) ? $settings : [];

        if ($kept['own'] === [] && $kept['whole'] === null && $kept['libraries'] === []) {
            unset($settings['sketch']);
        } else {
            $settings['sketch'] = $kept;
        }

        $thing->forceFill(['settings' => $settings])->save();
    }

    /** @param  array<string, string>  $own */
    private static function made(Thing $thing, Network $network, array $own): string
    {
        $settings = $thing->settingsOf();
        $parts = $thing->partsOf();
        $esp32 = $settings['board'] === 'esp32';
        $place = fn (string $name) => "// ---- your own: {$name} ----\n".($own[$name] ?? '')."// ---- end of your own: {$name} ----";
        $kinds = array_column($parts, 'kind');
        $out = array_values(array_filter($parts, fn (array $part) => ThingParts::KINDS[$part['kind']]['out'] ?? false));
        $read = array_values(array_filter($parts, fn (array $part) => ! (ThingParts::KINDS[$part['kind']]['out'] ?? false) && $part['kind'] !== 'i2c'));
        $every = max(200, min([500, ...array_map(fn (array $part) => (int) $part['settings']['interval_ms'], $read)]));
        $name = str_replace(['*/', "\n"], ['', ' '], $thing->name);

        $lines = [];
        $lines[] = "// {$name}: its program, made by Zyrenn from its parts. Made again when they change:";
        $lines[] = '// your own code goes between the "your own" marks, which are kept.';
        $lines[] = '//';

        if ($esp32) {
            $lines[] = '// Wi-Fi: type   join <name> | <password>   once in the serial monitor (115200). It is kept';
            $lines[] = '// on the board, never in Zyrenn. Then: status, read, stop, test <part>, forget.';
        } else {
            $lines[] = '// Over USB at 115200: a JSON message a line each way. Type: read, stop, test <part>.';
        }

        $lines[] = '// Told {"set": {"part": value}} an output moves for its part\'s time, then goes back to rest;';
        $lines[] = '// {"set": {...}, "for": 5} for 5 s (each part\'s longest at most); {"stop": true} rests them all.';
        $lines[] = '';
        $lines[] = '#include <Arduino.h>';
        $lines[] = '#include <ArduinoJson.h>';

        if ($esp32) {
            array_push($lines, '#include <ESPmDNS.h>', '#include <Preferences.h>', '#include <PubSubClient.h>', '#include <WiFi.h>');
        }

        if (in_array('servo', $kinds, true)) {
            $lines[] = $esp32 ? '#include <ESP32Servo.h>' : '#include <Servo.h>';
        }

        if (in_array('dht22', $kinds, true)) {
            $lines[] = '#include <DHT.h>';
        }

        if (in_array('i2c', $kinds, true)) {
            $lines[] = '#include <Wire.h>';
        }

        $lines[] = $place('includes');
        $lines[] = '';

        if ($esp32) {
            $lines[] = 'const char *THING_REF = "{{THING_REF}}";';
            $lines[] = 'const char *THING_SECRET = "{{THING_SECRET}}";';
            $lines[] = '// The server, found by its name on the network wherever it is, or at this address';
            $lines[] = 'const char *THING_MDNS = "{{THING_MDNS}}";';
            $lines[] = 'const char *THING_HOST = "{{THING_HOST}}";';
            $lines[] = 'const int THING_PORT = {{THING_PORT}};';
            $lines[] = '';
            $lines[] = 'Preferences prefs;';
            $lines[] = 'WiFiClient network;';
            $lines[] = 'PubSubClient mqtt(network);';
            $lines[] = 'String topicIn, topicOut;';
            $lines[] = 'unsigned long triedAt = 0;';
        }

        $lines[] = 'unsigned long saidAt = 0;';
        $lines[] = "const unsigned long SAY_EVERY_MS = {$every};";
        $lines[] = '';

        foreach ($parts as $part) {
            array_push($lines, ...self::globals($part, $esp32));
        }

        $lines[] = $place('globals');
        $lines[] = '';

        // Each output: put somewhere, and back to rest
        foreach ($out as $part) {
            array_push($lines, ...self::put($part, $esp32));
        }

        $lines[] = 'void restAll() {';

        foreach ($out as $part) {
            $lines[] = "  rest_{$part['name']}();";
        }

        $lines[] = '}';
        $lines[] = '';
        array_push($lines, ...self::reads($read));
        array_push($lines, ...self::say($parts, $esp32));
        array_push($lines, ...self::told($out, $esp32, $place('told')));
        array_push($lines, ...self::tests($parts, $esp32));

        if ($esp32) {
            array_push($lines, ...self::wifi());
        }

        array_push($lines, ...self::typed($parts, $esp32));
        array_push($lines, ...self::setup($parts, $esp32, $place('setup'), $thing->name));
        array_push($lines, ...self::loop($out, $esp32, $place('loop')));

        return implode("\n", $lines)."\n";
    }

    /** A pin by its number in a sketch: GPIO4 is 4, D9 is 9, A0 is A0. */
    private static function pinNumber(string $pin): string
    {
        return preg_match('/^(?:GPIO|D)(\d+)$/', $pin, $m) ? $m[1] : ($pin !== '' ? $pin : '-1');
    }

    private static function number(mixed $value): string
    {
        $text = (string) (is_numeric($value) ? $value + 0 : 0);

        return str_contains($text, '.') ? $text : $text.'.0';
    }
}
