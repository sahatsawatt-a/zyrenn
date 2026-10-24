<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Design\Design;
use App\Models\Design\PartArt;
use App\Support\Design\SystemParts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The system's parts store, for its admins: the designs the app draws for
 * everyone -- the parts a circuit shows in 3D, the pieces they are made from
 * -- and the breadboard parts' drawings. Each is kept with the code
 * (resources/js/features/designs/system, features/circuits), so the page has
 * it already; one an admin changed is kept here and stands in for it
 * (SystemParts): a design in the builder, a drawing as its SVG.
 */
class ModelStoreController extends Controller
{
    /** An SVG drawing, at most: a part's picture, not a photograph. */
    private const MAX_SVG = 200_000;

    public function page(): Response
    {
        Gate::authorize('admin');

        return Inertia::render('admin/Models', [
            // What has been changed, by whom and when: the rest is as built
            'edited' => [
                'designs' => Design::query()->whereNotNull('system_name')->with(['editor:id,name', 'creator:id,name'])->get()
                    ->mapWithKeys(fn (Design $design) => [$design->system_name => [
                        'ref_id' => $design->ref_id,
                        'updated_at' => $design->updated_at?->toIso8601String(),
                        'by' => ($design->editor ?? $design->creator)?->name,
                    ]]),
                'art' => PartArt::query()->with('editor:id,name')->get()
                    ->mapWithKeys(fn (PartArt $art) => [$art->symbol => [
                        'updated_at' => $art->updated_at?->toIso8601String(),
                        'by' => $art->editor?->name,
                    ]]),
            ],
        ]);
    }

    /**
     * One of the system's designs opened in the builder: the design that
     * stands in for it, made from what it is now the first time.
     */
    public function edit(Request $request): RedirectResponse
    {
        Gate::authorize('admin');

        $validated = $request->validate([
            'name' => ['required', 'string', 'regex:'.SystemParts::NAME],
            'title' => ['required', 'string', 'max:255'],
            'source' => ['required', 'string', 'max:200000'],
        ]);

        $design = SystemParts::design($request->user(), $validated['name'], $validated['title'], $validated['source']);

        return to_route('designs.show', $design);
    }

    /**
     * Back to the design kept with the code: the one that stood in for it
     * goes.
     */
    public function reset(string $name): RedirectResponse
    {
        Gate::authorize('admin');

        Design::query()->where('system_name', $name)->first()?->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Back to the built-in design.')]);

        return back();
    }

    /** A breadboard part's drawing, changed: its SVG, for everyone. */
    public function saveArt(Request $request, string $symbol): JsonResponse
    {
        Gate::authorize('admin');

        $validated = $request->validate([
            'svg' => ['required', 'string', 'max:'.self::MAX_SVG, function (string $attribute, mixed $value, \Closure $fail) {
                if (! SystemParts::safeSvg((string) $value)) {
                    $fail(__('It has to be one <svg> picture, with nothing in it that runs or links elsewhere.'));
                }
            }],
        ]);

        $art = PartArt::query()->updateOrCreate(['symbol' => $symbol], [
            'svg' => trim($validated['svg']),
            'updated_by' => $request->user()->id,
        ]);

        return response()->json([
            'version' => SystemParts::version(),
            'updated_at' => $art->updated_at?->toIso8601String(),
        ]);
    }

    /** Back to the drawing kept with the code. */
    public function resetArt(string $symbol): JsonResponse
    {
        Gate::authorize('admin');

        PartArt::query()->where('symbol', $symbol)->first()?->delete();

        return response()->json(['version' => SystemParts::version()]);
    }

    /** Everything changed, for a page to draw with. */
    public function served(): JsonResponse
    {
        return response()->json(SystemParts::served())
            ->header('Cache-Control', 'no-cache');
    }
}
