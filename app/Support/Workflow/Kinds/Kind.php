<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * One kind of step as most are made: one way in and one out, in its
 * service's group -- the part of its type before the dot.
 *
 * @phpstan-import-type Setting from NodeTypes
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Kind
{
    /** What a step that may have sent something does when it can't tell. */
    public const UNSURE = [
        'name' => 'unsure',
        'label' => 'If it may not have gone out',
        'type' => 'choice',
        'required' => true,
        'default' => 'ask',
        'options' => ['ask' => 'Ask me', 'retry' => 'Send it again', 'never' => 'Don\'t send it again'],
    ];

    /**
     * One kind. One that sends is not simply made again, and says what
     * happens instead. A setting's parts left null are left out.
     *
     * @param  list<Setting>  $settings
     * @param  class-string<Steps\Step>  $runs
     * @return NodeType
     */
    public static function of(string $type, string $runs, string $label, string $icon, string $description, array $settings, bool $sends = false, ?string $unsureHelp = null, ?string $group = null): array
    {
        return [
            'type' => $type,
            'runs' => $runs,
            'version' => 1,
            'label' => $label,
            'group' => $group ?? explode('.', $type)[0],
            'icon' => $icon,
            'description' => $description,
            'trigger' => false,
            ...$sends ? ['repeatable' => false] : [],
            'inputs' => [NodeTypes::IN],
            'outputs' => [NodeTypes::OUT],
            'config' => [
                ...array_map(fn (array $setting) => array_filter($setting, fn ($part) => $part !== null), $settings),
                ...$sends ? [[...self::UNSURE, ...$unsureHelp === null ? [] : ['help' => $unsureHelp]]] : [],
            ],
        ];
    }
}
