import {
    AtSign,
    Briefcase,
    Camera,
    Cpu,
    CreditCard,
    Flag,
    GitBranch,
    Hash,
    Inbox,
    KeyRound,
    Landmark,
    Mail,
    MessageCircle,
    MessageSquare,
    Phone,
    Plug,
    Radar,
    ReceiptText,
    Search,
    Send,
    Server,
    ShieldCheck,
    Sparkles,
    Wallet,
    Webhook,
    Workflow,
    Cloud,
    MapPin,
    Network,
} from '@lucide/vue';
import type { Component } from 'vue';

// What the server says each service needs (App\Support\Connections\Services)
export type Field = {
    name: string;
    label: string;
    type: 'url' | 'text' | 'choice' | 'secret' | 'model';
    required: boolean;
    placeholder?: string;
    help?: string;
    options?: Record<string, string>;
    default?: string;
    // A secret used once, to sign in, and never kept
    spent?: boolean;
};

export type ServiceGroup =
    | 'ai'
    | 'messaging'
    | 'social'
    | 'search'
    | 'payments'
    | 'cloud'
    | 'http';

export type Service = {
    label: string;
    group: ServiceGroup;
    hint: string;
    testable: boolean;
    settings: Field[];
    secrets: Field[];
    // AI services only: where it usually lives
    url?: string;
};

export type SavedConnection = {
    ref_id: string;
    name: string;
    service: string;
    settings: Record<string, string>;
    // Which secrets it holds; never what they are
    saved_secrets: string[];
    added_by: string | null;
    created_at: string;
    // Where a bot or channel sends what it is told: pasted into LINE's
    // console by hand, or set by the app for Telegram; no url while nothing
    // outside can reach the app. A hint says where it is pasted, where that
    // is not LINE's console.
    hook: {
        url: string | null;
        set: 'by_hand' | 'by_app';
        hint?: string;
        // What the service signs with, given to it beside the address
        // (GitHub's webhook secret); only to whoever may manage it
        secret?: string;
    } | null;
    // For one that is signed in on its service's own pages: the way there,
    // the address the service has to be told it comes back to and where that
    // is told, and how it stands -- 'no' before it ever was signed in, 'over'
    // once its time has run out
    sign_in: {
        url: string;
        callback: string;
        service: string;
        hint: string;
        state: 'yes' | 'no' | 'over';
        detail: string;
    } | null;
    // How its last test went; null before it was ever tested
    check?: LastCheck | null;
};

export type LastCheck = { ok: boolean; message: string | null; at: string };

export type CheckResult = {
    ok: boolean;
    message: string;
    models?: string[];
    free?: string[] | null;
};

export const GROUPS: {
    key: ServiceGroup;
    title: string;
    description: string;
}[] = [
    {
        key: 'ai',
        title: 'AI models',
        description: 'Hosts that answer chats, and AI steps in workflows.',
    },
    {
        key: 'messaging',
        title: 'Messaging',
        description: 'Bots that workflows hear from and send through.',
    },
    {
        key: 'social',
        title: 'Social',
        description: 'Members and pages that workflows post as.',
    },
    {
        key: 'search',
        title: 'Search',
        description: 'Keys for searching the web, and reading its pages.',
    },
    {
        key: 'payments',
        title: 'Payments',
        description:
            'Thai banks and slip checks: payments made, slips checked.',
    },
    {
        key: 'cloud',
        title: 'Cloud & addresses',
        description:
            'Servers, tunnels and the names that point at them: DDNS, DNS, cloud accounts.',
    },
    {
        key: 'http',
        title: 'HTTP & webhooks',
        description:
            'Keys for other APIs, and secrets that prove a webhook is genuine.',
    },
];

type Look = { icon: Component; tone: string };

const TONES = {
    violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
    sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    green: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    blue: 'bg-blue-600/10 text-blue-700 dark:text-blue-400',
    pink: 'bg-pink-500/10 text-pink-600 dark:text-pink-400',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    cyan: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    slate: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
};

// How a service is drawn: its icon on a tinted tile
export function lookOf(service: string, group?: ServiceGroup): Look {
    switch (service) {
        case 'ollama':
        case 'lmstudio':
            return { icon: Cpu, tone: TONES.violet };
        case 'custom':
            return { icon: Server, tone: TONES.violet };
        case 'telegram':
            return { icon: Send, tone: TONES.sky };
        case 'channel':
            return { icon: Webhook, tone: TONES.slate };
        case 'mcp':
            return { icon: Plug, tone: TONES.violet };
        case 'line':
            return { icon: MessageCircle, tone: TONES.green };
        case 'linkedin':
            return { icon: Briefcase, tone: TONES.blue };
        case 'facebook':
            return { icon: Flag, tone: TONES.sky };
        case 'instagram':
            return { icon: Camera, tone: TONES.pink };
        case 'threads':
            return { icon: AtSign, tone: TONES.slate };
        case 'whatsapp':
            return { icon: Phone, tone: TONES.green };
        case 'slack':
            return { icon: Hash, tone: TONES.violet };
        case 'discord':
        case 'discord_bot':
            return { icon: MessageSquare, tone: TONES.blue };
        case 'smtp':
            return { icon: Mail, tone: TONES.rose };
        case 'imap':
            return { icon: Inbox, tone: TONES.rose };
        case 'serpapi':
            return { icon: Search, tone: TONES.cyan };
        case 'tavily':
            return { icon: Radar, tone: TONES.rose };
        case 'duckdns':
        case 'noip':
        case 'dynu':
        case 'he':
        case 'dyndns':
        case 'desec':
        case 'dynv6':
        case 'freedns':
        case 'namecheap':
        case 'cloudns':
            return { icon: MapPin, tone: TONES.amber };
        case 'digitalocean':
        case 'hetzner':
        case 'vultr':
        case 'linode':
            return { icon: Server, tone: TONES.sky };
        case 'ngrok':
        case 'zerotier':
            return { icon: Network, tone: TONES.slate };
        case 'cloudflare':
            return { icon: Cloud, tone: TONES.amber };
        case 'tailscale':
            return { icon: Network, tone: TONES.slate };
        case 'oracle':
            return { icon: Server, tone: TONES.rose };
        case 'github':
            return { icon: GitBranch, tone: TONES.slate };
        case 'stripe':
            return { icon: CreditCard, tone: TONES.violet };
        case 'promptx':
            return { icon: Workflow, tone: TONES.violet };
        case 'easyslip':
        case 'slipok':
        case 'rdcw':
        case 'thunder':
            return { icon: ReceiptText, tone: TONES.green };
        case 'truemoney':
            return { icon: Wallet, tone: TONES.amber };
        case 'kbank':
        case 'scb':
        case 'bbl':
        case 'krungsri':
        case 'bot':
            return { icon: Landmark, tone: TONES.blue };
        case 'http_header':
            return { icon: KeyRound, tone: TONES.amber };
        case 'webhook_secret':
            return { icon: ShieldCheck, tone: TONES.slate };
        default:
            return {
                icon: group === 'ai' || !group ? Sparkles : KeyRound,
                tone: TONES.violet,
            };
    }
}

// What each service is, in a few words, for choosing it, and where its key or
// app is got. Kept clear of the groups' own titles, which head the choice.
type Guide = {
    summary: string;
    docs?: { label: string; url: string };
    // A walkthrough on YouTube, played beside the form
    video?: { id: string; title: string; channel?: string };
};

const GUIDES: Record<string, Guide> = {
    ollama: {
        summary: 'Models on your own machine, no key',
        docs: {
            label: 'Ollama quickstart',
            url: 'https://docs.ollama.com/quickstart',
        },
        video: {
            id: 'XdgnLhMvYac',
            title: 'Ollama Tutorial for Beginners: Install, Pick a Model, Run, and Use the Local API',
            channel: 'Software Simplified',
        },
    },
    lmstudio: {
        summary: 'LM Studio’s local server, no key',
        docs: {
            label: 'Run LM Studio as a local server',
            url: 'https://lmstudio.ai/docs/developer/core/server',
        },
        video: {
            id: 'zAYQGSAn1a8',
            title: 'Turn LM Studio into a FREE Coding Assistant — Local AI in VS Code (2026)',
            channel: 'ErrorFixer',
        },
    },
    openrouter: {
        summary: 'Hundreds of hosted models behind one key',
        docs: {
            label: 'OpenRouter quickstart',
            url: 'https://openrouter.ai/docs/quickstart',
        },
        video: {
            id: 'nhwWwVN22nk',
            title: 'How to create an API Key for OpenRouter',
            channel: 'AIdeal Academy',
        },
    },
    openai: {
        summary: 'OpenAI’s own models, with your key',
        docs: {
            label: 'OpenAI API quickstart',
            url: 'https://developers.openai.com/api/docs/quickstart',
        },
        video: {
            id: 'XHosZkD4pCA',
            title: 'How to Get Your OpenAI API Key in 2026 | Generate OpenAI API Key',
            channel: 'Code Bear',
        },
    },
    groq: {
        summary: 'Fast open models, with your key',
        docs: {
            label: 'GroqCloud quickstart',
            url: 'https://console.groq.com/docs/quickstart',
        },
        video: {
            id: 'znyU6fc6CUU',
            title: 'How to Generate the GroqCloud API Key Securely',
            channel: 'InvertedStone',
        },
    },
    gemini: {
        summary: 'Google’s Gemini, with your key',
        docs: {
            label: 'Using Gemini API keys',
            url: 'https://ai.google.dev/gemini-api/docs/api-key',
        },
        video: {
            id: '8g3OXzM5UHQ',
            title: 'How To Get Your Gemini API Key in Google AI Studio',
            channel: 'Think Tutorial',
        },
    },
    custom: { summary: 'Any host that speaks the OpenAI chat API' },
    mcp: {
        summary: 'Tools from an MCP server, for agents',
        docs: {
            label: 'Connect to remote MCP servers',
            url: 'https://modelcontextprotocol.io/docs/develop/connect-remote-servers',
        },
    },
    telegram: {
        summary: 'A bot made with @BotFather',
        docs: {
            label: 'Get your bot token',
            url: 'https://core.telegram.org/bots/tutorial#obtain-your-bot-token',
        },
        video: {
            id: 'EOyFsHmcV3c',
            title: 'How to Create a Telegram Bot & Get the API Token',
            channel: 'Bot Market',
        },
    },
    line: {
        summary: 'An official account’s channel',
        docs: {
            label: 'LINE Messaging API: getting started',
            url: 'https://developers.line.biz/en/docs/messaging-api/getting-started/',
        },
        video: {
            id: 'hmtRZ_SboNU',
            title: 'วิธีเปิดใช้งาน Messaging API ให้กับ LINE Official Account - LINE Developers Secret Tips #7',
            channel: 'LINE Developers Thailand',
        },
    },
    whatsapp: {
        summary: 'A business number, by Meta',
        docs: {
            label: 'WhatsApp Cloud API: get started',
            url: 'https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started',
        },
        video: {
            id: '8hKEbOHWyQk',
            title: "Getting Started with WhatsApp Cloud APIs in 2026 | Meta's developer account setup | WhatsApp APIs",
            channel: 'Programming Make Sense',
        },
    },
    channel: { summary: 'Any chat platform with an API of its own' },
    slack: {
        summary: 'Posts to one channel',
        docs: {
            label: 'Incoming webhooks',
            url: 'https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/',
        },
        video: {
            id: 'VpFZh9qBh_A',
            title: 'Create a Slack App and Incoming Webhook | Step-by-Step Slack API Tutorial (2025)',
            channel: 'WebTopTemp',
        },
    },
    discord_bot: {
        summary: 'A bot that reads, sends and gives roles',
        docs: {
            label: 'Discord: getting started',
            url: 'https://docs.discord.com/developers/quick-start/getting-started',
        },
        video: {
            id: '-m-Z7Wav-fM',
            title: 'How to Create Discord Bot Application, Bot Token, and Bot Invite link using Developer Portal',
            channel: 'GAKventure on Tech',
        },
    },
    discord: {
        summary: 'Posts to one channel',
        docs: {
            label: 'Discord webhooks',
            url: 'https://docs.discord.com/developers/resources/webhook',
        },
        video: {
            id: 'cDAC_WgQCts',
            title: 'How To Create Webhooks on Discord',
            channel: 'How to Simplify Tech',
        },
    },
    smtp: {
        summary: 'Sends email through your mail server',
        docs: {
            label: 'Google app passwords',
            url: 'https://support.google.com/accounts/answer/185833',
        },
        video: {
            id: '3oO2S1TQDgE',
            title: 'How to Create Gmail App Password in 2026 | Google Removed It From the Security Page',
            channel: 'POSITIVE GEEK',
        },
    },
    imap: {
        summary: 'Reads a mailbox, for workflows started by an email',
        docs: {
            label: 'Gmail in another mail app (IMAP)',
            url: 'https://support.google.com/mail/answer/7126229',
        },
        video: {
            id: '3oO2S1TQDgE',
            title: 'How to Create Gmail App Password in 2026 | Google Removed It From the Security Page',
            channel: 'POSITIVE GEEK',
        },
    },
    linkedin: {
        summary: 'Posts as a LinkedIn member',
        docs: {
            label: 'Sign In with LinkedIn (OpenID Connect)',
            url: 'https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2',
        },
        video: {
            id: 'LNbtOYH_Y9U',
            title: 'How to Get LinkedIn Client ID to Allow Users to Sign in with Their LinkedIn ID (Easy Tutorial)',
            channel: 'MageComp',
        },
    },
    facebook: {
        summary: 'Posts as a Facebook Page',
        docs: {
            label: 'Pages API: getting started',
            url: 'https://developers.facebook.com/documentation/pages-api/getting-started',
        },
        video: {
            id: 'UjPH2FjNAuo',
            title: 'HOW TO GET FACEBOOK ACCESS TOKEN - META API TUTORIAL (2026)',
            channel: 'Digital Wisdom',
        },
    },
    instagram: {
        summary: 'Posts as a professional account',
        docs: {
            label: 'Create an Instagram app',
            url: 'https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app',
        },
        video: {
            id: 'ad5BMH293Ks',
            title: 'How to Get Instagram API Key & Access Token (2026 Update)',
            channel: 'Tech Fury',
        },
    },
    threads: {
        summary: 'Posts as a Threads profile',
        docs: {
            label: 'Threads API: get started',
            url: 'https://developers.facebook.com/documentation/threads/get-started',
        },
        video: {
            id: 'YFTONlp7-2w',
            title: 'Threads API Python Tutorial - Complete Setup & Resources Guide (Part 1)',
            channel: 'Code With Deval',
        },
    },
    serpapi: {
        summary: 'Google and other engines, as data',
        docs: {
            label: 'SerpApi key',
            url: 'https://serpapi.com/manage-api-key',
        },
        video: {
            id: 'V7YEoR21U1c',
            title: 'How to Connect SerpAPI to n8n: Step-by-Step Tutorial',
            channel: 'Alex, PhD AI',
        },
    },
    tavily: {
        summary: 'Web search made for models to read',
        docs: { label: 'Tavily quickstart', url: 'https://docs.tavily.com/' },
        video: {
            id: 'PDy9qnbD7VA',
            title: 'Getting Started with the Tavily Search API',
            channel: 'Tavily',
        },
    },
    duckdns: {
        summary: 'A free duckdns.org name kept on an address',
        docs: {
            label: 'DuckDNS update spec',
            url: 'https://www.duckdns.org/spec.jsp',
        },
        video: {
            id: 'z092FGtP6ME',
            title: 'How to Setup Duck DNS with Raspberry Pi (EASY)',
            channel: 'Blue Bot Tech',
        },
    },
    noip: {
        summary: 'A No-IP name kept on an address',
        docs: {
            label: 'Set up a DDNS key',
            url: 'https://www.noip.com/support/knowledgebase/how-to-setup-and-use-a-ddns-key',
        },
        video: {
            id: '8hcsx1gGs6A',
            title: 'How to Implement DDNS Keys',
            channel: 'No-IP',
        },
    },
    cloudflare: {
        summary: 'DNS names, tunnels and the cache',
        docs: {
            label: 'Create an API token',
            url: 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/',
        },
        video: {
            id: 'Y8vOoCXYGxE',
            title: 'How to Generate a Cloudflare API Token (Step by Step) 2026',
            channel: 'Checkmark Academy',
        },
    },
    tailscale: {
        summary: "A tailnet's devices and keys",
        docs: {
            label: 'Tailscale API access tokens',
            url: 'https://tailscale.com/docs/reference/tailscale-api',
        },
    },
    dynu: {
        summary: 'A Dynu name kept on an address',
        docs: {
            label: 'Dynu IP update protocol',
            url: 'https://www.dynu.com/DynamicDNS/IP-Update-Protocol',
        },
    },
    he: {
        summary: 'A dns.he.net name kept on an address',
        docs: {
            label: 'Hurricane Electric dynamic DNS',
            url: 'https://dns.he.net/docs.html',
        },
    },
    dyndns: {
        summary: 'A name on any dyndns2 server',
        docs: {
            label: 'The dyndns2 protocol',
            url: 'https://help.dyn.com/remote-access-api/perform-update/',
        },
    },
    desec: {
        summary: 'A dedyn.io name kept on an address',
        docs: {
            label: 'deSEC: configure dynDNS',
            url: 'https://desec.readthedocs.io/en/latest/dyndns/configure.html',
        },
    },
    dynv6: {
        summary: 'A dynv6 name kept on an address',
        docs: { label: 'dynv6 API docs', url: 'https://dynv6.com/docs/apis' },
    },
    freedns: {
        summary: 'A FreeDNS record kept on this machine',
        docs: {
            label: 'FreeDNS dynamic DNS',
            url: 'https://freedns.afraid.org/dynamic/',
        },
    },
    namecheap: {
        summary: 'A Namecheap host kept on an address',
        docs: {
            label: 'Enable Dynamic DNS for a domain',
            url: 'https://www.namecheap.com/support/knowledgebase/article.aspx/595/11/how-do-i-enable-dynamic-dns-for-a-domain/',
        },
        video: {
            id: 'v_qUnrssuig',
            title: 'How to Set Up Namecheap Dynamic DNS - Step by Step 2026',
            channel: 'TechGuidePro',
        },
    },
    cloudns: {
        summary: 'A ClouDNS record kept on this machine',
        docs: {
            label: 'ClouDNS dynamic DNS',
            url: 'https://www.cloudns.net/wiki/article/35/',
        },
        video: {
            id: 'HGxWySIh_dg',
            title: 'How to configure Dynamic DNS for *NIX (2020)',
            channel: 'ClouDNS',
        },
    },
    digitalocean: {
        summary: 'Droplets and DNS on DigitalOcean',
        docs: {
            label: 'Create a personal access token',
            url: 'https://docs.digitalocean.com/reference/api/create-personal-access-token/',
        },
        video: {
            id: '53ujDMrxRk4',
            title: 'Working with the DigitalOcean API',
            channel: 'DigitalOcean',
        },
    },
    hetzner: {
        summary: 'Servers and DNS on Hetzner Cloud',
        docs: {
            label: 'Generate an API token',
            url: 'https://docs.hetzner.com/cloud/api/getting-started/generating-api-token/',
        },
        video: {
            id: 'wB7QHAdnzc4',
            title: 'Creating a Hetzner Token',
            channel: 'Alvaro Lloret',
        },
    },
    vultr: {
        summary: 'Instances and DNS on Vultr',
        docs: {
            label: 'Enable API access',
            url: 'https://docs.vultr.com/platform/other/api/enable-user-api-access',
        },
    },
    linode: {
        summary: 'Linodes and DNS on Linode',
        docs: {
            label: 'Manage personal access tokens',
            url: 'https://techdocs.akamai.com/cloud-computing/docs/manage-personal-access-tokens',
        },
        video: {
            id: 'NCEU53wbwSY',
            title: 'How to authenticate to Linode APIs using personal access tokens - Quick Tutorial',
            channel: 'SolveStream',
        },
    },
    ngrok: {
        summary: 'Which ngrok endpoints are online',
        docs: {
            label: 'ngrok API keys',
            url: 'https://dashboard.ngrok.com/api-keys',
        },
    },
    zerotier: {
        summary: 'Members of a ZeroTier network',
        docs: {
            label: 'ZeroTier API tokens',
            url: 'https://docs.zerotier.com/tokens/',
        },
    },
    oracle: {
        summary: 'Servers on Oracle Cloud',
        docs: {
            label: 'API signing key and OCIDs',
            url: 'https://docs.oracle.com/en-us/iaas/Content/API/Concepts/apisigningkey.htm',
        },
        video: {
            id: 'cz5h2BYsoG4',
            title: 'How to Generate API Signing Key pair in Oracle Cloud, create API Signing Key pair in OCI (PKCS8)',
            channel: 'BEENUM LEARNING',
        },
    },
    github: {
        summary: 'Issues, pull requests, files and Actions',
        docs: {
            label: 'Fine-grained personal access tokens',
            url: 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token',
        },
        video: {
            id: 'p5weEcLrrww',
            title: 'GitHub Fine-Grained PAT in Minutes | Skip the Security Headaches',
            channel: 'Some Basic Tech',
        },
    },
    stripe: {
        summary: 'Payment links, checkout, invoices and refunds',
        docs: { label: 'Stripe API keys', url: 'https://docs.stripe.com/keys' },
        video: {
            id: 'Lo_sKtxsnAE',
            title: 'How to Get Restricted API Keys in Stripe (FULL GUIDE) 2026',
            channel: 'BulbIQ',
        },
    },
    promptx: { summary: 'Makes and runs PromptX flows' },
    easyslip: {
        summary: 'Checks slips from any Thai bank',
        docs: {
            label: 'EasySlip: getting started',
            url: 'https://document.easyslip.com/en/guide/getting-started',
        },
        video: {
            id: 'HgsL0bk_0o8',
            title: 'สร้าง n8n Workflow ตรวจสลิปการโอนเงินง่ายๆ ด้วย EasySlip ทำไปด้วยกัน พร้อมดาวน์โหลด workflow ฟรี',
            channel: 'Tommy Talk',
        },
    },
    slipok: {
        summary: 'Checks slips, and that they paid you',
        docs: {
            label: 'SlipOK API documentation',
            url: 'https://slipok.com/api-documentation/',
        },
        video: {
            id: 'MSpOjDEnS1Y',
            title: '🕵️ ทำระบบป้องกัน Slip ปลอม ด้วย SlipOK (สอนแบบจับมือทำ)',
            channel: 'บริหารงานแบบคนไอที',
        },
    },
    rdcw: {
        summary: 'Checks slips by their QR code',
        docs: {
            label: 'RDCW Slip Verify docs',
            url: 'https://slip.rdcw.co.th/docs',
        },
    },
    thunder: {
        summary: 'Checks slips by their QR code',
        docs: { label: 'Thunder', url: 'https://thunder.in.th' },
    },
    truemoney: { summary: 'Looks up TrueMoney Wallet transfers' },
    kbank: {
        summary: 'Slips and Thai QR payments, at KBank',
        docs: {
            label: 'KBank API portal',
            url: 'https://apiportal.kasikornbank.com/',
        },
        video: {
            id: 'Zkv8dHZVroI',
            title: 'Programing:สอนการสมัคร KBANK API 16 ขั้นตอน ทำ QR Payment แบบจุกๆ EP.31',
            channel: 'Onisueka GTO',
        },
    },
    bot: {
        summary: 'Exchange rates and bank holidays',
        docs: {
            label: 'Bank of Thailand API portal',
            url: 'https://portal.api.bot.or.th/',
        },
    },
    krungsri: {
        summary: 'Accounts and transfers, at Krungsri',
        docs: {
            label: 'Krungsri developer portal',
            url: 'https://developers.krungsri.com/home',
        },
    },
    http_header: { summary: 'A key or token for one API' },
    webhook_secret: { summary: 'Proves a webhook is genuine' },
    scb: {
        summary: 'SCB payments and slips, by its developer app',
        docs: {
            label: 'SCB developer: getting started',
            url: 'https://developer.scb/#/documents/documentation/basics/getting-started',
        },
    },
    bbl: {
        summary: 'Bangkok Bank payments, by its developer app',
        docs: {
            label: 'Bangkok Bank developer portal',
            url: 'https://developer.bangkokbank.com/',
        },
    },
    opn: {
        summary: 'Card and QR payments on Opn',
        docs: {
            label: 'Opn (Omise) API keys',
            url: 'https://docs.omise.co/api-authentication',
        },
    },
    twoc2p: {
        summary: 'Card and QR payments on 2C2P',
        docs: {
            label: '2C2P developer docs',
            url: 'https://developer.2c2p.com/docs/general',
        },
    },
    gbprimepay: {
        summary: 'Card and QR payments on GB Prime Pay',
        docs: {
            label: 'GB Prime Pay API docs',
            url: 'https://doc.gbprimepay.com/',
        },
    },
};

export function guideOf(name: string, service?: Service): Guide {
    return GUIDES[name] ?? { summary: service?.hint.split('. ')[0] ?? '' };
}

// The fields a form keeps folded under "More options": optional ones a
// person seldom changes. A usual model, a choice, and a local host's address
// stay in view, and so do a mail server's sign-in.
export function folded(field: Field, service: Service): boolean {
    return (
        !field.required &&
        field.type !== 'model' &&
        field.type !== 'choice' &&
        !(
            field.type === 'url' && service.url?.startsWith('http://localhost')
        ) &&
        !['username', 'password'].includes(field.name)
    );
}

export type Status = {
    kind: 'ok' | 'failing' | 'untested' | 'checking';
    text: string;
    message: string | null;
};

// How a connection stands, for its row: a test just made on the page, else
// the last one the server kept
export function statusOf(
    check: CheckResult | 'checking' | undefined,
    last: LastCheck | null,
    when: (at: string) => string,
): Status {
    if (check === 'checking') {
        return { kind: 'checking', text: 'Testing…', message: null };
    }

    // "Nothing to try yet": a sign-in still to make, or a service checked only
    // when it is used -- nothing was asked, so it is no test
    if (check && check.message.startsWith('Nothing to try')) {
        return {
            kind: 'untested',
            text: 'Not tested yet',
            message: check.message,
        };
    }

    if (check) {
        return {
            kind: check.ok ? 'ok' : 'failing',
            text: check.ok ? 'Works · just now' : 'Failing · just now',
            message: check.message,
        };
    }

    if (last) {
        return {
            kind: last.ok ? 'ok' : 'failing',
            text: `${last.ok ? 'Works' : 'Failing'} · ${when(last.at)}`,
            message: last.message,
        };
    }

    return { kind: 'untested', text: 'Not tested yet', message: null };
}

const host = (url: string | undefined) =>
    (url ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '');

// One line on what a saved connection is set to
export function detailOf(
    connection: SavedConnection,
    service?: Service,
): string {
    const s = connection.settings;

    switch (service?.group) {
        case 'ai':
            if (connection.service === 'mcp') {
                return `MCP server at ${host(s.url)}`;
            }

            return [host(s.base_url), s.default_model ?? 'no usual model']
                .filter(Boolean)
                .join(' · ');
        case 'messaging':
            if (connection.service === 'telegram') {
                return s.receive === 'webhook'
                    ? 'Receives messages by webhook'
                    : 'Receives messages by asking Telegram';
            }

            if (connection.service === 'whatsapp') {
                return `Business number ${s.phone_number_id ?? ''}`;
            }

            if (connection.service === 'slack') {
                return 'Posts to a Slack channel by its webhook';
            }

            if (connection.service === 'discord') {
                return 'Posts to a Discord channel by its webhook';
            }

            if (connection.service === 'discord_bot') {
                return s.guild
                    ? `A bot in server ${s.guild}`
                    : 'A bot in the servers it is invited to';
            }

            if (connection.service === 'smtp') {
                return `From ${s.from ?? ''} through ${s.host ?? ''}`;
            }

            // What went wrong last time it was read, until it works again
            if (connection.service === 'imap') {
                return s.problem
                    ? `Not read: ${s.problem}`
                    : `${s.username ?? ''} at ${s.host ?? ''}`;
            }

            if (connection.service === 'channel') {
                return s.send_url
                    ? `${s.platform} · answers go to ${host(s.send_url)}`
                    : `${s.platform} · nowhere to send answers yet`;
            }

            return 'Messaging API channel';
        case 'social':
            return connection.sign_in?.detail ?? '';
        case 'cloud':
            switch (connection.service) {
                case 'duckdns':
                    return s.domains
                        ? `Keeps ${s.domains}.duckdns.org on its address`
                        : 'Keeps duckdns.org names on their address';
                case 'noip':
                    return s.hostname
                        ? `Keeps ${s.hostname} on its address`
                        : 'Keeps No-IP names on their address';
                case 'cloudflare':
                    return s.zone
                        ? `DNS names on ${s.zone}, tunnels and the cache`
                        : 'DNS names, tunnels and the cache';
                case 'tailscale':
                    return s.tailnet
                        ? `The ${s.tailnet} tailnet's devices and keys`
                        : "The tailnet's devices and keys";
                case 'oracle':
                    return s.region
                        ? `Servers in ${s.region}`
                        : 'Servers on Oracle Cloud';
                default:
                    return (
                        s.hostname ??
                        s.domain ??
                        s.zone ??
                        s.network ??
                        GUIDES[connection.service]?.summary ??
                        ''
                    );
            }
        case 'search':
            return connection.service === 'tavily'
                ? 'Searches the web and reads pages, by its key'
                : 'Searches Google and other engines, by its key';
        default:
            if (connection.service === 'github') {
                return s.repo
                    ? `Works on ${s.repo} and others its token may`
                    : 'Works on the repositories its token may';
            }

            if (connection.service === 'stripe') {
                return 'Takes payments, by its key';
            }

            if (connection.service === 'promptx') {
                return `Signed in as ${s.login ?? ''}`;
            }

            if (connection.service === 'http_header') {
                return `${s.header_name ?? 'Authorization'} header, only for ${host(s.base_url)}`;
            }

            return 'Signing secret';
    }
}
