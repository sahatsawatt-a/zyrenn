<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\Inbound\ThingHeard;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Things: real boards on the app's MQTT broker (#147). A run starts when
 * one says something, and a step tells one what to do -- the same JSON the
 * control panel sends ({"set": {"arm": 90}}).
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Things
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $thing = ['name' => 'thing', 'label' => 'Thing', 'type' => 'thing', 'required' => true, 'help' => 'One of this workflow\'s own things, from the Things app.'];

        return [
            [
                'type' => 'trigger.thing',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A thing says something',
                'group' => 'thing',
                'icon' => 'activity',
                'description' => 'Starts a run when a thing says something on the broker. A board says where it is several times a second, so only what is asked for starts one: a message with something in it, one that changed, no more often than the gap. Later steps read trigger.message (all it said: trigger.message.sensors.distance, say), trigger.thing.ref_id and trigger.thing.name, and trigger.at.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    $thing,
                    ['name' => 'has', 'label' => 'Only messages with', 'type' => 'text', 'required' => false, 'placeholder' => 'sensors.distance', 'help' => 'A name in what it says, with dots between: only messages that have it start a run, and "When it changes" looks at it alone. Left empty, any message.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'changed',
                        'options' => ['changed' => 'What it says changes', 'each' => 'Every message'],
                    ],
                    ['name' => 'gap', 'label' => 'At most once every (seconds)', 'type' => 'number', 'required' => false, 'default' => ThingHeard::GAP, 'help' => 'What it says in between starts nothing. 0 for every one the broker passes on, which is about one a second.'],
                ],
            ],
            Kind::of('thing.tell', Steps\ThingTell::class, 'Tell a thing', 'send', 'Sends a thing a JSON message on the broker, as the control panel does: {"set": {"arm": 90}} turns its joint called "arm" to 90 degrees; anything else goes as it is, for its sketch. A thing that isn\'t on at the moment never gets it. Gives out thing and sent.', [
                $thing,
                ['name' => 'message', 'label' => 'Message', 'type' => 'template', 'required' => true, 'default' => '{"set": {"arm": 90}}', 'help' => 'A JSON object. Values from before can go in it: {"set": {"arm": {{ trigger.message.sensors.light * 180 }}}}.'],
            ], sends: true, unsureHelp: 'A thing told twice does it twice, unless it only goes to a place.'),
        ];
    }
}
