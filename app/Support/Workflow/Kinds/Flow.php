<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * The steps every workflow is made of: started by hand, by another
 * workflow or by an invitation; values set or worked out by code; a way
 * chosen, ways merged, a workflow run for each item, a wait, an approval
 * asked for; and a line written to the run's log.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Flow
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            [
                'type' => 'trigger.manual',
                'runs' => Steps\ManualTrigger::class,
                'version' => 1,
                'label' => 'Run by hand',
                'group' => 'flow',
                'icon' => 'play',
                'description' => 'Starts a run when you press Run. What it gives out is the test data below.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'payload',
                        'label' => 'Test data',
                        'type' => 'json',
                        'required' => false,
                        'default' => "{\n}",
                        'help' => 'A JSON object. Later steps read it as trigger, e.g. {{ trigger.name }}.',
                    ],
                ],
            ],
            [
                'type' => 'trigger.call',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'When run by another workflow',
                'group' => 'flow',
                'icon' => 'corner-down-right',
                'description' => 'Starts a run when another workflow\'s "For each" runs this one for an item. Later steps read trigger.item, trigger.index and trigger.of.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [],
            ],
            [
                'type' => 'trigger.invited',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'When someone is invited',
                'group' => 'flow',
                'icon' => 'user-plus',
                'description' => 'Starts a run when someone is asked into this project -- chosen in Project settings, Members, as the workflow that sends invitations. Later steps read trigger.kind ("invitation": they have no account yet, and trigger.link joins them once they make one, until trigger.expires_at; "added": they had one and are in already, trigger.link opens the project), trigger.email, trigger.name, trigger.role, trigger.project, trigger.project_ref and trigger.invited_by. Written for an email: trigger.expires_on ("25 October 2026"), trigger.role_label ("Editor"), trigger.inviter_email and trigger.project_url.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [],
            ],
            Kind::of('data.set', Steps\SetData::class, 'Set data', 'braces', 'Gives out the values you name, each worked out from what came before.', [
                [
                    'name' => 'fields',
                    'label' => 'Values',
                    'type' => 'fields',
                    'required' => true,
                    'default' => [],
                    'help' => 'Each value can hold {{ formulas }}: {{ input.total * 1.07 }}, {{ node("fetch").name }}.',
                ],
            ]),
            Kind::of('data.code', Steps\RunCode::class, 'Run code', 'code', 'Runs code you write -- JavaScript, or Python where the app\'s admins allow it -- on what came before, and gives out what it returns. It can only work things out, with the libraries chosen for it: there is no network and no file for it to reach, and it is stopped when its time is up.', [
                ['name' => 'language', 'label' => 'Language', 'type' => 'choice', 'required' => true, 'default' => 'javascript', 'options' => ['javascript' => 'JavaScript', 'python' => 'Python']],
                [
                    'name' => 'code',
                    'label' => 'Code',
                    'type' => 'code',
                    'required' => true,
                    'default' => "// trigger, input and node(\"key\") are what formulas read.\n// What is returned is what the step gives out.\nreturn {\n    text: String(trigger.text ?? '').trim(),\n};\n",
                    // What a new step starts with in each language, swapped while it is untouched
                    'starts' => [
                        'javascript' => "// trigger, input and node(\"key\") are what formulas read.\n// What is returned is what the step gives out.\nreturn {\n    text: String(trigger.text ?? '').trim(),\n};\n",
                        'python' => "# trigger, input and node(\"key\") are what formulas read.\n# What result holds (or the last line) is what the step gives out.\nresult = {\n    \"text\": str(trigger.get(\"text\", \"\")).strip(),\n}\n",
                    ],
                    'help' => 'JavaScript: the body of a function, giving out what it returns; env.name reads the workflow\'s values there. Python: giving out what result holds, or its last line; env["name"] reads them there. A record is given out as it is; anything else as "value". console.log, or print, writes in the run\'s log.',
                ],
                ['name' => 'libraries', 'label' => 'Libraries', 'type' => 'libraries', 'required' => false, 'default' => [], 'help' => 'What it may use, as the app\'s admins added them: require("lodash") in JavaScript, import numpy in Python.'],
                ['name' => 'seconds', 'label' => 'Stop it after, in seconds', 'type' => 'number', 'required' => false, 'default' => Steps\RunCode::SECONDS, 'help' => 'At most what the app\'s admins allow: 30, unless they say more.'],
            ]),
            [
                'type' => 'logic.if',
                'runs' => Steps\IfCondition::class,
                'version' => 1,
                'label' => 'If',
                'group' => 'flow',
                'icon' => 'split',
                'description' => 'Carries on down "true" or "false", by a formula. The other way is skipped.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => ['true', 'false'],
                'config' => [
                    [
                        'name' => 'condition',
                        'label' => 'Condition',
                        'type' => 'formula',
                        'required' => true,
                        'placeholder' => 'input.total > 100',
                        'help' => 'A formula, without {{ }}: input.status = "paid" and input.total > 100.',
                    ],
                ],
            ],
            [
                'type' => 'logic.switch',
                'runs' => Steps\SwitchStep::class,
                'version' => 1,
                'label' => 'Switch',
                'group' => 'flow',
                'icon' => 'signpost',
                'description' => 'Carries on down the first way whose test is true, or "otherwise" when none is. The other ways are skipped.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                // Its ways out are its own: one for each way named, then "otherwise" (outputsOf)
                'outputs' => [NodeTypes::OTHERWISE],
                'config' => [
                    [
                        'name' => 'ways',
                        'label' => 'Ways',
                        'type' => 'fields',
                        'required' => true,
                        'ways' => true,
                        'help' => 'Each way is named, and taken when its formula is true -- the first that is, in this order: input.total > 100.',
                    ],
                ],
            ],
            [
                'type' => 'logic.merge',
                'runs' => Steps\MergeStep::class,
                'version' => 1,
                'label' => 'Merge',
                'group' => 'flow',
                'icon' => 'merge',
                'description' => 'Brings ways back together: waits for every way in that is taken, or carries on with the first to arrive.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'wait',
                        'label' => 'Carry on',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'all',
                        'options' => [
                            'all' => 'Once every way in that is taken has come: gives out each by its key',
                            'first' => 'With the first to arrive: gives out what it gave; the rest are let go',
                        ],
                    ],
                ],
            ],
            [
                'type' => 'logic.each',
                'runs' => Steps\ForEachStep::class,
                'version' => 1,
                'label' => 'For each',
                'group' => 'flow',
                'icon' => 'repeat',
                'description' => 'Runs another workflow once for each item of a list, a few at a time, and waits for them all. Gives out results: each item, how its run went, and what its last step gave.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'workflow',
                        'label' => 'Workflow to run',
                        'type' => 'workflow',
                        'required' => true,
                        'help' => 'One of your published workflows that starts "When run by another workflow".',
                    ],
                    [
                        'name' => 'items',
                        'label' => 'Items',
                        'type' => 'formula',
                        'required' => false,
                        'placeholder' => 'node("find").rows',
                        'help' => 'A list; each item is that run\'s trigger.item. Left empty, it runs once, for what this step was given.',
                    ],
                    [
                        'name' => 'at_once',
                        'label' => 'At once, at most',
                        'type' => 'number',
                        'required' => false,
                        'default' => 5,
                    ],
                ],
            ],
            [
                'type' => 'logic.delay',
                'runs' => Steps\Delay::class,
                'version' => 1,
                'label' => 'Delay',
                'group' => 'flow',
                'icon' => 'timer',
                'description' => 'Waits a while, then passes on what it was given. Nothing is held up meanwhile.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'amount',
                        'label' => 'How long',
                        'type' => 'template',
                        'required' => true,
                        'default' => '5',
                        'help' => 'A number, or a formula for one: {{ input.minutes }}. At most 30 days.',
                    ],
                    [
                        'name' => 'unit',
                        'label' => 'In',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'minutes',
                        'options' => ['seconds' => 'Seconds', 'minutes' => 'Minutes', 'hours' => 'Hours', 'days' => 'Days'],
                    ],
                ],
            ],
            [
                'type' => 'logic.approval',
                'runs' => Steps\Approval::class,
                'version' => 1,
                'label' => 'Ask for approval',
                'group' => 'flow',
                'icon' => 'user-check',
                'description' => 'Waits for someone who can edit the workflow to approve or reject, then carries on that way.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => ['approved', 'rejected'],
                'config' => [
                    [
                        'name' => 'message',
                        'label' => 'What to ask',
                        'type' => 'template',
                        'required' => true,
                        'default' => 'Go ahead?',
                        'placeholder' => 'Send the refund of {{ input.amount }} to {{ input.name }}?',
                    ],
                    [
                        'name' => 'expires',
                        'label' => 'If nobody answers',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'never',
                        'options' => ['never' => 'Wait for ever', '1h' => 'Reject after 1 hour', '1d' => 'Reject after 1 day', '7d' => 'Reject after 7 days'],
                    ],
                ],
            ],
            [
                'type' => 'output.log',
                'runs' => Steps\Log::class,
                'version' => 1,
                'label' => 'Log',
                'group' => 'data',
                'icon' => 'terminal',
                'description' => 'Writes a line in the run\'s log, and passes on what it was given.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'message',
                        'label' => 'Message',
                        'type' => 'template',
                        'required' => true,
                        'placeholder' => 'Order {{ input.id }} came to {{ input.total }}',
                    ],
                    [
                        'name' => 'level',
                        'label' => 'Level',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'info',
                        'options' => ['info' => 'Info', 'warning' => 'Warning', 'error' => 'Error'],
                    ],
                ],
            ],
        ];
    }
}
