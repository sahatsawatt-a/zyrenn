<?php

namespace App\Http\Controllers\Admin;

use App\Events\AppUpdated;
use App\Http\Controllers\Controller;
use App\Support\Drive\PublicFiles;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Sleep;
use Inertia\Inertia;
use Inertia\Response;

/**
 * How the app is served, for its admins: PHP-FPM's workers (docker/php/
 * fpm.conf) -- how many there are, how many busy -- and a way to see that a
 * slow request holds up nothing else: several slow ones asked for at once,
 * and a quick one beside them.
 */
class ServerController extends Controller
{
    /** The longest a slow request may be asked to take, in seconds. */
    public const MOST_SECONDS = 10;

    public function page(): Response
    {
        Gate::authorize('admin');

        return Inertia::render('admin/Server', [
            'pool' => self::pool(),
            'publicFiles' => PublicFiles::settings(),
            'publicAddress' => config('services.workflows.public_url'),
        ]);
    }

    /** The workers now, asked again while the page is open. */
    /**
     * Whether large files are kept off the public address, and from what size.
     */
    public function publicFiles(Request $request): RedirectResponse
    {
        Gate::authorize('admin');

        $validated = $request->validate([
            'on' => ['required', 'boolean'],
            'most_mb' => ['required', 'integer', 'between:1,2048'],
            'signed' => ['required', 'boolean'],
            'local' => ['nullable', 'string', 'max:200'],
        ]);

        PublicFiles::set([
            'on' => (bool) $validated['on'],
            'most_mb' => (int) $validated['most_mb'],
            'signed' => (bool) $validated['signed'],
            'local' => (string) ($validated['local'] ?? ''),
        ]);

        return back();
    }

    public function workers(): JsonResponse
    {
        Gate::authorize('admin');

        return response()->json(self::pool());
    }

    /** A request that takes its time, as an export or an AI answer does. */
    public function slow(Request $request): JsonResponse
    {
        Gate::authorize('admin');

        $seconds = (int) $request->validate(['seconds' => ['required', 'integer', 'min:1', 'max:'.self::MOST_SECONDS]])['seconds'];
        $began = microtime(true);

        Sleep::for($seconds)->seconds();

        return response()->json(['worker' => getmypid(), 'took' => (int) round((microtime(true) - $began) * 1000)]);
    }

    /**
     * The notice an update brings ("Zyrenn was updated", then a reload at a
     * quiet moment), told to the admin who asks and nobody else: to see it,
     * or for a check to film it, without reloading anyone's pages.
     */
    public function updateNotice(Request $request): JsonResponse
    {
        Gate::authorize('admin');

        broadcast(new AppUpdated('preview-'.now()->getTimestamp(), $request->user()->id));

        return response()->json(['told' => $request->user()->id]);
    }

    /** A request with nothing to do: answered at once, by whichever worker is free. */
    public function quick(): JsonResponse
    {
        Gate::authorize('admin');

        return response()->json(['worker' => getmypid()]);
    }

    /**
     * PHP-FPM's pool as it is now; under anything else (the command line,
     * a test) only what serves the app.
     *
     * @return array{served_by: string, workers: int|null, busy: int|null, idle: int|null, busiest: int|null, waiting: int|null, since: int|null}
     */
    private static function pool(): array
    {
        $status = function_exists('fpm_get_status') ? fpm_get_status() : false;

        if (! is_array($status)) {
            return ['served_by' => PHP_SAPI, 'workers' => null, 'busy' => null, 'idle' => null, 'busiest' => null, 'waiting' => null, 'since' => null];
        }

        return [
            'served_by' => 'PHP-FPM',
            'workers' => (int) $status['total-processes'],
            'busy' => (int) $status['active-processes'],
            'idle' => (int) $status['idle-processes'],
            // The most busy at once since it started
            'busiest' => (int) $status['max-active-processes'],
            // Requests waiting for a free worker just now
            'waiting' => (int) $status['listen-queue'],
            'since' => (int) $status['start-time'],
        ];
    }
}
