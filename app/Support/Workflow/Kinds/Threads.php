<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;
use App\Support\Workflow\Steps\DriveSteps;

/**
 * A Threads profile's steps: posts, reposts and replies. Run by
 * Steps\ThreadsCall and Steps\ThreadsPost.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Threads
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $profile = ['name' => 'connection', 'label' => 'As', 'type' => 'connection', 'required' => true, 'services' => ['threads'], 'help' => 'A Threads connection, signed in.'];
        $post = ['name' => 'post', 'label' => 'Post', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("post").id }}', 'help' => 'Its id, as "Post on Threads" or "Threads: my posts" gives it -- not its link.'];
        $fetched = 'Threads fetches it from the app, so the app needs its public address.';

        return [
            Kind::of('threads.post', Steps\ThreadsPost::class, 'Post on Threads', 'megaphone', 'Posts on a Threads profile: words (at most 500 letters), alone or with a link, a picture, a video, or several to swipe through -- or, told which post it answers, as a reply under it. Gives out the post\'s id and its address as url.', [
                $profile,
                ['name' => 'text', 'label' => 'Words', 'type' => 'template', 'required' => false, 'help' => 'At most 500 letters.'],
                ['name' => 'with', 'label' => 'With', 'type' => 'choice', 'required' => true, 'default' => 'none', 'options' => ['none' => 'Nothing else', 'link' => 'A link, shown as a card', 'picture' => 'A picture from the Drive', 'video' => 'A video from the Drive', 'several' => 'Several pictures or videos', 'given' => 'Whatever pictures or video it is given']],
                [...DriveSteps::GIVEN_FILES, 'when' => ['with' => 'given']],
                ['name' => 'link', 'label' => 'Link', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/news/{{ trigger.id }}', 'when' => ['with' => 'link']],
                ['name' => 'picture', 'label' => 'Picture', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'image', 'help' => 'A JPEG or a PNG in the Drive, by its ref_id. '.$fetched, 'when' => ['with' => 'picture']],
                ['name' => 'video', 'label' => 'Video', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'video', 'help' => 'An MP4 or a MOV in the Drive, by its ref_id. '.$fetched, 'when' => ['with' => 'video']],
                ['name' => 'files', 'label' => 'Pictures and videos', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("find").files }}', 'help' => 'From 2 to 20 in the Drive: a list of them, or their ref_ids with commas between. '.$fetched, 'when' => ['with' => 'several']],
                ['name' => 'reply_to', 'label' => 'In answer to', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("post").id }}', 'help' => 'A post\'s id: this is then a reply under it. Left empty, a post of its own.'],
            ], sends: true),
            Kind::of('threads.repost', Steps\ThreadsCall::class, 'Repost on Threads', 'repeat', 'Shares a post again on the profile, as it is. Gives out the repost\'s id.', [$profile, $post], sends: true),
            Kind::of('threads.delete', Steps\ThreadsCall::class, 'Delete a post on Threads', 'trash-2', 'Deletes one of the profile\'s own posts or replies for good. Threads lets an app delete 100 a day.', [$profile, $post]),
            Kind::of('threads.posts', Steps\ThreadsCall::class, 'Threads: my posts', 'list', 'Asks Threads for the profile\'s newest posts: gives out posts, each with its id, text, from, at and url, and the newest alone as first.', [
                $profile,
                ['name' => 'count', 'label' => 'How many', 'type' => 'number', 'required' => false, 'default' => 10, 'help' => 'The newest first; at most 100.'],
            ]),
            Kind::of('threads.replies', Steps\ThreadsCall::class, 'Threads: a post\'s replies', 'scroll-text', 'Asks Threads for the replies under one of the profile\'s posts: gives out replies, each with its id, text, from, at and url, and how many as count.', [
                $profile,
                $post,
                ['name' => 'count', 'label' => 'How many', 'type' => 'number', 'required' => false, 'default' => 25, 'help' => 'At most 100.'],
            ]),
            Kind::of('threads.me', Steps\ThreadsCall::class, 'Threads: who I am', 'badge-check', 'Asks Threads about the profile the connection is signed in as. Gives out id, username, name, picture and about.', [$profile]),
        ];
    }
}
