<?php

namespace App\Http\Controllers\Browser;

use App\Http\Controllers\Controller;
use App\Models\Browser\BrowserRun;
use App\Support\Browser\FilmJoin;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A demo run's films joined into one video (FilmJoin): asked for by whoever
 * may change its suite, and followed until it is made.
 */
class BrowserFilmJoinController extends Controller
{
    public function store(Request $request, BrowserRun $browserRun): JsonResponse
    {
        Gate::authorize('update', $browserRun->suite);
        abort_unless($browserRun->ended(), 422, 'This run has not ended yet.');

        $id = FilmJoin::ask($browserRun, $request->user());

        return response()->json(['join' => $id, 'url' => route('checks.joins.show', $id)], 202);
    }

    public function show(Request $request, string $join): JsonResponse
    {
        $state = FilmJoin::state($join, $request->user());
        abort_if($state === null, 404, 'That join is not being made.');

        return response()->json($state);
    }
}
