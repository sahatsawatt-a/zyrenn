<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Jobs\GradeRobotTry;
use Illuminate\Support\Facades\Cache;
use Inertia\Inertia;
use Inertia\Response;

/**
 * The page the server's own browser opens to judge one robot program
 * (GradeRobotTry): its challenge and blocks, once, by a single-use token.
 * Nothing else is on it, and it is no use to anyone else: once opened, the
 * token is spent.
 */
class RobotGradeController extends Controller
{
    public function show(string $token): Response
    {
        $run = Cache::pull(GradeRobotTry::KEY.$token);

        abort_unless(is_array($run), 404);

        return Inertia::render('robots/Grade', [
            'challenge' => $run['challenge'],
            'blocks' => $run['blocks'],
        ]);
    }
}
