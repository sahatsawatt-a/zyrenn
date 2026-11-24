<?php

namespace App\Support\Things\Sketch;

use App\Support\Things\ThingParts;

/**
 * ThingSketch: the code each part brings -- its globals, read at its
 * interval, said by name, an output put at a value and back to rest, told
 * to move, and tested on its own.
 */
trait WritesParts
{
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
}
