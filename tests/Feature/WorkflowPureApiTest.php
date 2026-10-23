<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Connections\Services;
use App\Support\Workflow\Api\Apis;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\References;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Pure steps: each a single call of a service's API, its fields where the
 * API takes them, its answer as it came -- beside the service's friendlier
 * steps, in a part of its group of their own.
 */
class WorkflowPureApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
    }

    private function step(User $user, string $type, array $settings): WorkflowNodeRun
    {
        $nodes = [
            ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']],
            ['id' => 'call', 'key' => 'call', 'type' => $type, 'position' => ['x' => 300, 'y' => 0], 'config' => ['unsure' => 'ask', ...$settings]],
        ];
        $workflow = Workflow::factory()->for($user)->steps($nodes, [['id' => 'e', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'call']])->create();
        $this->assertSame([], References::allProblems($workflow));
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user, triggerData: []);
        $this->work();

        return WorkflowRun::find($run->id)->steps()->where('node_key', 'call')->sole();
    }

    private function connection(User $user, string $service, array $settings, array $secrets): string
    {
        return Connection::factory()->for($user)->create(['name' => $service, 'service' => $service, 'settings' => $settings, 'secrets' => $secrets])->ref_id;
    }

    public function test_each_endpoint_is_a_step_in_its_services_api_part()
    {
        $kinds = NodeTypes::all();

        foreach (Apis::all() as $service) {
            foreach ($service->endpoints() as $endpoint) {
                $type = Apis::type($service, $endpoint['op']);
                $this->assertArrayHasKey($type, $kinds);
                $this->assertSame($service->name(), $kinds[$type]['group']);
                $this->assertContains($type, NodeTypes::sections()[$service->name()]['API']);
            }
        }

        // The friendlier steps stay, beside them
        $this->assertArrayHasKey('kbank.qr_create', $kinds);
        $this->assertSame('KBank API: request a Thai QR', $kinds['kbank.api.qr_request']['label']);
        $this->assertFalse($kinds['kbank.api.qr_request']['repeatable']);
        $this->assertArrayNotHasKey('repeatable', $kinds['bot.api.holidays']);
    }

    public function test_a_call_puts_its_fields_where_the_api_takes_them_with_what_the_connection_fills()
    {
        Http::fake([
            'openapi-sandbox.kasikornbank.com/v2/oauth/token' => Http::response(['access_token' => 'kb-token', 'expires_in' => 1799]),
            'openapi-sandbox.kasikornbank.com/v1/verslip/kbank/verify' => Http::response(['statusCode' => '0000', 'data' => ['amount' => 99]]),
            'openapi-sandbox.kasikornbank.com/v1/qrpayment/request' => Http::response(['statusCode' => '99', 'errorCode' => 'QRP0001', 'errorDesc' => 'Duplicate partnerTxnUid']),
        ]);
        $user = User::factory()->create();
        $kbank = $this->connection($user, Services::KBANK, ['env' => 'sandbox', 'merchant_id' => 'M1', 'partner_id' => 'P1'], ['consumer_id' => 'a', 'consumer_secret' => 'b', 'partner_secret' => 'p-secret']);

        $slip = $this->step($user, 'kbank.api.slip_verify', ['connection' => $kbank, Apis::setting('data.sendingBank') => '002', Apis::setting('data.transRef') => 'REF1', 'more' => '{"data": {"extra": "x"}}']);
        $this->assertSame(NodeStatus::Succeeded, $slip->status, json_encode($slip->error));
        $this->assertSame(['ok' => true, 'status' => 200, 'body' => ['statusCode' => '0000', 'data' => ['amount' => 99]]], $slip->output);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/verslip/kbank/verify')
            && $request['data'] === ['sendingBank' => '002', 'transRef' => 'REF1', 'extra' => 'x']
            && preg_match('/^[0-9a-f-]{36}$/', (string) $request['rqUID']) === 1 && str_ends_with((string) $request['rqDt'], '+07:00'));

        // The connection's partner goes with a QR call; a refusal in a 200 is a failure
        $qr = $this->step($user, 'kbank.api.qr_request', ['connection' => $kbank, Apis::setting('partnerTxnUid') => 'T1', Apis::setting('txnAmount') => '10.00']);
        $this->assertSame('KBank said: QRP0001 Duplicate partnerTxnUid', $qr->error['message']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/qrpayment/request') && $request['partnerId'] === 'P1' && $request['partnerSecret'] === 'p-secret' && $request['qrType'] === 3 && $request['txnAmount'] === '10.00');

        $missing = $this->step($user, 'kbank.api.qr_inquiry', ['connection' => $kbank, Apis::setting('partnerTxnUid') => 'T2']);
        $this->assertSame('Give it The payment\'s transaction ID.', $missing->error['message']);
    }

    public function test_messaging_services_are_called_as_their_connections_sign_in()
    {
        Http::fake([
            'api.telegram.org/bot12345:abc/sendMessage' => Http::sequence()->push(['ok' => true, 'result' => ['message_id' => 7]])->push(['ok' => false, 'description' => 'Bad Request: chat not found']),
            'api.line.me/v2/bot/message/push' => Http::response([]),
            'graph.facebook.com/*/PN1/messages' => Http::response(['messages' => [['id' => 'wamid.1']]]),
            'graph.facebook.com/*/PAGE1/feed' => Http::response(['id' => 'PAGE1_9']),
        ]);
        $user = User::factory()->create();
        $bot = $this->connection($user, Services::TELEGRAM, [], ['bot_token' => '12345:abc']);
        $line = $this->connection($user, Services::LINE, [], ['channel_access_token' => 'line-t', 'channel_secret' => 's']);
        $wa = $this->connection($user, Services::WHATSAPP, ['phone_number_id' => 'PN1'], ['access_token' => 'wa-t', 'app_secret' => 's']);
        $fb = $this->connection($user, Services::FACEBOOK, ['page_id' => 'PAGE1'], ['page_token' => 'fb-t']);

        $sent = $this->step($user, 'telegram.api.sendMessage', ['connection' => $bot, Apis::setting('chat_id') => '42', Apis::setting('text') => 'Hi']);
        $this->assertSame(NodeStatus::Succeeded, $sent->status, json_encode($sent->error));
        $this->assertSame(['ok' => true, 'result' => ['message_id' => 7]], $sent->output['body']);
        $this->assertSame('Telegram said: Bad Request: chat not found', $this->step($user, 'telegram.api.sendMessage', ['connection' => $bot, Apis::setting('chat_id') => '0', Apis::setting('text') => 'Hi'])->error['message']);

        $this->assertSame(NodeStatus::Succeeded, $this->step($user, 'line.api.push', ['connection' => $line, Apis::setting('to') => 'U1', Apis::setting('messages') => '[{"type": "text", "text": "Hi"}]'])->status);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/message/push') && $request->hasHeader('Authorization', 'Bearer line-t') && $request['messages'] === [['type' => 'text', 'text' => 'Hi']]);

        $this->assertSame(NodeStatus::Succeeded, $this->step($user, 'whatsapp.api.send', ['connection' => $wa, Apis::setting('to') => '66812345678', Apis::setting('type') => 'text', Apis::setting('text') => '{"body": "Hi"}'])->status);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/PN1/messages') && $request['messaging_product'] === 'whatsapp' && $request['text'] === ['body' => 'Hi']);

        $this->assertSame('PAGE1_9', $this->step($user, 'facebook.api.feed_post', ['connection' => $fb, Apis::setting('message') => 'Open today'])->output['body']['id']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/PAGE1/feed') && $request->hasHeader('Authorization', 'Bearer fb-t'));
    }

    public function test_a_get_carries_its_query_and_an_api_its_own_token_and_path_parts()
    {
        Http::fake([
            'gateway.api.bot.or.th/financial-institutions-holidays/*' => Http::response(['result' => ['data' => []]]),
            'api.slipok.com/api/line/apikey/branch-9/quota' => Http::response(['data' => ['quota' => 42]]),
        ]);
        $user = User::factory()->create();
        $bot = $this->connection($user, Services::BOT, [], ['rates_token' => 'rates-t', 'holidays_token' => 'hol-t']);
        $ok = $this->connection($user, Services::SLIPOK, ['branch_id' => 'branch-9'], ['api_key' => 'k']);

        $this->assertSame(NodeStatus::Succeeded, $this->step($user, 'bot.api.holidays', ['connection' => $bot, Apis::setting('year') => '2026'])->status);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'financial-institutions-holidays/?year=2026') && $request->hasHeader('Authorization', 'hol-t'));
        $this->assertSame(42, $this->step($user, 'slipok.api.quota', ['connection' => $ok])->output['body']['data']['quota']);
    }
}
