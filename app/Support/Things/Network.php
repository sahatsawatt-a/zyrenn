<?php

namespace App\Support\Things;

use Illuminate\Http\Request;

/**
 * Where a board on the network finds the app's broker (#169): this machine's
 * name there (mDNS: a board asks for "<name>.local" and is answered with the
 * address it has now, wherever the machine has moved to), and an address to
 * try when nothing answers to the name. Written into a thing's sketch.
 */
final readonly class Network
{
    public function __construct(
        /** Its name on the network, without ".local"; empty when it has none */
        public string $name,
        public string $address,
        public int $port,
    ) {}

    /**
     * This machine's, from config things.mqtt_name and things.mqtt_host; the
     * address the page was opened at when no address is set.
     */
    public static function here(?Request $request = null): self
    {
        $name = strtolower(trim((string) config('things.mqtt_name')));
        $address = (string) (config('things.mqtt_host') ?: $request?->getHost() ?: 'localhost');

        return new self(
            (string) preg_replace('/[^a-z0-9\-]/', '', (string) preg_replace('/\.local$/', '', $name)),
            (string) preg_replace('/[^A-Za-z0-9.\-:]/', '', $address),
            (int) config('things.mqtt_port'),
        );
    }

    /** What is shown of it: the name looked for first, then the address. */
    public function said(): string
    {
        return $this->name !== ''
            ? "{$this->name}.local, else {$this->address}, port {$this->port}"
            : "{$this->address}, port {$this->port}";
    }
}
