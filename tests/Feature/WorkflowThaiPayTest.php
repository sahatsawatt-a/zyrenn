<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Connections\Services;
use App\Support\ThaiPay\Emv;
use App\Support\ThaiPay\PromptPay;
use App\Support\ThaiPay\SlipQr;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\References;
use App\Support\Workflow\RunStatus;
use App\Support\Workflow\Steps\KbankCall;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use Tests\TestCase;

/**
 * Thai payments in workflows: PromptPay QR codes made and read with nothing
 * asked of anyone, transfer slips checked by the services that do it, and
 * KBank's and Krungsri's own APIs -- each call against the shape the banks'
 * and services' own SDKs send, since no keys are at hand yet.
 */
class WorkflowThaiPayTest extends TestCase
{
    use RefreshDatabase;

    /** A slip's QR as Bangkok Bank's app writes it -- the example of the format's own docs. */
    private const SLIP = '004000060000010103002021900021231231212000115102TH91049C30';

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
        Storage::fake(DriveFile::DISK);
    }

    private function node(string $key, string $type, array $config = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
    }

    private function edge(string $from, string $to): array
    {
        return ['id' => "{$from}.out.{$to}", 'source' => $from, 'sourceHandle' => 'out', 'target' => $to];
    }

    private function runChain(User $user, array $steps, array $payload = []): WorkflowRun
    {
        $nodes = [$this->node('start', 'trigger.manual', ['payload' => json_encode((object) $payload)]), ...$steps];
        $edges = [];

        foreach (array_slice($nodes, 1) as $at => $node) {
            $edges[] = ['id' => "e{$at}", 'source' => $nodes[$at]['id'], 'sourceHandle' => 'out', 'target' => $node['id']];
        }

        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $this->assertSame([], References::allProblems($workflow));
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user, triggerData: $payload);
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
        $this->assertSame(NodeStatus::Succeeded, $step->status, json_encode($step->error));

        return $step->output;
    }

    private function connection(User $user, string $service, array $settings, array $secrets): string
    {
        return Connection::factory()->for($user)->create(['name' => $service, 'service' => $service, 'settings' => $settings, 'secrets' => $secrets])->ref_id;
    }

    /** A picture of a QR code, kept in the user's Drive as a chat message's would be. */
    private function picture(User $user, string $payload, string $name = 'slip.png'): DriveFile
    {
        $path = 'drive/test/'.md5($payload.$name).'.png';
        Storage::disk(DriveFile::DISK)->put($path, PromptPay::png($payload));

        return DriveFile::factory()->for($user)->create(['name' => $name, 'path' => $path, 'kind' => 'image', 'mime' => 'image/png', 'ext' => 'png']);
    }

    public function test_the_qr_formats_are_written_and_read_as_their_standards_have_them()
    {
        // CRC-16/CCITT-FALSE's own check value
        $this->assertSame('29B1', Emv::crc('123456789'));
        $this->assertSame(self::SLIP, SlipQr::write('002', '0002123123121200011'));
        $this->assertSame(['kind' => 'bank', 'sending_bank' => '002', 'sending_bank_name' => 'Bangkok Bank', 'reference' => '0002123123121200011', 'date' => null, 'country' => 'TH'], SlipQr::parse(self::SLIP));
        $trueMoney = Emv::field('00', Emv::field('00', '01').Emv::field('01', '01').Emv::field('02', 'P2P').Emv::field('03', '50500000004').Emv::field('04', '21102026')).Emv::field('51', 'TH').'9104abcd';
        $this->assertSame(['kind' => 'truemoney', 'reference' => '50500000004', 'date' => '2026-10-21'], array_intersect_key(SlipQr::parse($trueMoney) ?? [], array_flip(['kind', 'reference', 'date'])));
        $this->assertNull(SlipQr::parse('hello'));

        // To a phone, with no amount: kept and paid by again; with one, for that payment
        $phone = PromptPay::payload('081-234-5678');
        $this->assertStringStartsWith('000201010211'.'29370016A00000067701011101130066812345678', $phone);
        $this->assertTrue(Emv::checks($phone, '63'));
        $paid = PromptPay::payload('+66812345678', 150.5);
        $this->assertStringContainsString('010212', $paid);
        $this->assertStringContainsString('5406150.50', $paid);
        $this->assertStringContainsString('0213'.'1234567890123', PromptPay::payload('1234567890123'));
        $this->assertStringContainsString('30', PromptPay::payload('010753600010286', 99, true, 'inv001', 'a1'));
        $this->assertStringContainsString('0206INV001', PromptPay::payload('010753600010286', 99, true, 'inv001'));

        $this->expectException(InvalidArgumentException::class);
        PromptPay::payload('12345');
    }

    public function test_a_promptpay_qr_is_made_into_the_drive_and_read_back_from_its_picture()
    {
        $user = User::factory()->create();

        $run = $this->runChain($user, [
            $this->node('qr', 'promptpay.qr', ['kind' => 'person', 'to' => '{{ trigger.phone }}', 'amount' => '{{ trigger.total }}', 'name' => 'order-{{ trigger.order }}', 'folder' => 'Payments']),
            $this->node('read', 'promptpay.read_qr', ['qr' => '{{ node("qr").file }}']),
        ], ['phone' => '0812345678', 'total' => '1,250.00', 'order' => 'A7']);

        $made = $this->gave($run, 'qr');
        $this->assertEquals(1250, $made['amount']);
        $this->assertSame('order-A7.png', DriveFile::where('ref_id', $made['file']['ref_id'])->value('name'));
        // Read from the picture it drew, not from its text
        $this->assertSame(['to' => '0812345678', 'kind' => 'phone', 'amount' => 1250, 'ref1' => null, 'ref2' => null, 'valid' => true, 'payload' => $made['payload']], $this->gave($run, 'read'));

        $wrong = $this->runChain($user, [$this->node('qr', 'promptpay.qr', ['kind' => 'person', 'to' => '12345'])]);
        $this->assertStringContainsString('Pay to a phone number', $this->step($wrong, 'qr')->error['message']);
    }

    public function test_a_slip_is_read_from_its_picture_or_its_text()
    {
        $user = User::factory()->create();
        $slip = $this->picture($user, self::SLIP);
        $blank = $this->picture($user, 'not a slip at all', 'cat.png');

        $run = $this->runChain($user, [
            $this->node('pic', 'promptpay.read_slip', ['slip' => $slip->ref_id]),
            $this->node('text', 'promptpay.read_slip', ['slip' => self::SLIP]),
        ]);

        $this->assertSame(['kind' => 'bank', 'sending_bank' => '002', 'sending_bank_name' => 'Bangkok Bank', 'reference' => '0002123123121200011', 'date' => null, 'country' => 'TH', 'payload' => self::SLIP], $this->gave($run, 'pic'));
        $this->assertSame($this->gave($run, 'pic'), $this->gave($run, 'text'));

        $none = $this->runChain($user, [$this->node('pic', 'promptpay.read_slip', ['slip' => $blank->ref_id])]);
        $this->assertStringContainsString('No slip QR code could be read in "cat.png"', $this->step($none, 'pic')->error['message']);
    }

    public function test_slips_are_checked_by_each_service_and_given_out_the_same_way()
    {
        $record = ['transRef' => '0002123123121200011', 'transDate' => '20261021', 'transTime' => '14:05:09', 'sendingBank' => '002', 'receivingBank' => '004', 'amount' => 350,
            'sender' => ['displayName' => 'นาย สมชาย', 'account' => ['value' => 'xxx-x-x1234-x']], 'receiver' => ['displayName' => 'ร้านข้าวมันไก่', 'account' => ['value' => 'xxx-x-x9876-x'], 'proxy' => ['value' => '081-xxx-5678']]];
        Http::fake([
            'api.easyslip.com/v2/verify/bank' => Http::sequence()
                ->push(['success' => true, 'data' => ['transRef' => '0002123123121200011', 'date' => '2026-10-21T14:05:09+07:00', 'amount' => ['amount' => 350],
                    'sender' => ['bank' => ['id' => '002', 'name' => 'ธนาคารกรุงเทพ'], 'account' => ['name' => ['th' => 'นาย สมชาย'], 'bank' => ['account' => 'xxx-x-x1234-x']]],
                    'receiver' => ['bank' => ['id' => '004'], 'account' => ['name' => ['th' => 'ร้านข้าวมันไก่'], 'proxy' => ['account' => '081-xxx-5678']]]]])
                ->push(['message' => 'duplicate_slip', 'data' => ['amount' => ['amount' => 350]]], 400)
                ->push(['success' => false, 'error' => ['code' => 'SLIP_NOT_FOUND']], 404),
            'api.slipok.com/api/line/apikey/branch-1' => Http::sequence()
                ->push(['success' => true, 'data' => ['success' => true, ...$record]])
                ->push(['code' => 1012, 'message' => 'สลิปซ้ำ', 'data' => $record], 400),
            'suba.rdcw.co.th/v2/inquiry' => Http::response(['valid' => true, 'isCached' => false, 'data' => $record]),
            'api.thunder.in.th/v2/verify/bank' => Http::response(['success' => false, 'error' => ['code' => 'SLIP_NOT_FOUND']], 404),
        ]);
        $user = User::factory()->create();
        $easy = $this->connection($user, Services::EASYSLIP, [], ['access_token' => 'es-token']);
        $ok = $this->connection($user, Services::SLIPOK, ['branch_id' => 'branch-1'], ['api_key' => 'ok-key']);
        $rdcw = $this->connection($user, Services::RDCW, ['client_id' => 'rd-id'], ['client_secret' => 'rd-secret']);
        $thunder = $this->connection($user, Services::THUNDER, [], ['api_key' => 'th-key']);
        $true = $this->connection($user, Services::TRUEMONEY, [], ['access_token' => 'tm-token']);
        $slip = $this->picture($user, self::SLIP)->ref_id;

        $run = $this->runChain($user, [
            $this->node('easy', 'easyslip.verify', ['connection' => $easy, 'slip' => $slip]),
            $this->node('easy_again', 'easyslip.verify', ['connection' => $easy, 'slip' => self::SLIP]),
            $this->node('easy_none', 'easyslip.verify', ['connection' => $easy, 'slip' => self::SLIP]),
            $this->node('ok', 'slipok.verify', ['connection' => $ok, 'slip' => self::SLIP, 'amount' => '350', 'log' => 'yes']),
            $this->node('ok_again', 'slipok.verify', ['connection' => $ok, 'slip' => self::SLIP, 'log' => 'yes']),
            $this->node('rdcw', 'rdcw.verify', ['connection' => $rdcw, 'slip' => self::SLIP]),
            $this->node('thunder', 'thunder.verify', ['connection' => $thunder, 'slip' => self::SLIP]),
            $this->node('true', 'truemoney.verify', ['connection' => $true, 'slip' => self::SLIP]),
        ]);

        // The same names, whichever service checked it
        $easyOut = $this->gave($run, 'easy');
        $this->assertSame([true, 350.0, '0002123123121200011', 'นาย สมชาย', '002', 'Bangkok Bank', 'ร้านข้าวมันไก่', '004', 'Kasikornbank', '081-xxx-5678'], [
            $easyOut['valid'], (float) $easyOut['amount'], $easyOut['reference'], $easyOut['sender']['name'], $easyOut['sender']['bank'], $easyOut['sender']['bank_name'],
            $easyOut['receiver']['name'], $easyOut['receiver']['bank'], $easyOut['receiver']['bank_name'], $easyOut['receiver']['proxy'],
        ]);
        $this->assertSame([true, true], [$this->gave($run, 'easy_again')['valid'], $this->gave($run, 'easy_again')['duplicate']]);
        $this->assertSame([false, 'SLIP_NOT_FOUND'], [$this->gave($run, 'easy_none')['valid'], $this->gave($run, 'easy_none')['message']]);

        foreach (['ok', 'rdcw'] as $key) {
            $out = $this->gave($run, $key);
            $this->assertSame([true, 350.0, '2026-10-21T14:05:09+07:00', 'นาย สมชาย', 'xxx-x-x1234-x', 'ร้านข้าวมันไก่', '081-xxx-5678', false], [
                $out['valid'], (float) $out['amount'], $out['paid_at'], $out['sender']['name'], $out['sender']['account'], $out['receiver']['name'], $out['receiver']['proxy'], $out['duplicate'],
            ], $key);
        }

        $this->assertSame([false, true], [$this->gave($run, 'ok_again')['valid'], $this->gave($run, 'ok_again')['duplicate']]);
        $this->assertFalse($this->gave($run, 'thunder')['valid']);
        $this->assertStringContainsString('not a TrueMoney one', $this->step($run, 'true')->error['message']);

        Http::assertSent(fn (Request $request) => $request->url() === 'https://api.easyslip.com/v2/verify/bank' && $request['payload'] === self::SLIP && $request->hasHeader('Authorization', 'Bearer es-token'));
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'slipok') && $request['data'] === self::SLIP && ($request->data()['amount'] ?? null) == 350 && $request['log'] === true && $request->hasHeader('x-authorization', 'ok-key'));
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'rdcw') && $request->hasHeader('Authorization', 'Basic '.base64_encode('rd-id:rd-secret')));
    }

    public function test_kbank_checks_a_slip_and_makes_follows_and_cancels_qr_payments_signed_in_once()
    {
        $record = ['transRef' => '0002123123121200011', 'transDate' => '20261021', 'transTime' => '09:15:00', 'sendingBank' => '002', 'receivingBank' => '004', 'amount' => '99.00',
            'sender' => ['displayName' => 'Ada'], 'receiver' => ['displayName' => 'The Shop']];
        Http::fake([
            'openapi-sandbox.kasikornbank.com/v2/oauth/token' => Http::response(['access_token' => 'kb-token', 'expires_in' => 1799]),
            'openapi-sandbox.kasikornbank.com/v1/verslip/kbank/verify' => Http::response(['rqUID' => 'x', 'statusCode' => '0000', 'statusMessage' => 'SUCCESS', 'data' => $record]),
            'openapi-sandbox.kasikornbank.com/v1/qrpayment/request' => Http::response(['statusCode' => '00', 'partnerTxnUid' => 'TXN1', 'accountName' => 'The Shop', 'qrCode' => PromptPay::payload('0812345678', 99)]),
            'openapi-sandbox.kasikornbank.com/v1/qrpayment/v4/inquiry' => Http::response(['statusCode' => '00', 'txnStatus' => 'PAID', 'txnAmount' => '99.00']),
            'openapi-sandbox.kasikornbank.com/v1/qrpayment/cancel' => Http::response(['statusCode' => '99', 'errorCode' => 'QRP0010', 'errorDesc' => 'Transaction already paid']),
        ]);
        $user = User::factory()->create();
        $kbank = $this->connection($user, Services::KBANK, ['env' => 'sandbox', 'merchant_id' => 'M1', 'partner_id' => 'P1'], ['consumer_id' => 'kb-id', 'consumer_secret' => 'kb-secret', 'partner_secret' => 'p-secret']);

        $run = $this->runChain($user, [
            $this->node('slip', 'kbank.verify_slip', ['connection' => $kbank, 'slip' => self::SLIP]),
            $this->node('qr', 'kbank.qr_create', ['connection' => $kbank, 'amount' => '99', 'ref1' => 'INV7', 'unsure' => 'ask']),
            $this->node('check', 'kbank.qr_check', ['connection' => $kbank, 'txn' => '{{ node("qr").txn }}']),
            $this->node('cancel', 'kbank.qr_cancel', ['connection' => $kbank, 'txn' => '{{ node("qr").txn }}', 'unsure' => 'ask']),
        ]);

        $slip = $this->gave($run, 'slip');
        $this->assertSame([true, 99.0, 'Ada', 'The Shop', '2026-10-21T09:15:00+07:00'], [$slip['valid'], (float) $slip['amount'], $slip['sender']['name'], $slip['receiver']['name'], $slip['paid_at']]);
        $qr = $this->gave($run, 'qr');
        $this->assertSame(['TXN1', 99.0, 'The Shop'], [$qr['txn'], (float) $qr['amount'], $qr['account_name']]);
        $this->assertNotNull(DriveFile::where('ref_id', $qr['file']['ref_id'])->first());
        $this->assertSame(['PAID', true, 99.0], [$this->gave($run, 'check')['status'], $this->gave($run, 'check')['paid'], (float) $this->gave($run, 'check')['amount']]);
        $this->assertSame('KBank said: QRP0010 Transaction already paid', $this->step($run, 'cancel')->error['message']);

        // Signed in once for all four, by the consumer ID and secret; the sandbox's calls marked so
        Http::assertSentCount(5);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v2/oauth/token') && $request->hasHeader('Authorization', 'Basic '.base64_encode('kb-id:kb-secret')) && $request['grant_type'] === 'client_credentials');
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/verslip/kbank/verify') && $request['data'] === ['sendingBank' => '002', 'transRef' => '0002123123121200011'] && $request->hasHeader('x-test-mode', 'true'));
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/qrpayment/request') && $request['txnAmount'] === '99.00' && $request['qrType'] === 3 && $request['reference1'] === 'INV7'
            && $request['merchantId'] === 'M1' && $request['partnerSecret'] === 'p-secret' && strlen($request['partnerTxnUid']) <= 15);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/v4/inquiry') && $request['origPartnerTxnUid'] === 'TXN1');
    }

    public function test_kbank_telling_of_a_payment_starts_a_run_once_and_only_at_its_own_address()
    {
        $user = User::factory()->create();
        $kbank = Connection::factory()->for($user)->create(['name' => 'KBank', 'service' => Services::KBANK, 'settings' => ['env' => 'sandbox'], 'secrets' => ['consumer_id' => 'a', 'consumer_secret' => 'b']]);
        $workflow = Workflow::factory()->for($user)->steps([
            $this->node('paid', 'trigger.kbank', ['connection' => $kbank->ref_id, 'on' => 'paid', 'only' => 'INV']),
            $this->node('said', 'data.set', ['fields' => [['name' => 'line', 'value' => '{{ trigger.text }}'], ['name' => 'txn', 'value' => '{{ trigger.txn }}'], ['name' => 'ref', 'value' => '{{ trigger.ref1 }}']]]),
        ], [$this->edge('paid', 'said')])->create();
        $this->actingAs($user)->postJson(route('workflows.publish', $workflow), ['revision' => $workflow->revision])->assertOk();
        $this->actingAs($user)->patchJson(route('workflows.enable', $workflow), ['enabled' => true])->assertOk();
        $told = fn (string $status, string $ref = 'INV7') => ['partnerTxnUid' => 'TXN1', 'txnStatus' => $status, 'txnAmount' => '99.00', 'reference1' => $ref, 'merchantId' => 'M1'];
        $send = fn (array $body, ?string $key = null) => $this->postJson(route('hooks.kbank', [$kbank->ref_id, $key ?? KbankCall::hookToken($kbank)]), $body);

        $send($told('PAID'), str_repeat('0', 32))->assertForbidden();
        // Not paid, or for references it does not take: nothing
        $send($told('REQUESTED'))->assertOk();
        $send([...$told('PAID', 'OTHER1'), 'partnerTxnUid' => 'TXN2'])->assertOk();
        $this->assertSame(0, WorkflowRun::count());

        $send($told('PAID'))->assertOk()->assertJson(['statusCode' => '00']);
        // Told again, it starts nothing more
        $send($told('PAID'))->assertOk();
        $this->work();

        $run = WorkflowRun::sole();
        $this->assertSame(RunStatus::Succeeded, $run->status);
        $this->assertSame(['line' => 'A payment of 99 baht came in to KBank, reference INV7', 'txn' => 'TXN1', 'ref' => 'INV7'], $this->step($run, 'said')->output);
    }

    public function test_krungsri_starts_and_confirms_a_transfer_at_the_address_and_keys_it_was_given()
    {
        Http::fake([
            'sandbox.krungsri.example/rest/api/v4/accounts/deposits/fundTransfer/initiation' => Http::response(['transactionInitiationNumber' => 'T-55', 'fee' => 0, 'toAccountName' => 'Somchai']),
            'sandbox.krungsri.example/rest/api/v4/accounts/deposits/fundTransfer/confirmation' => Http::response(['status' => 'SUCCESS']),
            'sandbox.krungsri.example/rest/api/v3/accounts/deposits/fundTransfer/inquiry/T-55' => Http::response(['status' => 'SUCCESS']),
        ]);
        $user = User::factory()->create();
        $krungsri = $this->connection($user, Services::KRUNGSRI, ['base_url' => 'https://sandbox.krungsri.example', 'account' => '123-4-56789-0'], ['api_key' => 'ks-key', 'access_token' => 'ks-token']);

        $run = $this->runChain($user, [
            $this->node('transfer', 'krungsri.transfer', ['connection' => $krungsri, 'to_kind' => 'account', 'to_bank' => 'SCB', 'to' => '111-2-33333-4', 'amount' => '1,500', 'unsure' => 'ask']),
            $this->node('confirm', 'krungsri.transfer_confirm', ['connection' => $krungsri, 'id' => '{{ node("transfer").id }}', 'unsure' => 'ask']),
            $this->node('status', 'krungsri.transfer_status', ['connection' => $krungsri, 'id' => '{{ node("transfer").id }}']),
        ]);

        $this->assertSame(['T-55', 'Somchai'], [$this->gave($run, 'transfer')['id'], $this->gave($run, 'transfer')['receiver']]);
        $this->assertSame('SUCCESS', $this->gave($run, 'status')['status']);
        Http::assertSent(fn (Request $request) => str_ends_with($request->url(), '/initiation') && $request['fromAccountNo'] === '1234567890' && $request['toBankCode'] === '014'
            && $request['toAccountNo'] === '1112333334' && $request['amount'] === '1500.00' && $request->hasHeader('x-api-key', 'ks-key') && $request->hasHeader('Authorization', 'Bearer ks-token'));
    }
}
