<?php

namespace App\Support;

/**
 * A link to give to someone else, at the app's public address when it has
 * one: copied from wherever the owner happens to be working, an address that
 * only reaches their own network would be no use to whoever gets it.
 */
final class PublicLink
{
    /** @param  array<array-key, mixed>|string  $parameters */
    public static function to(string $route, array|string $parameters): string
    {
        $public = rtrim((string) config('services.workflows.public_url'), '/');

        return $public !== '' ? $public.route($route, $parameters, false) : route($route, $parameters);
    }
}
