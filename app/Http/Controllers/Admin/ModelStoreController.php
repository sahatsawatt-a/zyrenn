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

/**
 * The system's parts as its admins change them, from the Parts page
 * (PartController, which shows them): a breadboard part's drawing as its
 * SVG, kept here, and every change served to the pages that draw them
 * (SystemParts). A design opened in the builder stands in for one too.
 */
class ModelStoreController extends Controller
{
    /** An SVG drawing, at most: a part's picture, not a photograph. */
    private const MAX_SVG = 200_000;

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
