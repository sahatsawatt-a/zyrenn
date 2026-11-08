<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\ThingHistory;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Carbon;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
A thing's readings over days (kept one point a minute, for 30 days unless the thing says): one reading
("reading", a path as get-thing's "readings" give it: "sensors.soil", "sensors.dht_temp") over a span,
in steps -- each step's average, low and high, as calibrated. "span": hour, day or week (day unless
said), or "from"/"to" (ISO times) with "step" in seconds (60 at the least). Left without "reading", the
readings it has history for.
TEXT)]
class GetThingHistory extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'reading' => $schema->string()->max(64)->description('The reading, by its path: "sensors.soil".'),
            'span' => $schema->string()->enum(array_keys(ThingHistory::SPANS))->description('The last hour, day or week.'),
            'from' => $schema->string()->description('From when, ISO 8601, in place of "span".'),
            'to' => $schema->string()->description('To when, ISO 8601; now unless said.'),
            'step' => $schema->integer()->min(60)->description('Seconds a step, with "from".'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'reading' => ['sometimes', 'string', 'max:64'],
            'span' => ['sometimes', 'in:'.implode(',', array_keys(ThingHistory::SPANS))],
            'from' => ['sometimes', 'date'],
            'to' => ['sometimes', 'date'],
            'step' => ['sometimes', 'integer', 'min:60', 'max:86400'],
        ]);
        $thing = $this->thing($this->targetOwner($request), $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        if (! ThingHistory::ready()) {
            return Response::error('Readings aren\'t kept on this machine yet: the history table waits for its migration.');
        }

        [$seconds, $step] = ThingHistory::SPANS[$validated['span'] ?? 'day'];
        $to = isset($validated['to']) ? Carbon::parse($validated['to']) : now();
        $from = isset($validated['from']) ? Carbon::parse($validated['from']) : $to->copy()->subSeconds($seconds);
        $step = $validated['step'] ?? (isset($validated['from']) ? max(60, (int) ceil($from->diffInSeconds($to, true) / 200 / 60) * 60) : $step);

        if (! isset($validated['reading'])) {
            return Response::structured(['ref_id' => $thing->ref_id, 'days' => ThingHistory::daysOf($thing), 'readings' => ThingHistory::paths($thing, $from)]);
        }

        return Response::structured([
            'ref_id' => $thing->ref_id,
            'reading' => $validated['reading'],
            'from' => $from->toIso8601String(),
            'to' => $to->toIso8601String(),
            'step' => $step,
            'points' => ThingHistory::series($thing, $validated['reading'], $from, $to, $step),
        ]);
    }
}
