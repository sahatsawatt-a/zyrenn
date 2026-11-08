<?php

namespace App\Http\Controllers\Design;

use App\Http\Controllers\Controller;
use App\Models\Design\Design;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * A robot's program as blocks (#153), kept with its design: read when its
 * Robot view's Program is opened, saved a moment after each change. Apart
 * from the design's own save, so it neither counts a revision nor clashes
 * with the text being edited beside it.
 */
class DesignProgramController extends Controller
{
    /** The most a program may be, as JSON: far more than any robot needs. */
    public const MAX_BYTES = 200000;

    /** The Uno's pins a sketch may use. */
    private const PINS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'];

    public function show(Design $design): JsonResponse
    {
        Gate::authorize('view', $design);

        return response()->json(['program' => $design->program]);
    }

    public function update(Request $request, Design $design): JsonResponse
    {
        Gate::authorize('update', $design);

        $validated = $request->validate([
            'program' => ['present', 'nullable', 'array'],
            'program.blocks' => ['sometimes', 'array'],
            'program.pins' => ['sometimes', 'array'],
            'program.pins.*' => ['array'],
            'program.pins.*.*' => ['nullable', 'string', 'in:'.implode(',', self::PINS)],
        ]);

        $program = $validated['program'] === null ? null : $request->input('program');

        if ($program !== null && ! is_array($program['blocks'] ?? null)) {
            throw ValidationException::withMessages(['program.blocks' => __('A program needs its blocks.')]);
        }

        if ($program !== null && strlen((string) json_encode($program)) > self::MAX_BYTES) {
            throw ValidationException::withMessages(['program' => __('The program is too big to keep.')]);
        }

        $design->program = $program;
        $design->save();

        return response()->json(['blocks' => Design::blockCount($program)]);
    }
}
