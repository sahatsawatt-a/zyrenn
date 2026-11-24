<?php

namespace App\Support\Things\Sketch;

/**
 * ThingSketch: the sketch the parts' code goes in -- an ESP32's Wi-Fi, the
 * serial commands typed to it, setup() and loop().
 */
trait WritesFrame
{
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
}
