<?php

namespace App\Http\Controllers\Workflow;

use App\Http\Controllers\Controller;
use App\Models\Workflow\Workflow;
use App\Support\Workflow\CronSaid;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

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
            // Which workflow's step it is, to say what came of a time once,
            // on a date, that is past (one the asker may see)
            'workflow' => ['nullable', 'string', 'max:32'],
            'step' => ['nullable', 'string', 'max:64'],
        ]);

        $workflow = isset($validated['workflow'], $validated['step'])
            ? Workflow::where('ref_id', $validated['workflow'])->first()
            : null;
        $ran = $workflow && $request->user()?->can('view', $workflow)
            ? function (Carbon $once) use ($workflow, $validated) {
                $run = $workflow->runs()->where('trigger_node_id', $validated['step'])
                    ->where('created_at', '>=', $once->copy()->utc())->oldest()->first();

                return $run ? ['at' => Carbon::instance($run->created_at), 'late' => (bool) ($run->trigger_data['late'] ?? false)] : null;
            }
        : null;

        return response()->json(CronSaid::of((string) ($validated['line'] ?? ''), $validated['zone'] ?? null, 3, $ran));
    }
}
