<?php

namespace App\Support\Workflow\Api;

/**
 * Every service that has pure steps -- one step, one API call -- by its
 * name. A service is added here, with a class of its own beside this one.
 *
 * @phpstan-import-type Endpoint from Service
 */
final class Apis
{
    /** @var list<class-string<Service>> */
    private const SERVICES = [
        // Thai payments (zyrenn-7d)
        Services\Kbank::class,
        Services\Krungsri::class,
        Services\EasySlip::class,
        Services\SlipOk::class,
        Services\Rdcw::class,
        Services\Thunder::class,
        Services\TrueMoney::class,
        Services\Bot::class,
        // Messaging and social (zyrenn-7d)
        Services\Telegram::class,
        Services\Line::class,
        Services\WhatsApp::class,
        Services\Facebook::class,
        Services\Instagram::class,
        Services\Threads::class,
        Services\LinkedIn::class,
        // zyrenn-62's: gateways, SCB, BBL, Stripe, GitHub, SerpApi, Tavily, PromptX
        Services\Opn::class,
        Services\TwoC2P::class,
        Services\GbPrimePay::class,
        Services\Scb::class,
        Services\Bbl::class,
        Services\Stripe::class,
        Services\Github::class,
        Services\SerpApi::class,
        Services\Tavily::class,
        Services\Promptx::class,
        // Cloud accounts: DNS and tunnels, a tailnet, servers
        Services\Cloudflare::class,
        Services\Tailscale::class,
        Services\Oracle::class,
        Services\DigitalOcean::class,
        Services\Hetzner::class,
        Services\Vultr::class,
        Services\Linode::class,
        Services\Ngrok::class,
        Services\ZeroTier::class,
        Services\Discord::class,
    ];

    /** @var array<string, Service>|null */
    private static ?array $made = null;

    /** @return array<string, Service> */
    public static function all(): array
    {
        if (self::$made === null) {
            self::$made = [];

            foreach (self::SERVICES as $class) {
                $service = new $class;
                self::$made[$service->name()] = $service;
            }
        }

        return self::$made;
    }

    public static function of(string $name): ?Service
    {
        return self::all()[$name] ?? null;
    }

    /**
     * The service and endpoint a pure step's type names: kbank.api.qr_request.
     *
     * @return array{0: Service, 1: Endpoint}|null
     */
    public static function endpoint(string $type): ?array
    {
        if (preg_match('/^([a-z0-9]+)\.api\.([A-Za-z0-9_]+)$/', $type, $found) !== 1 || ($service = self::of($found[1])) === null) {
            return null;
        }

        foreach ($service->endpoints() as $endpoint) {
            if ($endpoint['op'] === $found[2]) {
                return [$service, $endpoint];
            }
        }

        return null;
    }

    /** The setting a field is written in: f_ and its name, a dot as two underscores. */
    public static function setting(string $field): string
    {
        return 'f_'.str_replace('.', '__', $field);
    }

    /** The type of a pure step. */
    public static function type(Service $service, string $op): string
    {
        return "{$service->name()}.api.{$op}";
    }
}
