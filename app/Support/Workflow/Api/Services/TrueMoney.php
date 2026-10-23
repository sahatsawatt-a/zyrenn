<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\SlipCheck;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/** TrueMoney's transfer lookup, one call to a step, by the connection's access token. */
final class TrueMoney extends Plain
{
    public function name(): string
    {
        return 'truemoney';
    }

    public function label(): string
    {
        return 'TrueMoney';
    }

    public function base(Connection $connection): string
    {
        return SlipCheck::TRUEMONEY;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->asJson()->withToken((string) $connection->secret('access_token'));
    }

    public function endpoints(): array
    {
        return [
            ['op' => 'trans_qr_info', 'label' => 'TrueMoney API: a transfer by its slip QR', 'method' => 'POST', 'path' => '/trans-qr-info', 'fields' => [
                ['name' => 'qr_value', 'label' => 'Slip QR text', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").payload }}'],
            ]],
        ];
    }
}
