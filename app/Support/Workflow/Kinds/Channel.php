<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * A custom channel's steps: any messaging platform with an API of its own.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Channel
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            Kind::of('channel.send', Steps\ChannelSend::class, 'Send on a custom channel', 'send', 'Posts words, a file and a place to the channel\'s "Send to" address as JSON -- {"chat", "text", "file": {"url", "name", "mime", "size"}, "location"} -- signed with its secret, with an Idempotency-Key for a repeat to be seen by. A file goes as a link the platform fetches it by, good for a day. Gives out the platform\'s answer as body, and its id when it gives one.', [
                ['name' => 'connection', 'label' => 'Channel', 'type' => 'connection', 'required' => true, 'services' => ['channel'], 'linked' => true],
                ['name' => 'to', 'label' => 'Chat', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.chat.id }}', 'help' => 'The chat\'s id on the platform, as its messages give it.'],
                ['name' => 'text', 'label' => 'Message', 'type' => 'template', 'required' => false],
                ['name' => 'file', 'label' => 'With file', 'type' => 'template', 'required' => false, 'placeholder' => '{{ item(trigger.files, 1) }}', 'help' => 'A file in the Drive, by its ref_id.'],
                ['name' => 'place', 'label' => 'With a place', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.location }}', 'help' => 'A record with lat and lng, and a title and address when it has them.'],
            ], sends: true),
        ];
    }
}
