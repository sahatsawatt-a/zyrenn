<?php

namespace App\Http\Middleware;

use Illuminate\Routing\Middleware\ThrottleRequests;

/**
 * throttle:N,M as each route's own: Laravel keys an unnamed limit by who is
 * asking alone, so a person's calls to every throttled route counted against
 * each one's limit -- busy on one page, refused on another. Here the key is
 * who is asking on this route (its name, else its method and path). A limit
 * named by RateLimiter::for keeps its own key, as it always did.
 */
class ThrottlePerRoute extends ThrottleRequests
{
    protected function resolveRequestSignature($request)
    {
        $route = $request->route();
        $where = $route === null ? '' : ($route->getName() ?? implode('|', $route->methods()).' '.$route->uri());

        return sha1(parent::resolveRequestSignature($request).'|'.$where);
    }
}
