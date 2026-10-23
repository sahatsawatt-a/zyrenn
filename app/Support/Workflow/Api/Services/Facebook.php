<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\Meta;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\MetaApi;
use Illuminate\Http\Client\PendingRequest;

/**
 * Facebook's Graph API for a Page, one call to a step, by the Page's token
 * the connection holds: {page} is its Page.
 */
final class Facebook extends Plain
{
    private const DOCS = 'https://developers.facebook.com/docs/graph-api/reference/';

    public function name(): string
    {
        return 'facebook';
    }

    public function label(): string
    {
        return 'Facebook';
    }

    public function base(Connection $connection): string
    {
        return Meta::FACEBOOK;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return MetaApi::as(self::fresh($connection)->secret('page_token'), 30)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return ['path' => ['page' => (string) $connection->setting('page_id')]];
    }

    public function endpoints(): array
    {
        $fields = self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,message,created_time']);
        $limit = self::field('limit', 'At most', 'query', false, ['cast' => 'number']);
        $id = fn (string $name, string $label) => self::field($name, $label, 'path', true);
        $c = fn (string $op, string $label, string $method, string $path, array $more = [], string $doc = 'page') => self::call($op, "Facebook API: {$label}", $method, $path, $more, self::DOCS.$doc);

        return [
            $c('page', 'the Page', 'GET', '/{page}', [$fields]),
            $c('feed_post', 'post on the Page', 'POST', '/{page}/feed', [self::field('message', 'Words'), self::field('link', 'Link'), self::field('published', 'Published', 'body', false, ['cast' => 'bool']), self::field('scheduled_publish_time', 'At (unix time)', 'body', false, ['cast' => 'number'])], 'page/feed'),
            $c('photo_post', 'post a picture', 'POST', '/{page}/photos', [self::field('url', 'Picture address', 'body', true), self::field('caption', 'Caption'), self::field('published', 'Published', 'body', false, ['cast' => 'bool'])], 'page/photos'),
            $c('video_post', 'post a video', 'POST', '/{page}/videos', [self::field('file_url', 'Video address', 'body', true), self::field('description', 'Description'), self::field('title', 'Title')], 'page/videos'),
            $c('posts', 'the Page\'s posts', 'GET', '/{page}/posts', [$fields, $limit], 'page/posts'),
            $c('post', 'a post', 'GET', '/{post_id}', [$id('post_id', 'Post'), $fields], 'post'),
            $c('post_update', 'change a post', 'POST', '/{post_id}', [$id('post_id', 'Post'), self::field('message', 'Words', 'body', true)], 'post'),
            $c('post_delete', 'delete a post', 'DELETE', '/{post_id}', [$id('post_id', 'Post')], 'post'),
            $c('comments', 'comments on something', 'GET', '/{object_id}/comments', [$id('object_id', 'Post or comment'), $fields, $limit, self::field('filter', 'Which', 'query', false, ['options' => ['' => 'Top level', 'stream' => 'All, in order']])], 'object/comments'),
            $c('comment', 'comment on something', 'POST', '/{object_id}/comments', [$id('object_id', 'Post or comment'), self::field('message', 'Words', 'body', true), self::field('attachment_url', 'Picture address')], 'object/comments'),
            $c('comment_hide', 'hide or show a comment', 'POST', '/{comment_id}', [$id('comment_id', 'Comment'), self::field('is_hidden', 'Hidden', 'body', true, ['cast' => 'bool'])], 'comment'),
            $c('comment_delete', 'delete a comment', 'DELETE', '/{comment_id}', [$id('comment_id', 'Comment')], 'comment'),
            $c('reactions', 'reactions to something', 'GET', '/{object_id}/reactions', [$id('object_id', 'Post or comment'), self::field('summary', 'With totals', 'query', false, ['placeholder' => 'total_count'])], 'object/reactions'),
            $c('insights', 'the Page\'s numbers', 'GET', '/{page}/insights', [self::field('metric', 'Metrics', 'query', true, ['placeholder' => 'page_impressions_unique,page_post_engagements']), self::field('period', 'Period', 'query', false, ['placeholder' => 'day'])], 'insights'),
            $c('conversations', 'Messenger conversations', 'GET', '/{page}/conversations', [$fields, self::field('platform', 'Platform', 'query', false, ['placeholder' => 'messenger']), $limit], 'page/conversations'),
            $c('message', 'send a Messenger message', 'POST', '/{page}/messages', [self::field('recipient', 'To', 'body', true, ['cast' => 'json', 'help' => '{"id": "PSID"}']), self::field('message', 'Message', 'body', true, ['cast' => 'json', 'help' => '{"text": "Hello"}']), self::field('messaging_type', 'Kind', 'body', false, ['placeholder' => 'RESPONSE'])], 'page/messages'),
        ];
    }
}
