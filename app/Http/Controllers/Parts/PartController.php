<?php

namespace App\Http\Controllers\Parts;

use App\Http\Controllers\Controller;
use App\Models\Design\Design;
use App\Models\Design\PartArt;
use App\Models\Design\PartData;
use App\Support\Board\Parts;
use App\Support\Design\DesignText;
use App\Support\Design\SystemParts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The Parts page: every part's record (resources/parts) -- what it is and
 * is rated for, its drawing, its 3D design -- for anyone to read, and for
 * the app's admins to change in place. A change is kept here over what is
 * kept with the code, for everyone (SystemParts): its data as PartData, its
 * drawing as PartArt (ModelStoreController keeps those), its design as the
 * Design that stands in for it.
 */
class PartController extends Controller
{
    /** A limit as a datasheet writes it: "20mA", "0.25W", "9V". */
    private const AMOUNT = '/^\d+(\.\d+)?\s*[mµuk]?[AWV]$/u';

    public function page(Request $request, ?string $name = null): Response
    {
        $who = fn ($model) => [
            'updated_at' => $model->updated_at?->toIso8601String(),
            'by' => ($model->editor ?? $model->creator ?? null)?->name,
        ];

        return Inertia::render('parts/Index', [
            'picked' => $name,
            'canEdit' => Gate::allows('admin'),
            // What has been changed, by whom and when: the rest is as built
            'edited' => [
                'designs' => Design::query()->whereNotNull('system_name')->with(['editor:id,name', 'creator:id,name'])->get()
                    ->mapWithKeys(fn (Design $design) => [$design->system_name => $who($design)]),
                'art' => PartArt::query()->with('editor:id,name')->get()
                    ->mapWithKeys(fn (PartArt $art) => [$art->symbol => $who($art)]),
                'data' => PartData::query()->with('editor:id,name')->get()
                    ->mapWithKeys(fn (PartData $data) => [$data->part => $who($data)]),
            ],
        ]);
    }

    /** What a part is, changed: the fields sent, each whole, for everyone. */
    public function saveData(Request $request, string $name): JsonResponse
    {
        Gate::authorize('admin');
        abort_unless(isset(Parts::records()[$name]), 404);

        $amount = ['nullable', 'string', 'max:20', 'regex:'.self::AMOUNT];
        $validated = $request->validate([
            'use' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'option' => ['sometimes', 'nullable', 'string', 'max:500'],
            'ratings' => ['sometimes', 'array', 'max:30'],
            'ratings.*.label' => ['required', 'string', 'max:60'],
            'ratings.*.value' => ['required', 'string', 'max:300'],
            'limits' => ['sometimes', 'array:current,power,voltage'],
            'limits.*' => $amount,
            'peaks' => ['sometimes', 'array:current,power,voltage'],
            'peaks.*' => $amount,
            'variants' => ['sometimes', 'array', 'max:30'],
            'variants.*.drop' => ['nullable', 'string', 'max:20', 'regex:'.self::AMOUNT],
            'variants.*.ratings' => ['nullable', 'array', 'max:10'],
            'variants.*.ratings.*.label' => ['required', 'string', 'max:60'],
            'variants.*.ratings.*.value' => ['required', 'string', 'max:300'],
        ]);

        // A variant is one the part has: its colour stays the part's own
        $known = Parts::records()[$name]['variants'] ?? [];

        if (isset($validated['variants']) && array_diff_key($validated['variants'], $known) !== []) {
            throw ValidationException::withMessages(['variants' => __('Only the variants it has can be changed.')]);
        }

        // Each field sent stands whole; a limit left empty is not said
        $data = [];

        foreach (Parts::EDITABLE as $field) {
            if (array_key_exists($field, $validated)) {
                $data[$field] = in_array($field, ['limits', 'peaks'], true)
                    ? array_filter((array) $validated[$field], fn ($each) => $each !== null && $each !== '')
                    : $validated[$field];
            }
        }

        PartData::query()->updateOrCreate(['part' => $name], [
            'data' => [...(PartData::query()->where('part', $name)->value('data') ?? []), ...$data],
            'updated_by' => $request->user()->id,
        ]);

        return response()->json(['version' => SystemParts::version()]);
    }

    /** Back to what is kept with the code. */
    public function resetData(string $name): JsonResponse
    {
        Gate::authorize('admin');
        PartData::query()->where('part', $name)->first()?->delete();

        return response()->json(['version' => SystemParts::version()]);
    }

    /**
     * A part's 3D design, written in place: kept as the design that stands
     * in for it -- a breadboard part's "model:<id>", a system part's own name.
     */
    public function saveModel(Request $request, string $name): JsonResponse
    {
        Gate::authorize('admin');
        abort_unless(isset(Parts::records()[$name]), 404);

        $validated = $request->validate([
            'title' => ['required', 'string', 'max:255'],
            'source' => ['required', 'string', 'max:200000'],
        ]);
        $problems = DesignText::read($validated['source'])['problems'];

        if ($problems !== []) {
            throw ValidationException::withMessages(['source' => __('Line :line: :message', $problems[0])]);
        }

        SystemParts::keepModel($request->user(), $this->designName($name), $validated['title'], $validated['source']);

        return response()->json(['version' => SystemParts::version()]);
    }

    /** Back to the design kept with the code. */
    public function resetModel(string $name): JsonResponse
    {
        Gate::authorize('admin');
        Design::query()->where('system_name', $this->designName($name))->first()?->delete();

        return response()->json(['version' => SystemParts::version()]);
    }

    /** The name of the design that stands in for a part's. */
    private function designName(string $name): string
    {
        return str_starts_with($name, 'system:') ? $name : "model:{$name}";
    }
}
