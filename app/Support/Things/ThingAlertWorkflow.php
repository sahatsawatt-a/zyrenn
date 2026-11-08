<?php

namespace App\Support\Things;

use App\Models\Connection;
use App\Models\Thing\Thing;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Audit\Audit;
use App\Support\Connections\Services;

/**
 * "Make a workflow from this" (#173): one of a thing's alerts as a workflow
 * of its own, the next step up for anything more -- started by what the
 * thing says (trigger.thing, when the reading changes, at most once a
 * minute), an If on the same rule (its calibration written into it) and a
 * message where the alert goes. Left as a draft to change and turn on.
 */
final class ThingAlertWorkflow
{
    /** @throws ThingProblem */
    public static function make(Thing $thing, string $id, User $by): Workflow
    {
        $alert = collect(ThingAlerts::of($thing))->firstWhere('id', $id);

        if ($alert === null) {
            throw new ThingProblem('It has no such alert.');
        }

        if ($alert['reading'] === ThingAlerts::OFFLINE) {
            throw new ThingProblem('An "offline" alert has no workflow step to start it: it stays an alert.');
        }

        $value = self::real($thing, $alert['reading']);
        $condition = collect([
            is_numeric($alert['below']) ? "{$value} < {$alert['below']}" : null,
            is_numeric($alert['above']) ? "{$value} > {$alert['above']}" : null,
        ])->filter()->implode(' or ');
        $label = collect(ThingAlerts::readable($thing))->firstWhere('path', $alert['reading'])['label'] ?? $alert['reading'];
        $words = "{$thing->name}: {$label} is {{ round({$value}, 1) }}.";

        $send = match (true) {
            $alert['to'] === 'chat' => ['tell', 'chat.send', ['room' => self::room($thing, $by), 'message' => $words]],
            self::service($thing, $alert['to']) === Services::TELEGRAM => ['tell', 'telegram.send', ['connection' => $alert['to'], 'chat' => $alert['chat'], 'text' => $words, 'format' => 'plain']],
            default => ['tell', 'line.send', ['connection' => $alert['to'], 'to' => $alert['chat'], 'kind' => 'text', 'text' => $words]],
        };

        $steps = [
            ['heard', 'trigger.thing', ['thing' => $thing->ref_id, 'has' => $alert['reading'], 'on' => 'changed', 'gap' => 60]],
            ['when', 'logic.if', ['condition' => $condition]],
            $send,
        ];

        $workflow = (new Workflow)->ownedBy($thing->owner(), $by);
        $workflow->title = 'When '.$thing->name.'\'s '.$label.($alert['name'] !== '' ? " ({$alert['name']})" : '');
        $workflow->definition = [
            'nodes' => array_map(fn (array $step, int $at) => [
                'id' => $step[0], 'key' => $step[0], 'type' => $step[1],
                'position' => ['x' => $at * 320, 'y' => 0],
                'config' => $step[2],
            ], $steps, array_keys($steps)),
            'edges' => [
                ['id' => 'heard.out.when', 'source' => 'heard', 'sourceHandle' => 'out', 'target' => 'when'],
                ['id' => 'when.true.tell', 'source' => 'when', 'sourceHandle' => 'true', 'target' => 'tell'],
            ],
        ];
        $workflow->save();
        Audit::record($workflow, 'workflow.created', $by, ['by' => 'thing-alert', 'thing' => $thing->ref_id]);

        return $workflow;
    }

    /** A reading in the workflow's words, made real by its part's calibration as the alert is. */
    private static function real(Thing $thing, string $path): string
    {
        $said = 'trigger.message.'.$path;

        foreach ($thing->partsOf() as $part) {
            $calibration = $part['settings']['calibration'] ?? [];

            if ("sensors.{$part['name']}" === $path && count($calibration) === 2) {
                [$a, $b] = $calibration;

                // On the line through its two points (held at their ends by the alert; near enough here)
                return "(({$said} - {$a['raw']}) * ".($b['value'] - $a['value']).' / '.($b['raw'] - $a['raw'])." + {$a['value']})";
            }
        }

        return $said;
    }

    /**
     * The "Thing alerts" room's ref_id, for chat.send: one's own thing's
     * only -- a project's workflow writes in the project's own chats.
     *
     * @throws ThingProblem
     */
    private static function room(Thing $thing, User $by): string
    {
        if (! $thing->owner() instanceof User) {
            throw new ThingProblem('A project\'s workflow writes in the project\'s own chats: send this alert through a Telegram or LINE connection first, or make the workflow and choose its room there.');
        }

        return ThingAlerts::roomFor($by)->ref_id;
    }

    private static function service(Thing $thing, string $ref): ?string
    {
        return Connection::query()->of($thing->owner())->where('ref_id', $ref)->value('service');
    }
}
