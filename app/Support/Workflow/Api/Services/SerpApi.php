<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * SerpApi, one call to a step: a search on any engine it has, the account,
 * the places a search can be made from. The key goes in each address, as
 * SerpApi takes it; its answer is given out whole -- the key left out.
 */
final class SerpApi extends Plain
{
    private const DOCS = 'https://serpapi.com';

    public function name(): string
    {
        return 'serpapi';
    }

    public function label(): string
    {
        return 'SerpApi';
    }

    public function base(Connection $connection): string
    {
        return 'https://serpapi.com';
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        $request = Http::timeout(60)->acceptJson();

        // Finding a place is free, and asked with no key
        return $endpoint['op'] === 'locations' ? $request : $request->withQueryParameters(['api_key' => (string) $connection->secret('api_key')]);
    }

    public function refusal(array $body): ?string
    {
        return is_string($body['error'] ?? null) ? $body['error'] : null;
    }

    public function endpoints(): array
    {
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);

        return [
            ['op' => 'search', 'label' => 'SerpApi API: search', 'method' => 'GET', 'path' => '/search.json', 'docs' => self::DOCS.'/search-api', 'fields' => [
                $query('engine', 'Engine', ['required' => true, 'default' => 'google', 'placeholder' => 'google', 'help' => 'google, google_news, google_images, google_maps, google_shopping, google_scholar, google_trends, youtube, bing, duckduckgo, amazon…']),
                $query('q', 'Search for'),
                $query('location', 'From'),
                $query('gl', 'Country', ['placeholder' => 'th']),
                $query('hl', 'Language', ['placeholder' => 'th']),
                $query('num', 'At most', ['cast' => 'number']),
                $query('start', 'Skip', ['cast' => 'number']),
                $query('no_cache', 'Fresh, not cached', ['cast' => 'bool']),
                $query('json_restrictor', 'Only these parts', ['placeholder' => 'organic_results[].{title,link}']),
            ], 'Anything else an engine takes goes in "More", named as its page on serpapi.com names it.'],
            ['op' => 'search_archive', 'label' => 'SerpApi API: get an earlier search', 'method' => 'GET', 'path' => '/searches/{search_id}.json', 'docs' => self::DOCS.'/search-archive-api', 'fields' => [
                ['name' => 'search_id', 'label' => 'Search', 'in' => 'path', 'required' => true],
            ]],
            ['op' => 'account', 'label' => 'SerpApi API: the account', 'method' => 'GET', 'path' => '/account.json', 'docs' => self::DOCS.'/account-api'],
            ['op' => 'locations', 'label' => 'SerpApi API: find a place', 'method' => 'GET', 'path' => '/locations.json', 'docs' => self::DOCS.'/locations-api', 'fields' => [
                $query('q', 'Place', ['required' => true]),
                $query('limit', 'At most', ['cast' => 'number']),
            ]],
        ];
    }
}
