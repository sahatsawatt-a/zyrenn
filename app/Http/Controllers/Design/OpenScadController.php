<?php

namespace App\Http\Controllers\Design;

use App\Http\Controllers\Controller;
use App\Support\Design\OpenScad;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * OpenSCAD read into a design's own text, to look at before it is made a
 * design: what it comes to, what it can't make (by its OpenSCAD line), and
 * what it reads only near enough. Nothing is kept; the design is made from
 * the text it gives, as any other.
 */
class OpenScadController extends Controller
{
    public function read(Request $request): JsonResponse
    {
        $validated = $request->validate(['openscad' => ['required', 'string', 'max:'.DesignController::MAX_SOURCE]]);

        return response()->json(OpenScad::translate($validated['openscad']));
    }
}
