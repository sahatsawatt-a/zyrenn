<?php

namespace App\Support\Cutout;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The cut-out model: the `cutout` service (docker/cutout, BiRefNet), on a
 * machine that loads docker/cutout/compose.yml. It says of each pixel of a
 * photo how much it belongs to what the photo is of, for the photo editor's
 * "Remove background". Everything that asks it goes through here.
 */
final class Cutout
{
    /** Whether this machine has the model: services.cutout.url is set. */
    public static function on(): bool
    {
        return filled(config('services.cutout.url'));
    }

    /**
     * What to keep of a photo: a grey PNG as large as it, white what it is
     * of and black what is behind.
     *
     * @param  string  $photo  its bytes
     *
     * @throws CutoutBusy when the graphics card is taken: ask again in a while
     * @throws RuntimeException when the model is off, cannot be reached or refuses
     */
    public static function kept(string $photo): string
    {
        if (! self::on()) {
            throw new RuntimeException('Removing a background is not set up on this machine');
        }

        try {
            $response = Http::timeout(100)->connectTimeout(5)
                ->withBody($photo, 'application/octet-stream')
                ->post(rtrim((string) config('services.cutout.url'), '/').'/cutout');
        } catch (ConnectionException) {
            throw new RuntimeException('The service that removes backgrounds is not running');
        }

        $said = $response->successful() ? null : $response->json('detail');

        if ($response->status() === 503 && $response->json('busy') === true) {
            throw new CutoutBusy(is_string($said) ? $said : 'The graphics card is busy with something else');
        }

        if (! $response->successful()) {
            throw new RuntimeException(is_string($said) ? $said : 'The service that removes backgrounds answered '.$response->status());
        }

        return $response->body();
    }
}
