<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * A passkey belongs to the site it is made on, and a browser makes one only
 * for the address it is at: set once from APP_URL, a passkey asked for at
 * the public address (the tunnel) was refused -- "The RP ID ... is invalid
 * for this domain". So the app's own addresses -- APP_URL's and the public
 * one -- each have passkeys of their own, made and used where you are. Any
 * other address keeps APP_URL's, which a browser refuses there as before.
 */
class PasskeysWhereYouAre
{
    public function handle(Request $request, Closure $next): Response
    {
        $host = strtolower($request->getHost());
        $ours = array_filter(array_map(
            fn ($url) => is_string($url) ? strtolower((string) parse_url($url, PHP_URL_HOST)) : null,
            [config('app.url'), config('services.workflows.public_url')],
        ));

        if (in_array($host, $ours, true)) {
            config([
                'passkeys.relying_party_id' => $host,
                'passkeys.allowed_origins' => array_values(array_unique([
                    ...(array) config('passkeys.allowed_origins', []),
                    $request->getSchemeAndHttpHost(),
                ])),
            ]);
        }

        return $next($request);
    }
}
