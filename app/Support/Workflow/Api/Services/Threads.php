<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\Meta;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\MetaApi;
use Illuminate\Http\Client\PendingRequest;

/** Threads' API, one call to a step, as the profile the connection signed in: {me} is that profile. */
final class Threads extends Plain
{
    private const DOCS = 'https://developers.facebook.com/docs/threads/';

    public function name(): string
    {
        return 'threads';
    }

    public function label(): string
    {
        return 'Threads';
    }

    public function base(Connection $connection): string
    {
        return Meta::THREADS;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return MetaApi::as(self::fresh($connection)->secret('access_token'), 30)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return ['path' => ['me' => (string) $connection->setting('member')]];
    }

    public function endpoints(): array
    {
        $fields = self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,text,media_type,permalink,timestamp']);
        $thread = self::field('thread_id', 'Post', 'path', true);
        $c = fn (string $op, string $label, string $method, string $path, array $more = [], string $doc = 'reference') => self::call($op, "Threads API: {$label}", $method, $path, $more, self::DOCS.$doc);

        return [
            $c('me', 'the profile', 'GET', '/{me}', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,username,threads_biography'])]),
            $c('threads', 'the profile\'s posts', 'GET', '/{me}/threads', [$fields, self::field('limit', 'At most', 'query', false, ['cast' => 'number'])]),
            $c('create', 'make a post to publish', 'POST', '/{me}/threads', [self::field('media_type', 'Kind', 'body', true, ['options' => ['TEXT' => 'Words', 'IMAGE' => 'A picture', 'VIDEO' => 'A video', 'CAROUSEL' => 'Several to swipe'], 'default' => 'TEXT']), self::field('text', 'Words'), self::field('image_url', 'Picture address'), self::field('video_url', 'Video address'), self::field('reply_to_id', 'In reply to'), self::field('children', 'Its parts', 'body', false, ['cast' => 'list'])], 'posts'),
            $c('publish', 'publish what was made', 'POST', '/{me}/threads_publish', [self::field('creation_id', 'What was made', 'body', true)], 'posts'),
            $c('thread', 'a post', 'GET', '/{thread_id}', [$thread, $fields]),
            $c('replies', 'a post\'s replies', 'GET', '/{thread_id}/replies', [$thread, $fields], 'reply-management'),
            $c('conversation', 'a post\'s whole conversation', 'GET', '/{thread_id}/conversation', [$thread, $fields], 'reply-management'),
            $c('hide_reply', 'hide or show a reply', 'POST', '/{reply_id}/manage_reply', [self::field('reply_id', 'Reply', 'path', true), self::field('hide', 'Hidden', 'body', true, ['cast' => 'bool'])], 'reply-management'),
            $c('delete', 'delete a post', 'DELETE', '/{thread_id}', [$thread], 'posts'),
            $c('insights', 'a post\'s numbers', 'GET', '/{thread_id}/insights', [$thread, self::field('metric', 'Metrics', 'query', true, ['placeholder' => 'views,likes,replies,reposts,quotes'])], 'insights'),
            $c('profile_insights', 'the profile\'s numbers', 'GET', '/{me}/threads_insights', [self::field('metric', 'Metrics', 'query', true, ['placeholder' => 'views,likes,followers_count'])], 'insights'),
            $c('publishing_limit', 'posts left today', 'GET', '/{me}/threads_publishing_limit', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'quota_usage,config'])], 'posts'),
        ];
    }
}
