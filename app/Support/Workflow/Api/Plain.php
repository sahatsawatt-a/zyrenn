<?php

namespace App\Support\Workflow\Api;

use App\Models\Connection;
use App\Support\Connections\ProfileSignIn;
use App\Support\Connections\SignIns;

/**
 * @phpstan-import-type Field from Service
 * @phpstan-import-type Endpoint from Service
 *
 * What most services' pure steps share: nothing filled in by the
 * connection, and no refusal in a 200 -- a service says otherwise where it
 * differs.
 */
abstract class Plain implements Service
{
    /** @return list<string> */
    public function services(): array
    {
        return [$this->name()];
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return [];
    }

    public function refusal(array $body): ?string
    {
        return null;
    }

    /**
     * The connection, its sign-in renewed first where it renews itself (a
     * Threads or Instagram profile), as the service's other steps do.
     */
    protected static function fresh(Connection $connection): Connection
    {
        $signIn = SignIns::for($connection->service);

        if ($signIn !== null && is_subclass_of($signIn, ProfileSignIn::class)) {
            $signIn::refresh($connection);
        }

        return $connection;
    }

    /**
     * A field, in a line: its name as the API has it, a label, where it goes.
     *
     * @param  'path'|'query'|'body'|'header'  $in
     * @param  array<string, mixed>  $more
     * @return Field
     */
    protected static function field(string $name, string $label, string $in = 'body', bool $required = false, array $more = []): array
    {
        /** @var Field */
        return ['name' => $name, 'label' => $label, 'in' => $in, 'required' => $required, ...$more];
    }

    /**
     * An endpoint, in a line.
     *
     * @param  array<mixed>  $fields
     * @return Endpoint
     */
    protected static function call(string $op, string $label, string $method, string $path, array $fields = [], ?string $docs = null, ?string $description = null): array
    {
        /** @var Endpoint */
        return array_filter(['op' => $op, 'label' => $label, 'method' => $method, 'path' => $path, 'fields' => $fields, 'docs' => $docs, 'description' => $description], fn ($part) => $part !== null);
    }
}
