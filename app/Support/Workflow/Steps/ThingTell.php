<?php

namespace App\Support\Workflow\Steps;

use App\Models\Thing\Thing;
use App\Support\Things\Broker;
use App\Support\Things\ThingUnreached;

/**
 * Tell a thing: one JSON message on things/<ref>/in, published by the
 * app's broker -- to one of the workflow's own things only.
 */
final class ThingTell implements Step
{
    public function run(StepContext $step): StepResult
    {
        $ref = (string) $step->setting('thing');
        $thing = Thing::query()->of($step->owner())->where('ref_id', $ref)->first()
            ?? throw new StepFailed('Its thing is gone, or is not this workflow\'s.');

        $text = trim($step->text('message'));
        $message = json_decode($text, true);

        if (! is_array($message) || (array_is_list($message) && $message !== [])) {
            throw new StepFailed('The message should be a JSON object, like {"set": {"arm": 90}}.');
        }

        $step->workedOut('message', $message);

        $step->deliver('thing', $thing->name, null, function () use ($thing, $message) {
            try {
                Broker::publish($thing, $message);
            } catch (ThingUnreached $e) {
                throw new StepFailed($e->getMessage(), retryable: true);
            }
        });

        return new StepResult([
            'thing' => ['ref_id' => $thing->ref_id, 'name' => $thing->name, 'online' => $thing->online],
            'sent' => $message,
        ]);
    }
}
