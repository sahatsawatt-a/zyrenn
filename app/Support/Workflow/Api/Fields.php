<?php

namespace App\Support\Workflow\Api;

use LogicException;

/**
 * A service's fields and endpoints written short, and typed as Service says
 * they are -- checked as they are made, so an endpoint written wrongly fails
 * loudly the first time the list is read, not when a step runs:
 * field('amount', 'Amount', 'body', ['cast' => 'number']).
 *
 * @phpstan-import-type Field from Service
 * @phpstan-import-type Endpoint from Service
 */
final class Fields
{
    private const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

    private const IN = ['path', 'query', 'body', 'header'];

    /**
     * @param  'path'|'query'|'body'|'header'  $in
     * @param  array{required?: bool, cast?: 'number'|'bool'|'json'|'list', auto?: 'uuid'|'now'|'today', slashes?: bool, help?: string, placeholder?: string, options?: array<string, string>, default?: mixed}  $more
     * @return Field
     */
    public static function field(string $name, string $label, string $in, array $more = []): array
    {
        return ['name' => $name, 'label' => $label, 'in' => $in, ...$more];
    }

    /**
     * A field in the path, which a call can't be made without.
     *
     * @param  array{required?: bool, cast?: 'number'|'bool'|'json'|'list', auto?: 'uuid'|'now'|'today', slashes?: bool, help?: string, placeholder?: string, options?: array<string, string>, default?: mixed}  $more
     * @return Field
     */
    public static function path(string $name, string $label, array $more = []): array
    {
        return self::field($name, $label, 'path', ['required' => true, ...$more]);
    }

    /**
     * @param  array{required?: bool, cast?: 'number'|'bool'|'json'|'list', auto?: 'uuid'|'now'|'today', slashes?: bool, help?: string, placeholder?: string, options?: array<string, string>, default?: mixed}  $more
     * @return Field
     */
    public static function query(string $name, string $label, array $more = []): array
    {
        return self::field($name, $label, 'query', $more);
    }

    /**
     * @param  array{required?: bool, cast?: 'number'|'bool'|'json'|'list', auto?: 'uuid'|'now'|'today', slashes?: bool, help?: string, placeholder?: string, options?: array<string, string>, default?: mixed}  $more
     * @return Field
     */
    public static function body(string $name, string $label, array $more = []): array
    {
        return self::field($name, $label, 'body', $more);
    }

    /**
     * @param  array<mixed>  $fields
     * @return Endpoint
     */
    public static function endpoint(string $op, string $label, string $method, string $path, string $docs, array $fields = [], ?string $description = null, bool $form = false): array
    {
        if (! in_array($method, self::METHODS, true)) {
            throw new LogicException("{$label}: \"{$method}\" is no HTTP method.");
        }

        foreach ($fields as $field) {
            if (! is_array($field) || ! is_string($field['name'] ?? null) || ! in_array($field['in'] ?? null, self::IN, true)) {
                throw new LogicException("{$label}: a field has no name, or is in nowhere a call takes one.");
            }
        }

        /** @var Endpoint $endpoint */
        $endpoint = [
            'op' => $op, 'label' => $label, 'method' => $method, 'path' => $path, 'docs' => $docs, 'fields' => array_values($fields),
            ...$description === null ? [] : ['description' => $description],
            ...$form ? ['form' => true] : [],
        ];

        return $endpoint;
    }
}
