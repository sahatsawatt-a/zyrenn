<?php

// Things (#147): real boards talking to the app over its own MQTT broker,
// docker/mqtt, loaded by docker/mqtt/compose.yml. Without a broker_url the
// app sends nothing to things; the pages still list them.
return [
    // The broker's own HTTP, on the compose network: the app publishes through it
    'broker_url' => env('THINGS_BROKER_URL'),

    // What the broker and the app tell each other they are: it sends this when
    // it asks whether a login is good and when it passes on what a thing said;
    // the app sends it when it publishes
    'broker_key' => env('THINGS_BROKER_KEY'),

    // Where a board on the network reaches the broker, written into its sketch
    // (#169): this machine's name on the network (mDNS, without ".local": the
    // board asks for it and is told the address it has now) and an address
    // tried when nothing answers to the name, this machine's on the LAN. Left
    // empty, the address the page was opened at
    'mqtt_name' => env('THINGS_MQTT_NAME'),
    'mqtt_host' => env('THINGS_MQTT_HOST'),
    'mqtt_port' => (int) env('THINGS_MQTT_PORT', 1883),

    // Where a browser reaches the broker, over a websocket through nginx
    'websocket_path' => env('THINGS_WEBSOCKET_PATH', '/mqtt'),

    // How long a browser's login to the broker is good for, in seconds: it is
    // asked for again each time the page connects
    'token_seconds' => (int) env('THINGS_TOKEN_SECONDS', 120),
];
