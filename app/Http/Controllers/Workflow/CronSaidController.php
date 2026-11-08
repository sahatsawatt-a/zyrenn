<?php

namespace App\Http\Controllers\Workflow;

use App\Http\Controllers\Controller;
use App\Support\Workflow\CronSaid;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * A schedule's cron line in words, with its next three runs in its time
 * zone, for the schedule setting as it is written (CronSaid).
 */
class CronSaidController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $validated = $request->validate([
            // One line, or several: a time each
            'line' => ['present', 'nullable', 'string', 'max:2000'],
            'zone' => ['nullable', 'string', 'max:64'],
        ]);

        return response()->json(CronSaid::of((string) ($validated['line'] ?? ''), $validated['zone'] ?? null));
    }
}
