<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Controller;
use App\Support\Arduino\Arduino;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

class ArduinoController extends Controller
{
    /**
     * A sketch made into the program the board simulator runs (#105): {hex},
     * or {errors: [{line, message}]} when it didn't compile -- an answer, not
     * a failure. 503 when the compiler is not there or is busy.
     */
    public function compile(Request $request): JsonResponse
    {
        $request->validate([
            'sketch' => ['required', 'string', 'max:'.Arduino::MOST_BYTES],
        ], [
            'sketch.max' => 'A sketch can be at most '.(Arduino::MOST_BYTES / 1024).' KB.',
        ]);

        try {
            return response()->json(Arduino::compile($request->string('sketch')->toString()));
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 503);
        }
    }

    /**
     * Libraries in the Arduino library list, by words (#169): what a thing's
     * sketch can use beyond the compiler's own, installed when it compiles.
     */
    public function libraries(Request $request): JsonResponse
    {
        $validated = $request->validate(['q' => ['required', 'string', 'min:2', 'max:60']]);

        try {
            return response()->json(['libraries' => Arduino::libraries($validated['q'])]);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 503);
        }
    }
}
