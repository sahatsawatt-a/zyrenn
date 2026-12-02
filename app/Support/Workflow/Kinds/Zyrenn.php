<?php

namespace App\Support\Workflow\Kinds;

use App\Models\Chat\ChatRoom;
use App\Support\Planner\Platforms;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Steps on the app's own things: chat rooms, tables, the Drive (and a
 * browser check run), pictures by the picture model, a project's tickets,
 * notes and designs.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Zyrenn
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            ...self::chat(),
            ...self::tables(),
            ...self::drive(),
            ...self::pictures(),
            ...self::tickets(),
            ...self::planner(),
            ...self::notes(),
            ...self::designs(),
        ];
    }

    /**
     * Chat rooms: found or made, sent to, read and changed.
     *
     * @return list<NodeType>
     */
    private static function chat(): array
    {
        return [
            Kind::of('chat.room', Steps\ChatRoomStep::class, 'Find or make a room', 'messages-square', 'The room for an outside conversation, made the first time: one room for each Telegram chat, say -- with a picture and details kept with it. Gives out room, its ref.', [
                ['name' => 'key', 'label' => 'Stands for', 'type' => 'template', 'required' => false, 'placeholder' => 'telegram:{{ trigger.chat.id }}', 'help' => 'Left empty, a new room every time.'],
                ['name' => 'title', 'label' => 'Title', 'type' => 'template', 'required' => true, 'default' => 'From a workflow', 'placeholder' => '{{ trigger.sender.name }} on Telegram'],
                ['name' => 'link', 'label' => 'Link it to', 'type' => 'connection', 'required' => false, 'services' => ChatRoom::LINKS, 'help' => 'A bot, a channel, a number or an account: what is written in the room can then go back through it, to the chat below. In a project, a linked room is a customer\'s chat, in the project\'s inbox.'],
                ['name' => 'link_chat', 'label' => 'Its chat there', 'type' => 'template', 'required' => false, 'default' => '{{ trigger.chat.id }}', 'when' => ['link' => true]],
                ['name' => 'picture', 'label' => 'Its picture', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("who").picture }}', 'help' => 'A picture to show as the room\'s face, at its top and in the list of chats -- its address, or one in the Drive by its ref_id: whoever it is with, as "LINE: who wrote" gives their picture. Kept up to date each time the step runs.'],
                ['name' => 'contact', 'label' => 'Same person as', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.sender.phone }}', 'help' => 'In a project, something the same for this customer on every service -- an email, a phone number. Their chats given the same are one person\'s: a chat on WhatsApp and one on LINE then show each other, and share what is noted about them. Read later as trigger.room.contact.', 'when' => ['link' => true]],
                ['name' => 'details', 'label' => 'Details to keep', 'type' => 'fields', 'required' => false, 'default' => [], 'help' => 'Things known about the room, each by a name: language {{ node("who").language }}, line_id {{ trigger.sender.id }}. Shown in the room under "About this chat", and read by later runs as trigger.room.details.language. One that comes to nothing is left as it was.'],
            ]),
            Kind::of('chat.send', Steps\ChatSend::class, 'Write in a room', 'message-square-plus', 'Writes a message in a chat room, as the workflow, with a file from the Drive when one is named. Can ask the room\'s AI and wait for its answer.', [
                ['name' => 'room', 'label' => 'Room', 'type' => 'room', 'required' => true],
                ['name' => 'message', 'label' => 'Message', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.display }}', 'help' => 'Needed unless a file or a place goes with it. {{ trigger.display }} is a LINE or Telegram message\'s words with LINE\'s own emoji as pictures, where {{ trigger.text }} has their names.'],
                ['name' => 'file', 'label' => 'With file', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'help' => 'A file in the Drive, by its ref_id, shown under the message: a picture or a video as one, anything else as a link.'],
                [
                    'name' => 'shown',
                    'label' => 'Shown as',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'file',
                    'options' => ['file' => 'A picture, a video or a file', 'sticker' => 'A sticker: small, with nothing round it'],
                    'when' => ['file' => true],
                ],
                ['name' => 'place', 'label' => 'With a place', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.location }}', 'help' => 'A place shown on a small map under the message: what a message that sent one gives as {{ trigger.location }} -- its lat and lng, and a title and address when it has them.'],
                ['name' => 'sender', 'label' => 'Shown as', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.sender.name }} (Telegram)', 'help' => 'Left empty, the workflow\'s name.'],
                ['name' => 'sources', 'label' => 'Its sources', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("ask").sources }}', 'help' => 'What an agent answered from, as "Ask an agent" gives it: shown under the message to the project, never sent out.'],
                ['name' => 'note', 'label' => 'Written as', 'type' => 'choice', 'required' => true, 'default' => 'message', 'options' => ['message' => 'A message', 'note' => 'A note for the project, never sent out'], 'help' => 'In a customer\'s chat, a note is seen by the project alone, and no workflow hears it.'],
                // Only while rooms may have an agent of their own (CHAT_AGENTS)
                ...ChatRoom::agentsOn() ? [[
                    'name' => 'ask',
                    'label' => 'Then',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'nothing',
                    'options' => ['nothing' => 'Carry on', 'agent' => 'Wait for the room\'s AI to answer'],
                ]] : [],
            ]),
            Kind::of('chat.fetch', Steps\ChatFetch::class, 'Read a room', 'scroll-text', 'Gives out a room\'s latest messages, oldest first, as messages.', [
                ['name' => 'room', 'label' => 'Room', 'type' => 'room', 'required' => true],
                ['name' => 'limit', 'label' => 'How many', 'type' => 'number', 'required' => true, 'default' => 20],
            ]),

            Kind::of('chat.update', Steps\ChatUpdate::class, 'Change a customer\'s chat', 'user-check', 'Sets where a project\'s chat with a customer stands, who has taken it, and its tags: how a chat is handed to a person, or closed. Gives out status, assignee and tags as they then are.', [
                ['name' => 'room', 'label' => 'Room', 'type' => 'room', 'required' => true],
                [
                    'name' => 'status',
                    'label' => 'Status',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'keep',
                    'options' => ['keep' => 'As it is', ChatRoom::OPEN => 'Open: to be answered', ChatRoom::WAITING => 'Waiting on them', ChatRoom::CLOSED => 'Closed'],
                ],
                [
                    'name' => 'assign',
                    'label' => 'Assigned to',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'keep',
                    'options' => ['keep' => 'As it is', 'person' => 'Someone in the project', 'nobody' => 'Nobody'],
                ],
                ['name' => 'person', 'label' => 'Who', 'type' => 'template', 'required' => false, 'placeholder' => 'ada@example.com', 'help' => 'An owner or an editor of the project, by their email.', 'when' => ['assign' => 'person']],
                ['name' => 'tag', 'label' => 'Add tags', 'type' => 'template', 'required' => false, 'placeholder' => 'refund, {{ node("ask").json.topic }}', 'help' => 'With commas between.'],
                ['name' => 'untag', 'label' => 'Take tags off', 'type' => 'template', 'required' => false, 'placeholder' => 'new'],
            ]),
        ];
    }

    /**
     * The owner's tables: rows found, added and changed.
     *
     * @return list<NodeType>
     */
    private static function tables(): array
    {
        return [
            Kind::of('table.find', Steps\TableFind::class, 'Find rows', 'table-2', 'Gives out a table\'s rows, all or those whose column holds a value, as rows.', [
                ['name' => 'table', 'label' => 'Table', 'type' => 'table', 'required' => true],
                ['name' => 'column', 'label' => 'Where column', 'type' => 'column', 'required' => false],
                ['name' => 'value', 'label' => 'Is', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.status }}', 'when' => ['column' => true]],
                ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 50],
            ]),
            Kind::of('table.add', Steps\TableAdd::class, 'Add a row', 'table-2', 'Adds a row to a table, and gives it out as row.', [
                ['name' => 'table', 'label' => 'Table', 'type' => 'table', 'required' => true],
                ['name' => 'values', 'label' => 'Values', 'type' => 'fields', 'required' => true, 'default' => [], 'names' => 'columns'],
            ]),
            Kind::of('table.delete', Steps\TableDelete::class, 'Delete a row', 'table-2', 'Deletes a row from a table, found by its id.', [
                ['name' => 'table', 'label' => 'Table', 'type' => 'table', 'required' => true],
                ['name' => 'row', 'label' => 'Row id', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("find").rows.id }}'],
            ]),
            Kind::of('table.update', Steps\TableUpdate::class, 'Change a row', 'table-2', 'Writes values into a row, found by its id, and gives it out as row.', [
                ['name' => 'table', 'label' => 'Table', 'type' => 'table', 'required' => true],
                ['name' => 'row', 'label' => 'Row id', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("find").rows.id }}'],
                ['name' => 'values', 'label' => 'Values', 'type' => 'fields', 'required' => true, 'default' => [], 'names' => 'columns'],
            ]),
        ];
    }

    /**
     * The Drive: files saved, found, read and linked to -- and a browser check run.
     *
     * @return list<NodeType>
     */
    private static function drive(): array
    {
        return [
            [
                'type' => 'drive.save',
                'runs' => Steps\DriveSave::class,
                'version' => 1,
                'empty' => ['ref_id' => null, 'name' => null, 'url' => null, 'kind' => null, 'mime' => null, 'size' => null],
                'label' => 'Save to Drive',
                'group' => 'drive',
                'icon' => 'hard-drive-download',
                'description' => 'Keeps a file in the Drive: one at an address on the internet, or text written here. Gives out the file: its ref_id, name, kind, size, url and, for a picture, the markdown that shows it. (One sent to a bot or a channel: "Telegram: get the file", "LINE: get the file".)',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    [
                        'name' => 'from',
                        'label' => 'The file is',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'url',
                        'options' => ['url' => 'At an address on the internet', 'text' => 'Text written here'],
                    ],
                    ['name' => 'url', 'label' => 'Address', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/report.pdf', 'when' => ['from' => 'url']],
                    ['name' => 'text', 'label' => 'Text', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("ask").text }}', 'when' => ['from' => 'text']],
                    ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'placeholder' => 'receipt-{{ trigger.id }}.jpg', 'help' => 'Left empty, the name it has at its address. Text needs a name, like notes.md.'],
                    ['name' => 'folder', 'label' => 'In folder', 'type' => 'folder', 'required' => false],
                    [
                        'name' => 'same',
                        'label' => 'If a file called that is there already',
                        'type' => 'choice',
                        'required' => true,
                        'default' => 'new',
                        'options' => ['new' => 'Keep both', 'reuse' => 'Use the one there'],
                        'help' => 'Only when it is given a name: the one there is given out, and nothing is fetched.',
                        'when' => ['name' => true],
                    ],
                ],
            ],
            [
                'type' => 'drive.pdf',
                'runs' => Steps\HtmlPdf::class,
                'version' => 1,
                'empty' => ['ref_id' => null, 'name' => null, 'url' => null, 'kind' => null, 'mime' => null, 'size' => null],
                'label' => 'Make a PDF from HTML',
                'group' => 'drive',
                'icon' => 'hard-drive-download',
                'description' => 'Draws a page of HTML as a PDF and keeps it in the Drive: a receipt, a report, a letter. What a formula gives is escaped; {{ raw(...) }} puts HTML in as it is. Nothing outside the page loads and no scripts run, so a picture has to be in the page as data. Gives out the file.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'html', 'label' => 'HTML', 'type' => 'html', 'required' => true],
                    ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'placeholder' => 'receipt-{{ trigger.id }}.pdf'],
                    ['name' => 'folder', 'label' => 'In folder', 'type' => 'folder', 'required' => false],
                    ['name' => 'paper', 'label' => 'Paper', 'type' => 'choice', 'required' => true, 'default' => 'a4', 'options' => ['a4' => 'A4', 'letter' => 'US Letter']],
                    ['name' => 'turned', 'label' => 'Turned', 'type' => 'choice', 'required' => true, 'default' => 'portrait', 'options' => ['portrait' => 'Upright', 'landscape' => 'On its side']],
                ],
            ],
            Kind::of('drive.find', Steps\DriveFind::class, 'Find files', 'folder-search', 'Gives out what is in the Drive, newest first, as files: in one folder or anywhere, by part of a name, of one kind.', [
                ['name' => 'folder', 'label' => 'In folder', 'type' => 'folder', 'required' => false, 'anywhere' => true],
                ['name' => 'name', 'label' => 'Name has', 'type' => 'template', 'required' => false, 'placeholder' => 'receipt'],
                [
                    'name' => 'kind',
                    'label' => 'Kind',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'any',
                    'options' => ['any' => 'Any', 'image' => 'Pictures', 'video' => 'Videos', 'audio' => 'Sound', 'pdf' => 'PDFs', 'doc' => 'Documents', 'model' => '3D models', 'archive' => 'Archives', 'other' => 'Anything else'],
                ],
                ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 20],
            ]),
            Kind::of('browser.run', Steps\BrowserChecks::class, 'Run browser checks', 'monitor-check', 'Runs one of your suites of browser checks now, in a real browser, and gives out passed (true or false), summary (how it went, in a sentence), failed (how many did not pass), checks (each one\'s title, passed, says and film) and tickets (the numbers of any bug tickets it filed). A check that fails does not stop the workflow: branch on passed. Filmed, it takes longer -- keep it to a few checks.', [
                ['name' => 'suite', 'label' => 'Suite', 'type' => 'template', 'required' => true, 'placeholder' => 'Demo shop: Swag Labs', 'help' => 'The suite\'s name, as Browser checks shows it.'],
                ['name' => 'check', 'label' => 'Only the check called', 'type' => 'template', 'required' => false, 'help' => 'Left empty, every check in the suite.'],
                [
                    'name' => 'film',
                    'label' => 'Film it',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'no',
                    'options' => ['no' => 'No: quick, for testing', 'yes' => 'Yes: slowed, with captions, the film kept in the Drive'],
                ],
            ]),
            Kind::of('drive.read', Steps\DriveRead::class, 'Read a file', 'file-text', 'Gives out one of the Drive\'s files -- its name, kind, size and url -- and, for a text file, what it says as text (the first 64 KB).', [
                ['name' => 'file', 'label' => 'File', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("find").files, 1).ref_id }}', 'help' => 'A file\'s ref_id, as "Save to Drive", "Find files" and the "get the file" steps give it.'],
            ]),
            Kind::of('drive.sheet', Steps\DriveSheetRead::class, 'Spreadsheet: read rows', 'sheet', 'Reads one sheet of a spreadsheet in the Drive -- Excel, OpenDocument, CSV or Numbers -- as rows. Gives out rows (each a record named by the first row, or a list when the sheet has no names at the top), columns, count, sheet (its name), sheets (every sheet\'s name) and more (true when rows were left past "At most"). Numbers come as numbers, dates as YYYY-MM-DD HH:MM:SS, a formula as what it gives.', [
                ['name' => 'file', 'label' => 'Spreadsheet', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("find").files, 1).ref_id }}', 'help' => 'A spreadsheet\'s ref_id, as "Save to Drive", "Find files" and the "get the file" steps give it.'],
                ['name' => 'sheet', 'label' => 'Sheet', 'type' => 'template', 'required' => false, 'placeholder' => 'Sheet1', 'help' => 'Its name, or its number from 0. Left empty, the first.'],
                ['name' => 'range', 'label' => 'Range', 'type' => 'template', 'required' => false, 'placeholder' => 'A1:H200', 'help' => 'Only these cells. Left empty, the whole sheet.'],
                ['name' => 'header', 'label' => 'Names at the top', 'type' => 'choice', 'required' => true, 'default' => 'first', 'options' => ['first' => 'The first row names the columns', 'none' => 'None: each row a list']],
                ['name' => 'values', 'label' => 'Values', 'type' => 'choice', 'required' => false, 'default' => 'formatted', 'options' => ['formatted' => 'Formatted (as Excel shows them)', 'raw' => 'Raw (formulas as formulas, raw numbers)']],
                ['name' => 'skip_empty', 'label' => 'Empty rows', 'type' => 'choice', 'required' => false, 'default' => 'skip', 'options' => ['skip' => 'Skip completely empty rows', 'keep' => 'Keep empty rows']],
                ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 1000, 'help' => 'Rows, from 1 to 5000.'],
            ]),
            Kind::of('drive.link', Steps\DriveLink::class, 'Make a link to a file', 'link', 'Gives out an address, as url, that opens one of the Drive\'s files for anyone who has it, without signing in, until its time is up -- for sending a file where only words can go.', [
                ['name' => 'file', 'label' => 'File', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(trigger.files, 1) }}', 'help' => 'A file\'s ref_id.'],
                ['name' => 'hours', 'label' => 'Good for, in hours', 'type' => 'number', 'required' => true, 'default' => 24, 'help' => 'At most a week. The app has to be reachable from outside.'],
            ]),
        ];
    }

    /**
     * How the Drive's pictures look, by the picture model (docker/dino).
     *
     * @return list<NodeType>
     */
    private static function pictures(): array
    {
        return [
            [
                'type' => 'picture.similar',
                'runs' => Steps\PictureSimilar::class,
                'version' => 1,
                'empty' => ['files' => null, 'best' => null, 'count' => null],
                'label' => 'Find similar pictures',
                'group' => 'pictures',
                'icon' => 'scan-search',
                'description' => 'Finds the pictures in the Drive -- or in one folder of it, a folder of products, say -- that look like one picture, most alike first. Gives out files (each one\'s ref_id, name, url, alike from 0 to 1, and same: true when it is almost the same picture -- a copy resized, recompressed or cropped a little), best (the first of them, or null) and count. Only pictures that look alike at all are given out.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'file', 'label' => 'Picture', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'image', 'help' => 'A picture in the Drive, by its ref_id, as "Save to Drive" and the "get the file" steps give it.'],
                    ['name' => 'folder', 'label' => 'Among the pictures in', 'type' => 'folder', 'required' => false, 'anywhere' => true],
                    ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 5, 'help' => 'Pictures, from 1 to 50.'],
                ],
            ],
            [
                'type' => 'picture.compare',
                'runs' => Steps\PictureCompare::class,
                'version' => 1,
                'empty' => ['alike' => null, 'same' => null, 'first' => null, 'second' => null],
                'label' => 'Compare two pictures',
                'group' => 'pictures',
                'icon' => 'images',
                'description' => 'Says how alike two of the Drive\'s pictures look. Gives out alike (0 to 1: two photos of cats come to about 0.55, a cat and a dog under 0.2, a cat and a pizza near 0), same (true from 0.97: almost the same picture -- a copy resized, recompressed or cropped a little, or two near-identical shots), and the two files as first and second.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'first', 'label' => 'Picture', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'image', 'help' => 'A picture in the Drive, by its ref_id.'],
                    ['name' => 'second', 'label' => 'And this one', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("find").files, 1).ref_id }}', 'drive' => 'image'],
                ],
            ],
        ];
    }

    /**
     * A project's planned posts: how each went on its platforms.
     *
     * @return list<NodeType>
     */
    private static function planner(): array
    {
        $platforms = [];

        foreach (Platforms::rules() as $platform => $rules) {
            $platforms[] = ['name' => $platform, 'label' => "{$rules['label']} account", 'type' => 'connection', 'required' => false, 'services' => [$platform], 'help' => "Left empty, a post going to {$rules['label']} fails there, saying so."];
            $platforms[] = ['name' => "{$platform}_text", 'label' => "Words on {$rules['label']}", 'type' => 'template', 'required' => false, 'default' => "{{ trigger.{$platform}.text }}", 'help' => 'As the post\'s version for it says; a step before this one can say them otherwise.'];
        }

        return [
            [
                'type' => 'planner.publish',
                'runs' => Steps\PostPublish::class,
                'version' => 1,
                'empty' => Steps\PostPublish::EMPTY,
                'label' => 'Publish the post',
                'group' => 'planner',
                'icon' => 'send',
                'description' => 'Puts a planned post out on each platform it goes to this time, by that platform\'s own post step, as the account chosen for it here -- its words and its pictures or video -- and keeps how it went on each on the post, for the Planner to show: one failing never stops the others. Gives out post, status (posted, or failed where one failed), posted and failed (the platforms), and results (each one\'s state, url and error).',
                'trigger' => false,
                'repeatable' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'post', 'label' => 'Post', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.post.ref_id }}'],
                    ['name' => 'platforms', 'label' => 'On', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.platforms }}', 'help' => 'The platforms it goes to this time: a list, or their names with commas between.'],
                    ['name' => 'files', 'label' => 'Pictures or a video', 'type' => 'template', 'required' => false, 'default' => '{{ trigger.files }}', 'help' => 'Drive files: none, one picture, several, or one video -- posted as that on each platform.'],
                    ...$platforms,
                    [...Kind::UNSURE, 'help' => 'For a platform it may have reached before the app stopped: post there again, or not.'],
                ],
            ],
            [
                'type' => 'post.result',
                'runs' => Steps\PostResult::class,
                'version' => 1,
                'empty' => Steps\PostResult::EMPTY,
                'label' => 'Record how a post went',
                'group' => 'planner',
                'icon' => 'badge-check',
                'description' => 'Keeps on a planned post how it went on one platform -- posted, and where; or failed, and why -- for the Planner to show, with Try again where it failed. Once every platform it went to has answered, the post is posted, or failed. Only a post of this workflow\'s own project. Gives out post, platform, outcome and the post\'s status.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'post', 'label' => 'Post', 'type' => 'template', 'required' => true, 'default' => '{{ trigger.post.ref_id }}'],
                    ['name' => 'platform', 'label' => 'On', 'type' => 'choice', 'required' => true, 'default' => 'facebook', 'options' => Steps\PostResult::platforms()],
                    ['name' => 'outcome', 'label' => 'It was', 'type' => 'choice', 'required' => true, 'default' => 'posted', 'options' => ['posted' => 'Posted', 'failed' => 'Not posted: it failed']],
                    ['name' => 'link', 'label' => 'Where it is', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("facebook").url }}', 'help' => 'Its address, as the post step gives it out.', 'when' => ['outcome' => 'posted']],
                    ['name' => 'error', 'label' => 'Why', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("facebook").error }}', 'help' => 'What the post step said, on its way for when it fails.', 'when' => ['outcome' => 'failed']],
                ],
            ],
        ];
    }

    /**
     * A project's tickets, worked by the workflow.
     *
     * @return list<NodeType>
     */
    private static function tickets(): array
    {
        return [
            [
                'type' => 'ticket.file',
                'runs' => Steps\TicketFile::class,
                'version' => 1,
                'empty' => Steps\TicketSteps::EMPTY,
                'label' => 'File a ticket',
                'group' => 'tickets',
                'icon' => 'ticket-plus',
                'description' => 'Files a bug or a feature in the project, open, as whoever the workflow acts as. Gives out the ticket: its number, title, status, priority, unit, assignee and url.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'project', 'label' => 'Project', 'type' => 'project', 'required' => false, 'help' => 'Left empty, this workflow\'s own project.'],
                    ['name' => 'type', 'label' => 'It is', 'type' => 'choice', 'required' => true, 'default' => 'bug', 'options' => ['bug' => 'A bug: something to fix', 'feature' => 'A feature: something to add']],
                    ['name' => 'title', 'label' => 'Title', 'type' => 'template', 'required' => true, 'placeholder' => 'Checkout fails: {{ trigger.error }}'],
                    ['name' => 'body', 'label' => 'What it says', 'type' => 'template', 'required' => false, 'placeholder' => 'What was done, what happened, what was expected.'],
                    ['name' => 'unit', 'label' => 'About the part', 'type' => 'template', 'required' => false, 'placeholder' => 'Boards'],
                    ['name' => 'priority', 'label' => 'Priority', 'type' => 'choice', 'required' => true, 'default' => 'normal', 'options' => ['low' => 'Low', 'normal' => 'Normal', 'high' => 'High']],
                    ['name' => 'assignee', 'label' => 'Given to', 'type' => 'template', 'required' => false, 'placeholder' => 'name@example.com', 'help' => 'A project member\'s email; left empty, nobody.'],
                    ['name' => 'found_in', 'label' => 'Found in', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.run.sha }}', 'help' => 'The commits it was found in, split by spaces or commas: each a commit\'s id (of the project\'s repository), owner/repo@sha, or a GitHub address of a commit, pull request, branch or tag.'],
                ],
            ],
            [
                'type' => 'ticket.update',
                'runs' => Steps\TicketUpdate::class,
                'version' => 1,
                'empty' => Steps\TicketSteps::EMPTY,
                'label' => 'Change a ticket',
                'group' => 'tickets',
                'icon' => 'ticket-check',
                'description' => 'Changes one of the project\'s tickets, by its number: moves it along, or changes its priority, whom it is given to, its title or what it says, or adds the commits it was found or fixed in. What is left empty stays as it was. Gives out the ticket as it is now.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'project', 'label' => 'Project', 'type' => 'project', 'required' => false, 'help' => 'Left empty, this workflow\'s own project.'],
                    ['name' => 'number', 'label' => 'Ticket number', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("find").tickets.number }}'],
                    ['name' => 'status', 'label' => 'Status', 'type' => 'choice', 'required' => true, 'default' => 'keep', 'options' => ['keep' => 'As it is', 'open' => 'Open', 'in_progress' => 'In progress', 'on_hold' => 'On hold', 'done' => 'Done', 'dropped' => 'Dropped']],
                    ['name' => 'reason', 'label' => 'Why', 'type' => 'template', 'required' => false, 'placeholder' => 'Waiting on the supplier\'s answer', 'help' => 'On hold: what it waits on. Dropped: why it will not be done.', 'when' => ['status' => ['on_hold', 'dropped']]],
                    ['name' => 'priority', 'label' => 'Priority', 'type' => 'choice', 'required' => true, 'default' => 'keep', 'options' => ['keep' => 'As it is', 'low' => 'Low', 'normal' => 'Normal', 'high' => 'High']],
                    ['name' => 'assignee', 'label' => 'Given to', 'type' => 'template', 'required' => false, 'placeholder' => 'name@example.com', 'help' => 'A project member\'s email, or "nobody"; left empty, as it is.'],
                    ['name' => 'title', 'label' => 'Title', 'type' => 'template', 'required' => false, 'help' => 'Left empty, as it is.'],
                    ['name' => 'body', 'label' => 'What it says', 'type' => 'template', 'required' => false, 'help' => 'Left empty, as it is.'],
                    ['name' => 'found_in', 'label' => 'Found in', 'type' => 'template', 'required' => false, 'help' => 'Commits it was found in, added to those it has: split by spaces or commas, each a commit\'s id, owner/repo@sha, or a GitHub address.'],
                    ['name' => 'fixed_in', 'label' => 'Fixed in', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.push.commits.id }}', 'help' => 'Commits it was fixed in, added to those it has, written the same way.'],
                ],
            ],
            Kind::of('tickets.find', Steps\TicketsFind::class, 'Find tickets', 'tickets', 'Gives out the project\'s tickets, newest first, as tickets, and how many as count: those still to be done unless told otherwise, of a type, about a part, with words in their title or what they say.', [
                ['name' => 'project', 'label' => 'Project', 'type' => 'project', 'required' => false, 'help' => 'Left empty, this workflow\'s own project.'],
                ['name' => 'status', 'label' => 'Which', 'type' => 'choice', 'required' => true, 'default' => 'left', 'options' => ['left' => 'Still to be done', 'all' => 'All of them', 'open' => 'Open', 'in_progress' => 'In progress', 'on_hold' => 'On hold', 'done' => 'Done', 'dropped' => 'Dropped']],
                ['name' => 'type', 'label' => 'Of the type', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'Bugs and features', 'bug' => 'Bugs', 'feature' => 'Features']],
                ['name' => 'unit', 'label' => 'About the part', 'type' => 'template', 'required' => false],
                ['name' => 'search', 'label' => 'With the words', 'type' => 'template', 'required' => false],
                ['name' => 'commit', 'label' => 'Found or fixed in the commit', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.push.commits.id }}', 'help' => 'Only those that name this commit: its id (seven characters or more) or its GitHub address.'],
                ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 50],
            ]),
        ];
    }

    /**
     * The workflow owner's notes.
     *
     * @return list<NodeType>
     */
    private static function notes(): array
    {
        return [
            Kind::of('note.read', Steps\NoteRead::class, 'Read a note', 'file-text', 'Gives out a note, found by its ref_id or title, as ref_id, title and markdown.', [
                ['name' => 'note', 'label' => 'Note', 'type' => 'template', 'required' => true, 'placeholder' => 'Its title or ref_id'],
            ], group: 'notes'),
            Kind::of('note.find', Steps\NoteFind::class, 'Find notes', 'file-search', 'Gives out the notes whose title has these words, the latest changed first, as notes.', [
                ['name' => 'search', 'label' => 'Title has', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.topic }}', 'help' => 'Left empty, the latest notes.'],
                ['name' => 'limit', 'label' => 'At most', 'type' => 'number', 'required' => true, 'default' => 20],
            ], group: 'notes'),
            [
                'type' => 'note.create',
                'runs' => Steps\NoteCreate::class,
                'version' => 1,
                'empty' => Steps\NoteSteps::EMPTY,
                'label' => 'Write a note',
                'group' => 'notes',
                'icon' => 'notebook-pen',
                'description' => 'Makes a note of Markdown -- headings, lists, tables, [[Page]] links -- in a folder by its path, made when it is not there. Gives out the note: its ref_id, title, folder and url.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'title', 'label' => 'Title', 'type' => 'template', 'required' => true, 'placeholder' => 'Daily report {{ now() }}'],
                    ['name' => 'markdown', 'label' => 'What it says (Markdown)', 'type' => 'template', 'required' => false, 'placeholder' => "## Done\n{{ node(\"ask\").text }}"],
                    ['name' => 'folder', 'label' => 'In the folder', 'type' => 'template', 'required' => false, 'placeholder' => 'Reports/2026', 'help' => 'A path; left empty, at the top.'],
                ],
            ],
            [
                'type' => 'note.append',
                'runs' => Steps\NoteAppend::class,
                'version' => 1,
                'empty' => Steps\NoteSteps::EMPTY,
                'label' => 'Add to a note',
                'group' => 'notes',
                'icon' => 'notebook-text',
                'description' => 'Adds Markdown at the end of a note, or at its start -- the note found by its ref_id or its title. Someone with it open sees it come in. Gives out the note.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'note', 'label' => 'Note', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("write").ref_id }}', 'help' => 'Its ref_id, or its title.'],
                    ['name' => 'markdown', 'label' => 'What it adds (Markdown)', 'type' => 'template', 'required' => true, 'placeholder' => '- {{ trigger.text }}'],
                    ['name' => 'where', 'label' => 'Where', 'type' => 'choice', 'required' => true, 'default' => 'end', 'options' => ['end' => 'At the end', 'start' => 'At the start']],
                ],
            ],
        ];
    }

    /**
     * Designs: 3D and Laser CAD.
     *
     * @return list<NodeType>
     */
    private static function designs(): array
    {
        return [
            [
                'type' => 'design.create',
                'runs' => Steps\DesignCreate::class,
                'version' => 1,
                'empty' => Steps\DesignCreate::EMPTY,
                'label' => 'Create a design',
                'group' => 'designs',
                'icon' => 'box',
                'description' => 'Creates a 3D or Laser CAD design from parametric text source, or from OpenSCAD read into one. Validates syntax before saving. Gives out the design: ref_id, title, url, valid, problems, error_summary, its source as saved, and notes on OpenSCAD read only near enough.',
                'trigger' => false,
                'inputs' => [NodeTypes::IN],
                'outputs' => [NodeTypes::OUT],
                'config' => [
                    ['name' => 'title', 'label' => 'Title', 'type' => 'template', 'required' => true, 'placeholder' => 'Enclosure {{ now() }}'],
                    ['name' => 'source', 'label' => 'Design source (CAD language)', 'type' => 'template', 'required' => true, 'placeholder' => "{{ node('ask_ai').text }}"],
                    ['name' => 'folder', 'label' => 'Folder', 'type' => 'template', 'required' => false, 'placeholder' => 'Cases', 'help' => 'Folder path; left empty, at the top.'],
                    [
                        'name' => 'written',
                        'label' => 'Written in',
                        'type' => 'choice',
                        'required' => false,
                        'default' => 'either',
                        'options' => ['either' => 'Either: tell by looking', 'design' => 'Zyrenn\'s design language', 'openscad' => 'OpenSCAD, read into a design'],
                    ],
                ],
            ],
        ];
    }
}
