<?php

namespace App\Support\Workflow\Api;

use App\Models\Connection;
use Illuminate\Http\Client\PendingRequest;

/**
 * A service's API as its pure steps call it: one step, one call, its fields
 * as the API names them and its answer given out as it came. A service says
 * where its API is, how a call is signed in, and what of each call its
 * connection fills in itself (a partner's ID and secret, a branch); its
 * endpoints are a list (endpoints()), each made a step of its own by
 * ServiceKinds::pure(), run by Steps\ApiCall.
 *
 * Its friendlier steps -- several calls together, a picture kept, names made
 * plain -- stay beside them, as they were.
 *
 * A field may be filled in when left empty ("auto": uuid, now -- ISO 8601 in
 * Bangkok's time -- or today); a path part with "slashes" keeps them (a
 * file's path), each part encoded; a path that starts https:// is the whole
 * address, for an API whose endpoints live at more than one.
 *
 * @phpstan-type Field array{name: string, label?: string, in: 'path'|'query'|'body'|'header', required?: bool, cast?: 'number'|'bool'|'json'|'list', auto?: 'uuid'|'now'|'today', slashes?: bool, help?: string, placeholder?: string, options?: array<string, string>, default?: mixed}
 * @phpstan-type Endpoint array{op: string, label: string, method: 'GET'|'POST'|'PUT'|'PATCH'|'DELETE', path: string, fields?: list<Field>, description?: string, form?: bool, docs?: string}
 */
interface Service
{
    /** The palette group and connection kind it is: kbank, stripe. */
    public function name(): string;

    /** Its name, as people know it: KBank, Stripe. */
    public function label(): string;

    /**
     * The connection kinds a step of it may use.
     *
     * @return list<string>
     */
    public function services(): array;

    /** Its API's address for the connection, without a trailing slash. */
    public function base(Connection $connection): string;

    /**
     * A call signed in as the connection: its keys, a token, a certificate.
     *
     * @param  Endpoint  $endpoint
     */
    public function request(Connection $connection, array $endpoint): PendingRequest;

    /**
     * What the connection puts into a call itself, under what the step
     * gives: path parts, query and body fields, by name.
     *
     * @param  Endpoint  $endpoint
     * @return array{path?: array<string, string>, query?: array<string, mixed>, body?: array<string, mixed>}
     */
    public function fills(Connection $connection, array $endpoint): array;

    /**
     * What a 200 answer says went wrong, when the API says so in its body
     * rather than by its status; null when nothing did.
     *
     * @param  array<string, mixed>  $body
     */
    public function refusal(array $body): ?string;

    /** @return list<Endpoint> */
    public function endpoints(): array;
}
