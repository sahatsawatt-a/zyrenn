<?php

namespace App\Support\Connections\Services;

use App\Support\Connections\Services;

/**
 * What an agent or a step reaches for: an MCP server's tools, and
 * SerpApi's and Tavily's searches.
 *
 * @phpstan-import-type Service from Services
 */
final class Tools
{
    /**
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        $services[Services::MCP] = [
            'label' => 'MCP server',
            'group' => Services::AI,
            'hint' => 'A server speaking the Model Context Protocol over HTTP -- its address, and a token when it asks for one. Agents can then be given its tools, one by one.',
            'testable' => true,
            'settings' => [
                ['name' => 'url', 'label' => 'Address', 'type' => 'url', 'required' => true, 'placeholder' => 'https://example.com/mcp'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => false, 'help' => 'Sent as "Authorization: Bearer …". Left empty, none.'],
            ],
        ];

        $services[Services::SERPAPI] = [
            'label' => 'SerpApi',
            'group' => Services::SEARCH,
            'hint' => 'What Google, Google News, Google Maps, YouTube and other search engines find, as data. The key is at serpapi.com/manage-api-key. Each search counts against the plan\'s month; one made again within the hour is free.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::TAVILY] = [
            'label' => 'Tavily',
            'group' => Services::SEARCH,
            'hint' => 'A search of the web made for a model to read, and pages read whole. The key is at app.tavily.com. Each call spends the plan\'s credits.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true, 'placeholder' => 'tvly-…'],
            ],
        ];

        return $services;
    }
}
