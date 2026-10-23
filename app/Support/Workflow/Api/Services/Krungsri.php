<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\KrungsriCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Krungsri's fund transfer API, one call to a step, at the address and with
 * the keys Krungsri gave the connection. Its bodies are as Krungsri's portal
 * sets them out for the partner: written in "More".
 */
final class Krungsri extends Plain
{
    public function name(): string
    {
        return 'krungsri';
    }

    public function label(): string
    {
        return 'Krungsri';
    }

    public function base(Connection $connection): string
    {
        return rtrim((string) $connection->setting('base_url'), '/');
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return KrungsriCall::request($connection);
    }

    public function endpoints(): array
    {
        $docs = 'https://developers.krungsri.com/usecases/financial-services/fund-transfer';
        $id = ['name' => 'transactionInitiationNumber', 'label' => 'The transfer', 'in' => 'body', 'required' => true];

        return [
            ['op' => 'transfer_initiation', 'label' => 'Krungsri API: fund transfer initiation', 'method' => 'POST', 'path' => '/rest/api/v4/accounts/deposits/fundTransfer/initiation', 'docs' => $docs, 'description' => 'Its body, as Krungsri\'s portal writes it, in More.'],
            ['op' => 'transfer_confirmation', 'label' => 'Krungsri API: fund transfer confirmation', 'method' => 'POST', 'path' => '/rest/api/v4/accounts/deposits/fundTransfer/confirmation', 'docs' => $docs, 'fields' => [$id]],
            ['op' => 'transfer_inquiry', 'label' => 'Krungsri API: fund transfer status', 'method' => 'GET', 'path' => '/rest/api/v3/accounts/deposits/fundTransfer/inquiry/{transactionInitiationNumber}', 'docs' => $docs, 'fields' => [[...$id, 'in' => 'path']]],
            ['op' => 'transfer_advice', 'label' => 'Krungsri API: payment advice', 'method' => 'POST', 'path' => '/rest/api/v1/accounts/deposits/fundTransfer/paymentAdvice/generation', 'docs' => $docs, 'fields' => [$id]],
        ];
    }
}
