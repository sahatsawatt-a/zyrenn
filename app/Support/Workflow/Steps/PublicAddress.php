<?php

namespace App\Support\Workflow\Steps;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/**
 * The address this machine is seen from on the internet -- what a DDNS name
 * is pointed at -- asked of ipify, which needs no account. IPv6 too, when
 * asked and there is one. Behind a carrier's shared address (CGNAT) it is
 * the carrier's, which the outside cannot reach this machine by.
 */
final class PublicAddress implements Step
{
    private const IPV4 = 'https://api.ipify.org?format=json';

    private const IPV6 = 'https://api6.ipify.org?format=json';

    public function run(StepContext $step): StepResult
    {
        return new StepResult([
            'ip' => self::ipv4(),
            // None, where the network has no IPv6 to the internet
            'ipv6' => $step->setting('ipv6') === 'yes' ? self::ask(self::IPV6, required: false) : null,
        ]);
    }

    /**
     * This machine's public IPv4 address.
     *
     * @throws StepFailed
     */
    public static function ipv4(): string
    {
        return (string) self::ask(self::IPV4, required: true);
    }

    /**
     * @throws StepFailed when it is required and none came
     */
    private static function ask(string $url, bool $required): ?string
    {
        try {
            $response = Http::timeout(10)->acceptJson()->get($url);
        } catch (ConnectionException) {
            return $required ? throw new StepFailed('Could not reach ipify to ask this machine\'s address.', retryable: true) : null;
        }

        $ip = $response->json('ip');

        if ($response->successful() && is_string($ip) && filter_var($ip, FILTER_VALIDATE_IP)) {
            return $ip;
        }

        return $required ? throw new StepFailed("ipify answered with {$response->status()}.", retryable: $response->serverError()) : null;
    }
}
