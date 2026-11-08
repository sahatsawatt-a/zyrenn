<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Controller;
use App\Models\Thing\Thing;
use App\Support\Things\Broker;
use App\Support\Things\ThingAlerts;
use App\Support\Things\ThingHistory;
use App\Support\Things\ThingTests;
use App\Support\Workflow\Inbound\ThingHeard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What the MQTT broker (docker/mqtt) asks of the app, with its key: whether
 * a login is good, and what things said and whether they are on.
 */
class ThingBrokerController extends Controller
{
    /** The most of what a thing said that is kept, as JSON. */
    private const MOST_KEPT = 16 * 1024;

    public function auth(Request $request): JsonResponse
    {
        $this->fromBroker($request);
        $validated = $request->validate([
            'username' => ['present', 'nullable', 'string', 'max:64'],
            'password' => ['present', 'nullable', 'string', 'max:4096'],
        ]);

        return response()->json(Broker::login((string) $validated['username'], (string) $validated['password']));
    }

    /** A thing said something: kept as the last it said, and heard by its workflows. */
    public function heard(Request $request): JsonResponse
    {
        $this->fromBroker($request);
        $validated = $request->validate([
            'ref' => ['required', 'string', 'max:16'],
            'message' => ['present', 'array'],
        ]);
        $thing = Thing::query()->where('ref_id', $validated['ref'])->firstOrFail();
        $message = $validated['message'];
        $before = $thing->last_message;

        $thing->forceFill([
            'online' => true,
            'last_seen_at' => now(),
            ...strlen((string) json_encode($message)) <= self::MOST_KEPT ? ['last_message' => $message] : [],
        ])->save();

        // A test running on it hears it too (#171); its readings kept by the minute and its alerts checked (#173)
        ThingTests::heard($thing, $message);

        if (! isset($message['event'])) {
            ThingHistory::keep($thing, $message);
        }

        ThingAlerts::check($thing);

        return response()->json(['ok' => true, 'runs' => ThingHeard::heard($thing, $message, $before)]);
    }

    /** A thing logged in, or its last login went. */
    public function seen(Request $request): JsonResponse
    {
        $this->fromBroker($request);
        $validated = $request->validate([
            'ref' => ['required', 'string', 'max:16'],
            'online' => ['required', 'boolean'],
        ]);

        $thing = Thing::query()->where('ref_id', $validated['ref'])->firstOrFail();
        $thing->forceFill(['online' => $validated['online'], 'last_seen_at' => now()])->save();
        // Gone, or back: an "offline" alert hears it at once (#173)
        ThingAlerts::check($thing);

        return response()->json(['ok' => true]);
    }

    private function fromBroker(Request $request): void
    {
        abort_unless(Broker::asks($request), 403);
    }
}
