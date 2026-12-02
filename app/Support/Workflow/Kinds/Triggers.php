<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\Inbound;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * What starts a run by itself, once the workflow is published and
 * switched on: a chat message, a time, a call to its address, a message
 * on a platform, and word from a service that something happened.
 *
 * @phpstan-import-type Setting from NodeTypes
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Triggers
{
    /** How a chat's messages that come quickly are run (Engine::start). */
    private const PER_CHAT = [
        'name' => 'per_chat',
        'label' => 'When messages come quickly',
        'type' => 'choice',
        'required' => true,
        'default' => 'each',
        'options' => [
            'each' => 'Run each at once',
            'one' => 'One at a time per chat, in order',
            'latest' => 'Only the latest per chat: a newer message stops the run before',
        ],
        'help' => 'Per chat: one person writing three lines in a row is answered in order, or only once.',
    ];

    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            ...self::app(),
            ...self::messages(),
            ...self::services(),
        ];
    }

    /**
     * The app's own: a chat message, a time, a call to the workflow's address.
     *
     * @return list<NodeType>
     */
    private static function app(): array
    {
        return [
            [
                'type' => 'trigger.chat',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Chat message',
                'group' => 'chat',
                'icon' => 'message-square',
                'description' => 'Starts a run when something is written in a chat room -- or when someone reads what an outside chat sent there.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'room', 'label' => 'Room', 'type' => 'room', 'required' => true, 'linked' => true, 'help' => 'One chat, or every chat linked to a chat on a service: Telegram, LINE, WhatsApp, Instagram. A note written among a project in a customer\'s chat is never heard. Later steps read the message as trigger.text, its author as trigger.message.author, a file sent with it in trigger.files, a place in trigger.location (trigger.kind says which it was: text, file or location), and a linked chat\'s other end as trigger.room.link.chat.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'message',
                        'options' => ['message' => 'Something is written', 'read' => 'Someone reads what an outside chat sent'],
                        'help' => 'Read: once for each message a workflow carried in from outside, when someone here first sees it. trigger.reply.read is LINE\'s token for marking it read there.',
                    ],
                    [
                        'name' => 'include',
                        'label' => 'Start for',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'people',
                        'options' => [
                            'people' => 'What people write',
                            'answers' => 'What people and workflows answer (not what came from outside)',
                            'outside' => 'Only what a customer sent, carried in from outside',
                            'all' => 'Everything, workflows\' messages too',
                        ],
                        'help' => 'A bridge sends what is answered out; an AI that answers customers hears only what they sent.',
                        'when' => ['on' => 'message'],
                    ],
                    self::PER_CHAT,
                ],
            ],
            [
                'type' => 'trigger.schedule',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'On a schedule',
                'group' => 'flow',
                'icon' => 'clock',
                'description' => 'Starts a run at the times given. A run still going when the next is due is left to finish; the next is skipped.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'cron', 'label' => 'When', 'type' => 'cron', 'required' => true, 'default' => '0 9 * * 1-5', 'several' => true, 'help' => 'Pick when it runs. Add another time for a different time or day.'],
                    ['name' => 'timezone', 'label' => 'Time zone', 'type' => 'timezone', 'required' => false, 'help' => 'Left empty, the app\'s own.'],
                ],
            ],
            [
                'type' => 'trigger.webhook',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Webhook',
                'group' => 'web',
                'icon' => 'webhook',
                'description' => 'Starts a run when something is sent to its address. Later steps read trigger.body, trigger.headers and trigger.query.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'token', 'label' => 'Address', 'type' => 'token', 'required' => true, 'help' => 'Anyone with the address can start a run; keep it to the service that calls it.'],
                    [
                        'name' => 'verify',
                        'label' => 'Check it came from',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'none',
                        'options' => ['none' => 'Anyone with the address', 'hmac' => 'A sender that signs with a secret'],
                    ],
                    ['name' => 'secret', 'label' => 'Signing secret', 'type' => 'connection', 'required' => false, 'services' => ['webhook_secret'], 'when' => ['verify' => 'hmac']],
                    ['name' => 'header', 'label' => 'Signature header', 'type' => 'text', 'required' => false, 'default' => 'X-Hub-Signature-256', 'when' => ['verify' => 'hmac']],
                    ['name' => 'prefix', 'label' => 'Before the signature', 'type' => 'text', 'required' => false, 'default' => 'sha256=', 'help' => 'What the header has before the signature itself, if anything.', 'when' => ['verify' => 'hmac']],
                    [
                        'name' => 'encoding',
                        'label' => 'Signature written as',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'hex',
                        'options' => ['hex' => 'Hex', 'base64' => 'Base64'],
                        'when' => ['verify' => 'hmac'],
                    ],
                    [
                        'name' => 'handshake',
                        'label' => 'Setting it up',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'none',
                        'options' => ['none' => 'Nothing to answer', 'whatsapp' => 'Answer WhatsApp\'s check', 'slack' => 'Answer Slack\'s check'],
                    ],
                    ['name' => 'dedupe', 'label' => 'Its own id', 'type' => 'text', 'required' => false, 'placeholder' => 'event_id', 'help' => 'Where in the body the sender puts an id of its own, so the same thing sent twice starts one run. Dots go deeper: data.id.'],
                    [
                        'name' => 'answer',
                        'label' => 'Answer the caller',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'at_once',
                        'options' => ['at_once' => 'At once: that it was taken', 'result' => 'With what the run gives'],
                        'help' => 'With what the run gives: the caller waits for an "Answer the webhook" step, or, without one, for how the run went -- {ok, run, status} -- or else for the time to be up.',
                    ],
                    ['name' => 'wait', 'label' => 'Wait at most', 'type' => 'number', 'required' => false, 'default' => 25, 'help' => 'Seconds, at most '.NodeTypes::MOST_ANSWER_WAIT.'. Past it, the caller is answered with the run, still going.', 'when' => ['answer' => 'result']],
                ],
            ],
        ];
    }

    /**
     * A message, comment or post on Telegram, LINE, WhatsApp, Instagram, Threads or a custom channel.
     *
     * @return list<NodeType>
     */
    private static function messages(): array
    {
        return [
            [
                'type' => 'trigger.telegram',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Telegram message',
                'group' => 'telegram',
                'icon' => 'send',
                'description' => 'Starts a run when the bot is sent a message. Later steps read trigger.text, trigger.chat.id and trigger.sender.name; a picture or file it carried is in trigger.files, for "Telegram: get the file".',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Bot', 'type' => 'connection', 'required' => true, 'services' => ['telegram']],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'message',
                        'options' => [
                            'message' => 'A message is sent, or a button pressed',
                            'button' => 'A button is pressed',
                            'channel' => 'Something is posted in a channel',
                            'member' => 'Someone joins or leaves, or the bot is added',
                            'reaction' => 'Someone reacts to a message',
                            'poll' => 'Someone answers a poll',
                            'inline' => 'Someone asks the bot inline (@bot …)',
                            'payment' => 'A payment is about to be made, or has been',
                            'any' => 'Any of these',
                        ],
                        'help' => 'A press reads as trigger.text and trigger.button; a place sent, trigger.location; who joined or left, trigger.member; a reaction, trigger.reaction; a payment, trigger.checkout then trigger.payment. trigger.type says which it was. A bot hears reactions only where it looks after the chat.',
                    ],
                    [
                        'name' => 'chats',
                        'label' => 'From',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'any',
                        'options' => ['any' => 'Any chat', 'private' => 'One-to-one chats', 'group' => 'Groups'],
                    ],
                    ['name' => 'command', 'label' => 'Only messages starting', 'type' => 'text', 'required' => false, 'placeholder' => '/expense', 'help' => 'Left empty, every message. In a group the bot sees only commands and mentions unless its privacy mode is off in @BotFather.'],
                    self::PER_CHAT,
                ],
            ],
            [
                'type' => 'trigger.line',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'LINE message',
                'group' => 'line',
                'icon' => 'message-circle',
                'description' => 'Starts a run when the LINE channel is sent a message. Later steps read trigger.text, trigger.chat.id and trigger.sender.id; "LINE: who wrote" finds their name, and "LINE: get the file" fetches a picture or file it carried (trigger.files).',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Channel', 'type' => 'connection', 'required' => true, 'services' => ['line']],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'message',
                        'options' => [
                            'message' => 'A message is sent, or a button tapped',
                            'button' => 'A button is tapped',
                            'follow' => 'Someone adds the channel as a friend',
                            'unfollow' => 'Someone blocks the channel',
                            'join' => 'The channel is added to a group',
                            'leave' => 'The channel is taken out of a group',
                            'member' => 'Someone joins or leaves a group',
                            'unsend' => 'A message is taken back',
                            'any' => 'Any of these',
                        ],
                        'help' => 'A tapped button reads as trigger.text and trigger.button; a place sent, trigger.location; a sticker, trigger.sticker; who joined or left, trigger.members. trigger.type says which it was. A rich menu turned to another by one of its tabs counts as a button tapped, not as a message: trigger.menu says which it turned to.',
                    ],
                    [
                        'name' => 'chats',
                        'label' => 'From',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'any',
                        'options' => ['any' => 'Any chat', 'private' => 'One-to-one chats', 'group' => 'Groups and rooms'],
                    ],
                    self::PER_CHAT,
                ],
            ],

            [
                'type' => 'trigger.whatsapp',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'WhatsApp message',
                'group' => 'whatsapp',
                'icon' => 'message-circle',
                'description' => 'Starts a run when the business number is sent a message on WhatsApp. Later steps read trigger.text, trigger.chat.id (their number) and trigger.sender.name; "WhatsApp: get the file" fetches a picture or file it carried (trigger.files).',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Number', 'type' => 'connection', 'required' => true, 'services' => ['whatsapp'], 'help' => 'Its webhook address, shown on the connection, has to be set in the Meta app.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'message',
                        'options' => [
                            'message' => 'A message is sent, or a button pressed',
                            'button' => 'A button is pressed',
                            'reaction' => 'Someone reacts to a message',
                            'any' => 'Any of these',
                        ],
                        'help' => 'A pressed button reads as trigger.text and trigger.button; a place sent, trigger.location; a reaction, trigger.reaction. trigger.type says which it was, and trigger.kind what was sent: text, image, video, audio, file, sticker, location.',
                    ],
                    self::PER_CHAT,
                ],
            ],

            [
                'type' => 'trigger.instagram',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Instagram comment',
                'group' => 'instagram',
                'icon' => 'message-square',
                'description' => 'Starts a run when someone comments under one of the account\'s posts, or names the account in a caption or comment of their own. Later steps read trigger.text, trigger.sender.name, trigger.post.id and trigger.comment.id, which "Answer a comment on Instagram" takes. What the account writes itself starts nothing.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Account', 'type' => 'connection', 'required' => true, 'services' => ['instagram'], 'help' => 'One signed in with Instagram. Its webhook address, shown on the connection, has to be set in the Meta app, and Meta sends only once that app is live.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'comment',
                        'options' => [
                            'comment' => 'Someone comments under a post',
                            'mention' => 'The account is mentioned',
                            'any' => 'Either of these',
                        ],
                        'help' => 'trigger.type says which it was; trigger.kind where it was written: comment, reply (under another comment, trigger.comment.parent) or caption. A mention brings no words: only trigger.post.id and trigger.comment.id.',
                    ],
                ],
            ],

            [
                'type' => 'trigger.instagram_message',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Instagram message',
                'group' => 'instagram',
                'icon' => 'message-circle',
                'description' => 'Starts a run when the account is sent a message on Instagram. Later steps read trigger.text and trigger.chat.id (who wrote, by the id Instagram gives this account for them), which "Send on Instagram" takes; "Instagram: who wrote" finds their name. A picture or recording it carried comes as its address (trigger.files), which "Save to Drive" takes. What the account writes itself starts nothing.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Account', 'type' => 'connection', 'required' => true, 'services' => ['instagram'], 'help' => 'One signed in with Instagram, allowed its messages. Its webhook address, shown on the connection, has to be set in the Meta app, subscribed to "messages", and Meta sends only once that app is live.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'message',
                        'options' => [
                            'message' => 'A message is sent, or a quick answer tapped',
                            'button' => 'A quick answer or a button is tapped',
                            'reaction' => 'Someone reacts to a message',
                            'unsend' => 'A message is taken back',
                            'any' => 'Any of these',
                        ],
                        'help' => 'A tap reads as trigger.text and trigger.button; a reaction, trigger.reaction; a story answered or naming the account, trigger.story. trigger.type says which it was, and trigger.kind what was sent: text, image, video, audio, file, share, reel, story_mention.',
                    ],
                    self::PER_CHAT,
                ],
            ],

            [
                'type' => 'trigger.threads',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Threads reply',
                'group' => 'threads',
                'icon' => 'message-square',
                'description' => 'Starts a run when someone replies under one of the profile\'s posts, or when the profile publishes or deletes a post. Later steps read trigger.text, trigger.sender.name, trigger.url, trigger.post.id (the post the thread began with) and trigger.reply.to, which "Post on Threads" takes as "In answer to". A reply the profile writes itself starts nothing.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Profile', 'type' => 'connection', 'required' => true, 'services' => ['threads'], 'help' => 'Its webhook address, shown on the connection, has to be set in the Meta app, and Meta sends only once that app is live.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'reply',
                        'options' => [
                            'reply' => 'Someone replies under a post',
                            'publish' => 'The profile publishes a post',
                            'delete' => 'A post of the profile\'s is deleted',
                            'any' => 'Any of these',
                        ],
                        'help' => 'trigger.type says which it was. Started by a post published, a workflow that posts on Threads itself would start again each time.',
                    ],
                ],
            ],

            [
                'type' => 'trigger.channel',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Custom channel message',
                'group' => 'channel',
                'icon' => 'message-circle',
                'description' => 'Starts a run when a platform of your own -- a shop\'s chat, a website\'s chat box -- sends a message to the connection\'s hook address. Later steps read trigger.text, trigger.chat.id, trigger.sender (id, name, picture), trigger.files (addresses), trigger.location and trigger.platform.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Channel', 'type' => 'connection', 'required' => true, 'services' => ['channel'], 'help' => 'Its hook address and the shape it takes are shown on the connection.'],
                    self::PER_CHAT,
                ],
            ],
        ];
    }

    /**
     * Word from a service that something happened: a payment, an email, a change on GitHub.
     *
     * @return list<NodeType>
     */
    private static function services(): array
    {
        return [
            [
                'type' => 'trigger.stripe',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Something happens on Stripe',
                'group' => 'stripe',
                'icon' => 'credit-card',
                'description' => 'Starts a run when something happens on a Stripe account: a checkout or payment link paid, a payment made or failed, an invoice paid, a refund, a subscription started or ended. Later steps read trigger.type (the event), trigger.text (a line saying what happened), trigger.amount and trigger.currency, trigger.email, trigger.name, trigger.customer, trigger.reference (a checkout\'s own reference), trigger.metadata, trigger.payment, trigger.live and trigger.url (in the Dashboard). trigger.object is all Stripe sent about it.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Stripe', 'type' => 'connection', 'required' => true, 'services' => ['stripe'], 'help' => 'One with the webhook signing secret. Its webhook address, shown on the connection, is added in Stripe\'s Dashboard as an endpoint.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'checkout',
                        'options' => [
                            'checkout' => 'A checkout or payment link is paid',
                            'payment' => 'A payment comes in',
                            'failed' => 'A payment fails',
                            'invoice' => 'An invoice is paid',
                            'refund' => 'A payment is refunded',
                            'subscription' => 'A subscription starts, changes or ends',
                            'dispute' => 'A payment is disputed',
                            'named' => 'The events named here',
                            'any' => 'Anything Stripe sends',
                        ],
                        'help' => 'Stripe sends only the events picked on its endpoint.',
                    ],
                    ['name' => 'events', 'label' => 'Events', 'type' => 'text', 'required' => false, 'placeholder' => 'invoice.finalized, customer.*', 'help' => 'As Stripe names them, split by commas; .* for all of a kind.', 'when' => ['on' => 'named']],
                ],
            ],

            [
                'type' => 'trigger.mail',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'An email comes in',
                'group' => 'mail',
                'icon' => 'mail',
                'description' => 'Starts a run when an email comes into a mailbox, read by IMAP: it is looked at once a minute, from when the workflow is switched on -- the mail already there is not run over. Later steps read trigger.from.email and trigger.from.name, trigger.to and trigger.cc (lists of email and name), trigger.reply_to, trigger.subject, trigger.text (its words as plain text) and trigger.html, trigger.date, trigger.message_id (for a reply: "In reply to" on Send an email), trigger.in_reply_to, trigger.references, trigger.attachments (each its index, name, type, size and whether it is inline) and trigger.attached, how many of them were sent as files rather than shown in its words -- fetched into the Drive by "Email: get the attachments" -- and trigger.uid and trigger.folder, which "Email: mark" and "Email: move" work on. Words past '.(Inbound\MailMessage::MOST_TEXT / 1000).' kB are cut (trigger.cut says so); one larger than '.(Inbound\MailPoll::MOST_BYTES / 1024 / 1024).' MB comes with its head alone (trigger.too_big).',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Mailbox', 'type' => 'connection', 'required' => true, 'services' => ['imap'], 'help' => 'An "Email (IMAP)" connection: the mail server, and whose mailbox.'],
                    ['name' => 'folder', 'label' => 'Folder', 'type' => 'text', 'required' => false, 'default' => 'INBOX', 'placeholder' => 'INBOX', 'help' => 'As the mailbox names it: INBOX, Orders, [Gmail]/Starred.'],
                    ['name' => 'from', 'label' => 'Only from', 'type' => 'text', 'required' => false, 'placeholder' => 'ada@example.com, @shop.co.th', 'help' => 'Addresses, or "@" and a domain for all of it, with commas between. Left empty, anyone.'],
                    ['name' => 'subject', 'label' => 'Only when its subject has', 'type' => 'text', 'required' => false, 'placeholder' => 'Order', 'help' => 'Any case. Left empty, any subject.'],
                    ['name' => 'mark', 'label' => 'Once taken', 'type' => 'choice', 'required' => true, 'default' => 'leave', 'options' => ['leave' => 'Leave it as it is', 'read' => 'Mark it read']],
                ],
            ],

            [
                'type' => 'trigger.table',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A row changes in a table',
                'group' => 'table',
                'icon' => 'table-2',
                'description' => 'Starts a run when a row is added, changed or deleted. A row added or changed counts after 20 seconds with no more typing, so a row typed into starts one run. A workflow writing to the table it watches does not start itself. Gives out event, row and table.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'table', 'label' => 'Table', 'type' => 'table', 'required' => true],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'added',
                        'options' => ['added' => 'A row is added', 'changed' => 'A row is changed', 'deleted' => 'A row is deleted', 'any' => 'Any of these'],
                    ],
                ],
            ],
            [
                'type' => 'trigger.post',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A planned post is due',
                'group' => 'planner',
                'icon' => 'megaphone',
                'description' => 'In a project: starts a run when a post of its Planner is to go out -- its time has come round, or someone chose Publish now or Try again. Gives out post (its ref_id, title, text, at and url), platforms (those it goes to and is not on yet), files (its pictures, ready for a post step\'s "Whatever pictures or video it is given"), why (due, now or again), and for each platform -- facebook, instagram, threads, linkedin -- go (whether it goes there this time) and text (its own words, else the post\'s). Say how it went on each with "Record how a post went".',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [],
            ],
            [
                'type' => 'trigger.drive',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A file comes into the Drive',
                'group' => 'drive',
                'icon' => 'hard-drive-download',
                'description' => 'Starts a run when a file comes into the Drive, however it came. A workflow saving a file does not start itself. Gives out file: its ref_id, name, kind, size and folder, ready for "Read a file".',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'folder', 'label' => 'In folder', 'type' => 'folder', 'required' => false, 'help' => 'And the folders inside it. Left empty, anywhere in the Drive, which includes films of browser checks.'],
                    [
                        'name' => 'kind',
                        'label' => 'Only',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'any',
                        'options' => ['any' => 'Any file', 'image' => 'Pictures', 'pdf' => 'PDFs', 'doc' => 'Documents', 'audio' => 'Sounds', 'video' => 'Videos'],
                    ],
                ],
            ],

            // --- Thai banks' word that a payment came in (zyrenn-62's) ---
            [
                'type' => 'trigger.scb',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A payment comes in to SCB',
                'group' => 'scb',
                'icon' => 'landmark',
                'description' => 'Starts a run when SCB says a payment came in: to a QR "SCB: make a QR to pay" made, or a link "SCB: make an app payment link" made, whose third reference begins with the app\'s prefix. Later steps read trigger.amount, trigger.currency, trigger.paid_at, trigger.ref1, trigger.ref2 and trigger.ref3 (what the QR or link was made with), trigger.payer, trigger.payer_account, trigger.from_bank and trigger.from_bank_name, trigger.to, trigger.method, trigger.id (the bank\'s), trigger.text (a line saying what came in) and trigger.raw (all the bank sent). A payment the bank sends again starts nothing more. Not yet tried against SCB: written as its documents describe the confirmation.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'SCB', 'type' => 'connection', 'required' => true, 'services' => ['scb'], 'help' => 'Its address, shown on the connection, is set as the app\'s Payment Confirmation Endpoint on developer.scb.'],
                    ['name' => 'only', 'label' => 'Only references beginning', 'type' => 'text', 'required' => false, 'placeholder' => 'INV, SHOP2', 'help' => 'Payments with any reference beginning with one of these, split by commas. Empty, every payment.'],
                ],
            ],
            [
                'type' => 'trigger.bbl',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A payment comes in to Bangkok Bank',
                'group' => 'bbl',
                'icon' => 'landmark',
                'description' => 'Starts a run when Bangkok Bank says one of the shop\'s QR codes was paid. Later steps read trigger.amount, trigger.currency, trigger.paid_at, trigger.ref1, trigger.ref2 and trigger.ref3 (what the QR or link was made with), trigger.payer, trigger.payer_account, trigger.from_bank and trigger.from_bank_name, trigger.to, trigger.method, trigger.id (the bank\'s), trigger.text (a line saying what came in) and trigger.raw (all the bank sent). A payment the bank sends again starts nothing more. trigger.retry is true when the bank is sending it again. Not yet tried against the bank: written as its documents describe the notification.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Bangkok Bank', 'type' => 'connection', 'required' => true, 'services' => ['bbl'], 'help' => 'One with a notification username and password; its address, shown on the connection, is given to the bank with them.'],
                    ['name' => 'only', 'label' => 'Only references beginning', 'type' => 'text', 'required' => false, 'placeholder' => 'INV, SHOP2', 'help' => 'Payments with any reference beginning with one of these, split by commas. Empty, every payment.'],
                ],
            ],

            [
                'type' => 'trigger.kbank',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'A KBank QR payment is paid',
                'group' => 'kbank',
                'icon' => 'badge-check',
                'description' => 'Starts a run when KBank tells of a QR payment -- one "KBank: make a QR payment" made -- being paid. Later steps read the same names as SCB\'s and Bangkok Bank\'s: trigger.amount, trigger.currency, trigger.paid_at, trigger.ref1, trigger.ref2 and trigger.ref3 (ref4 too), trigger.payer, trigger.from_bank, trigger.to, trigger.id (the bank\'s), trigger.text (a line saying what came in) and trigger.raw -- with trigger.txn (what the making gave out as txn), trigger.status (as KBank names it: PAID…), trigger.paid (yes or no) and trigger.metadata. Told of again, it starts nothing more. Not yet tried against KBank: written as its API documents the notification.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'KBank', 'type' => 'connection', 'required' => true, 'services' => ['kbank'], 'help' => 'Its webhook address, shown on the connection, is the one given to KBank for payment notifications.'],
                    ['name' => 'on', 'label' => 'When', 'type' => 'choice', 'required' => true, 'default' => 'paid', 'options' => ['paid' => 'It is paid', 'any' => 'Anything KBank tells of it']],
                    ['name' => 'only', 'label' => 'Only references beginning', 'type' => 'text', 'required' => false, 'placeholder' => 'INV, SHOP2', 'help' => 'Payments with any reference beginning with one of these, split by commas. Empty, every payment.'],
                ],
            ],

            // --- Payment gateways' word of a payment (zyrenn-62's) ---
            [
                'type' => 'trigger.opn',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Something happens on Opn',
                'group' => 'opn',
                'icon' => 'credit-card',
                'description' => 'Starts a run when Opn says something happened to a payment: paid, failed, or given back -- each charge on a schedule too. An event is checked: signed with the webhook secret, or fetched back from Opn. Later steps read trigger.paid, trigger.status, trigger.amount, trigger.currency, trigger.paid_at, trigger.ref1 (the reference it was made with), trigger.ref2, trigger.ref3, trigger.payer, trigger.method, trigger.id (the gateway\'s own), trigger.test (true while it is a test payment), trigger.text (a line saying what happened) and trigger.raw (all it sent). One the gateway sends again starts nothing more.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'Opn', 'type' => 'connection', 'required' => true, 'services' => ['opn'], 'help' => 'Its address, shown on the connection, is added under Webhooks in Opn\'s dashboard.'],
                    ['name' => 'on', 'label' => 'When', 'type' => 'choice', 'required' => true, 'default' => 'paid', 'options' => ['paid' => 'A payment is paid', 'failed' => 'A payment fails', 'refund' => 'A payment is given back', 'any' => 'Anything it says']],
                    ['name' => 'only', 'label' => 'Only references beginning', 'type' => 'text', 'required' => false, 'placeholder' => 'INV, SHOP2', 'help' => 'Payments with any reference beginning with one of these, split by commas. Empty, every payment.'],
                ],
            ],
            [
                'type' => 'trigger.twoc2p',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Something happens on 2C2P',
                'group' => 'twoc2p',
                'icon' => 'credit-card',
                'description' => 'Starts a run when 2C2P says how a payment went -- one asked for by a 2C2P step, each charge on a schedule too. What 2C2P sends is signed with the secret key, and checked. Not yet tried against 2C2P. Later steps read trigger.paid, trigger.status, trigger.amount, trigger.currency, trigger.paid_at, trigger.ref1 (the reference it was made with), trigger.ref2, trigger.ref3, trigger.payer, trigger.method, trigger.id (the gateway\'s own), trigger.test (true while it is a test payment), trigger.text (a line saying what happened) and trigger.raw (all it sent). One the gateway sends again starts nothing more.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => '2C2P', 'type' => 'connection', 'required' => true, 'services' => ['twoc2p'], 'help' => 'Each payment a 2C2P step asks for tells this connection\'s address; nothing needs setting up.'],
                    ['name' => 'on', 'label' => 'When', 'type' => 'choice', 'required' => true, 'default' => 'paid', 'options' => ['paid' => 'A payment is paid', 'failed' => 'A payment fails', 'any' => 'Anything it says']],
                    ['name' => 'only', 'label' => 'Only references beginning', 'type' => 'text', 'required' => false, 'placeholder' => 'INV, SHOP2', 'help' => 'Payments with any reference beginning with one of these, split by commas. Empty, every payment.'],
                ],
            ],
            [
                'type' => 'trigger.gbprimepay',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Something happens on GB Prime Pay',
                'group' => 'gbprimepay',
                'icon' => 'credit-card',
                'description' => 'Starts a run when GB Prime Pay says a payment was made -- one asked for by a GB Prime Pay step, each charge on a schedule too. GB Prime Pay signs nothing, so each payment is asked after before the run starts. Not yet tried against GB Prime Pay. Later steps read trigger.paid, trigger.status, trigger.amount, trigger.currency, trigger.paid_at, trigger.ref1 (the reference it was made with), trigger.ref2, trigger.ref3, trigger.payer, trigger.method, trigger.id (the gateway\'s own), trigger.test (true while it is a test payment), trigger.text (a line saying what happened) and trigger.raw (all it sent). One the gateway sends again starts nothing more.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'GB Prime Pay', 'type' => 'connection', 'required' => true, 'services' => ['gbprimepay'], 'help' => 'Each payment a GB Prime Pay step asks for tells this connection\'s address; nothing needs setting up.'],
                    ['name' => 'on', 'label' => 'When', 'type' => 'choice', 'required' => true, 'default' => 'paid', 'options' => ['paid' => 'A payment is paid', 'any' => 'Anything it says']],
                    ['name' => 'only', 'label' => 'Only references beginning', 'type' => 'text', 'required' => false, 'placeholder' => 'INV, SHOP2', 'help' => 'Payments with any reference beginning with one of these, split by commas. Empty, every payment.'],
                ],
            ],

            [
                'type' => 'trigger.github',
                'runs' => Steps\GivenTrigger::class,
                'version' => 1,
                'label' => 'Something happens on GitHub',
                'group' => 'github',
                'icon' => 'github',
                'description' => 'Starts a run when something happens in a repository: an issue opened, a pull request merged, a push, a comment, a release, an Actions run finished. Later steps read trigger.type (the event), trigger.action, trigger.repo, trigger.sender.login, trigger.text (a line saying what happened), trigger.url -- and, by the event, trigger.issue, trigger.pull, trigger.comment, trigger.push (branch, commits), trigger.release or trigger.run. trigger.body is all GitHub sent.',
                'trigger' => true,
                'inputs' => [],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'connection', 'label' => 'GitHub', 'type' => 'connection', 'required' => true, 'services' => ['github'], 'help' => 'Its webhook address and secret, shown on the connection, are set on the repository in GitHub. No token is needed for this.'],
                    [
                        'name' => 'on',
                        'label' => 'When',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'issues',
                        'options' => [
                            'issues' => 'An issue is opened, changed or closed',
                            'pull_request' => 'A pull request is opened, changed or merged',
                            'issue_comment' => 'Someone comments on an issue or pull request',
                            'push' => 'Commits are pushed',
                            'release' => 'A release is published',
                            'workflow_run' => 'An Actions run starts or ends',
                            'any' => 'Anything GitHub sends',
                        ],
                        'help' => 'GitHub sends only the events picked on its webhook.',
                    ],
                    ['name' => 'actions', 'label' => 'Only when', 'type' => 'text', 'required' => false, 'placeholder' => 'opened, closed', 'help' => 'The actions to start on, as GitHub names them: opened, closed, reopened, labeled, completed... Empty, any.', 'when' => ['on' => ['issues', 'pull_request', 'issue_comment', 'release', 'workflow_run', 'any']]],
                    ['name' => 'repo', 'label' => 'Only in', 'type' => 'text', 'required' => false, 'placeholder' => 'owner/name', 'help' => 'For a webhook on a whole organisation: the repositories to start on. Empty, any.'],
                    ['name' => 'branch', 'label' => 'Only on the branch', 'type' => 'text', 'required' => false, 'placeholder' => 'main', 'help' => 'Pushed to, a pull request into, or a run on. Empty, any.', 'when' => ['on' => ['push', 'pull_request', 'workflow_run']]],
                ],
            ],
        ];
    }
}
