<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Connections\Services;
use App\Support\Workflow\Api\Apis;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\Steps\TwoC2PCrypto;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The pure steps of the payment gateways, SCB, Bangkok Bank, Stripe,
 * GitHub, SerpApi, Tavily and PromptX: one step, one call, signed in as the
 * service's friendlier steps sign in -- what each service does its own way
 * (a JWT round the body, a signature of it, a token first, a key in the
 * address, the project filled in) checked against the faked service.
 */
class WorkflowPureServicesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
    }

    /**
     * One pure step run, with its fields as the API names them.
     *
     * @param  array<string, mixed>  $fields
     */
    private function pure(User $user, Connection $connection, string $type, array $fields = [], string $more = ''): WorkflowNodeRun
    {
        $settings = ['connection' => $connection->ref_id, 'more' => $more, 'unsure' => 'ask'];

        foreach ($fields as $name => $value) {
            $settings[Apis::setting($name)] = $value;
        }

        $workflow = Workflow::factory()->for($user)->steps([
            ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']],
            ['id' => 'api', 'key' => 'api', 'type' => $type, 'position' => ['x' => 300, 'y' => 0], 'config' => $settings],
        ], [['id' => 'start.out.api', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'api']])->create();
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        return $run->fresh()->steps()->where('node_key', 'api')->sole();
    }

    private function body(WorkflowNodeRun $step): array
    {
        $this->assertSame(NodeStatus::Succeeded, $step->status, json_encode($step->error));

        return $step->output['body'];
    }

    /**
     * @return array<string, mixed>
     */
    private function asked(Request $request): array
    {
        parse_str((string) parse_url($request->url(), PHP_URL_QUERY), $query);

        return $query;
    }

    private function connection(User $user, string $service, array $settings, array $secrets): Connection
    {
        return Connection::factory()->for($user)->create(['name' => $service, 'service' => $service, 'settings' => $settings, 'secrets' => $secrets]);
    }

    public function test_each_service_has_its_calls_as_steps_in_its_group()
    {
        foreach (['opn' => 30, 'twoc2p' => 5, 'gbprimepay' => 8, 'scb' => 15, 'bbl' => 7, 'stripe' => 50, 'github' => 30, 'serpapi' => 4, 'tavily' => 5, 'promptx' => 20] as $service => $least) {
            $endpoints = Apis::all()[$service]->endpoints();
            $this->assertGreaterThanOrEqual($least, count($endpoints), $service);
            // Each linked to its docs
            $this->assertTrue(collect($endpoints)->every(fn (array $one) => str_starts_with($one['docs'] ?? '', 'https://')), $service);
        }
    }

    public function test_opn_and_stripe_calls_are_forms_with_their_parts_nested()
    {
        $user = User::factory()->create();
        $opn = $this->connection($user, Services::OPN, [], ['secret_key' => 'skey_test_abc']);
        $stripe = Connection::factory()->stripe()->for($user)->create();
        Http::fake([
            'api.omise.co/schedules' => Http::response(['object' => 'schedule', 'id' => 'schd_test_1']),
            'api.stripe.com/v1/checkout/sessions' => Http::response(['id' => 'cs_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_1']),
        ]);

        $this->assertSame('schd_test_1', $this->body($this->pure($user, $opn, 'opn.api.schedule_create', [
            'every' => '1', 'period' => 'month', 'on.days_of_month' => '1, 15', 'start_date' => '2026-11-01', 'end_date' => '2027-10-31',
            'charge.customer' => 'cust_test_1', 'charge.amount' => '99000', 'charge.currency' => 'thb',
        ]))['id']);
        Http::assertSent(function (Request $request) {
            parse_str($request->body(), $form);

            return str_ends_with($request->url(), '/schedules') && $request->hasHeader('Authorization', 'Basic '.base64_encode('skey_test_abc:'))
                && $form['on'] === ['days_of_month' => ['1', '15']] && $form['charge'] === ['customer' => 'cust_test_1', 'amount' => '99000', 'currency' => 'thb'];
        });

        $this->assertSame('cs_1', $this->body($this->pure($user, $stripe, 'stripe.api.checkout_create', [
            'mode' => 'payment', 'line_items' => '[{"price": "price_1", "quantity": 2}]', 'success_url' => 'https://shop.example/thanks',
        ], '{"metadata": {"order": "1234"}}'))['id']);
        Http::assertSent(function (Request $request) {
            parse_str($request->body(), $form);

            return str_ends_with($request->url(), '/checkout/sessions') && $request->hasHeader('Authorization', 'Bearer sk_test_key')
                && $form['line_items'] === [['price' => 'price_1', 'quantity' => '2']] && $form['metadata'] === ['order' => '1234'];
        });
    }

    public function test_2c2p_wraps_its_signed_calls_and_opens_their_answers()
    {
        $user = User::factory()->create();
        $c2p = $this->connection($user, Services::TWOC2P, ['env' => 'sandbox', 'merchant_id' => 'JT04'], ['secret_key' => 'C2P-SECRET']);
        Http::fake(['sandbox-pgw.2c2p.com/payment/4.3/paymentToken' => function (Request $request) {
            // What was sent: the body as the middleware made it (the request's data is what the step gave)
            $claims = TwoC2PCrypto::claims((string) json_decode($request->body(), true)['payload'], 'C2P-SECRET');

            return Http::response(['payload' => TwoC2PCrypto::jwt(['webPaymentUrl' => 'https://pay.example/'.$claims['invoiceNo'], 'merchant' => $claims['merchantID'], 'respCode' => '0000', 'respDesc' => 'Success'], 'C2P-SECRET')]);
        }, 'sandbox-pgw.2c2p.com/payment/4.3/payment' => Http::response(['respCode' => '9041', 'respDesc' => 'Payment token already used'])]);

        // Sent as a JWT with the merchant filled in; read back as plain fields
        $this->assertSame(['webPaymentUrl' => 'https://pay.example/INV1', 'merchant' => 'JT04', 'respCode' => '0000', 'respDesc' => 'Success'], $this->body($this->pure($user, $c2p, 'twoc2p.api.payment_token', [
            'invoiceNo' => 'INV1', 'description' => 'Khao soi', 'amount' => '150', 'paymentChannel' => 'CC, QR',
        ])));
        // A refusal in a 200 is a failure, said as 2C2P said it
        $this->assertStringContainsString('9041 Payment token already used', $this->pure($user, $c2p, 'twoc2p.api.do_payment', ['paymentToken' => 'T1', 'payment.code.channelCode' => 'PPQR'])->error['message']);
    }

    public function test_bangkok_bank_signs_each_body_as_it_is_sent()
    {
        $user = User::factory()->create();
        $key = openssl_pkey_new(['private_key_bits' => 2048]);
        openssl_pkey_export($key, $pem);
        $bbl = $this->connection($user, Services::BBL, ['env' => 'sandbox', 'biller_id' => '010555604520701'], ['consumer_key' => 'k', 'consumer_secret' => 's', 'private_key' => $pem]);
        Http::fake([
            'api-sandbox.bangkokbank.com/oauth/accesstoken' => Http::response(['accessToken' => 'bbl-token', 'expiresIn' => '86399']),
            'api-sandbox.bangkokbank.com/biller/v1/payment-inquiry' => Http::response(['responseCode' => '000', 'responseMesg' => 'success', 'data' => ['statusCode' => '00']]),
        ]);

        $this->assertSame('00', $this->body($this->pure($user, $bbl, 'bbl.api.payment_inquiry', [
            'inquiryDate' => '2026-10-21', 'inquiryTime' => '10:00:00', 'amount' => '500.00', 'qrCodeId' => '114455', 'qrPromptpayInfo.reference1' => 'ORDER1',
        ], '{"qrPromptpayInfo": {"reference2": "B2"}}'))['data']['statusCode']);

        $public = openssl_pkey_get_details($key)['key'];
        Http::assertSent(function (Request $request) use ($public) {
            if (! str_ends_with($request->url(), '/payment-inquiry')) {
                return false;
            }

            [$head, $claims, $signature] = explode('.', $request->header('Signature')[0]);
            $sent = json_decode($request->body(), true);

            // The biller filled in, "More" merged, and the body as sent is what was signed
            return $request->hasHeader('Authorization', 'Bearer bbl-token') && $sent['qrPromptpayInfo'] === ['billerId' => '010555604520701', 'reference1' => 'ORDER1', 'reference2' => 'B2']
                && json_decode(TwoC2PCrypto::raw($claims), true) === $sent
                && openssl_verify("{$head}.{$claims}", TwoC2PCrypto::raw($signature), $public, OPENSSL_ALGO_SHA256) === 1;
        });
    }

    public function test_gb_prime_pay_signs_in_each_call_its_own_way()
    {
        $user = User::factory()->create();
        $gb = $this->connection($user, Services::GBPRIMEPAY, ['env' => 'sandbox'], ['public_key' => 'pub', 'secret_key' => 'sec', 'token' => 'tok']);
        Http::fake([
            'api.globalprimepay.com/v3/qrcode/text' => Http::response(['qrcode' => '000201', 'resultCode' => '00']),
            'api.globalprimepay.com/unified/authToken/create' => Http::response(['resultCode' => '00', 'authToken' => 'AT1']),
            'api.globalprimepay.com/unified/transaction' => Http::response(['resultCode' => '02', 'resultMessage' => 'Refund amount more than remaining']),
        ]);

        $this->assertSame('000201', $this->body($this->pure($user, $gb, 'gbprimepay.api.qr_text', ['amount' => '150.00', 'referenceNo' => 'ORDER1']))['qrcode']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v3/qrcode/text') && $request['token'] === 'tok' && ! $request->hasHeader('Authorization'));

        $this->assertStringContainsString('02 Refund amount more than remaining', $this->pure($user, $gb, 'gbprimepay.api.unified_pr', [
            'refundTransactionRequest.gbpReferenceNo' => 'gbp001', 'refundTransactionRequest.refundAmount' => '999',
        ])->error['message']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/unified/transaction') && $request->hasHeader('Authorization', 'AT1')
            && $request['apiType'] === 'PR' && $request['refundTransactionRequest'] === ['gbpReferenceNo' => 'gbp001', 'refundAmount' => 999]);
    }

    public function test_scb_github_serpapi_and_tavily_sign_in_as_their_steps_do()
    {
        $user = User::factory()->create();
        $scb = $this->connection($user, Services::SCB, ['env' => 'sandbox'], ['api_key' => 'scb-key', 'api_secret' => 'scb-secret']);
        Http::fake([
            'api-sandbox.partners.scb/partners/sandbox/v1/oauth/token' => Http::response(['status' => ['code' => 1000], 'data' => ['accessToken' => 'scb-token', 'expiresIn' => 1800]]),
            'api-sandbox.partners.scb/partners/sandbox/v3/deeplink/transactions' => Http::response(['status' => ['code' => 1000, 'description' => 'Deeplink successfully created'], 'data' => ['deeplinkUrl' => 'scbeasy://x']], 201),
            'api.github.com/repos/octo/hello/issues/7/comments' => Http::response(['id' => 99], 201),
            'api.github.com/repos/octo/hello/contents/docs/a.md*' => Http::response(['name' => 'a.md', 'path' => 'docs/a.md']),
            'serpapi.com/search.json*' => Http::response(['organic_results' => [['title' => 'Khao soi']]]),
            'api.tavily.com/search' => Http::response(['results' => []]),
        ]);

        $this->assertSame('scbeasy://x', $this->body($this->pure($user, $scb, 'scb.api.deeplink_create', ['channel' => 'scbeasy', 'transactionType' => 'PURCHASE', 'transactionSubType' => 'BP', 'billPayment.paymentAmount' => '150']))['data']['deeplinkUrl']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/deeplink/transactions') && $request->hasHeader('channel', 'scbeasy')
            && $request->hasHeader('resourceOwnerId', 'scb-key') && $request['transactionSubType'] === ['BP'] && $request['billPayment'] === ['paymentAmount' => 150]);

        $this->assertSame(99, $this->body($this->pure($user, Connection::factory()->github()->for($user)->create(), 'github.api.issue_comment_create', ['owner' => 'octo', 'repo' => 'hello', 'issue_number' => '7', 'body' => 'Fixed']))['id']);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'api.github.com') && $request->hasHeader('Authorization', 'Bearer ghp-token') && $request['body'] === 'Fixed');
        // A file's path keeps its slashes, each part of it encoded
        $this->assertSame('docs/a.md', $this->body($this->pure($user, Connection::where('service', Services::GITHUB)->sole(), 'github.api.file_get', ['owner' => 'octo', 'repo' => 'hello', 'path' => 'docs/a.md', 'ref' => 'main']))['path']);
        Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://api.github.com/repos/octo/hello/contents/docs/a.md?'));

        $this->assertSame('Khao soi', $this->body($this->pure($user, Connection::factory()->serpapi()->for($user)->create(), 'serpapi.api.search', ['engine' => 'google', 'q' => 'khao soi', 'gl' => 'th']))['organic_results'][0]['title']);
        Http::assertSent(fn (Request $request) => str_starts_with($request->url(), 'https://serpapi.com/search.json?') && ($this->asked($request)['engine'] ?? null) === 'google'
            && ($this->asked($request)['q'] ?? null) === 'khao soi' && filled($this->asked($request)['api_key'] ?? null));

        $this->body($this->pure($user, Connection::factory()->tavily()->for($user)->create(), 'tavily.api.search', ['query' => 'khao soi', 'max_results' => '3', 'include_domains' => 'wikipedia.org, bbc.com']));
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), 'api.tavily.com/search') && str_starts_with($request->header('Authorization')[0] ?? '', 'Bearer ')
            && $request['max_results'] === 3 && $request['include_domains'] === ['wikipedia.org', 'bbc.com']);
    }

    public function test_promptx_calls_go_in_the_accounts_usual_project()
    {
        $user = User::factory()->create();
        $promptx = Connection::factory()->promptx()->for($user)->create();
        Http::fake([
            '*/workflow-api/v1/get-user' => Http::response(['wfAuth' => ['accessToken' => 'flows-token', 'projectId' => 'proj1']]),
            'wf.promptxai.com/api/v1/flows*' => fn (Request $request) => Http::response($request->method() === 'GET' ? ['data' => [['id' => 'f1']]] : ['id' => 'f2', 'displayName' => $request['displayName']]),
        ]);

        $this->assertSame('f1', $this->body($this->pure($user, $promptx, 'promptx.api.flows_list', ['limit' => '5']))['data'][0]['id']);
        Http::assertSent(fn (Request $request) => $request->method() === 'GET' && str_contains($request->url(), '/flows?') && ($this->asked($request)['projectId'] ?? null) === 'proj1'
            && ($this->asked($request)['limit'] ?? null) === '5' && $request->hasHeader('Authorization', 'Bearer flows-token'));

        $this->assertSame('f2', $this->body($this->pure($user, $promptx, 'promptx.api.flow_create', ['displayName' => 'Orders']))['id']);
        Http::assertSent(fn (Request $request) => $request->method() === 'POST' && $request['projectId'] === 'proj1' && $request['displayName'] === 'Orders');
    }
}
