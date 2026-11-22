<?php

namespace App\Support\Workflow\Steps;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;

/**
 * What the services' ...Call classes share in how they call: a JSON API
 * asked by method and its answer read, and yes and no written out in a form.
 */
final class ServiceCalls
{
    /**
     * A call to a JSON API: a GET asks with its data as the query, a DELETE
     * sends none, anything else sends it as the body -- an object for an
     * API that wants {} rather than [] when there is nothing in it.
     *
     * @param  array<mixed>|object  $data
     */
    public static function json(PendingRequest $request, string $method, string $url, array|object $data = []): Response
    {
        return match ($method) {
            'GET' => $request->get($url, (array) $data),
            'DELETE' => $request->delete($url),
            default => $request->send($method, $url, ['json' => $data]),
        };
    }

    /**
     * A JSON answer's body; [] for one that isn't an object or a list.
     *
     * @return array<mixed>
     */
    public static function body(Response $response): array
    {
        $body = $response->json();

        return is_array($body) ? $body : [];
    }

    /**
     * What a refusal said, from its JSON's "message" -- or that it said
     * nothing it could be read by, and with what status.
     */
    public static function said(Response $response): string
    {
        $said = $response->json('message');

        return is_string($said) ? $said : "nothing it could be read by ({$response->status()}).";
    }

    /**
     * Yes and no as a form gives them (Stripe, Opn): true and false, at
     * any depth.
     *
     * @param  array<mixed>  $data
     * @return array<mixed>
     */
    public static function form(array $data): array
    {
        return array_map(fn ($value) => match (true) {
            is_bool($value) => $value ? 'true' : 'false',
            is_array($value) => self::form($value),
            default => $value,
        }, $data);
    }
}
