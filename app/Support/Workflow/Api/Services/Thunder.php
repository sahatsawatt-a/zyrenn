<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\SlipCheck;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/** Thunder's API, one call to a step, by the connection's API key. */
final class Thunder extends Plain
{
    public function name(): string
    {
        return 'thunder';
    }

    public function label(): string
    {
        return 'Thunder';
    }

    public function base(Connection $connection): string
    {
        return SlipCheck::THUNDER;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->asJson()->withToken((string) $connection->secret('api_key'));
    }

    public function endpoints(): array
    {
        return [
            ['op' => 'verify_bank', 'label' => 'Thunder API: verify a bank slip', 'method' => 'POST', 'path' => '/verify/bank', 'docs' => 'https://thunder.in.th', 'fields' => [
                ['name' => 'payload', 'label' => 'Slip QR text', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").payload }}'],
            ]],
        ];
    }
}
