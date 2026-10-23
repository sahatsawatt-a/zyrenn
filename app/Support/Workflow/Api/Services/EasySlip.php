<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\SlipCheck;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/** EasySlip's API, one call to a step, by the connection's access token. */
final class EasySlip extends Plain
{
    public function name(): string
    {
        return 'easyslip';
    }

    public function label(): string
    {
        return 'EasySlip';
    }

    public function base(Connection $connection): string
    {
        return SlipCheck::EASYSLIP;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->asJson()->withToken((string) $connection->secret('access_token'));
    }

    public function endpoints(): array
    {
        $docs = 'https://document.easyslip.com';

        return [
            ['op' => 'verify_bank', 'label' => 'EasySlip API: verify a bank slip', 'method' => 'POST', 'path' => '/verify/bank', 'docs' => $docs, 'fields' => [
                ['name' => 'payload', 'label' => 'Slip QR text', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").payload }}'],
            ]],
            ['op' => 'me', 'label' => 'EasySlip API: the account and its quota', 'method' => 'GET', 'path' => SlipCheck::EASYSLIP_V1.'/me', 'docs' => $docs],
        ];
    }
}
