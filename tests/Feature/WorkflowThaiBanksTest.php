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
use App\Support\ThaiPay\SlipQr;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\References;
use App\Support\Workflow\RunStatus;
use App\Support\Workflow\Steps\ScbCall;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * SCB's and Bangkok Bank's APIs in workflows: each call a step that asks
 * as the bank's documents say -- SCB with its token and request id, Bangkok
 * Bank with its token and a JWT of the body signed by the merchant's key --
 * and a trigger on each bank's word that a payment came in. Neither has been
 * tried against the banks yet: these are their documented shapes, faked.
 */
class WorkflowThaiBanksTest extends TestCase
{
    use RefreshDatabase;

    private const SCB_API = 'https://api-sandbox.partners.scb/partners/sandbox';

    private const BBL_API = 'https://api-sandbox.bangkokbank.com';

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

    private function assertAllSucceeded(WorkflowRun $run): void
    {
        $failed = $run->steps()->where('status', '!=', NodeStatus::Succeeded->value)->first();
        $this->assertNull($failed, $failed ? "{$failed->node_key}: ".json_encode($failed->error) : '');
        $this->assertSame(RunStatus::Succeeded, $run->status);
    }

    private function scb(User $user): Connection
    {
        return Connection::factory()->for($user)->create([
            'name' => 'SCB', 'service' => Services::SCB,
            'settings' => ['env' => 'sandbox', 'biller_id' => '0105556107659 01', 'ref3_prefix' => 'ZYR', 'merchant_id' => 'M1', 'terminal_id' => 'T1'],
            'secrets' => ['api_key' => 'scb-key', 'api_secret' => 'scb-secret'],
        ]);
    }

    /**
     * @return array{Connection, \OpenSSLAsymmetricKey}
     */
    private function bbl(User $user): array
    {
        $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($key, $pem);

        return [Connection::factory()->for($user)->create([
            'name' => 'Bangkok Bank', 'service' => Services::BBL,
            'settings' => ['env' => 'sandbox', 'biller_id' => '010555604520701', 'merchant_name' => 'Abc Shop'],
            'secrets' => ['consumer_key' => 'bbl-key', 'consumer_secret' => 'bbl-secret', 'private_key' => $pem, 'notify_username' => 'bank', 'notify_password' => 'long-random'],
        ]), $key];
    }

    public function test_each_scb_call_is_a_step_that_asks_as_scb_documents_it()
    {
        $user = User::factory()->create();
        $scb = $this->scb($user);
        $record = [
            'transRef' => '201904227kAylzNUdnJ1z0w', 'sendingBank' => '014', 'receivingBank' => '014', 'transDate' => '20190422', 'transTime' => '14:04:35',
            'sender' => ['displayName' => 'Sandbox customer', 'name' => 'Sandbox customer', 'proxy' => ['type' => 'MSISDN', 'value' => '0812345678'], 'account' => ['type' => 'BANKAC', 'value' => '1234567890']],
            'receiver' => ['displayName' => 'Sandbox Shop', 'proxy' => ['type' => 'BILLERID', 'value' => '010555610765901'], 'account' => ['type' => 'BANKAC', 'value' => '0987654321']],
            'amount' => '500', 'paidLocalAmount' => '500', 'countryCode' => 'TH', 'ref1' => 'ORDER1',
        ];
        Http::fake(function (Request $request) use ($record) {
            $path = str_replace(self::SCB_API, '', (string) strtok($request->url(), '?'));
            $ok = fn (array $data) => Http::response(['status' => ['code' => 1000, 'description' => 'Success'], 'data' => $data]);

            return match ($request->method().' '.$path) {
                'POST /v1/oauth/token' => $ok(['accessToken' => 'scb-token', 'tokenType' => 'Bearer', 'expiresIn' => 1800]),
                'GET /v1/payment/billpayment/transactions/201904227kAylzNUdnJ1z0w' => $ok($record),
                'POST /v2/payment/qrcode/create' => $ok(['success' => true, 'code' => '00', 'data' => ['qrRawData' => '00020101021230730016A0000006770101120115010555610765901', 'url' => 'https://qrservice-render.scb.co.th/v3/api/renderQR?bqr=1', 'numberOfTimes' => 1, 'expiryDate' => '2099-12-31 23:59:59']]),
                'GET /v1/payment/billpayment/inquiry' => $ok([['eventCode' => '00300100', 'transactionId' => 'tx-1', 'amount' => '150.00', 'transactionDateandTime' => '2026-10-21T09:00:00.000+07:00', 'billPaymentRef1' => 'ORDER1', 'billPaymentRef2' => '', 'billPaymentRef3' => 'ZYR1', 'payerName' => 'Somchai', 'payerAccountNumber' => '6285203711', 'sendingBankCode' => '004', 'payeeProxyId' => '010555610765901', 'reverseFlag' => '']]),
                'POST /v3/deeplink/transactions' => Http::response(['status' => ['code' => 1000, 'description' => 'Deeplink successfully created'], 'data' => ['transactionId' => 'dl-1', 'deeplinkUrl' => 'scbeasysim://purchase/dl-1', 'userRefId' => 'u-1']], 201),
                'GET /v2/transactions/dl-1' => $ok(['transactionId' => 'dl-1', 'transactionMethod' => 'BP', 'paidAmount' => 150, 'billPayment' => ['ref1' => 'ORDER1', 'ref3' => 'ZYR1']]),
                default => Http::response(['status' => ['code' => 1104, 'description' => 'Requested entity record does not exist']], 404),
            };
        });
        $on = fn (array $settings = []) => ['connection' => $scb->ref_id, ...$settings];

        $run = $this->runChain($user, [
            $this->node('slip', 'scb.slip_verify', $on(['slip' => SlipQr::write('014', '201904227kAylzNUdnJ1z0w')])),
            $this->node('qr', 'scb.qr_create', $on(['kind' => 'PP', 'amount' => '1,500', 'ref1' => 'order1', 'ref3' => '7', 'times' => '1', 'until' => '2099-12-31 23:59:59', 'folder' => 'Payments/QR'])),
            $this->node('find', 'scb.qr_payment', $on(['date' => '2026-10-21', 'ref1' => 'ORDER1', 'amount' => '150'])),
            $this->node('link', 'scb.app_link', $on(['amount' => '150', 'ref1' => 'ORDER1', 'ref3' => 'ZYR1', 'minutes' => 10, 'back' => 'https://shop.example/thanks'])),
            $this->node('paid', 'scb.app_payment', $on(['id' => '{{ node("link").id }}'])),
        ]);
        $this->assertAllSucceeded($run);

        // The slip, in the shape every slip check gives
        $slip = $this->step($run, 'slip')->output;
        $this->assertTrue($slip['valid']);
        $this->assertSame([500, '2019-04-22T14:04:35+07:00', '201904227kAylzNUdnJ1z0w', 'scb'], [$slip['amount'], $slip['paid_at'], $slip['reference'], $slip['service']]);
        $this->assertSame(['Sandbox customer', '014', 'Siam Commercial Bank', '1234567890'], [$slip['sender']['name'], $slip['sender']['bank'], $slip['sender']['bank_name'], $slip['sender']['account']]);

        // The QR: the biller ID's 15 digits, the third reference given the app's prefix, a picture kept
        $qr = $this->step($run, 'qr')->output;
        $this->assertSame(['ORDER1', 'ZYR7', 1500, 'https://qrservice-render.scb.co.th/v3/api/renderQR?bqr=1'], [$qr['ref1'], $qr['ref3'], $qr['amount'], $qr['url']]);
        $this->assertSame('QR ORDER1.png', $qr['file']['name']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v2/payment/qrcode/create')
            && $request['ppId'] === '010555610765901' && $request['ppType'] === 'BILLERID' && $request['amount'] == 1500 && $request['ref3'] === 'ZYR7'
            && $request['numberOfTimes'] === 1 && $request['expiryDate'] === '2099-12-31 23:59:59');

        $find = $this->step($run, 'find')->output;
        $this->assertSame([true, 1, 'tx-1', 150, 'Somchai', '004', false], [$find['paid'], $find['count'], $find['payment']['id'], $find['payment']['amount'], $find['payment']['payer'], $find['payment']['from_bank'], $find['payment']['refunded']]);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), '/v1/payment/billpayment/inquiry?')
            && str_contains($request->url(), 'eventCode=00300100') && str_contains($request->url(), 'billerId=010555610765901') && str_contains($request->url(), 'amount=150.00'));

        // The app link, with the channel SCB asks for
        $this->assertSame(['scbeasysim://purchase/dl-1', 'dl-1'], [$this->step($run, 'link')->output['url'], $this->step($run, 'link')->output['id']]);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v3/deeplink/transactions') && $request->hasHeader('channel', 'scbeasy')
            && $request['transactionSubType'] === ['BP'] && $request['sessionValidityPeriod'] === 600 && $request['billPayment']['accountTo'] === '010555610765901'
            && $request['merchantMetaData']['callbackUrl'] === 'https://shop.example/thanks');
        $this->assertSame([true, 150, 'account'], [$this->step($run, 'paid')->output['paid'], $this->step($run, 'paid')->output['amount'], $this->step($run, 'paid')->output['method']]);

        // One token for the run, then each call with it, the API key and its own request id
        Http::assertSentCount(6);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v1/oauth/token') && $request['applicationKey'] === 'scb-key' && $request['applicationSecret'] === 'scb-secret');
        $calls = Http::recorded()->map(fn (array $pair) => $pair[0])->reject(fn (Request $request) => str_ends_with($request->url(), '/oauth/token'));
        $this->assertTrue($calls->every(fn (Request $request) => $request->hasHeader('Authorization', 'Bearer scb-token') && $request->hasHeader('resourceOwnerId', 'scb-key')
            && preg_match('/^[a-f0-9]{32}$/', $request->header('requestUId')[0] ?? '') === 1));
    }

    public function test_scb_saying_no_is_said_plainly()
    {
        $user = User::factory()->create();
        $scb = $this->scb($user);
        Http::fake([
            '*/v1/oauth/token' => Http::response(['status' => ['code' => 1000], 'data' => ['accessToken' => 't', 'expiresIn' => 1800]]),
            '*/billpayment/transactions/*' => Http::response(['status' => ['code' => 1104, 'description' => 'Requested entity record does not exist']], 404),
            '*/v2/payment/qrcode/create' => Http::response(['status' => ['code' => 1102, 'description' => 'Invalid parameters entered']], 400),
        ]);
        $on = fn (array $settings = []) => ['connection' => $scb->ref_id, ...$settings];

        // A slip SCB has no transfer for is an answer: not valid
        $run = $this->runChain($user, [$this->node('slip', 'scb.slip_verify', $on(['slip' => SlipQr::write('004', 'NOPE123')]))]);
        $this->assertAllSucceeded($run);
        $this->assertSame([false, 'Requested entity record does not exist', '004'], [$this->step($run, 'slip')->output['valid'], $this->step($run, 'slip')->output['message'], $this->step($run, 'slip')->output['sender']['bank']]);

        $error = fn (array $settings) => $this->step($this->runChain($user, [$this->node('qr', 'scb.qr_create', $on(['kind' => 'PP', ...$settings]))]), 'qr')->error['message'] ?? null;
        $this->assertSame('SCB turned down what it was given: Invalid parameters entered', $error(['amount' => '10', 'ref1' => 'A1']));
        $this->assertStringContainsString('only capital letters and digits', $error(['amount' => '10', 'ref1' => 'order #1']));
        $this->assertStringContainsString('is not an amount', $error(['amount' => 'ten', 'ref1' => 'A1']));
    }

    public function test_each_bangkok_bank_call_is_signed_and_asks_as_its_documents_say()
    {
        $user = User::factory()->create();
        [$bbl, $key] = $this->bbl($user);
        Http::fake(function (Request $request) {
            $path = str_replace(self::BBL_API, '', $request->url());

            return Http::response(match ($path) {
                '/oauth/accesstoken' => ['accessToken' => 'bbl-token', 'expiresIn' => '86399', 'scope' => 'READ CREATE'],
                '/biller/v1/qr-generate' => ['responseCode' => '000', 'responseMesg' => 'Success', 'data' => ['qrCodeId' => '114455', 'qrReference' => '602GBB00000000000000', 'qrData' => '00020101021230610016A0000006770101120115010555604520701']],
                '/biller/v1/payment-inquiry' => ['responseCode' => '000', 'responseMesg' => 'success', 'data' => ['statusCode' => '00', 'statusMesg' => 'Approved', 'transDate' => '2026-10-21', 'transTime' => '17:57:50', 'approvalCode' => '650258', 'transactionId' => '100000000001', 'qrPromptpayInfo' => ['termType' => '80', 'fromBank' => '014', 'fromName' => 'Joe', 'bankRef' => '242848204']]],
                '/biller/v1/qr-inquiry' => ['responseCode' => '000', 'responseMesg' => 'success', 'data' => ['billerId' => '010555604520701', 'transDate' => '2026-10-20', 'transTime' => '15:21:35', 'termType' => '80', 'amount' => '1500.75', 'reference1' => 'ORDER1', 'fromBank' => '002', 'fromName' => 'ITTest', 'bankRef' => 'R1']],
                '/biller/v1/pull-payment' => ['responseCode' => '000', 'responseMesg' => 'success', 'data' => ['transRef' => '2022011211544723000693608', 'sendingBank' => '002', 'receivingBank' => '002', 'transDate' => '2023-09-20', 'transTime' => '11:54:43', 'amount' => '150.00', 'reference1' => 'ORDER1',
                    'sender' => ['displayName' => 'สมชาย นามสมมติ', 'name' => 'Somchai Namsommuth', 'account' => ['type' => 'BANKAC', 'value' => '2750001253'], 'receiver' => ['displayName' => 'SUNDAY INS']], 'proxy' => ['type' => 'BILLERID', 'value' => '010555604520701']]],
                default => ['responseCode' => '211', 'responseMesg' => 'Invalid data'],
            });
        });
        $on = fn (array $settings = []) => ['connection' => $bbl->ref_id, ...$settings];

        $run = $this->runChain($user, [
            $this->node('qr', 'bbl.qr_create', $on(['amount' => '500', 'ref1' => 'order1', 'ref2' => 'B2'])),
            $this->node('paid', 'bbl.qr_payment', $on(['qr_code_id' => '{{ node("qr").qr_code_id }}', 'amount' => '500', 'ref1' => 'ORDER1'])),
            $this->node('mine', 'bbl.qr_lookup', $on(['date' => '2026-10-20', 'amount' => '1500.75', 'ref1' => 'ORDER1'])),
            $this->node('slip', 'bbl.slip_verify', $on(['slip' => SlipQr::write('002', '2022011211544723000693608'), 'amount' => '150', 'ref1' => 'ORDER1'])),
        ]);
        $this->assertAllSucceeded($run);

        $qr = $this->step($run, 'qr')->output;
        $this->assertSame(['114455', '602GBB00000000000000', 'ORDER1', 'B2', 'QR ORDER1.png'], [$qr['qr_code_id'], $qr['reference'], $qr['ref1'], $qr['ref2'], $qr['file']['name']]);
        $paid = $this->step($run, 'paid')->output;
        $this->assertSame([true, 'approved', '2026-10-21T17:57:50+07:00', '014', 'Joe'], [$paid['paid'], $paid['status'], $paid['paid_at'], $paid['from_bank'], $paid['payer']]);
        $mine = $this->step($run, 'mine')->output;
        $this->assertSame([true, 1500.75, 'mobile banking', 'R1'], [$mine['paid'], $mine['amount'], $mine['channel'], $mine['bank_ref']]);
        $slip = $this->step($run, 'slip')->output;
        $this->assertSame([true, 150, 'สมชาย นามสมมติ', '002', 'SUNDAY INS', 'bbl'], [$slip['valid'], $slip['amount'], $slip['sender']['name'], $slip['sender']['bank'], $slip['receiver']['name'], $slip['service']]);

        // The token by Basic, once
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/oauth/accesstoken') && $request->hasHeader('Authorization', 'Basic '.base64_encode('bbl-key:bbl-secret')) && $request['grant_type'] === 'client_credentials');
        Http::assertSentCount(5);

        // Each call: the token, a request ref, when it was sent, and the body signed as a JWT's claims with the merchant's key
        $public = openssl_pkey_get_details($key)['key'];
        $calls = Http::recorded()->map(fn (array $pair) => $pair[0])->reject(fn (Request $request) => str_ends_with($request->url(), '/oauth/accesstoken'));
        $this->assertCount(4, $calls);
        $calls->each(function (Request $request) use ($public) {
            $this->assertTrue($request->hasHeader('Authorization', 'Bearer bbl-token'));
            $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+07:00$/', $request->header('Transmit-Date-Time')[0]);
            $this->assertLessThanOrEqual(50, strlen($request->header('Request-Ref')[0]));
            [$head, $claims, $signature] = explode('.', $request->header('Signature')[0]);
            $plain = fn (string $part) => base64_decode(strtr($part, '-_', '+/'));
            $this->assertSame(['typ' => 'JWT', 'alg' => 'RS256'], json_decode($plain($head), true));
            $this->assertSame(json_decode($request->body(), true), json_decode($plain($claims), true));
            $this->assertSame(1, openssl_verify("{$head}.{$claims}", $plain($signature), $public, OPENSSL_ALGO_SHA256));
        });

        $generate = $calls->first(fn (Request $request) => str_ends_with($request->url(), '/qr-generate'));
        $this->assertSame(['ABC SHOP', 'TH', '500.00', [['cardNetworkPerm' => '01']], ['billerId' => '010555604520701', 'reference1' => 'ORDER1', 'reference2' => 'B2']],
            [$generate['merchantName'], $generate['merchantCountry'], $generate['amount'], $generate['cardNetworkPermList'], $generate['qrPromptpayInfo']]);
        $pull = $calls->first(fn (Request $request) => str_ends_with($request->url(), '/pull-payment'));
        $this->assertSame(['2022011211544723000693608', '002', '150.00', 'ORDER1'], [$pull['transRef'], $pull['destBank'], $pull['amount'], $pull['reference1']]);
    }

    public function test_a_bank_saying_a_payment_came_in_starts_a_run_once_and_only_from_the_bank()
    {
        $user = User::factory()->create();
        $scb = $this->scb($user);
        [$bbl] = $this->bbl($user);
        $said = [['name' => 'line', 'value' => '{{ trigger.text }}'], ['name' => 'ref', 'value' => '{{ trigger.ref1 }}'], ['name' => 'amount', 'value' => '{{ trigger.amount }}'], ['name' => 'again', 'value' => '{{ trigger.retry }}']];

        foreach ([['scb', $scb, 'ZYR'], ['bbl', $bbl, '']] as [$bank, $connection, $only]) {
            $workflow = Workflow::factory()->for($user)->steps([
                $this->node('paid', "trigger.{$bank}", ['connection' => $connection->ref_id, 'only' => $only]),
                $this->node('said', 'data.set', ['fields' => $said]),
            ], [$this->edge('paid', 'said')])->create();
            $this->actingAs($user)->postJson(route('workflows.publish', $workflow), ['revision' => $workflow->revision])->assertOk();
            $this->actingAs($user)->patchJson(route('workflows.enable', $workflow), ['enabled' => true])->assertOk();
        }

        // SCB: at the address with its token; the third reference without the prefix starts nothing
        $confirmation = fn (string $id, string $ref3) => ['payeeProxyId' => '010555610765901', 'payeeProxyType' => 'BILLERID', 'payerName' => 'อิสมาน ยูโซะ', 'payerAccountNumber' => '0662658053', 'sendingBankCode' => '004', 'receivingBankCode' => '014',
            'amount' => '150.00', 'transactionId' => $id, 'transactionDateandTime' => '2026-10-21T05:16:48.000+07:00', 'billPaymentRef1' => 'ORDER1', 'billPaymentRef2' => '', 'billPaymentRef3' => $ref3, 'currencyCode' => '764', 'channelCode' => 'PMH', 'transactionType' => 'Domestic Transfers'];
        $this->postJson(route('hooks.scb', [$scb->ref_id, str_repeat('0', 32)]), $confirmation('tx-0', 'ZYR1'))->assertForbidden();
        $this->postJson(route('hooks.scb', [$scb->ref_id, ScbCall::hookToken($scb)]), $confirmation('tx-1', 'OTHER1'))->assertOk();
        $this->postJson(route('hooks.scb', [$scb->ref_id, ScbCall::hookToken($scb)]), $confirmation('tx-2', 'ZYR1'))
            ->assertOk()->assertExactJson(['resCode' => '00', 'resDesc' => 'success', 'transactionId' => 'tx-2']);
        // Sent again, as SCB does when unsure: once
        $this->postJson(route('hooks.scb', [$scb->ref_id, ScbCall::hookToken($scb)]), $confirmation('tx-2', 'ZYR1'))->assertOk();

        // Bangkok Bank: signed in with the notification username and password
        $notification = fn (string $flag) => ['type' => 'ThaiQR', 'data' => ['billerId' => '010555604520701', 'fromBank' => '014', 'amount' => '1500.75', 'approvalCode' => '123456', 'retryFlag' => $flag, 'transDate' => '2026-10-21', 'transTime' => '15:21:35', 'termType' => '80', 'fromName' => 'ITTest', 'reference1' => 'ORDER2', 'bankRef' => '2022101914273423001321408']];
        $this->withHeaders(['Authorization' => 'Basic '.base64_encode('bank:wrong')])->postJson(route('hooks.bbl', $bbl->ref_id), $notification('N'))->assertUnauthorized();
        $this->withHeaders(['Authorization' => 'Basic '.base64_encode('bank:long-random')])->postJson(route('hooks.bbl', $bbl->ref_id), $notification('Y'))
            ->assertOk()->assertExactJson(['responseCode' => '000', 'responseMesg' => 'success']);
        $this->withHeaders(['Authorization' => 'Basic '.base64_encode('bank:long-random')])->postJson(route('hooks.bbl', $bbl->ref_id), $notification('Y'))->assertOk();
        $this->work();

        $runs = WorkflowRun::orderBy('id')->get();
        $this->assertCount(2, $runs);
        $this->assertSame(['line' => 'A payment of 150 baht came in to SCB from อิสมาน ยูโซะ (Kasikornbank), reference ORDER1', 'ref' => 'ORDER1', 'amount' => 150, 'again' => false], $this->step($runs[0], 'said')->output);
        $this->assertSame(['line' => 'A payment of 1,500.75 baht came in to Bangkok Bank from ITTest (Siam Commercial Bank), reference ORDER2', 'ref' => 'ORDER2', 'amount' => 1500.75, 'again' => true], $this->step($runs[1], 'said')->output);
    }

    public function test_each_bank_connection_shows_where_its_payments_are_sent_and_is_tried_by_its_token()
    {
        $user = User::factory()->create();
        $scb = $this->scb($user);
        [$bbl] = $this->bbl($user);
        Http::fake([
            '*/v1/oauth/token' => Http::response(['status' => ['code' => 1000], 'data' => ['accessToken' => 't', 'expiresIn' => 1800]]),
            '*/oauth/accesstoken' => Http::response(['responseCode' => '1001', 'responseMesg' => 'invalid client'], 401),
        ]);

        $this->assertSame(['ok' => true, 'message' => 'Works: the bank\'s sandbox, so nothing is really paid.'], app(ConnectionCheck::class)->run($scb));
        $this->assertFalse(app(ConnectionCheck::class)->run($bbl)['ok']);

        $this->actingAs($user)->get(route('connections.index'))->assertOk()->assertInertia(fn ($page) => $page
            ->where('connections', fn ($all) => collect($all)->contains(fn ($one) => ($one['hook']['url'] ?? null) === 'https://hooks.example.test/hooks/scb/'.$scb->ref_id.'/'.ScbCall::hookToken($scb))
                && collect($all)->contains(fn ($one) => ($one['hook']['url'] ?? null) === 'https://hooks.example.test/hooks/bbl/'.$bbl->ref_id)));
    }
}
