<?php

namespace App\Support\FloorPlan;

use App\Models\Board\Board;
use App\Support\Chrome\Chrome;
use App\Support\Live\Collab;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\URL;
use RuntimeException;

/**
 * A house looked at from several sides, as a person in it would see it: the
 * `chrome` service opens a page that builds the house with the app's own 3D
 * and shoots it from each view asked for -- a room's corners, its ceiling,
 * above it with the roof off, round the outside, points given -- laid out on
 * one sheet (pages/houses/Views, features/houses/views.ts). For MCP to check
 * its work by eye. Reached by a signed link: the browser is signed in as
 * nobody. Drawn without a graphics card, so a big house takes a while.
 */
class HouseViews
{
    /** How long the signed link the browser follows stays good. */
    private const LINK_MINUTES = 5;

    /** How long the page may take to build the house and shoot it. */
    private const RUN_MS = 170_000;

    /**
     * The sheet of pictures (JPEG bytes), each view said back, and the room's
     * numbers when a room was asked for.
     *
     * @param  array<string, mixed>  $ask  room, views, outside, above, storey, phase, plan (as features/houses/views.ts has them)
     * @return array{jpeg: string|null, plan: string|null, views: list<array<string, mixed>>, room: array<string, mixed>|null}
     *
     * @throws ConnectionException when the browser can't be reached
     * @throws RuntimeException when nothing could be drawn
     */
    public static function look(Board $board, array $ask): array
    {
        // As everyone drawing on it has it now
        Collab::flush($board);

        $response = Chrome::post('/run', [
            'url' => Chrome::at(URL::temporarySignedRoute(
                'houses.views',
                now()->addMinutes(self::LINK_MINUTES),
                ['board' => $board, 'ask' => json_encode($ask, JSON_UNESCAPED_UNICODE)],
                absolute: false,
            )),
            'timeout' => self::RUN_MS,
        ], (int) ceil(self::RUN_MS / 1000) + 15);

        $said = json_decode((string) $response->json('result', ''), true);

        if (! is_array($said)) {
            throw new RuntimeException('The house page said nothing back.');
        }

        if (isset($said['error'])) {
            throw new RuntimeException((string) $said['error']);
        }

        $jpeg = self::picture($said['image'] ?? null);
        $plan = self::picture($said['plan'] ?? null);

        if ($jpeg === null && $plan === null) {
            throw new RuntimeException('The house page sent back no picture.');
        }

        return [
            'jpeg' => $jpeg,
            'plan' => $plan,
            'views' => array_values((array) ($said['views'] ?? [])),
            'room' => is_array($said['room'] ?? null) ? $said['room'] : null,
        ];
    }

    /** A JPEG data URL's bytes, or null for none. */
    private static function picture(mixed $url): ?string
    {
        if (! is_string($url) || ! preg_match('#^data:image/jpeg;base64,(.+)$#', $url, $match)) {
            return null;
        }

        $bytes = base64_decode($match[1], true);

        return $bytes === false ? null : $bytes;
    }
}
