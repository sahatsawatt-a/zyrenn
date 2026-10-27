<?php

namespace App\Support\Workflow\Steps;

use App\Support\Workflow\Api\Apis;
use App\Support\Workflow\References;
use App\Support\Workflow\Template;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * A pure step: one call of a service's API, as its endpoint is written
 * (Api\Service) -- its fields put where the API takes them, in the path, the
 * query, the body or a header, and "More" merged in for anything not named.
 * It gives out the answer as it came: status, ok and body. Failures are said
 * as the service's other steps say them.
 */
final class ApiCall implements Step
{
    public function run(StepContext $step): StepResult
    {
        [$service, $endpoint] = Apis::endpoint($step->node['type'])
            ?? throw new StepFailed("This app doesn't know the call \"{$step->node['type']}\".");
        $connection = References::connection($step->owner(), (string) $step->setting('connection'), $service->services())
            ?? throw new StepFailed("Its {$service->label()} connection is gone, or is not this workflow's.");

        $fills = $service->fills($connection, $endpoint);
        $path = $endpoint['path'];
        $query = $fills['query'] ?? [];
        $body = $fills['body'] ?? [];
        $headers = [];

        foreach ($fills['path'] ?? [] as $name => $part) {
            $path = str_replace('{'.$name.'}', rawurlencode($part), $path);
        }

        foreach ($endpoint['fields'] ?? [] as $field) {
            $value = self::value($step, $field);

            if ($value === null) {
                if ($field['required'] ?? false) {
                    throw new StepFailed('Give it '.($field['label'] ?? $field['name']).'.');
                }

                continue;
            }

            match ($field['in']) {
                // A path of its own (GitHub's contents/{path}) keeps its slashes: each part encoded
                'path' => $path = str_replace('{'.$field['name'].'}', ($field['slashes'] ?? false)
                    ? implode('/', array_map('rawurlencode', explode('/', trim((string) $value, '/'))))
                    : rawurlencode((string) $value), $path),
                'query' => $query[$field['name']] = $value,
                'header' => $headers[$field['name']] = (string) $value,
                // A name with dots sits inside: data.transRef
                default => data_set($body, $field['name'], $value),
            };
        }

        // "More": anything else the call takes, as the API names it
        $more = trim($step->text('more'));

        if ($more !== '') {
            $extra = json_decode($more, true);

            if (! is_array($extra)) {
                throw new StepFailed('"More" is not a JSON object.');
            }

            if (in_array($endpoint['method'], ['GET', 'DELETE'], true)) {
                $query = array_replace_recursive($query, $extra);
            } else {
                $body = array_replace_recursive($body, $extra);
            }
        }

        if (preg_match('/\{[a-z_]+\}/i', $path) === 1) {
            throw new StepFailed("Its path still has a part to fill in: {$path}.");
        }

        $sends = ! in_array($endpoint['method'], ['GET'], true);
        $response = null;
        $answer = ThaiPayCalls::answer($service->label(), function () use ($service, $connection, $endpoint, $path, $query, $body, $headers, &$response) {
            $request = $service->request($connection, $endpoint)->withHeaders($headers);
            $url = str_starts_with($path, 'https://') ? $path : $service->base($connection).$path;
            $request = $query === [] ? $request : $request->withQueryParameters($query);

            return $response = match (true) {
                $endpoint['method'] === 'GET' => $request->get($url),
                $endpoint['form'] ?? false => $request->asForm()->send($endpoint['method'], $url, ['form_params' => $body]),
                default => $request->send($endpoint['method'], $url, $body === [] ? [] : ['json' => $body]),
            };
        }, fn (array $said) => $service->refusal($said), sends: $sends);

        return new StepResult([
            'ok' => true,
            'status' => $response instanceof Response ? $response->status() : null,
            'body' => $answer,
        ]);
    }

    /**
     * A field's value as the API takes it: a number, yes or no, JSON or a
     * list where the endpoint says so, else as written. Null when empty.
     *
     * @param  array<string, mixed>  $field
     */
    private static function value(StepContext $step, array $field): mixed
    {
        $value = $step->template(Apis::setting($field['name']));

        if ($value === null || (is_string($value) && trim($value) === '')) {
            // Made when left empty: an id, the moment, the day
            return match ($field['auto'] ?? null) {
                'uuid' => (string) Str::uuid(),
                'now' => Carbon::now('Asia/Bangkok')->format('Y-m-d\\TH:i:sP'),
                'today' => Carbon::now('Asia/Bangkok')->toDateString(),
                default => null,
            };
        }

        return match ($field['cast'] ?? null) {
            'number' => is_numeric($value) ? $value + 0 : throw new StepFailed(($field['label'] ?? $field['name']).' is not a number.'),
            'bool' => StepContext::truthy($value),
            'json' => is_array($value) ? $value : (json_decode(Template::text($value), true) ?? throw new StepFailed(($field['label'] ?? $field['name']).' is not JSON.')),
            'list' => is_array($value) ? array_values($value) : array_values(array_filter(array_map('trim', explode(',', Template::text($value))), fn ($one) => $one !== '')),
            default => $value,
        };
    }
}
