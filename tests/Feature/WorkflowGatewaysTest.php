<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Connections\ConnectionCheck;
use App\Support\Connections\Services;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\References;
use App\Support\Workflow\RunStatus;
use App\Support\Workflow\Steps\GbPrimePayCall;
use App\Support\Workflow\Steps\TwoC2PCall;
use App\Support\Workflow\Steps\TwoC2PCrypto;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * The payment gateways in workflows -- Opn Payments, 2C2P, GB Prime Pay:
 * each call a step that asks as the gateway's API documents it, and a
 * trigger on each gateway's word of a payment that believes only what is
 * signed, or what the gateway says when asked. The gateways are faked.
 */
class WorkflowGatewaysTest extends TestCase
{
    use RefreshDatabase;

    private const OPN = 'https://api.omise.co';

    private const C2P = 'https://sandbox-pgw.2c2p.com/payment/4.3';

    private const GB = 'https://api.globalprimepay.com';

    /** A PNG of one pixel: a QR's picture as a gateway serves it. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database', 'services.workflows.public_url' => 'https://hooks.example.test']);
        Http::preventStrayRequests();
    }

    private function node(string $key, string $type, array $config = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
    }

    private function edge(string $from, string $to): array
    {
        return ['id' => "{$from}.out.{$to}", 'source' => $from, 'sourceHandle' => 'out', 'target' => $to];
    }

    private function runChain(User $user, array $steps): WorkflowRun
    {
        $nodes = [$this->node('start', 'trigger.manual', ['payload' => '{}']), ...$steps];
        $edges = [];

        foreach (array_slice($nodes, 1) as $at => $node) {
            $edges[] = $this->edge($nodes[$at]['id'], $node['id']);
        }

        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $this->assertSame([], References::allProblems($workflow));
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        return $run->fresh();
    }

    private function step(WorkflowRun $run, string $key): WorkflowNodeRun
    {
        return $run->steps()->where('node_key', $key)->sole();
    }

    private function gave(WorkflowRun $run, string $key): array
    {
        $step = $this->step($run, $key);
        $this->assertSame(NodeStatus::Succeeded, $step->status, "{$key}: ".json_encode($step->error));

        return $step->output;
    }

    /** Publishes and turns on a workflow that a trigger starts, saying back what it was told. */
    private function listen(User $user, string $trigger, array $config): void
    {
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('told', $trigger, $config),
            $this->node('said', 'data.set', ['fields' => [
                ['name' => 'line', 'value' => '{{ trigger.text }}'], ['name' => 'ref', 'value' => '{{ trigger.ref1 }}'],
                ['name' => 'amount', 'value' => '{{ trigger.amount }}'], ['name' => 'paid', 'value' => '{{ trigger.paid }}'], ['name' => 'test', 'value' => '{{ trigger.test }}'],
            ]]),
        ], [$this->edge('told', 'said')])->create();
        $this->actingAs($user)->postJson(route('workflows.publish', $workflow), ['revision' => $workflow->revision])->assertOk();
        $this->actingAs($user)->patchJson(route('workflows.enable', $workflow), ['enabled' => true])->assertOk();
    }

    private function connection(User $user, string $service, array $settings, array $secrets): Connection
    {
        return Connection::factory()->for($user)->create(['name' => $service, 'service' => $service, 'settings' => $settings, 'secrets' => $secrets]);
    }

    /**
     * @return array<string, mixed>
     */
    private function opnCharge(array $more = []): array
    {
        return [
            'object' => 'charge', 'id' => 'chrg_test_1', 'livemode' => false, 'amount' => 15050, 'currency' => 'thb', 'status' => 'pending', 'paid' => false,
            'refunded_amount' => 0, 'authorize_uri' => 'https://pay.omise.co/payments/pay2_test_1/authorize', 'metadata' => ['reference' => 'ORDER1'],
            'source' => ['object' => 'source', 'type' => 'promptpay', 'scannable_code' => ['object' => 'barcode', 'type' => 'qr', 'image' => ['download_uri' => self::OPN.'/charges/chrg_test_1/documents/docu_test_1/downloads/AB12']]],
            'created_at' => '2026-10-21T02:00:00Z', ...$more,
        ];
    }

    // --- Opn Payments ---

    public function test_each_opn_call_asks_as_its_api_documents_it()
    {
        $user = User::factory()->create();
        $opn = $this->connection($user, Services::OPN, [], ['secret_key' => 'skey_test_abc']);
        Http::fake(function (Request $request) {
            $path = str_replace(self::OPN, '', (string) strtok($request->url(), '?'));

            return match ($request->method().' '.$path) {
                'POST /charges' => Http::response($this->opnCharge()),
                'GET /charges/chrg_test_1/documents/docu_test_1/downloads/AB12' => Http::response(base64_decode(self::PNG), 200, ['Content-Type' => 'image/png']),
                'GET /charges/chrg_test_2' => Http::response($this->opnCharge(['id' => 'chrg_test_2', 'status' => 'successful', 'paid' => true, 'refunded_amount' => 5000, 'source' => null, 'card' => ['brand' => 'Visa']])),
                'POST /charges/chrg_test_2/refunds' => Http::response(['object' => 'refund', 'id' => 'rfnd_test_1', 'amount' => 10050, 'charge' => 'chrg_test_2', 'voided' => true, 'status' => 'closed', 'livemode' => false]),
                'POST /charges/chrg_test_1/mark_as_paid' => Http::response($this->opnCharge(['status' => 'successful', 'paid' => true])),
                'POST /links' => Http::response(['object' => 'link', 'id' => 'link_test_1', 'payment_uri' => 'https://pay.omise.co/links/link_test_1', 'amount' => 25000, 'multiple' => true, 'livemode' => false]),
                'POST /schedules' => Http::response(['object' => 'schedule', 'id' => 'schd_test_1', 'status' => 'running', 'active' => true, 'in_words' => 'Every 1 month(s) on the 1st and 15th', 'charge' => ['amount' => 99000, 'customer' => 'cust_test_1'], 'next_occurrences_on' => ['2026-11-01', '2026-11-15'], 'start_on' => '2026-10-21', 'end_on' => '2027-10-21', 'livemode' => false]),
                default => Http::response(['object' => 'error', 'code' => 'not_found', 'message' => 'not found'], 404),
            };
        });
        $on = fn (array $settings) => ['connection' => $opn->ref_id, ...$settings];

        $run = $this->runChain($user, [
            $this->node('qr', 'opn.charge_create', $on(['method' => 'promptpay', 'amount' => '150.50', 'reference' => 'ORDER1', 'minutes' => 30, 'folder' => 'Payments/QR'])),
            $this->node('back', 'opn.refund_create', $on(['charge' => 'chrg_test_2'])),
            $this->node('mark', 'opn.mark', $on(['charge' => '{{ node("qr").id }}', 'as' => 'paid'])),
            $this->node('link', 'opn.link_create', $on(['title' => 'Khao soi for two', 'amount' => '250', 'multiple' => 'yes'])),
            $this->node('rent', 'opn.schedule_create', $on(['customer' => 'cust_test_1', 'amount' => '990', 'every' => 1, 'period' => 'month', 'on' => '1, 15', 'start' => '2026-10-21', 'end' => '2027-10-21'])),
        ]);
        $this->assertSame(RunStatus::Succeeded, $run->status);

        // The QR: a PromptPay source in satang, its picture kept, the payment marked as a test one
        $qr = $this->gave($run, 'qr');
        $this->assertSame(['chrg_test_1', 'pending', false, 150.5, 'promptpay', 'ORDER1', true, 'QR ORDER1.png'], [$qr['id'], $qr['status'], $qr['paid'], $qr['amount'], $qr['method'], $qr['reference'], $qr['test'], $qr['file']['name']]);
        Http::assertSent(function (Request $request) {
            parse_str($request->body(), $form);

            return $request->url() === self::OPN.'/charges' && $request->hasHeader('Authorization', 'Basic '.base64_encode('skey_test_abc:')) && $request->hasHeader('Omise-Version', '2019-05-29')
                && $form['amount'] === '15050' && $form['currency'] === 'thb' && $form['source'] === ['type' => 'promptpay', 'amount' => '15050', 'currency' => 'thb', 'qr_settings' => ['image_type' => 'png']]
                && $form['metadata'] === ['reference' => 'ORDER1'] && isset($form['expires_at']);
        });

        // A refund with no amount gives back what is left: 150.50 less the 50 given back already
        $this->assertSame(['rfnd_test_1', 100.5, true], [$this->gave($run, 'back')['id'], $this->gave($run, 'back')['amount'], $this->gave($run, 'back')['voided']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/charges/chrg_test_2/refunds') && str_contains($request->body(), 'amount=10050'));

        $this->assertTrue($this->gave($run, 'mark')['paid']);
        $this->assertSame(['https://pay.omise.co/links/link_test_1', 250.0, true], [$this->gave($run, 'link')['url'], (float) $this->gave($run, 'link')['amount'], $this->gave($run, 'link')['multiple']]);
        $this->assertSame(['schd_test_1', true, 990, ['2026-11-01', '2026-11-15']], [$this->gave($run, 'rent')['id'], $this->gave($run, 'rent')['active'], $this->gave($run, 'rent')['amount'], $this->gave($run, 'rent')['next']]);
        Http::assertSent(function (Request $request) {
            parse_str($request->body(), $form);

            return str_ends_with($request->url(), '/schedules') && $form['every'] === '1' && $form['period'] === 'month' && $form['on'] === ['days_of_month' => ['1', '15']]
                && $form['charge'] === ['customer' => 'cust_test_1', 'amount' => '99000', 'currency' => 'thb'] && $form['end_date'] === '2027-10-21';
        });
    }

    public function test_opn_says_plainly_what_it_cannot_do()
    {
        $user = User::factory()->create();
        $live = $this->connection($user, Services::OPN, [], ['secret_key' => 'skey_live_abc']);
        Http::fake([self::OPN.'/*' => Http::response(['object' => 'error', 'code' => 'invalid_amount', 'message' => 'amount must be at least 2000'], 400)]);
        $error = fn (string $type, array $settings) => $this->step($this->runChain($user, [$this->node('x', $type, ['connection' => $live->ref_id, ...$settings])]), 'x')->error['message'] ?? null;

        $this->assertStringContainsString('Only a test payment can be marked', $error('opn.mark', ['charge' => 'chrg_1', 'as' => 'paid']));
        $this->assertStringContainsString('20 baht or more', $error('opn.charge_create', ['method' => 'promptpay', 'amount' => '5']));
        $this->assertStringContainsString('page to come back to', $error('opn.charge_create', ['method' => 'rabbit_linepay', 'amount' => '50']));
        $this->assertStringContainsString('10 digits', $error('opn.charge_create', ['method' => 'truemoney', 'amount' => '50', 'phone' => '12', 'back' => 'https://x.example']));
        $this->assertSame('Opn said: amount must be at least 2000', $error('opn.charge_create', ['method' => 'promptpay', 'amount' => '50']));
        Http::assertNotSent(fn (Request $request) => str_contains($request->url(), 'mark_as'));
    }

    public function test_opn_starts_a_run_on_a_paid_payment_it_signed_or_that_it_says_is_so()
    {
        $user = User::factory()->create();
        $signed = $this->connection($user, Services::OPN, [], ['secret_key' => 'skey_test_abc', 'webhook_secret' => base64_encode('whsec-raw')]);
        $unsigned = $this->connection($user, Services::OPN, [], ['secret_key' => 'skey_test_def']);
        $this->listen($user, 'trigger.opn', ['connection' => $signed->ref_id, 'on' => 'paid']);
        $this->listen($user, 'trigger.opn', ['connection' => $unsigned->ref_id, 'on' => 'failed']);
        $event = fn (string $id, array $charge) => ['object' => 'event', 'id' => $id, 'key' => 'charge.complete', 'livemode' => false, 'data' => $this->opnCharge($charge)];
        $send = function (Connection $to, array $event, ?string $secret = null) {
            $body = json_encode($event);
            $at = (string) time();
            $headers = ['CONTENT_TYPE' => 'application/json'];

            if ($secret !== null) {
                $headers += ['HTTP_OMISE_SIGNATURE' => 'old,'.hash_hmac('sha256', "{$at}.{$body}", $secret), 'HTTP_OMISE_SIGNATURE_TIMESTAMP' => $at];
            }

            return $this->call('POST', route('hooks.opn', $to->ref_id), [], [], [], $headers, $body);
        };
        // Unsigned, the event is asked of Opn: it says the payment failed, whatever was sent
        Http::fake([self::OPN.'/events/evnt_test_9' => Http::response($event('evnt_test_9', ['status' => 'failed', 'failure_message' => 'payment cancelled'])), self::OPN.'/*' => Http::response(['object' => 'error', 'code' => 'not_found', 'message' => 'not found'], 404)]);

        $send($signed, $event('evnt_test_1', ['status' => 'successful', 'paid' => true]), 'wrong')->assertForbidden();
        $send($signed, $event('evnt_test_2', ['status' => 'successful', 'paid' => true]), 'whsec-raw')->assertOk();
        $send($signed, $event('evnt_test_2', ['status' => 'successful', 'paid' => true]), 'whsec-raw')->assertOk();
        // A pending one starts no "paid" trigger
        $send($signed, $event('evnt_test_3', []), 'whsec-raw')->assertOk();
        $send($unsigned, $event('evnt_test_9', ['status' => 'successful', 'paid' => true]))->assertOk();
        $send($unsigned, $event('evnt_test_8', ['status' => 'successful', 'paid' => true]))->assertForbidden();
        $this->work();

        $runs = WorkflowRun::orderBy('id')->get();
        $this->assertCount(2, $runs);
        $this->assertSame(['line' => 'A payment of 150.50 baht came in to Opn, reference ORDER1 (test)', 'ref' => 'ORDER1', 'amount' => 150.5, 'paid' => true, 'test' => true], $this->gave($runs[0], 'said'));
        $this->assertSame(['line' => 'A payment of 150.50 baht on Opn is failed, reference ORDER1 (test)', 'ref' => 'ORDER1', 'amount' => 150.5, 'paid' => false, 'test' => true], $this->gave($runs[1], 'said'));
    }

    // --- 2C2P ---

    /**
     * @return array{Connection, \OpenSSLAsymmetricKey, string}
     */
    private function c2p(User $user): array
    {
        $ours = openssl_pkey_new(['private_key_bits' => 2048]);
        openssl_pkey_export($ours, $ourPem);
        $theirs = openssl_pkey_new(['private_key_bits' => 2048]);
        $theirCert = openssl_csr_sign(openssl_csr_new(['commonName' => '2c2p-test'], $theirs), null, $theirs, 2);
        openssl_x509_export($theirCert, $theirCertPem);

        return [$this->connection($user, Services::TWOC2P, ['env' => 'sandbox', 'merchant_id' => 'JT04'], [
            'secret_key' => 'C2P-SECRET', 'private_key' => $ourPem, 'their_certificate' => $theirCertPem,
        ]), $theirs, openssl_pkey_get_details($ours)['key']];
    }

    public function test_each_2c2p_call_is_signed_as_its_api_takes_it()
    {
        $user = User::factory()->create();
        [$c2p, $theirKey, $ourPublic] = $this->c2p($user);
        openssl_pkey_export($theirKey, $theirPem);
        $maintained = [];
        Http::fake(function (Request $request) use ($theirKey, $theirPem, $ourPublic, &$maintained) {
            if (str_contains($request->url(), 'PaymentAction')) {
                // As 2C2P: the merchant's signature checked, the request decrypted, the answer sealed back
                $jwe = TwoC2PCrypto::verified($request->body(), $ourPublic);
                $parts = explode('.', (string) $jwe);
                openssl_private_decrypt(TwoC2PCrypto::raw($parts[1]), $cek, $theirKey, OPENSSL_PKCS1_OAEP_PADDING);
                $xml = simplexml_load_string((string) openssl_decrypt(TwoC2PCrypto::raw($parts[3]), 'aes-256-gcm', $cek, OPENSSL_RAW_DATA, TwoC2PCrypto::raw($parts[2]), TwoC2PCrypto::raw($parts[4]), $parts[0]));
                $maintained[] = [$xml->getName(), (string) $xml->processType, (string) ($xml->recurringStatus ?? '')];
                $answer = $xml->getName() === 'PaymentProcessRequest'
                    ? '<PaymentProcessResponse><respCode>00</respCode><status>RF</status><amount>150.00</amount><refundReferenceNo>RF123</refundReferenceNo></PaymentProcessResponse>'
                    : '<RecurringMaintenanceResponse><respCode>00</respCode><amount>000000099000</amount></RecurringMaintenanceResponse>';

                return Http::response(TwoC2PCrypto::seal($answer, $ourPublic, $theirPem));
            }

            $path = str_replace(self::C2P, '', $request->url());
            $claims = $path === '/payment' ? null : TwoC2PCrypto::claims($request['payload'], 'C2P-SECRET');
            $signed = fn (array $answer) => Http::response(['payload' => TwoC2PCrypto::jwt($answer, 'C2P-SECRET')]);

            return match ($path) {
                '/paymentToken' => $claims === null ? Http::response(['respCode' => '9042', 'respDesc' => 'Hash value mismatch']) : $signed(['webPaymentUrl' => 'https://sandbox-pgw-ui.2c2p.com/payment/4.3/#/token/T1', 'paymentToken' => 'T1', 'respCode' => '0000', 'respDesc' => 'Success']),
                '/payment' => Http::response(['channelCode' => 'PPQR', 'type' => 'RAW', 'data' => '00020101021230570016A000000677010112', 'respCode' => '1005', 'respDesc' => 'Pending for user scan QR.']),
                '/paymentInquiry' => $signed(['merchantID' => 'JT04', 'invoiceNo' => $claims['invoiceNo'], 'amount' => 150, 'currencyCode' => 'THB', 'transactionDateTime' => '20261021093000', 'channelCode' => 'PPQR', 'userDefined1' => 'ORDER1', 'respCode' => '0000', 'respDesc' => 'Success']),
                default => Http::response(['respCode' => '9004'], 400),
            };
        });
        $on = fn (array $settings) => ['connection' => $c2p->ref_id, ...$settings];

        $run = $this->runChain($user, [
            $this->node('page', 'twoc2p.page_create', $on(['amount' => '150', 'invoice' => 'INV-001', 'channels' => 'CC, QR', 'back' => 'https://shop.example/thanks', 'metadata' => [['name' => 'order', 'value' => 'ORDER1']]])),
            $this->node('qr', 'twoc2p.pay_create', $on(['channel' => 'PPQR', 'amount' => '150', 'invoice' => 'INV002'])),
            $this->node('read', 'twoc2p.payment', $on(['invoice' => 'INV002'])),
            $this->node('back', 'twoc2p.refund_create', $on(['invoice' => 'INV002'])),
            $this->node('stop', 'twoc2p.recurring_stop', $on(['recurring' => 'R0001'])),
        ]);
        $this->assertSame(RunStatus::Succeeded, $run->status);

        $page = $this->gave($run, 'page');
        $this->assertSame(['https://sandbox-pgw-ui.2c2p.com/payment/4.3/#/token/T1', 'INV001', 150.0, true], [$page['url'], $page['invoice'], (float) $page['amount'], $page['test']]);
        Http::assertSent(function (Request $request) use ($c2p) {
            $claims = str_ends_with($request->url(), '/paymentToken') ? TwoC2PCrypto::claims($request['payload'], 'C2P-SECRET') : null;

            return $claims !== null && $claims['invoiceNo'] === 'INV001' && $claims['merchantID'] === 'JT04' && $claims['amount'] == 150 && $claims['currencyCode'] === 'THB'
                && $claims['paymentChannel'] === ['CC', 'QR'] && $claims['userDefined1'] === 'ORDER1' && $claims['backendReturnUrl'] === TwoC2PCall::hookUrl($c2p);
        });

        $qr = $this->gave($run, 'qr');
        $this->assertSame(['00020101021230570016A000000677010112', 'QR INV002.png', null], [$qr['qr'], $qr['file']['name'], $qr['url']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/payment') && $request['paymentToken'] === 'T1' && $request['payment']['code']['channelCode'] === 'PPQR' && $request['payment']['data']['qrType'] === 'RAW');

        $read = $this->gave($run, 'read');
        $this->assertSame([true, 'paid', 150, '2026-10-21T09:30:00+07:00', ['ORDER1']], [$read['paid'], $read['status'], $read['amount'], $read['paid_at'], $read['user_defined']]);

        // Refund and stop: encrypted to 2C2P's key and signed with the merchant's -- the stop asks first, then changes
        $this->assertSame(['refunded', 'RF123'], [$this->gave($run, 'back')['status'], $this->gave($run, 'back')['refund_reference']]);
        $this->assertTrue($this->gave($run, 'stop')['stopped']);
        $this->assertSame([['PaymentProcessRequest', 'R', ''], ['RecurringMaintenanceRequest', 'I', ''], ['RecurringMaintenanceRequest', 'U', 'N']], $maintained);
    }

    public function test_2c2p_starts_a_run_only_on_what_it_signed()
    {
        $user = User::factory()->create();
        [$c2p] = $this->c2p($user);
        $this->listen($user, 'trigger.twoc2p', ['connection' => $c2p->ref_id, 'on' => 'paid']);
        $told = fn (string $code, string $secret = 'C2P-SECRET') => ['payload' => TwoC2PCrypto::jwt(['merchantID' => 'JT04', 'invoiceNo' => 'INV002', 'amount' => '150.00', 'currencyCode' => 'THB', 'transactionDateTime' => '20261021093000', 'channelCode' => 'PPQR', 'userDefined1' => 'ORDER1', 'respCode' => $code, 'respDesc' => 'x'], $secret)];
        $at = fn (string $token) => route('hooks.twoc2p', [$c2p->ref_id, $token]);

        $this->postJson($at(str_repeat('a', 32)), $told('0000'))->assertForbidden();
        $this->postJson($at(TwoC2PCall::hookToken($c2p)), $told('0000', 'not-the-key'))->assertForbidden();
        // Pending first, then paid: only paid starts it, and once
        $this->postJson($at(TwoC2PCall::hookToken($c2p)), $told('0001'))->assertOk();
        $this->postJson($at(TwoC2PCall::hookToken($c2p)), $told('0000'))->assertOk();
        $this->postJson($at(TwoC2PCall::hookToken($c2p)), $told('0000'))->assertOk();
        $this->work();

        $this->assertSame(['line' => 'A payment of 150 baht came in to 2C2P, reference ORDER1 (test)', 'ref' => 'ORDER1', 'amount' => 150, 'paid' => true, 'test' => true], $this->gave(WorkflowRun::sole(), 'said'));
    }

    // --- GB Prime Pay ---

    public function test_each_gb_prime_pay_call_asks_as_its_api_documents_it()
    {
        $user = User::factory()->create();
        $gb = $this->connection($user, Services::GBPRIMEPAY, ['env' => 'sandbox'], ['public_key' => 'pub', 'secret_key' => 'sec', 'token' => 'tok']);
        Http::fake(function (Request $request) {
            $path = str_replace(self::GB, '', $request->url());

            return match ($path) {
                '/v3/qrcode/text' => Http::response(['referenceNo' => 'ORDER1', 'qrcode' => '00020101021230830016A000000677010112', 'resultCode' => '00', 'gbpReferenceNo' => 'gbp001']),
                '/v2/linepay' => Http::response('', 302, ['Location' => 'https://line.example/pay?t=1']),
                'https://line.example/pay?t=1' => Http::response('<html>LINE Pay</html>'),
                '/v1/check_status_txn' => Http::response(['resultCode' => '00', 'txn' => ['amount' => '150.00', 'referenceNo' => 'ORDER1', 'gbpReferenceNo' => 'gbp001', 'status' => 'S', 'customerName' => 'Somchai']]),
                '/unified/authToken/create' => Http::response(['resultCode' => '00', 'authToken' => 'AT1', 'expireIn' => 300]),
                '/unified/transaction' => Http::response(['resultCode' => '00', 'resultMessage' => 'Success', 'gbpReferenceNo' => 'gbp001', 'referenceNo' => 'ORDER1', 'refundReferenceNo' => 'R1']),
                '/v2/recurring' => Http::response(['resultCode' => '00', 'referenceNo' => 'SUB1', 'recurringNo' => '201711281000001']),
                default => Http::response('', 404),
            };
        });
        $on = fn (array $settings) => ['connection' => $gb->ref_id, ...$settings];

        $run = $this->runChain($user, [
            $this->node('qr', 'gbprimepay.qr_create', $on(['amount' => '150', 'reference' => 'ORDER1', 'detail' => 'Khao soi'])),
            $this->node('line', 'gbprimepay.wallet_create', $on(['wallet' => 'linepay', 'amount' => '150', 'reference' => 'ORDER2', 'back' => 'https://shop.example/thanks'])),
            $this->node('paid', 'gbprimepay.status', $on(['reference' => 'ORDER1'])),
            $this->node('back', 'gbprimepay.refund_create', $on(['reference' => 'ORDER1'])),
            $this->node('sub', 'gbprimepay.recurring_create', $on(['amount' => '990', 'reference' => 'SUB1', 'card' => 'card-token', 'every' => 'M', 'day' => 5])),
        ]);
        $this->assertSame(RunStatus::Succeeded, $run->status);

        $this->assertSame(['00020101021230830016A000000677010112', 'QR ORDER1.png', 'gbp001'], [$this->gave($run, 'qr')['qr'], $this->gave($run, 'qr')['file']['name'], $this->gave($run, 'qr')['gbp_reference']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v3/qrcode/text') && $request['token'] === 'tok' && $request['amount'] === '150.00'
            && $request['referenceNo'] === 'ORDER1' && $request['backgroundUrl'] === GbPrimePayCall::hookUrl(Connection::where('service', Services::GBPRIMEPAY)->sole()));

        // A wallet: the form signed with the secret key, and the page it leads to
        $this->assertSame('https://line.example/pay?t=1', $this->gave($run, 'line')['url']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v2/linepay') && $request['publicKey'] === 'pub'
            && $request['checksum'] === hash_hmac('sha256', '150.00ORDER2https://shop.example/thanks'.$request['backgroundUrl'], 'sec'));

        $this->assertSame([true, 'paid', 150, 'Somchai'], [$this->gave($run, 'paid')['paid'], $this->gave($run, 'paid')['status'], $this->gave($run, 'paid')['amount'], $this->gave($run, 'paid')['name']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v1/check_status_txn') && $request->hasHeader('Authorization', 'Basic '.base64_encode('sec:')));

        // The refund: found first, then given back through the Unified API with its token
        $this->assertSame(['R1', 150], [$this->gave($run, 'back')['refund_reference'], $this->gave($run, 'back')['amount']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/unified/transaction') && $request->hasHeader('Authorization', 'AT1')
            && $request['apiType'] === 'PR' && $request['refundTransactionRequest']['gbpReferenceNo'] === 'gbp001' && $request['refundTransactionRequest']['refundAmount'] == 150);

        $this->assertSame('201711281000001', $this->gave($run, 'sub')['recurring']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v2/recurring') && $request['processType'] === 'I' && $request['recurringInterval'] === 'M'
            && $request['recurringPeriod'] === '05' && $request['cardToken'] === 'card-token' && $request['recurringAmount'] == 990);
    }

    public function test_gb_prime_pay_starts_a_run_only_on_a_payment_it_says_is_paid()
    {
        $user = User::factory()->create();
        $gb = $this->connection($user, Services::GBPRIMEPAY, ['env' => 'sandbox'], ['public_key' => 'pub', 'secret_key' => 'sec', 'token' => 'tok']);
        $this->listen($user, 'trigger.gbprimepay', ['connection' => $gb->ref_id, 'on' => 'paid']);
        Http::fake([self::GB.'/v1/check_status_txn' => Http::response(['resultCode' => '00', 'txn' => ['amount' => '150.00', 'referenceNo' => 'ORDER1', 'gbpReferenceNo' => 'gbp001', 'status' => 'S', 'customerName' => 'Somchai']])]);
        $at = fn (string $token) => route('hooks.gbprimepay', [$gb->ref_id, $token]);
        $told = ['resultCode' => '00', 'amount' => '150.00', 'referenceNo' => 'ORDER1', 'gbpReferenceNo' => 'gbp001', 'currencyCode' => '764', 'paymentType' => 'Q', 'retryFlag' => 'N'];

        $this->postJson($at(str_repeat('b', 32)), $told)->assertForbidden();
        // Told a different amount than GB Prime Pay has: nothing
        $this->post($at(GbPrimePayCall::hookToken($gb)), [...$told, 'amount' => '1.00'])->assertOk();
        // As JSON, and again as a form: once
        $this->postJson($at(GbPrimePayCall::hookToken($gb)), $told)->assertOk()->assertSee('ok');
        $this->post($at(GbPrimePayCall::hookToken($gb)), [...$told, 'retryFlag' => 'Y'])->assertOk();
        $this->work();

        $this->assertSame(['line' => 'A payment of 150 baht came in to GB Prime Pay from Somchai, reference ORDER1 (test)', 'ref' => 'ORDER1', 'amount' => 150, 'paid' => true, 'test' => true], $this->gave(WorkflowRun::sole(), 'said'));
    }

    public function test_each_gateway_connection_is_tried_and_says_whether_it_is_a_test_one()
    {
        $user = User::factory()->create();
        $opn = $this->connection($user, Services::OPN, [], ['secret_key' => 'skey_test_abc']);
        $gb = $this->connection($user, Services::GBPRIMEPAY, ['env' => 'production'], ['public_key' => 'pub', 'secret_key' => 'bad', 'token' => 'tok']);
        [$c2p] = $this->c2p($user);
        Http::fake([
            self::OPN.'/account' => Http::response(['object' => 'account', 'id' => 'acct_test_1']),
            'api.gbprimepay.com/*' => Http::response(['resultCode' => '90', 'resultMessage' => 'Unauthorized'], 401),
            self::C2P.'/paymentInquiry' => Http::response(['payload' => TwoC2PCrypto::jwt(['respCode' => '2002', 'respDesc' => 'Not found'], 'C2P-SECRET')]),
        ]);
        $check = app(ConnectionCheck::class);

        $this->assertSame(['ok' => true, 'message' => 'Works: in test mode, so nothing is really paid.'], $check->run($opn));
        $this->assertSame(['ok' => true, 'message' => 'Works: in test mode, so nothing is really paid.'], $check->run($c2p));
        $this->assertFalse($check->run($gb)['ok']);

        $this->actingAs($user)->get(route('connections.index'))->assertOk()->assertInertia(fn ($page) => $page->where('connections', fn ($all) => collect($all)->contains(fn ($one) => ($one['hook']['url'] ?? null) === 'https://hooks.example.test/hooks/opn/'.$opn->ref_id)
            && collect($all)->contains(fn ($one) => ($one['hook']['url'] ?? null) === GbPrimePayCall::hookUrl($gb))));
    }
}
