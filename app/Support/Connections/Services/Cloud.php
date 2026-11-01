<?php

namespace App\Support\Connections\Services;

use App\Support\Connections\Services;

/**
 * Servers, tunnels and the names that point at them: DDNS services,
 * servers by the hour, ngrok, ZeroTier, Cloudflare, Tailscale, Oracle Cloud.
 *
 * @phpstan-import-type Service from Services
 */
final class Cloud
{
    /**
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        $services[Services::DUCKDNS] = [
            'label' => 'DuckDNS',
            'group' => Services::CLOUD,
            'hint' => 'Free names under duckdns.org, kept pointing at an address that moves. Sign in at duckdns.org, add a name, and copy the token shown at the top. Nothing is tried ahead: the only call DuckDNS has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'domains', 'label' => 'Usual names', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome', 'help' => 'The part before .duckdns.org; several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => true, 'placeholder' => 'a7c4d0ad-114e-40ef-ba1d-…'],
            ],
        ];

        $services[Services::NOIP] = [
            'label' => 'No-IP',
            'group' => Services::CLOUD,
            'hint' => 'Names kept pointing at an address that moves (ddns.net and others). Best is a DDNS key made for the name on No-IP\'s site (it can change only that name); the account\'s own username and password work too. A free name has to be confirmed on No-IP\'s site every 30 days. Nothing is tried ahead: the only call No-IP has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome.ddns.net', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'username', 'label' => 'Username', 'type' => 'secret', 'required' => true, 'help' => 'The DDNS key\'s username, or the account\'s.'],
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::DYNU] = [
            'label' => 'Dynu',
            'group' => Services::CLOUD,
            'hint' => 'Free names kept pointing at an address (dynu.net and others), by the account\'s username and its IP update password -- set one under Control Panel, My Account, rather than the account\'s own. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome.freeddns.org', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'username', 'label' => 'Username', 'type' => 'secret', 'required' => true],
                ['name' => 'password', 'label' => 'IP update password', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::HE] = [
            'label' => 'Hurricane Electric',
            'group' => Services::CLOUD,
            'hint' => 'A name on dns.he.net kept pointing at an address: mark its A (or AAAA) record "Enable entry for dynamic dns" and make it a key there. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'home.example.com', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'key', 'label' => 'DDNS key', 'type' => 'secret', 'required' => true, 'help' => 'The record\'s own key, not the account\'s password.'],
            ],
        ];

        $services[Services::DYNDNS] = [
            'label' => 'DynDNS (any server)',
            'group' => Services::CLOUD,
            'hint' => 'Any service that takes updates the dyndns2 way -- Dyn, ChangeIP and many routers\' own -- at its update address. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'server', 'label' => 'Update address', 'type' => 'url', 'required' => true, 'placeholder' => 'https://members.dyndns.org/nic/update'],
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'home.example.com', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'username', 'label' => 'Username', 'type' => 'secret', 'required' => true],
                ['name' => 'password', 'label' => 'Password or updater key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::DESEC] = [
            'label' => 'deSEC',
            'group' => Services::CLOUD,
            'hint' => 'A free name under dedyn.io (one an account) or a domain of your own on deSEC, by a token made at desec.io. At most two updates in two minutes. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'domain', 'label' => 'Domain', 'type' => 'text', 'required' => true, 'placeholder' => 'myhome.dedyn.io'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::DYNV6] = [
            'label' => 'dynv6',
            'group' => Services::CLOUD,
            'hint' => 'A free name under dynv6.net and others, by the token on dynv6.com\'s Keys page. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'zone', 'label' => 'Usual zone', 'type' => 'text', 'required' => false, 'placeholder' => 'myhome.dynv6.net'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::FREEDNS] = [
            'label' => 'FreeDNS (afraid.org)',
            'group' => Services::CLOUD,
            'hint' => 'A name on freedns.afraid.org, by its record\'s update token -- the end of its "Direct URL" under Dynamic DNS. It points the name at where the call comes from: this machine. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'token', 'label' => 'Update token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::NAMECHEAP] = [
            'label' => 'Namecheap',
            'group' => Services::CLOUD,
            'hint' => 'A host of a domain on Namecheap\'s DNS kept pointing at an address, by the domain\'s Dynamic DNS password (Advanced DNS, Dynamic DNS). IPv4 only. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [
                ['name' => 'domain', 'label' => 'Domain', 'type' => 'text', 'required' => true, 'placeholder' => 'example.com'],
                ['name' => 'hostname', 'label' => 'Usual name', 'type' => 'text', 'required' => false, 'placeholder' => 'home.example.com', 'help' => 'Several with commas between. A step that names none points these.'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Dynamic DNS password', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::CLOUDNS] = [
            'label' => 'ClouDNS',
            'group' => Services::CLOUD,
            'hint' => 'A record on ClouDNS kept pointing at where the call comes from -- this machine -- by its own Dynamic URL (under the record, Dynamic URL). The free plan has one. Nothing is tried ahead: the only call it has moves a name.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'url', 'label' => 'Dynamic URL', 'type' => 'secret', 'required' => true, 'help' => 'https://ipv4.cloudns.net/api/dynamicURL/?q=…'],
            ],
        ];

        // Servers by the hour: each by an API token, with a usual domain for its DNS steps
        $byTheHour = fn (string $label, string $hint) => [
            'label' => $label,
            'group' => Services::CLOUD,
            'hint' => $hint,
            'testable' => true,
            'settings' => [
                ['name' => 'domain', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'For DNS steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::DIGITALOCEAN] = $byTheHour('DigitalOcean', 'Droplets -- listed with their addresses, started, stopped, made -- and DNS names on DigitalOcean\'s DNS. Make a token at cloud.digitalocean.com/account/api/tokens, with read and write.');
        $services[Services::HETZNER] = $byTheHour('Hetzner Cloud', 'Servers -- listed with their addresses, started, stopped, made -- and DNS names on Hetzner\'s DNS, in one project. Make a token in the project, under Security, API tokens, with read and write.');
        $services[Services::VULTR] = $byTheHour('Vultr', 'Instances -- listed with their addresses, started, stopped, made -- and DNS names on Vultr\'s DNS. The API key is under Account, API; let this machine\'s address use it there.');
        $services[Services::LINODE] = $byTheHour('Linode (Akamai)', 'Linodes -- listed with their addresses, booted, shut down, made -- and DNS names on Linode\'s DNS. Make a personal access token at cloud.linode.com/profile/tokens, with Linodes and Domains read and write.');

        $services[Services::NGROK] = [
            'label' => 'ngrok',
            'group' => Services::CLOUD,
            'hint' => 'ngrok\'s endpoints that are online now -- a check that a tunnel is up. Make an API key at dashboard.ngrok.com/api-keys: not the agent\'s authtoken. How much has been sent is not told by ngrok\'s API, only on its dashboard.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::ZEROTIER] = [
            'label' => 'ZeroTier',
            'group' => Services::CLOUD,
            'hint' => 'A ZeroTier network\'s members -- which wait to be let in, which are online -- one let in or kept out. Make an API token at my.zerotier.com, under Account.',
            'testable' => true,
            'settings' => [
                ['name' => 'network', 'label' => 'Usual network', 'type' => 'text', 'required' => false, 'placeholder' => '8056c2e21c000001', 'help' => 'Its 16-character id.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::CLOUDFLARE] = [
            'label' => 'Cloudflare',
            'group' => Services::CLOUD,
            'hint' => 'DNS names on a domain of your own -- a name kept pointing at an address, like DDNS -- the account\'s tunnels, and the cache. Make an API token at dash.cloudflare.com/profile/api-tokens with Zone: DNS Edit (and Zone: Cache Purge to clear the cache); for tunnels, Account: Cloudflare Tunnel Read and the account ID.',
            'testable' => true,
            'settings' => [
                ['name' => 'zone', 'label' => 'Usual domain', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'Where a step that names no domain works.'],
                ['name' => 'account_id', 'label' => 'Account ID', 'type' => 'text', 'required' => false, 'help' => 'For tunnels: on the dashboard\'s home, under the account\'s name.'],
            ],
            'secrets' => [
                ['name' => 'api_token', 'label' => 'API token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::TAILSCALE] = [
            'label' => 'Tailscale',
            'group' => Services::CLOUD,
            'hint' => 'A tailnet\'s devices -- which are on, which wait to be let in -- and keys for new ones to join with. Make an API access token in the admin console, under Settings, Keys. It lasts at most 90 days.',
            'testable' => true,
            'settings' => [
                ['name' => 'tailnet', 'label' => 'Tailnet', 'type' => 'text', 'required' => false, 'placeholder' => 'example.com', 'help' => 'Empty, the one the token is for.'],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API access token', 'type' => 'secret', 'required' => true, 'placeholder' => 'tskey-api-…'],
            ],
        ];

        $services[Services::ORACLE] = [
            'label' => 'Oracle Cloud',
            'group' => Services::CLOUD,
            'hint' => 'Servers on Oracle Cloud (Always Free ones too): listed with their addresses, started, stopped, made. In the console, under your profile, API keys, add a key: paste its private half here, and the tenancy, user, fingerprint and region it shows beside it.',
            'testable' => true,
            'settings' => [
                ['name' => 'region', 'label' => 'Region', 'type' => 'text', 'required' => true, 'placeholder' => 'ap-singapore-1'],
                ['name' => 'tenancy', 'label' => 'Tenancy OCID', 'type' => 'text', 'required' => true, 'placeholder' => 'ocid1.tenancy.oc1..…'],
                ['name' => 'user', 'label' => 'User OCID', 'type' => 'text', 'required' => true, 'placeholder' => 'ocid1.user.oc1..…'],
                ['name' => 'fingerprint', 'label' => 'Key fingerprint', 'type' => 'text', 'required' => true, 'placeholder' => '12:34:56:…'],
                ['name' => 'compartment', 'label' => 'Compartment OCID', 'type' => 'text', 'required' => false, 'help' => 'Empty, the whole tenancy.'],
            ],
            'secrets' => [
                ['name' => 'private_key', 'label' => 'Private key (PEM)', 'type' => 'secret', 'required' => true, 'help' => 'The API key\'s private half, from -----BEGIN PRIVATE KEY----- to its END line.'],
            ],
        ];

        return $services;
    }
}
