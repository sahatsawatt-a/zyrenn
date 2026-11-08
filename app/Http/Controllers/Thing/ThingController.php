<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Models\Owner;
use App\Models\Project;
use App\Models\Thing\Thing;
use App\Support\OwnerUrl;
use App\Support\Things\Broker;
use App\Support\Things\Network;
use App\Support\Things\ThingParts;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingSetup;
use App\Support\Things\ThingSketch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Things: real boards on the app's MQTT broker (#147) -- one's own, or a
 * project's, heard by anyone in it and told what to do, shown its secret,
 * renamed and taken away by its owners and editors.
 */
class ThingController extends Controller
{
    use ActsForOwner;

    public function index(Request $request): Response|JsonResponse
    {
        $owner = $this->owner($request);

        // Asked for by a robot's panel (RobotTarget), to pick one to drive;
        // a page visit (Inertia) still gets the page
        if ($request->wantsJson() && ! $request->header('X-Inertia')) {
            return response()->json([
                'things' => Thing::query()->of($owner)->orderBy('name')->get()->map(fn (Thing $thing) => self::shown($thing))->values(),
            ]);
        }

        return Inertia::render('things/Index', [
            'things' => Thing::query()->of($owner)->orderBy('name')->get()->map(fn (Thing $thing) => self::shown($thing))->values(),
            'can' => ['manage' => ! $owner instanceof Project || Gate::allows('contribute', $owner)],
            'urls' => ['store' => OwnerUrl::to($owner, 'things.store')],
            // What a part can be, and each board's pins, for its forms
            'catalogue' => ThingSetup::catalogue(),
            'broker' => [
                'on' => Broker::configured(),
                'host' => self::host($request),
                'port' => (int) config('things.mqtt_port'),
            ],
        ]);
    }

    /**
     * One thing on its own page (#178): what it is, whether it is on, and a
     * tab for each side of it.
     */
    public function show(Request $request, Thing $thing): Response
    {
        $owner = $this->allowed($request, $thing, tell: false);

        return Inertia::render('things/Show', [
            'thing' => self::shown($thing),
            'can' => ['manage' => $thing->toldBy($request->user())],
            'urls' => ['list' => OwnerUrl::to($owner, 'things.index')],
            'catalogue' => ThingSetup::catalogue(),
            'broker' => [
                'on' => Broker::configured(),
                'host' => self::host($request),
                'port' => (int) config('things.mqtt_port'),
            ],
        ]);
    }

    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');
        $validated = $request->validate(['name' => ['required', 'string', 'max:80']]);

        (new Thing(['name' => trim($validated['name'])]))->ownedBy($owner, $request->user())->save();

        return back();
    }

    public function update(Request $request, Thing $thing): RedirectResponse
    {
        $this->allowed($request, $thing, tell: true);
        $validated = $request->validate(['name' => ['required', 'string', 'max:80']]);

        $thing->update(['name' => trim($validated['name'])]);

        return back();
    }

    public function destroy(Request $request, Thing $thing): RedirectResponse
    {
        $this->allowed($request, $thing, tell: true);
        $thing->delete();

        return back();
    }

    /**
     * Its parts and its own settings, checked and kept; what is wired so it
     * won't work said with it, not refused.
     */
    public function parts(Request $request, Thing $thing): JsonResponse
    {
        $this->allowed($request, $thing, tell: true);
        $request->validate(['parts' => ['present', 'array'], 'settings' => ['sometimes', 'array']]);

        try {
            ThingSetup::save($thing, $request->input('parts'), $request->has('settings') ? (array) $request->input('settings') : null);
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json(['thing' => self::shown($thing->refresh())]);
    }

    /** Parts read off a Circuits drawing they may see, to look at before keeping. */
    public function fromCircuit(Request $request, Thing $thing): JsonResponse
    {
        $this->allowed($request, $thing, tell: true);
        $validated = $request->validate(['circuit' => ['required', 'string', 'max:16']]);
        $circuit = Board::query()->where('kind', Board::CIRCUIT)->where('ref_id', $validated['circuit'])->first();

        abort_unless($circuit !== null && Gate::allows('view', $circuit), 404);

        try {
            return response()->json(ThingSetup::fromCircuit($circuit, $thing));
        } catch (ThingProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    /**
     * Its secret, and its program (#169) with it filled in: for those who
     * may tell it what to do.
     */
    public function secret(Request $request, Thing $thing): JsonResponse
    {
        $this->allowed($request, $thing, tell: true);

        return response()->json([
            'secret' => $thing->secret,
            'sketch' => ThingSketch::for($thing, Network::here($request), secret: true),
        ]);
    }

    /**
     * A new secret, when the old one may have got out: the board needs its
     * sketch again before it can log in.
     */
    public function newSecret(Request $request, Thing $thing): JsonResponse
    {
        $this->allowed($request, $thing, tell: true);
        $thing->forceFill(['secret' => Thing::newSecret()])->save();

        return $this->secret($request, $thing);
    }

    /**
     * A login to the broker for this page, for this thing alone: it hears
     * what it says, and tells it what to do when this person may.
     */
    public function token(Request $request, Thing $thing): JsonResponse
    {
        $this->allowed($request, $thing, tell: false);
        abort_unless(Broker::configured(), 503, 'There is no MQTT broker on this machine.');

        return response()->json(Broker::token($request->user(), $thing, $thing->toldBy($request->user())));
    }

    /** The owner of a thing the user may see, or tell what to do. */
    private function allowed(Request $request, Thing $thing, bool $tell): Owner
    {
        abort_unless($tell ? $thing->toldBy($request->user()) : $thing->seenBy($request->user()), 403);

        return $thing->owner();
    }

    /** Where a board on the network reaches the broker. */
    private static function host(Request $request): string
    {
        return (string) (config('things.mqtt_host') ?: $request->getHost());
    }

    /**
     * @return array<string, mixed>
     */
    private static function shown(Thing $thing): array
    {
        $settings = $thing->settingsOf();

        return [
            ...$thing->only(['ref_id', 'name', 'online', 'last_message']),
            'last_seen_at' => $thing->last_seen_at?->toIso8601String(),
            'settings' => $settings,
            'parts' => $thing->partsOf(),
            'checks' => ThingParts::check($thing->partsOf(), $settings),
        ];
    }
}
