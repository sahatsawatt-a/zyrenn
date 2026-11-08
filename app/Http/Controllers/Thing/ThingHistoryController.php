<?php

namespace App\Http\Controllers\Thing;

use App\Http\Controllers\Controller;
use App\Models\Thing\Thing;
use App\Support\Things\ThingAlerts;
use App\Support\Things\ThingHistory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * A thing's readings kept for days (#173): the last hour, day or week of
 * each, drawn in steps; the whole of a span as CSV; and how many days it
 * keeps them.
 */
class ThingHistoryController extends Controller
{
    public function show(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->seenBy($request->user()), 403);
        $validated = $request->validate(['span' => ['sometimes', 'in:'.implode(',', array_keys(ThingHistory::SPANS))]]);
        $span = $validated['span'] ?? 'day';
        [$seconds, $step] = ThingHistory::SPANS[$span];
        $to = now();
        $from = $to->copy()->subSeconds($seconds);
        // Each reading's name and unit, from its parts
        $named = collect(ThingAlerts::readable($thing))->keyBy('path');

        return response()->json([
            'span' => $span,
            'from' => $from->toIso8601String(),
            'to' => $to->toIso8601String(),
            'step' => $step,
            'days' => ThingHistory::daysOf($thing),
            'kept' => ThingHistory::ready(),
            'readings' => array_map(fn (string $path) => [
                'path' => $path,
                'label' => $named->get($path)['label'] ?? $path,
                'unit' => $named->get($path)['unit'] ?? '',
                'points' => ThingHistory::series($thing, $path, $from, $to, $step),
            ], ThingHistory::paths($thing, $from)),
        ]);
    }

    public function csv(Request $request, Thing $thing): StreamedResponse
    {
        abort_unless($thing->seenBy($request->user()), 403);
        $validated = $request->validate(['days' => ['sometimes', 'integer', 'min:1', 'max:'.ThingHistory::MOST_DAYS]]);
        $to = now();
        $from = $to->copy()->subDays($validated['days'] ?? ThingHistory::daysOf($thing));

        return response()->streamDownload(function () use ($thing, $from, $to) {
            foreach (ThingHistory::csv($thing, $from, $to) as $line) {
                echo $line;
            }
        }, Str::slug($thing->name ?: 'thing').'-'.$to->format('Y-m-d').'.csv', ['Content-Type' => 'text/csv; charset=utf-8']);
    }

    public function days(Request $request, Thing $thing): JsonResponse
    {
        abort_unless($thing->toldBy($request->user()), 403);
        $validated = $request->validate(['days' => ['required', 'integer', 'min:1', 'max:'.ThingHistory::MOST_DAYS]]);
        $settings = $thing->getAttribute('settings');
        $thing->forceFill(['settings' => [...(is_array($settings) ? $settings : []), 'history_days' => $validated['days']]])->save();

        return response()->json(['days' => ThingHistory::daysOf($thing)]);
    }
}
