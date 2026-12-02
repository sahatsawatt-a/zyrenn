<?php

namespace App\Support\Maps;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * OpenStreetMap's data asked in Overpass QL, of the public servers one after
 * another until one answers: each is shared and busy at times (overpass-api.de
 * took 47 s for a small question on 2026-11-30, maps.mail.ru 10 s for a whole
 * city's metro). Slow, so only ever asked from a queued job.
 */
class Overpass
{
    /** Quickest first, as measured 2026-11-30. */
    public const SERVERS = [
        'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
        'https://overpass-api.de/api/interpreter',
        'https://overpass.private.coffee/api/interpreter',
    ];

    public const USER_AGENT = 'zyrenn-maps';

    /**
     * The elements a query finds.
     *
     * @param  int  $seconds  how long one server may take; the query asks for the same
     * @param  int  $budget  how long all of them together may take
     * @return list<array<string, mixed>>
     */
    public static function query(string $ql, int $seconds = 75, int $budget = 150): array
    {
        $ql = "[out:json][timeout:{$seconds}];".$ql;
        $started = microtime(true);
        $why = [];

        foreach (self::SERVERS as $server) {
            if (microtime(true) - $started > $budget - $seconds) {
                break;
            }

            try {
                $response = Http::asForm()
                    ->timeout($seconds + 5)
                    ->withHeaders(['User-Agent' => self::USER_AGENT])
                    ->post($server, ['data' => $ql]);
            } catch (ConnectionException $failed) {
                $why[] = parse_url($server, PHP_URL_HOST).': '.$failed->getMessage();

                continue;
            }

            $body = $response->json();

            // A server out of time or too busy says so in a remark, with a 200
            if ($response->successful() && is_array($body) && isset($body['elements']) && empty($body['remark'])) {
                return array_values($body['elements']);
            }

            $why[] = parse_url($server, PHP_URL_HOST).': '.($body['remark'] ?? "answered {$response->status()}");
        }

        throw new RuntimeException('OpenStreetMap could not be asked just now ('.implode('; ', $why).').');
    }

    /** A value put in quotes in a query. */
    public static function quote(string $value): string
    {
        return '"'.addcslashes($value, '"\\').'"';
    }
}
