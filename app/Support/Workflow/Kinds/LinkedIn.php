<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;
use App\Support\Workflow\Steps\DriveSteps;

/**
 * A LinkedIn member's steps: posts, comments and likes. Run by
 * Steps\LinkedInCall and Steps\LinkedInPost.
 *
 * @phpstan-import-type Setting from NodeTypes
 * @phpstan-import-type NodeType from NodeTypes
 */
final class LinkedIn
{
    /**
     * Who sees a LinkedIn post.
     *
     * @return list<Setting>
     */
    public static function seenBy(): array
    {
        return [
            ['name' => 'visibility', 'label' => 'Seen by', 'type' => 'choice', 'required' => true, 'default' => 'PUBLIC', 'options' => ['PUBLIC' => 'Anyone', 'CONNECTIONS' => 'Connections only']],
        ];
    }

    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'As', 'type' => 'connection', 'required' => true, 'services' => ['linkedin']];
        $post = ['name' => 'post', 'label' => 'Post', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("post").id }}', 'help' => 'Its id, as "Post on LinkedIn" gives it, or its link.'];

        return [
            Kind::of('linkedin.repost', Steps\LinkedInCall::class, 'Repost on LinkedIn', 'repeat', 'Shares a post again on the member\'s own profile, with words of their own over it or none. Gives out the new post\'s id and its address as url.', [
                $as,
                $post,
                ['name' => 'text', 'label' => 'Words over it', 'type' => 'template', 'required' => false, 'help' => 'Left empty, a plain repost.'],
                ...self::seenBy(),
            ], sends: true),
            Kind::of('linkedin.delete', Steps\LinkedInCall::class, 'Delete a post on LinkedIn', 'trash-2', 'Deletes one of the member\'s own posts for good. One already gone is no error.', [$as, $post]),
            Kind::of('linkedin.comment', Steps\LinkedInCall::class, 'Comment on LinkedIn', 'message-square', 'Writes a comment under a post, as the member. Gives out the comment\'s id, and urn, which "Delete a comment on LinkedIn" takes.', [
                $as,
                $post,
                ['name' => 'text', 'label' => 'Comment', 'type' => 'template', 'required' => true, 'help' => 'At most 1,250 letters.'],
            ], sends: true),
            Kind::of('linkedin.comment_delete', Steps\LinkedInCall::class, 'Delete a comment on LinkedIn', 'trash-2', 'Takes away a comment the member wrote.', [
                $as,
                ['name' => 'comment', 'label' => 'Comment', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("comment").urn }}', 'help' => 'What "Comment on LinkedIn" gives as urn -- or its id, with its post below.'],
                [...$post, 'required' => false, 'label' => 'Its post', 'help' => 'Only with a comment named by its id alone.'],
            ]),
            Kind::of('linkedin.like', Steps\LinkedInCall::class, 'Like a post on LinkedIn', 'thumbs-up', 'Likes a post, as the member.', [$as, $post]),
            Kind::of('linkedin.unlike', Steps\LinkedInCall::class, 'Take back a like on LinkedIn', 'thumbs-down', 'Takes the member\'s like off a post.', [$as, $post]),
            Kind::of('linkedin.me', Steps\LinkedInCall::class, 'LinkedIn: who I am', 'badge-check', 'Asks LinkedIn who the connection is signed in as. Gives out id, name, first, last, picture and language.', [$as]),
        ];
    }

    /**
     * A post: listed among the app's own steps, before the services'.
     *
     * @return list<NodeType>
     */
    public static function post(): array
    {
        return [
            Kind::of('linkedin.post', Steps\LinkedInPost::class, 'Post on LinkedIn', 'megaphone', 'Posts on a LinkedIn member\'s own profile, as them: words, alone or with one thing more -- a link shown as a card, a picture or several, a video, a document shown page by page, or a poll. Gives out the post\'s id and its address as url.', [
                ['name' => 'connection', 'label' => 'As', 'type' => 'connection', 'required' => true, 'services' => ['linkedin'], 'help' => 'A LinkedIn connection, signed in. A sign-in lasts 60 days.'],
                ['name' => 'text', 'label' => 'Words', 'type' => 'template', 'required' => false, 'help' => 'At most 3,000 letters. LinkedIn refuses words the same as a post just made.'],
                [
                    'name' => 'with',
                    'label' => 'With',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'none',
                    'options' => [
                        'none' => 'Nothing else',
                        'link' => 'A link, shown as a card',
                        'picture' => 'A picture from the Drive',
                        'pictures' => 'Several pictures from the Drive',
                        'video' => 'A video from the Drive',
                        'document' => 'A document from the Drive',
                        'poll' => 'A poll',
                        'given' => 'Whatever pictures or video it is given',
                    ],
                ],
                [...DriveSteps::GIVEN_FILES, 'when' => ['with' => 'given']],
                ['name' => 'link', 'label' => 'Link', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/news/{{ trigger.id }}', 'when' => ['with' => 'link']],
                ['name' => 'picture', 'label' => 'Picture', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'image', 'help' => 'A JPEG, PNG or GIF in the Drive, by its ref_id.', 'when' => ['with' => 'picture']],
                ['name' => 'pictures', 'label' => 'Pictures', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("find").files }}', 'help' => 'From 2 to 20 in the Drive, each a JPEG, PNG or GIF: a list of them, or their ref_ids with commas between.', 'when' => ['with' => 'pictures']],
                ['name' => 'video', 'label' => 'Video', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'drive' => 'video', 'help' => 'An MP4 in the Drive, by its ref_id: at most 200 MB. LinkedIn shows the post once it has worked through it.', 'when' => ['with' => 'video']],
                ['name' => 'document', 'label' => 'Document', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("save").ref_id }}', 'help' => 'A PDF, a Word file or a PowerPoint in the Drive, by its ref_id: at most 100 MB and 300 pages. Shown to leaf through.', 'when' => ['with' => 'document']],
                ['name' => 'title', 'label' => 'Its title', 'type' => 'template', 'required' => false, 'help' => 'Left empty: a link takes its page\'s own, a document is called as its file is.', 'when' => ['with' => ['link', 'picture', 'video', 'document']]],
                ['name' => 'description', 'label' => 'A line about it', 'type' => 'template', 'required' => false, 'help' => 'A short description of the link, the picture or the video.', 'when' => ['with' => ['link', 'picture', 'video']]],
                ['name' => 'question', 'label' => 'It asks', 'type' => 'template', 'required' => false, 'placeholder' => 'Which should we build next?', 'help' => 'At most 140 letters.', 'when' => ['with' => 'poll']],
                ['name' => 'answers', 'label' => 'Answers', 'type' => 'template', 'required' => false, 'placeholder' => "Maps\nWorkflows\nChat", 'help' => 'From 2 to 4, one on a line, each at most 30 letters.', 'when' => ['with' => 'poll']],
                ['name' => 'lasts', 'label' => 'Open for', 'type' => 'choice', 'required' => false, 'default' => 'THREE_DAYS', 'options' => Steps\LinkedInPost::POLL_LASTS, 'when' => ['with' => 'poll']],
                ...self::seenBy(),
            ], sends: true),
        ];
    }
}
