<?php

namespace App\Support\Workflow\Steps;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;

/**
 * What the services' ...Call classes share in how they call: a JSON API
 * asked by method, and yes and no written out in a form.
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
