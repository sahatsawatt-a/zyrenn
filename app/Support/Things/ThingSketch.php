<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;
use App\Support\Arduino\Arduino;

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
 */
final class ThingSketch
{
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

    /**
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @return list<string>
     */
    private static function globals(array $part, bool $esp32): array
    {
        $n = $part['name'];
        $s = $part['settings'];
        $pin = fn (string $slot) => self::pinNumber($part['pins'][$slot] ?? '');
        $lines = ["// {$n}: ".strtolower(ThingParts::KINDS[$part['kind']]['label'])];

        $driven = ThingParts::KINDS[$part['kind']]['out'] ?? false;

        if ($driven) {
            $lines[] = "float v_{$n} = ".self::number($s['rest']).';';
            $lines[] = "unsigned long until_{$n} = 0;";
            $lines[] = "const unsigned long MOST_{$n} = ".(int) round($s['most_on'] * 1000).';';
            $lines[] = "int test_{$n} = 0;";
        }

        switch ($part['kind']) {
            case 'servo':
                $lines[] = "Servo s_{$n};";
                $lines[] = "const int PIN_{$n} = {$pin('signal')};";
                break;
            case 'motor':
                $lines[] = "const int IN1_{$n} = {$pin('in1')}, IN2_{$n} = {$pin('in2')};";
                $lines[] = isset($part['pins']['enable']) ? "const int EN_{$n} = {$pin('enable')};" : "const int EN_{$n} = -1;";
                break;
            case 'relay':
            case 'led':
            case 'output':
                $lines[] = "const int PIN_{$n} = {$pin('signal')};";
                break;
            case 'analog':
            case 'soil':
                $lines[] = "const int PIN_{$n} = {$pin('signal')};";
                $lines[] = "float r_{$n} = NAN;";
                $lines[] = "unsigned long at_{$n} = 0;";
                break;
            case 'input':
            case 'button':
                $lines[] = "const int PIN_{$n} = {$pin('signal')};";
                $lines[] = "float r_{$n} = NAN;";
                $lines[] = "unsigned long at_{$n} = 0;";
                break;
            case 'dht22':
                $lines[] = "DHT d_{$n}({$pin('data')}, DHT22);";
                $lines[] = "float t_{$n} = NAN, h_{$n} = NAN;";
                $lines[] = "unsigned long at_{$n} = 0;";
                break;
            case 'hcsr04':
                $lines[] = "const int TRIG_{$n} = {$pin('trig')}, ECHO_{$n} = {$pin('echo')};";
                $lines[] = "float r_{$n} = NAN;";
                $lines[] = "unsigned long at_{$n} = 0;";
                break;
            case 'i2c':
                $lines[] = "const int SDA_{$n} = {$pin('sda')}, SCL_{$n} = {$pin('scl')};";
                $lines[] = "const uint8_t ADDRESS_{$n} = ".(preg_match('/^(0x[0-9a-fA-F]{1,2}|\d{1,3})$/', (string) $s['address']) ? $s['address'] : '0x3C').';  // for your own code';
                break;
        }

        $lines[] = '';

        return $lines;
    }

    /**
     * An output put at a value, and back to rest.
     *
     * @param  array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}  $part
     * @return list<string>
     */
    private static function put(array $part, bool $esp32): array
    {
        $n = $part['name'];
        $s = $part['settings'];
        $on = ($s['active'] ?? 'high') === 'low' ? 'LOW' : 'HIGH';
        $off = $on === 'LOW' ? 'HIGH' : 'LOW';
        $lines = ["void put_{$n}(float value) {"];

        switch ($part['kind']) {
            case 'servo':
                if (($s['turn'] ?? '180') === '360') {
                    $lines[] = '  // A 360° servo: a speed, -1 to 1, 0 stopped';
                    $lines[] = "  v_{$n} = constrain(value, -1.0f, 1.0f);";
                    $lines[] = "  s_{$n}.write(90 + (int)(v_{$n} * 90));";
                } else {
                    $lines[] = "  v_{$n} = constrain(value, 0.0f, 180.0f);";
                    $lines[] = "  s_{$n}.write((int)v_{$n});";
                }
                break;
            case 'motor':
                $lines[] = '  // A speed, -1 to 1: which way by IN1 and IN2, how fast by EN';
                $lines[] = "  v_{$n} = constrain(value, -1.0f, 1.0f);";
                $lines[] = "  digitalWrite(IN1_{$n}, v_{$n} > 0 ? HIGH : LOW);";
                $lines[] = "  digitalWrite(IN2_{$n}, v_{$n} < 0 ? HIGH : LOW);";
                $lines[] = "  if (EN_{$n} >= 0) analogWrite(EN_{$n}, (int)(fabs(v_{$n}) * 255));";
                break;
            case 'relay':
                $lines[] = "  v_{$n} = value > 0.5f ? 1 : 0;";
                $lines[] = "  digitalWrite(PIN_{$n}, v_{$n} ? {$on} : {$off});";
                break;
            case 'led':
            case 'output':
                if ($s['pwm'] ?? false) {
                    $lines[] = '  // A share of on, 0 to 1';
                    $lines[] = "  v_{$n} = constrain(value, 0.0f, 1.0f);";
                    $lines[] = "  analogWrite(PIN_{$n}, (int)(({$on} == HIGH ? v_{$n} : 1 - v_{$n}) * 255));";
                } else {
                    $lines[] = "  v_{$n} = value > 0.5f ? 1 : 0;";
                    $lines[] = "  digitalWrite(PIN_{$n}, v_{$n} ? {$on} : {$off});";
                }
                break;
        }

        $lines[] = '}';
        $lines[] = '';
        $lines[] = "void rest_{$n}() {";
        $lines[] = "  until_{$n} = 0;";
        $lines[] = "  test_{$n} = 0;";
        $lines[] = "  put_{$n}(".self::number($s['rest']).');';
        $lines[] = '}';
        $lines[] = '';

        return $lines;
    }

    /**
     * Each part read at its own interval, averaged over its smoothing.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $read
     * @return list<string>
     */
    private static function reads(array $read): array
    {
        $lines = [];

        if (array_filter($read, fn (array $part) => $part['kind'] === 'hcsr04')) {
            $lines[] = '// How far, in cm: the echo\'s time out and back; NAN when nothing answers';
            $lines[] = 'float echoCm(int trig, int echo, float most) {';
            $lines[] = '  digitalWrite(trig, LOW);';
            $lines[] = '  delayMicroseconds(4);';
            $lines[] = '  digitalWrite(trig, HIGH);';
            $lines[] = '  delayMicroseconds(10);';
            $lines[] = '  digitalWrite(trig, LOW);';
            $lines[] = '  unsigned long us = pulseIn(echo, HIGH, (unsigned long)(most * 58 + 600));';
            $lines[] = '  return us == 0 ? NAN : us / 58.0f;';
            $lines[] = '}';
            $lines[] = '';
        }

        $lines[] = 'void readAll() {';
        $lines[] = '  unsigned long now = millis();';

        foreach ($read as $part) {
            $n = $part['name'];
            $s = $part['settings'];
            $interval = (int) $s['interval_ms'];
            $samples = max(1, (int) ($s['smoothing'] ?? 1));
            $lines[] = "  if (now - at_{$n} >= {$interval}) {";
            $lines[] = "    at_{$n} = now;";

            switch ($part['kind']) {
                case 'analog':
                case 'soil':
                    $lines[] = '    long sum = 0;';
                    $lines[] = "    for (int i = 0; i < {$samples}; i++) sum += analogRead(PIN_{$n});";
                    $lines[] = "    r_{$n} = sum / (float){$samples};";
                    break;
                case 'input':
                    if ($s['analog'] ?? false) {
                        $lines[] = '    long sum = 0;';
                        $lines[] = "    for (int i = 0; i < {$samples}; i++) sum += analogRead(PIN_{$n});";
                        $lines[] = "    r_{$n} = sum / (float){$samples};";
                    } else {
                        $lines[] = "    r_{$n} = digitalRead(PIN_{$n});";
                    }
                    break;
                case 'button':
                    $active = ($s['active'] ?? 'low') === 'low' ? 'LOW' : 'HIGH';
                    $lines[] = "    r_{$n} = digitalRead(PIN_{$n}) == {$active} ? 1 : 0;  // 1 while pressed";
                    break;
                case 'dht22':
                    $lines[] = "    float t = d_{$n}.readTemperature(), h = d_{$n}.readHumidity();";
                    $lines[] = "    if (!isnan(t)) t_{$n} = t;";
                    $lines[] = "    if (!isnan(h)) h_{$n} = h;";
                    break;
                case 'hcsr04':
                    $lines[] = "    r_{$n} = echoCm(TRIG_{$n}, ECHO_{$n}, ".(int) ($s['max_cm'] ?? 400).');';
                    break;
            }

            $lines[] = '  }';
        }

        $lines[] = '}';
        $lines[] = '';

        return $lines;
    }

    /**
     * What it says: each reading by name, each output's value.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $parts
     * @return list<string>
     */
    private static function say(array $parts, bool $esp32): array
    {
        $lines = ['void fill(JsonDocument &said) {', '  JsonObject s = said["sensors"].to<JsonObject>();', '  JsonObject j = said["joints"].to<JsonObject>();'];

        foreach ($parts as $part) {
            $n = $part['name'];
            $decimals = (int) ($part['settings']['decimals'] ?? 0);
            $round = fn (string $value) => $decimals > 0 ? 'round('.$value.' * '.(10 ** $decimals).') / '.(10 ** $decimals).'.0' : $value;

            switch ($part['kind']) {
                case 'dht22':
                    $lines[] = "  if (!isnan(t_{$n})) s[\"{$n}_temp\"] = ".$round("t_{$n}").';';
                    $lines[] = "  if (!isnan(h_{$n})) s[\"{$n}_humidity\"] = ".$round("h_{$n}").';';
                    break;
                case 'i2c':
                    break;
                default:
                    if (ThingParts::KINDS[$part['kind']]['out'] ?? false) {
                        $lines[] = "  j[\"{$n}\"] = v_{$n};";
                    } else {
                        $lines[] = "  if (!isnan(r_{$n})) s[\"{$n}\"] = ".$round("r_{$n}").';';
                    }
            }
        }

        $lines[] = '}';
        $lines[] = '';
        $lines[] = 'void sayNow() {';
        $lines[] = '  JsonDocument said;';
        $lines[] = '  fill(said);';

        if ($esp32) {
            $lines[] = '  char text[768];';
            $lines[] = '  size_t length = serializeJson(said, text, sizeof(text));';
            $lines[] = '  mqtt.publish(topicOut.c_str(), (const uint8_t *)text, length, false);';
        } else {
            $lines[] = '  serializeJson(said, Serial);';
            $lines[] = '  Serial.println();';
        }

        $lines[] = '}';
        $lines[] = '';
        $lines[] = '// News, rather than readings: a test begun or done, everything stopped';
        $lines[] = 'void news(const char *event, const char *part) {';
        $lines[] = '  JsonDocument said;';
        $lines[] = '  said["event"] = event;';
        $lines[] = '  if (part) said["part"] = part;';

        if ($esp32) {
            $lines[] = '  char text[160];';
            $lines[] = '  size_t length = serializeJson(said, text, sizeof(text));';
            $lines[] = '  if (mqtt.connected()) mqtt.publish(topicOut.c_str(), (const uint8_t *)text, length, false);';
        }

        $lines[] = '  serializeJson(said, Serial);';
        $lines[] = '  Serial.println();';
        $lines[] = '}';
        $lines[] = '';

        return $lines;
    }

    /**
     * What it does when told: each output set for its time, at most its
     * part's longest; "stop" rests them all; "test" tests one.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $out
     * @return list<string>
     */
    private static function told(array $out, bool $esp32, string $own): array
    {
        $lines = ['void startTest(const char *part);', '', 'void act(JsonDocument &message) {'];
        $lines[] = '  if (message["stop"].is<bool>() && message["stop"].as<bool>()) {';
        $lines[] = '    restAll();';
        $lines[] = '    news("stopped", nullptr);';
        $lines[] = '    return;';
        $lines[] = '  }';
        $lines[] = '  if (message["test"].is<const char *>()) {';
        $lines[] = '    startTest(message["test"].as<const char *>());';
        $lines[] = '    return;';
        $lines[] = '  }';
        $lines[] = '  JsonObject set = message["set"];';
        $lines[] = '  long forMs = message["for"].is<float>() ? (long)(message["for"].as<float>() * 1000) : -1;';

        foreach ($out as $part) {
            $n = $part['name'];
            $lines[] = "  if (set[\"{$n}\"].is<float>() || set[\"{$n}\"].is<bool>()) {";
            $lines[] = "    put_{$n}(set[\"{$n}\"].as<float>());";
            $lines[] = "    unsigned long ms = forMs > 0 ? min((unsigned long)forMs, MOST_{$n}) : MOST_{$n};";
            $lines[] = "    until_{$n} = millis() + max(ms, 100UL);";
            $lines[] = '  }';
        }

        $lines[] = $own;
        $lines[] = '}';
        $lines[] = '';

        if ($esp32) {
            $lines[] = 'void heard(char *topic, byte *payload, unsigned int length) {';
            $lines[] = '  JsonDocument message;';
            $lines[] = '  if (deserializeJson(message, payload, length)) return;';
            $lines[] = '  act(message);';
            $lines[] = '}';
            $lines[] = '';
        }

        return $lines;
    }

    /**
     * A test of a part on its own, time-limited and ending at rest: a servo
     * to 45° then 135°, 3 s each (a 360° one turns 3 s, then stops), a motor
     * at half speed 3 s, a relay, LED or output on for 2 s -- none past the
     * part's longest; a sensor read at once; an I²C device asked whether its
     * address answers.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $parts
     * @return list<string>
     */
    private static function tests(array $parts, bool $esp32): array
    {
        $lines = ['void startTest(const char *part) {'];

        foreach ($parts as $part) {
            $n = $part['name'];
            $kind = $part['kind'];
            $lines[] = "  if (strcmp(part, \"{$n}\") == 0) {";
            $lines[] = "    news(\"testing\", \"{$n}\");";

            if ($kind === 'i2c') {
                $lines[] = "    Wire.beginTransmission(ADDRESS_{$n});";
                $lines[] = "    news(Wire.endTransmission() == 0 ? \"tested\" : \"not answering\", \"{$n}\");";
            } elseif (ThingParts::KINDS[$kind]['out'] ?? false) {
                $first = match (true) {
                    $kind === 'servo' && ($part['settings']['turn'] ?? '180') === '360' => '0.5',
                    $kind === 'servo' => '45',
                    $kind === 'motor' => '0.5',
                    $kind === 'led' && ($part['settings']['pwm'] ?? false), $kind === 'output' && ($part['settings']['pwm'] ?? false) => '1',
                    default => '1',
                };
                $lines[] = "    put_{$n}({$first});";
                // How long each test move lasts (#171): a servo 3 s at each end, a 360° servo or a
                // motor 3 s, a relay, LED or output 2 s; never past the part's own longest
                $lines[] = "    until_{$n} = millis() + min(".(in_array($kind, ['servo', 'motor'], true) ? '3000UL' : '2000UL').", MOST_{$n});";
                $lines[] = "    test_{$n} = 1;";
            } else {
                $lines[] = "    at_{$n} = 0;";
                $lines[] = '    readAll();';
                $lines[] = '    sayNow();';
                $lines[] = "    news(\"tested\", \"{$n}\");";
            }

            $lines[] = '    return;';
            $lines[] = '  }';
        }

        $lines[] = '  news("no such part", part);';
        $lines[] = '}';
        $lines[] = '';

        return $lines;
    }

    /** @return list<string> */
    private static function wifi(): array
    {
        return [
            'void startWifi() {',
            '  String name = prefs.getString("ssid", "");',
            '  if (name.length() == 0) {',
            '    Serial.println(F("wifi: no network yet. Type: join <name> | <password>"));',
            '    return;',
            '  }',
            '  WiFi.mode(WIFI_STA);',
            '  WiFi.begin(name.c_str(), prefs.getString("pass", "").c_str());',
            '  Serial.printf("wifi: joining \"%s\"\n", name.c_str());',
            '}',
            '',
            '// The server: by its name on the network, else (or when that failed last time) its address',
            'bool byAddress = false;',
            'void findServer() {',
            '  IPAddress found = (!byAddress && strlen(THING_MDNS)) ? MDNS.queryHost(THING_MDNS, 2000) : IPAddress();',
            '  if (found != IPAddress()) {',
            '    mqtt.setServer(found, THING_PORT);',
            '    Serial.printf("zyrenn: found %s.local at %s\n", THING_MDNS, found.toString().c_str());',
            '  } else {',
            '    mqtt.setServer(THING_HOST, THING_PORT);',
            '    Serial.printf("zyrenn: trying %s\n", THING_HOST);',
            '  }',
            '}',
            '',
        ];
    }

    /**
     * Its serial commands: Wi-Fi (an ESP32's), status, read, stop, test,
     * and on an Uno a JSON message a line.
     *
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $parts
     * @return list<string>
     */
    private static function typed(array $parts, bool $esp32): array
    {
        $lines = ['void typed(String line) {', '  line.trim();'];
        $lines[] = '  if (line.startsWith("{")) {';
        $lines[] = '    JsonDocument message;';
        $lines[] = '    if (!deserializeJson(message, line)) act(message);';
        $lines[] = '    return;';
        $lines[] = '  }';

        if ($esp32) {
            $lines[] = '  if (line.startsWith("join ")) {';
            $lines[] = '    int bar = line.indexOf(\'|\');';
            $lines[] = '    String name = bar < 0 ? line.substring(5) : line.substring(5, bar);';
            $lines[] = '    String pass = bar < 0 ? "" : line.substring(bar + 1);';
            $lines[] = '    name.trim();';
            $lines[] = '    pass.trim();';
            $lines[] = '    prefs.putString("ssid", name);';
            $lines[] = '    prefs.putString("pass", pass);';
            $lines[] = '    WiFi.disconnect();';
            $lines[] = '    startWifi();';
            $lines[] = '    return;';
            $lines[] = '  }';
        }

        $lines[] = '  if (line.startsWith("test ")) {';
        $lines[] = '    startTest(line.substring(5).c_str());';
        $lines[] = '    return;';
        $lines[] = '  }';
        $lines[] = '  line.toLowerCase();';
        $lines[] = '  if (line == "stop") {';
        $lines[] = '    restAll();';
        $lines[] = '    news("stopped", nullptr);';
        $lines[] = '  } else if (line == "read") {';
        $lines[] = '    readAll();';
        $lines[] = '    JsonDocument said;';
        $lines[] = '    fill(said);';
        $lines[] = '    serializeJson(said, Serial);';
        $lines[] = '    Serial.println();';

        if ($esp32) {
            $lines[] = '  } else if (line == "status") {';
            $lines[] = '    Serial.printf("status: wifi %s %s, zyrenn %s (state %d)\n",';
            $lines[] = '                  WiFi.status() == WL_CONNECTED ? "joined" : "not joined",';
            $lines[] = '                  WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "",';
            $lines[] = '                  mqtt.connected() ? "logged in" : "not logged in", mqtt.state());';
            $lines[] = '  } else if (line == "forget") {';
            $lines[] = '    prefs.clear();';
            $lines[] = '    WiFi.disconnect();';
            $lines[] = '    Serial.println(F("wifi: forgotten"));';
        }

        $lines[] = '  } else if (line.length()) {';
        $lines[] = $esp32
            ? '    Serial.println(F("commands: join <name> | <password>, status, read, stop, test <part>, forget"));'
            : '    Serial.println(F("commands: read, stop, test <part>, or a JSON message"));';
        $lines[] = '  }';
        $lines[] = '}';
        $lines[] = '';

        return $lines;
    }

    /**
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $parts
     * @return list<string>
     */
    private static function setup(array $parts, bool $esp32, string $own, string $name): array
    {
        $lines = ['void setup() {', '  Serial.begin(115200);'];
        $analog = array_values(array_filter($parts, fn (array $part) => in_array($part['kind'], ['analog', 'soil'], true) || ($part['kind'] === 'input' && ($part['settings']['analog'] ?? false))));

        if ($esp32 && $analog !== []) {
            $first = $analog[0]['settings'];
            $lines[] = '  analogReadResolution('.(int) $first['resolution'].');';

            foreach ($analog as $part) {
                $lines[] = '  analogSetPinAttenuation(PIN_'.$part['name'].', ADC_'.str_replace('.', '_', $part['settings']['attenuation'] ?? '11db').');';
            }
        }

        foreach ($parts as $part) {
            $n = $part['name'];
            $s = $part['settings'];
            $pull = fn (string $pull) => match ($pull) {
                'up' => 'INPUT_PULLUP',
                'down' => $esp32 ? 'INPUT_PULLDOWN' : 'INPUT',
                default => 'INPUT',
            };

            switch ($part['kind']) {
                case 'servo':
                    if ($esp32) {
                        $lines[] = "  s_{$n}.setPeriodHertz(".(int) $s['frequency'].');';
                    }
                    $lines[] = "  s_{$n}.attach(PIN_{$n}, ".(int) $s['min_us'].', '.(int) $s['max_us'].');';
                    break;
                case 'motor':
                    $lines[] = "  pinMode(IN1_{$n}, OUTPUT);";
                    $lines[] = "  pinMode(IN2_{$n}, OUTPUT);";
                    $lines[] = "  if (EN_{$n} >= 0) pinMode(EN_{$n}, OUTPUT);";
                    if ($esp32) {
                        $lines[] = "  if (EN_{$n} >= 0) analogWriteFrequency(EN_{$n}, ".(int) $s['frequency'].');';
                    }
                    break;
                case 'relay':
                case 'led':
                case 'output':
                    $lines[] = "  pinMode(PIN_{$n}, OUTPUT);";
                    if ($esp32 && ($s['pwm'] ?? false)) {
                        $lines[] = "  analogWriteFrequency(PIN_{$n}, ".(int) $s['frequency'].');';
                    }
                    break;
                case 'button':
                    $lines[] = "  pinMode(PIN_{$n}, {$pull($s['pull'] ?? 'up')});";
                    break;
                case 'input':
                    if (! ($s['analog'] ?? false)) {
                        $lines[] = "  pinMode(PIN_{$n}, {$pull($s['pull'] ?? 'none')});";
                    }
                    break;
                case 'dht22':
                    $lines[] = "  d_{$n}.begin();";
                    break;
                case 'hcsr04':
                    $lines[] = "  pinMode(TRIG_{$n}, OUTPUT);";
                    $lines[] = "  pinMode(ECHO_{$n}, INPUT);";
                    break;
                case 'i2c':
                    $lines[] = $esp32
                        ? "  Wire.begin(SDA_{$n}, SCL_{$n}, ".(int) $s['frequency'].');'
                        : "  Wire.begin();\n  Wire.setClock(".(int) $s['frequency'].');';
                    break;
            }
        }

        $lines[] = '  restAll();';

        if ($esp32) {
            $lines[] = '  prefs.begin("thing", false);';
            $lines[] = '  topicIn = String("things/") + THING_REF + "/in";';
            $lines[] = '  topicOut = String("things/") + THING_REF + "/out";';
            $lines[] = '  mqtt.setBufferSize(1024);';
            $lines[] = '  mqtt.setCallback(heard);';
        }

        $lines[] = $own;
        $lines[] = '  Serial.println();';
        $lines[] = '  Serial.println(F("'.addcslashes(str_replace(['"', "\n"], ['', ' '], $name), '\\').' ready. Type '.($esp32 ? 'status' : 'read').'."));';

        if ($esp32) {
            $lines[] = '  startWifi();';
        }

        $lines[] = '}';
        $lines[] = '';

        return $lines;
    }

    /**
     * @param  list<array{name: string, kind: string, pins: array<string, string>, settings: array<string, mixed>}>  $out
     * @return list<string>
     */
    private static function loop(array $out, bool $esp32, string $own): array
    {
        $lines = ['String buffer;', '', 'void loop() {'];
        $lines[] = '  while (Serial.available()) {';
        $lines[] = '    char c = Serial.read();';
        $lines[] = "    if (c == '\\n' || c == '\\r') {";
        $lines[] = '      typed(buffer);';
        $lines[] = '      buffer = "";';
        $lines[] = '    } else if (buffer.length() < 512) {';
        $lines[] = '      buffer += c;';
        $lines[] = '    }';
        $lines[] = '  }';

        if ($esp32) {
            $lines[] = '  bool online = WiFi.status() == WL_CONNECTED;';
            $lines[] = '  if (online && !mqtt.connected() && millis() - triedAt > 3000) {';
            $lines[] = '    triedAt = millis();';
            $lines[] = '    static bool mdns = false;';
            $lines[] = '    if (!mdns) mdns = MDNS.begin(THING_REF);';
            $lines[] = '    findServer();';
            $lines[] = '    if (mqtt.connect(THING_REF, THING_REF, THING_SECRET)) {';
            $lines[] = '      mqtt.subscribe(topicIn.c_str());';
            $lines[] = '      Serial.println(F("zyrenn: logged in"));';
            $lines[] = '    } else {';
            $lines[] = '      Serial.printf("zyrenn: could not log in (%d)\n", mqtt.state());';
            $lines[] = '      byAddress = !byAddress;';
            $lines[] = '    }';
            $lines[] = '  }';
            $lines[] = '  mqtt.loop();';
        }

        $lines[] = '';
        $lines[] = '  // Each output back to rest once its time is up; a test goes on to its next step';
        $lines[] = '  unsigned long now = millis();';

        foreach ($out as $part) {
            $n = $part['name'];
            $second = $part['kind'] === 'servo' && ($part['settings']['turn'] ?? '180') === '180';
            $lines[] = "  if (until_{$n} && (long)(now - until_{$n}) >= 0) {";

            if ($second) {
                $lines[] = "    if (test_{$n} == 1) {";
                $lines[] = "      put_{$n}(135);";
                $lines[] = "      until_{$n} = now + min(3000UL, MOST_{$n});";
                $lines[] = "      test_{$n} = 2;";
                $lines[] = '    } else {';
                $lines[] = "      bool tested = test_{$n} != 0;";
                $lines[] = "      rest_{$n}();";
                $lines[] = "      if (tested) news(\"tested\", \"{$n}\");";
                $lines[] = '    }';
            } else {
                $lines[] = "    bool tested = test_{$n} != 0;";
                $lines[] = "    rest_{$n}();";
                $lines[] = "    if (tested) news(\"tested\", \"{$n}\");";
            }

            $lines[] = '  }';
        }

        $lines[] = '';
        $lines[] = '  readAll();';
        $lines[] = $esp32
            ? '  if (mqtt.connected() && now - saidAt >= SAY_EVERY_MS) {'
            : '  if (now - saidAt >= SAY_EVERY_MS) {';
        $lines[] = '    saidAt = now;';
        $lines[] = '    sayNow();';
        $lines[] = '  }';
        $lines[] = $own;
        $lines[] = '}';

        return $lines;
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
