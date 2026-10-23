<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\SlipCheck;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/** RDCW Slip Verify's API, one call to a step, by the connection's client ID and secret. */
final class Rdcw extends Plain
{
    public function name(): string
    {
        return 'rdcw';
    }

    public function label(): string
    {
        return 'RDCW';
    }

    public function base(Connection $connection): string
    {
        return SlipCheck::RDCW;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->asJson()->withBasicAuth((string) $connection->setting('client_id'), (string) $connection->secret('client_secret'));
    }

    public function endpoints(): array
    {
        return [
            ['op' => 'inquiry', 'label' => 'RDCW API: inquire a slip', 'method' => 'POST', 'path' => '/inquiry', 'docs' => 'https://slip.rdcw.co.th/docs', 'fields' => [
                ['name' => 'payload', 'label' => 'Slip QR text', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").payload }}'],
            ]],
        ];
    }
}
