<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\LinkedInApi;
use Illuminate\Http\Client\PendingRequest;

/**
 * LinkedIn's API, one call to a step, as the member the connection signed
 * in: {author} is the member (or their page), the versioned calls under
 * /rest carrying LinkedIn-Version.
 */
final class LinkedIn extends Plain
{
    private const DOCS = 'https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/';

    public function name(): string
    {
        return 'linkedin';
    }

    public function label(): string
    {
        return 'LinkedIn';
    }

    public function base(Connection $connection): string
    {
        return 'https://api.linkedin.com';
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        $connection = self::fresh($connection);

        return (str_starts_with($endpoint['path'], '/rest/') ? LinkedInApi::newer($connection, 30) : LinkedInApi::as($connection, 30))->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        $author = LinkedInApi::author($connection);

        return [
            'path' => ['author' => $author],
            'body' => $endpoint['op'] === 'post_create' ? ['author' => $author] : ($endpoint['op'] === 'comment' ? ['actor' => $author] : []),
        ];
    }

    public function endpoints(): array
    {
        $post = self::field('urn', 'Post', 'path', true, ['placeholder' => 'urn:li:share:…']);

        return [
            self::call('me', 'LinkedIn API: the member', 'GET', '/v2/userinfo', [], 'https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2'),
            self::call('post_create', 'LinkedIn API: make a post', 'POST', '/rest/posts', [
                self::field('commentary', 'Words', 'body', true),
                self::field('visibility', 'Seen by', 'body', true, ['options' => ['PUBLIC' => 'Anyone', 'CONNECTIONS' => 'Connections'], 'default' => 'PUBLIC']),
                self::field('distribution', 'Distribution', 'body', true, ['cast' => 'json', 'default' => '{"feedDistribution": "MAIN_FEED", "targetEntities": [], "thirdPartyDistributionChannels": []}']),
                self::field('lifecycleState', 'State', 'body', true, ['options' => ['PUBLISHED' => 'Published'], 'default' => 'PUBLISHED']),
                self::field('content', 'Content', 'body', false, ['cast' => 'json', 'help' => 'A link, picture, video or document, as LinkedIn writes it.']),
            ], self::DOCS.'posts-api'),
            self::call('post', 'LinkedIn API: a post', 'GET', '/rest/posts/{urn}', [$post], self::DOCS.'posts-api'),
            self::call('post_delete', 'LinkedIn API: delete a post', 'DELETE', '/rest/posts/{urn}', [$post], self::DOCS.'posts-api'),
            self::call('posts', 'LinkedIn API: the member\'s posts', 'GET', '/rest/posts', [self::field('q', 'By', 'query', true, ['options' => ['author' => 'Author'], 'default' => 'author']), self::field('author', 'Author', 'query', false, ['help' => 'Left empty, the connection\'s member.']), self::field('count', 'At most', 'query', false, ['cast' => 'number'])], self::DOCS.'posts-api'),
            self::call('comments', 'LinkedIn API: a post\'s comments', 'GET', '/rest/socialActions/{urn}/comments', [$post], self::DOCS.'comments-api'),
            self::call('comment', 'LinkedIn API: comment on a post', 'POST', '/rest/socialActions/{urn}/comments', [$post, self::field('message.text', 'Words', 'body', true)], self::DOCS.'comments-api'),
            self::call('image_upload', 'LinkedIn API: start a picture upload', 'POST', '/rest/images?action=initializeUpload', [self::field('initializeUploadRequest', 'Request', 'body', true, ['cast' => 'json', 'help' => '{"owner": "urn:li:person:…"}'])], self::DOCS.'images-api'),
        ];
    }
}
