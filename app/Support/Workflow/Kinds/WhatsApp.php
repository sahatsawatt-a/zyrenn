<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * WhatsApp's steps, by Meta's Cloud API: messages, templates, files.
 * Run by Steps\WhatsAppCall and the WhatsApp* steps.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class WhatsApp
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $number = ['name' => 'connection', 'label' => 'Number', 'type' => 'connection', 'required' => true, 'services' => ['whatsapp'], 'linked' => true];
        $to = ['name' => 'to', 'label' => 'To', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.chat.id }}', 'help' => 'Their number with its country code, like 66812345678.'];
        $under = ['name' => 'reply_to', 'label' => 'In answer to', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.reply.to }}', 'help' => 'A message\'s id: this is then shown under it. Left empty, it stands alone.'];
        $window = 'Only within 24 hours of their last message: after that, WhatsApp takes a template alone.';

        return [
            Kind::of('whatsapp.send', Steps\WhatsAppSend::class, 'Send on WhatsApp', 'send', 'Sends words from a business number to someone who wrote to it, with up to three buttons under them when any are named. '.$window, [
                $number,
                $to,
                ['name' => 'text', 'label' => 'Message', 'type' => 'template', 'required' => true],
                ['name' => 'buttons', 'label' => 'Buttons', 'type' => 'fields', 'required' => false, 'default' => [], 'labels' => true, 'help' => 'Up to three, each at most 20 letters: what it says, and what a press sends back as trigger.text -- its own words when left empty.'],
                $under,
            ], sends: true),
            Kind::of('whatsapp.send_file', Steps\WhatsAppCall::class, 'Send a file on WhatsApp', 'file-up', 'Sends a file from the Drive: a picture (JPEG or PNG, at most 5 MB), a video or a recording (16 MB) is shown as one, anything else goes as a document (100 MB). '.$window, [
                $number,
                $to,
                ['name' => 'file', 'label' => 'File', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("save").ref_id }}', 'help' => 'A file in the Drive, by its ref_id.'],
                ['name' => 'text', 'label' => 'Words under it', 'type' => 'template', 'required' => false],
                $under,
            ], sends: true),
            Kind::of('whatsapp.template', Steps\WhatsAppCall::class, 'Send a template on WhatsApp', 'file-text', 'Sends a message made from a template WhatsApp has approved for the business: the one thing that reaches someone first, or after the 24 hours since they last wrote. Meta charges for most of them.', [
                $number,
                [...$to, 'default' => null, 'placeholder' => '66812345678'],
                ['name' => 'name', 'label' => 'Template', 'type' => 'template', 'required' => true, 'placeholder' => 'hello_world', 'help' => 'Its name, as WhatsApp Manager lists it.'],
                ['name' => 'language', 'label' => 'In', 'type' => 'template', 'required' => true, 'default' => 'en_US', 'help' => 'The language it was approved in, as WhatsApp writes it: en_US, th.'],
                ['name' => 'values', 'label' => 'Its values', 'type' => 'template', 'required' => false, 'placeholder' => "{{ trigger.name }}\n{{ trigger.total }}", 'help' => 'What goes where its words leave room ({{1}}, {{2}}…), one on a line, in order.'],
            ], sends: true),
            Kind::of('whatsapp.location', Steps\WhatsAppCall::class, 'Send a place on WhatsApp', 'map-pin', 'Sends a place, shown on a map. '.$window, [
                $number,
                $to,
                ['name' => 'lat', 'label' => 'Latitude', 'type' => 'template', 'required' => true, 'placeholder' => '13.7563'],
                ['name' => 'lng', 'label' => 'Longitude', 'type' => 'template', 'required' => true, 'placeholder' => '100.5018'],
                ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false],
                ['name' => 'address', 'label' => 'Address', 'type' => 'template', 'required' => false],
                $under,
            ], sends: true),
            Kind::of('whatsapp.react', Steps\WhatsAppCall::class, 'React on WhatsApp', 'smile', 'Puts an emoji on a message someone sent, in place of one put there before.', [
                $number,
                $to,
                ['name' => 'message', 'label' => 'On message', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.reply.to }}', 'help' => 'The message\'s id.'],
                ['name' => 'emoji', 'label' => 'Emoji', 'type' => 'template', 'required' => false, 'default' => '👍', 'help' => 'Left empty, the reaction is taken back.'],
            ]),
            Kind::of('whatsapp.read', Steps\WhatsAppCall::class, 'Mark as read on WhatsApp', 'check-check', 'Marks a message, and all before it in its chat, as read: the two ticks under theirs turn blue.', [
                $number,
                ['name' => 'message', 'label' => 'Message', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.reply.to }}', 'help' => 'The message\'s id.'],
                ['name' => 'typing', 'label' => 'And show "typing…"', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'No', 'yes' => 'Yes, until an answer goes or 25 seconds pass']],
            ]),
        ];
    }

    /**
     * A file sent to the number, kept in the Drive: listed among the app's own steps, before the services'.
     *
     * @return list<NodeType>
     */
    public static function getFile(): array
    {
        return [
            [
                'type' => 'whatsapp.file',
                'runs' => Steps\WhatsAppFile::class,
                'version' => 1,
                'label' => 'WhatsApp: get the file',
                'group' => 'whatsapp',
                'icon' => 'file-down',
                'description' => 'Fetches a picture, a video, a recording or a document sent to the business number, and keeps it in the Drive. A WhatsApp message carries only its id, and WhatsApp keeps what it was sent for a week. Gives out the file: its ref_id, name, kind, size, url and, for a picture, the markdown that shows it.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'empty' => ['ref_id' => null, 'name' => null, 'url' => null, 'kind' => null, 'mime' => null, 'size' => null],
                'config' => [
                    ['name' => 'connection', 'label' => 'Number', 'type' => 'connection', 'required' => true, 'services' => ['whatsapp'], 'help' => 'The one the message was sent to: it is asked for the file.'],
                    ['name' => 'file', 'label' => 'Which file', 'type' => 'template', 'required' => false, 'placeholder' => '{{ item(trigger.files, 1) }}', 'help' => 'Left empty, the one the message carried. A message without any fails this step, so put an If on len(trigger.files) > 0 before it.'],
                    ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'placeholder' => 'receipt-{{ trigger.id }}.jpg', 'help' => 'Left empty, what it was sent as; a photo, which has no name, is named for when it came.'],
                    ['name' => 'folder', 'label' => 'Keep it in', 'type' => 'folder', 'required' => false, 'help' => 'A Drive folder.'],
                    ['name' => 'same', 'label' => 'If a file called that is there already', 'type' => 'choice', 'required' => true, 'default' => 'new', 'options' => ['new' => 'Keep both', 'reuse' => 'Use the one there'], 'help' => 'Only when it is given a name: the one there is given out, and WhatsApp is not asked again.', 'when' => ['name' => true]],
                ],
            ],
        ];
    }
}
