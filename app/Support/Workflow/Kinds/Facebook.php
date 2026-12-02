<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;
use App\Support\Workflow\Steps\DriveSteps;

/**
 * A Facebook Page's steps: posts, comments and likes. Run by
 * Steps\FacebookCall and Steps\FacebookPost.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Facebook
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $page = ['name' => 'connection', 'label' => 'Page', 'type' => 'connection', 'required' => true, 'services' => ['facebook'], 'help' => 'A Facebook connection, signed in.'];
        $on = ['name' => 'post', 'label' => 'Post', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("post").id }}', 'help' => 'Its id, as "Post on a Facebook Page" or "Facebook: the Page\'s posts" gives it.'];
        $either = [...$on, 'label' => 'Post or comment', 'help' => 'The id of a post, or of a comment under one.'];
        $count = fn (int $usual) => ['name' => 'count', 'label' => 'How many', 'type' => 'number', 'required' => false, 'default' => $usual, 'help' => 'The newest first; at most 100.'];

        return [
            Kind::of('facebook.post', Steps\FacebookPost::class, 'Post on a Facebook Page', 'megaphone', 'Posts as a Facebook Page: words, alone or with a link shown as a card, a picture or several, or a video. Facebook lets an app post as a Page, never on a person\'s own profile. Gives out the post\'s id and its address as url.', [
                $page,
                ['name' => 'text', 'label' => 'Words', 'type' => 'template', 'required' => false],
                ['name' => 'with', 'label' => 'With', 'type' => 'choice', 'required' => true, 'default' => 'none', 'options' => ['none' => 'Nothing else', 'link' => 'A link, shown as a card', 'picture' => 'A picture from the Drive', 'pictures' => 'Several pictures from the Drive', 'video' => 'A video from the Drive', 'given' => 'Whatever pictures or video it is given']],
                [...DriveSteps::GIVEN_FILES, 'when' => ['with' => 'given']],
                ['name' => 'link', 'label' => 'Link', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/news/{{ trigger.id }}', 'when' => ['with' => 'link']],
                ['name' => 'picture', 'label' => 'Picture', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'image', 'help' => 'A picture in the Drive, by its ref_id.', 'when' => ['with' => 'picture']],
                ['name' => 'pictures', 'label' => 'Pictures', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("find").files }}', 'help' => 'From 2 to 10 in the Drive: a list of them, or their ref_ids with commas between.', 'when' => ['with' => 'pictures']],
                ['name' => 'video', 'label' => 'Video', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'video', 'help' => 'A video in the Drive, by its ref_id.', 'when' => ['with' => 'video']],
                ['name' => 'title', 'label' => 'Its title', 'type' => 'template', 'required' => false, 'when' => ['with' => 'video']],
            ], sends: true),
            Kind::of('facebook.comment', Steps\FacebookCall::class, 'Comment on Facebook', 'message-square', 'Writes a comment as the Page: under one of its posts, or in answer to a comment there. Gives out the comment\'s id.', [
                $page,
                $either,
                ['name' => 'text', 'label' => 'Comment', 'type' => 'template', 'required' => true],
            ], sends: true),
            Kind::of('facebook.like', Steps\FacebookCall::class, 'Like on Facebook', 'thumbs-up', 'Likes a post or a comment, as the Page.', [$page, $either]),
            Kind::of('facebook.unlike', Steps\FacebookCall::class, 'Take back a like on Facebook', 'thumbs-down', 'Takes the Page\'s like off a post or a comment.', [$page, $either]),
            Kind::of('facebook.delete', Steps\FacebookCall::class, 'Delete on Facebook', 'trash-2', 'Deletes a post of the Page\'s, or a comment under one, for good.', [$page, $either]),
            Kind::of('facebook.posts', Steps\FacebookCall::class, 'Facebook: the Page\'s posts', 'list', 'Asks Facebook for the Page\'s newest posts: gives out posts, each with its id, text, at and url, and the newest alone as first.', [$page, $count(10)]),
            Kind::of('facebook.comments', Steps\FacebookCall::class, 'Facebook: a post\'s comments', 'scroll-text', 'Asks Facebook for the comments under a post of the Page\'s, the newest first: gives out comments, each with its id, text, at and from, and how many as count.', [$page, $on, $count(25)]),
            Kind::of('facebook.me', Steps\FacebookCall::class, 'Facebook: the Page', 'badge-check', 'Asks Facebook about the Page the connection is signed in as. Gives out id, name, url, likes, followers and picture.', [$page]),
        ];
    }
}
