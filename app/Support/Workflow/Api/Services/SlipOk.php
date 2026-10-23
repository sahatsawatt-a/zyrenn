<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\SlipCheck;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/** SlipOK's API, one call to a step, at the connection's branch. */
final class SlipOk extends Plain
{
    public function name(): string
    {
        return 'slipok';
    }

    public function label(): string
    {
        return 'SlipOK';
    }

    public function base(Connection $connection): string
    {
        return SlipCheck::SLIPOK;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->asJson()->withHeaders(['x-authorization' => (string) $connection->secret('api_key')]);
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return ['path' => ['branch' => (string) $connection->setting('branch_id')]];
    }

    public function endpoints(): array
    {
        $docs = 'https://slipok.com/api-documentation';

        return [
            ['op' => 'check', 'label' => 'SlipOK API: check a slip', 'method' => 'POST', 'path' => '/{branch}', 'docs' => $docs, 'fields' => [
                ['name' => 'data', 'label' => 'Slip QR text', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").payload }}'],
                ['name' => 'amount', 'label' => 'Amount', 'in' => 'body', 'cast' => 'number', 'help' => 'Said not valid when the slip is for another.'],
                ['name' => 'log', 'label' => 'Remember it', 'in' => 'body', 'cast' => 'bool', 'help' => 'Yes, to be told of the same slip again.'],
            ]],
            ['op' => 'quota', 'label' => 'SlipOK API: quota', 'method' => 'GET', 'path' => '/{branch}/quota', 'docs' => $docs],
        ];
    }
}
