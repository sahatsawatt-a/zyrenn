<?php

namespace App\Support\Workflow\Api;

use App\Models\Connection;
use App\Support\Workflow\Steps\HostingCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * A host of servers by the hour -- DigitalOcean, Hetzner, Vultr, Linode --
 * called at the address and signed in as HostingCall calls it, by its name;
 * each says only what it offers.
 */
abstract class Hosted extends Plain
{
    public function label(): string
    {
        return HostingCall::NAMES[$this->name()];
    }

    public function base(Connection $connection): string
    {
        return HostingCall::API[$this->name()];
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return HostingCall::http($this->name(), $connection)->asJson();
    }
}
