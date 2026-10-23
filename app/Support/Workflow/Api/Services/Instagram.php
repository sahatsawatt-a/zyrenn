<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\InstagramSignIn;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\MetaApi;
use Illuminate\Http\Client\PendingRequest;

/**
 * Instagram's Graph API, one call to a step, as the account the connection
 * signed in: {ig} is that account.
 */
final class Instagram extends Plain
{
    private const DOCS = 'https://developers.facebook.com/docs/instagram-platform/';

    public function name(): string
    {
        return 'instagram';
    }

    public function label(): string
    {
        return 'Instagram';
    }

    public function base(Connection $connection): string
    {
        return InstagramSignIn::graph($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return MetaApi::as(self::fresh($connection)->secret('access_token'), 30)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return ['path' => ['ig' => (string) $connection->setting('member')]];
    }

    public function endpoints(): array
    {
        $fields = self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,caption,media_type,media_url,permalink,timestamp']);
        $limit = self::field('limit', 'At most', 'query', false, ['cast' => 'number']);
        $id = fn (string $name, string $label) => self::field($name, $label, 'path', true);
        $c = fn (string $op, string $label, string $method, string $path, array $more = [], string $doc = 'reference') => self::call($op, "Instagram API: {$label}", $method, $path, $more, self::DOCS.$doc);

        return [
            $c('me', 'the account', 'GET', '/{ig}', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,username,followers_count,media_count'])]),
            $c('media', 'the account\'s posts', 'GET', '/{ig}/media', [$fields, $limit]),
            $c('media_create', 'make a post to publish', 'POST', '/{ig}/media', [self::field('image_url', 'Picture address'), self::field('video_url', 'Video address'), self::field('media_type', 'Kind', 'body', false, ['options' => ['' => 'A picture', 'REELS' => 'A reel', 'STORIES' => 'A story', 'CAROUSEL' => 'Several to swipe']]), self::field('caption', 'Caption'), self::field('children', 'Its parts', 'body', false, ['cast' => 'list', 'help' => 'For several to swipe: the IDs made for each, split by commas.'])], 'content-publishing'),
            $c('media_publish', 'publish what was made', 'POST', '/{ig}/media_publish', [self::field('creation_id', 'What was made', 'body', true)], 'content-publishing'),
            $c('media_item', 'a post', 'GET', '/{media_id}', [$id('media_id', 'Post'), $fields]),
            $c('comments', 'a post\'s comments', 'GET', '/{media_id}/comments', [$id('media_id', 'Post'), self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,text,username,timestamp'])], 'comment-moderation'),
            $c('comment_reply', 'answer a comment', 'POST', '/{comment_id}/replies', [$id('comment_id', 'Comment'), self::field('message', 'Words', 'body', true)], 'comment-moderation'),
            $c('comment_hide', 'hide or show a comment', 'POST', '/{comment_id}', [$id('comment_id', 'Comment'), self::field('hide', 'Hidden', 'body', true, ['cast' => 'bool'])], 'comment-moderation'),
            $c('comment_delete', 'delete a comment', 'DELETE', '/{comment_id}', [$id('comment_id', 'Comment')], 'comment-moderation'),
            $c('insights', 'the account\'s numbers', 'GET', '/{ig}/insights', [self::field('metric', 'Metrics', 'query', true, ['placeholder' => 'reach,profile_views']), self::field('period', 'Period', 'query', false, ['placeholder' => 'day'])], 'insights'),
            $c('media_insights', 'a post\'s numbers', 'GET', '/{media_id}/insights', [$id('media_id', 'Post'), self::field('metric', 'Metrics', 'query', true, ['placeholder' => 'reach,likes,comments,saved'])], 'insights'),
            $c('publishing_limit', 'posts left today', 'GET', '/{ig}/content_publishing_limit', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'quota_usage,config'])], 'content-publishing'),
            $c('conversations', 'message conversations', 'GET', '/{ig}/conversations', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'id,updated_time,participants']), self::field('platform', 'Platform', 'query', false, ['placeholder' => 'instagram'])], 'instagram-api-with-instagram-login/messaging-api'),
            $c('message', 'send a message', 'POST', '/{ig}/messages', [self::field('recipient', 'To', 'body', true, ['cast' => 'json', 'help' => '{"id": "IGSID"}']), self::field('message', 'Message', 'body', true, ['cast' => 'json', 'help' => '{"text": "Hello"}'])], 'instagram-api-with-instagram-login/messaging-api'),
        ];
    }
}
