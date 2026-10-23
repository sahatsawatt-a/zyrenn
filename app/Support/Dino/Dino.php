<?php

namespace App\Support\Dino;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The picture model: the `dino` service (docker/dino, DINOv2, brought over
 * from AcadeSK), on a machine that loads docker-compose.dino.yml. It turns a
 * picture into a vector -- numbers that say how it looks, of unit length, so
 * two pictures are as alike as the dot product of theirs (docker/dino/server.py
 * says what a vector is made of). Everything that
 * asks it goes through here: PictureLooks, for "Find similar" in the Drive.
 */
final class Dino
{
    /** The most pictures it is sent in one go (server.py's MOST_AT_ONCE). */
    public const AT_ONCE = 16;

    /** Whether this machine has the model: services.dino.url is set. */
    public static function on(): bool
    {
        return filled(config('services.dino.url'));
    }

    /**
     * Each picture's vector, in the order given -- or, in its place, why the
     * model could not read that one -- and the model that made them.
     *
     * @param  list<string>  $pictures  each a picture's bytes
     * @return array{model: string, results: list<list<float>|string>}
     *
     * @throws RuntimeException when the model is off, cannot be reached or refuses
     */
    public static function embed(array $pictures): array
    {
        if (! self::on()) {
            throw new RuntimeException('The picture model is not set up on this machine');
        }

        $model = '';
        $results = [];

        foreach (array_chunk($pictures, self::AT_ONCE) as $some) {
            try {
                $response = Http::timeout(120)->connectTimeout(5)
                    ->post(rtrim((string) config('services.dino.url'), '/').'/embed', [
                        'images' => array_map(base64_encode(...), $some),
                    ]);
            } catch (ConnectionException) {
                throw new RuntimeException('The picture model is not running');
            }

            if (! $response->successful()) {
                throw new RuntimeException('The picture model answered '.$response->status().': '.mb_substr(trim($response->body()), 0, 300));
            }

            $model = (string) $response->json('model');

            foreach ((array) $response->json('results') as $result) {
                $results[] = is_array($result['vector'] ?? null)
                    ? array_values(array_map(floatval(...), $result['vector']))
                    : (string) ($result['error'] ?? 'Not read');
            }
        }

        return ['model' => $model, 'results' => $results];
    }

    /**
     * Where the model looks in a picture, for the Lab: the picture with a
     * heat map over it (`over`), the map alone (`map`), both JPEG data URIs,
     * how many patches across and down (`grid`), and where it ran (`device`).
     *
     * @return array{over: string, map: string, grid: list<int>, device: string}
     *
     * @throws RuntimeException when the model is off, cannot be reached or refuses
     */
    public static function attention(string $picture): array
    {
        if (! self::on()) {
            throw new RuntimeException('The picture model is not set up on this machine');
        }

        try {
            $response = Http::timeout(60)->connectTimeout(5)
                ->post(rtrim((string) config('services.dino.url'), '/').'/attention', ['image' => base64_encode($picture)]);
        } catch (ConnectionException) {
            throw new RuntimeException('The picture model is not running');
        }

        if (! $response->successful()) {
            $said = $response->json('detail');

            throw new RuntimeException(is_string($said) ? $said : 'The picture model answered '.$response->status());
        }

        return [
            'over' => (string) $response->json('over'),
            'map' => (string) $response->json('map'),
            'grid' => array_values(array_map(intval(...), (array) $response->json('grid'))),
            'device' => (string) $response->json('device'),
        ];
    }
}
