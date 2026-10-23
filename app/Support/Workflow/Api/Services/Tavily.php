<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Tavily's API, one call to a step: search, read pages, crawl and map a
 * site, the key's usage -- with the key as a bearer token.
 */
final class Tavily extends Plain
{
    private const DOCS = 'https://docs.tavily.com/documentation/api-reference';

    public function name(): string
    {
        return 'tavily';
    }

    public function label(): string
    {
        return 'Tavily';
    }

    public function base(Connection $connection): string
    {
        return 'https://api.tavily.com';
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(150)->acceptJson()->asJson()->withToken((string) $connection->secret('api_key'));
    }

    public function endpoints(): array
    {
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $depth = $body('extract_depth', 'Read', ['options' => ['basic' => 'The page\'s words', 'advanced' => 'Tables and more too']]);
        $format = $body('format', 'As', ['options' => ['markdown' => 'Markdown', 'text' => 'Plain text']]);
        $site = [
            $body('url', 'Site', ['required' => true]),
            $body('instructions', 'Looking for'),
            $body('max_depth', 'Links deep', ['cast' => 'number']),
            $body('max_breadth', 'Links a page', ['cast' => 'number']),
            $body('limit', 'At most', ['cast' => 'number']),
            $body('select_paths', 'Only paths', ['cast' => 'list']),
            $body('exclude_paths', 'Not paths', ['cast' => 'list']),
            $body('allow_external', 'Other sites', ['cast' => 'bool']),
        ];

        return [
            ['op' => 'search', 'label' => 'Tavily API: search', 'method' => 'POST', 'path' => '/search', 'docs' => self::DOCS.'/endpoint/search', 'fields' => [
                $body('query', 'Search for', ['required' => true]),
                $body('topic', 'Among', ['options' => ['general' => 'The web', 'news' => 'The news', 'finance' => 'Finance']]),
                $body('search_depth', 'How', ['options' => ['basic' => 'Basic', 'advanced' => 'Advanced', 'fast' => 'Fast', 'ultra-fast' => 'Ultra-fast']]),
                $body('max_results', 'At most', ['cast' => 'number']),
                $body('time_range', 'From the last', ['options' => ['day' => 'Day', 'week' => 'Week', 'month' => 'Month', 'year' => 'Year']]),
                $body('include_answer', 'Write an answer', ['cast' => 'bool']),
                $body('include_raw_content', 'Pages whole', ['cast' => 'bool']),
                $body('include_images', 'Pictures', ['cast' => 'bool']),
                $body('include_domains', 'Only from', ['cast' => 'list']),
                $body('exclude_domains', 'Not from', ['cast' => 'list']),
                $body('country', 'Country'),
            ]],
            ['op' => 'extract', 'label' => 'Tavily API: read pages', 'method' => 'POST', 'path' => '/extract', 'docs' => self::DOCS.'/endpoint/extract', 'fields' => [
                $body('urls', 'Pages', ['required' => true, 'cast' => 'list']),
                $body('query', 'Only what bears on'),
                $depth, $format,
                $body('include_images', 'Pictures', ['cast' => 'bool']),
            ]],
            ['op' => 'crawl', 'label' => 'Tavily API: crawl a site', 'method' => 'POST', 'path' => '/crawl', 'docs' => self::DOCS.'/endpoint/crawl', 'fields' => [...$site, $depth, $format]],
            ['op' => 'map', 'label' => 'Tavily API: map a site', 'method' => 'POST', 'path' => '/map', 'docs' => self::DOCS.'/endpoint/map', 'fields' => $site],
            ['op' => 'usage', 'label' => 'Tavily API: usage', 'method' => 'GET', 'path' => '/usage', 'docs' => self::DOCS.'/endpoint/usage'],
        ];
    }
}
