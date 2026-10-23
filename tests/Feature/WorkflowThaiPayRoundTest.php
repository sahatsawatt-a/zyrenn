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
use App\Support\ThaiPay\BahtText;
use App\Support\ThaiPay\PromptPay;
use App\Support\ThaiPay\SlipQr;
use App\Support\Workflow\Engine;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\References;
use App\Support\Workflow\Templates;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;
use Tests\TestCase;

/**
 * The workflow-only round of Thai payments: a checked slip held up against
 * what was asked, and taken once per owner; signs of a fake slip; baht in
 * Thai words; a statement matched to orders; a courier's COD payout read;
 * the Bank of Thailand's rates and holidays; the templates that use them.
 */
class WorkflowThaiPayRoundTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
        Storage::fake(DriveFile::DISK);
        $this->travelTo(now('Asia/Bangkok')->setDate(2026, 10, 21)->setTime(15, 0));
    }

    private function node(string $key, string $type, array $config = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
    }

    private function runChain(User $user, array $steps, array $payload = [], bool $live = false, ?Workflow $workflow = null): WorkflowRun
    {
        $nodes = [$this->node('start', 'trigger.manual', ['payload' => json_encode((object) $payload)]), ...$steps];
        $edges = [];

        foreach (array_slice($nodes, 1) as $at => $node) {
            $edges[] = ['id' => "e{$at}", 'source' => $nodes[$at]['id'], 'sourceHandle' => 'out', 'target' => $node['id']];
        }

        $workflow ??= Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $this->assertSame([], References::allProblems($workflow));
        $run = Engine::start($workflow, $workflow->freeze($live ? WorkflowVersion::PUBLISHED : WorkflowVersion::TEST, $user), $user, triggerData: $payload);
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

    private function file(User $user, string $name, string $bytes, string $mime): DriveFile
    {
        $path = 'drive/test/'.md5($name.$bytes);
        Storage::disk(DriveFile::DISK)->put($path, $bytes);

        return DriveFile::factory()->for($user)->create(['name' => $name, 'path' => $path, 'kind' => str_starts_with($mime, 'image/') ? 'image' : 'file', 'mime' => $mime, 'ext' => pathinfo($name, PATHINFO_EXTENSION)]);
    }

    /** A slip as a slip check gives it out. */
    private function slip(array $changes = []): array
    {
        return array_replace_recursive([
            'valid' => true, 'amount' => 350, 'currency' => 'THB', 'paid_at' => '2026-10-21T14:05:09+07:00', 'reference' => '2026102114051234567',
            'sender' => ['name' => 'นาย สมชาย', 'bank' => '014', 'bank_name' => 'Siam Commercial Bank', 'account' => 'xxx-x-x1234-x', 'proxy' => null],
            'receiver' => ['name' => 'ร้านข้าวมันไก่', 'bank' => '004', 'bank_name' => 'Kasikornbank', 'account' => 'xxx-x-x6789-x', 'proxy' => '081-xxx-5678'],
            'duplicate' => null, 'message' => null, 'service' => 'easyslip', 'raw' => [],
        ], $changes);
    }

    public function test_a_checked_slip_is_held_up_against_what_was_asked()
    {
        $user = User::factory()->create();
        $check = fn (array $slip, array $settings) => $this->runChain($user, [$this->node('pay', 'payments.check', ['slip' => '{{ trigger.slip }}', 'once' => 'no', ...$settings])], ['slip' => $slip]);

        $ok = $this->gave($check($this->slip(), ['amount' => '350', 'to' => '123-4-56789-0', 'within' => 1440]), 'pay');
        $this->assertSame([true, [], true, true, true], [$ok['ok'], $ok['reasons'], $ok['amount_ok'], $ok['to_ok'], $ok['fresh']]);
        // The PromptPay it shows, masked, is the shop's phone too
        $this->assertTrue($this->gave($check($this->slip(), ['to' => '0812345678']), 'pay')['to_ok']);

        $wrong = $this->gave($check($this->slip(['amount' => 35, 'paid_at' => '2026-10-19T09:00:00+07:00']), ['amount' => '350', 'to' => '999-9-99999-9', 'within' => 1440]), 'pay');
        $this->assertFalse($wrong['ok']);
        $this->assertSame(['It is for 35 baht, not 350.', 'It was not paid to this shop\'s account.', 'It was paid too long ago.'], $wrong['reasons']);

        $missing = $this->gave($check(['valid' => false], []), 'pay');
        $this->assertSame([false, 'The bank has no such transfer.'], [$missing['ok'], $missing['reason']]);
        // A slip check that failed and carried on: not ok, and why
        $failed = $this->gave($check(['error' => 'No slip QR code could be read in "cat.png".'], []), 'pay');
        $this->assertSame([false, 'The slip could not be checked: No slip QR code could be read in "cat.png".'], [$failed['ok'], $failed['reason']]);
        // Its service saw it before
        $this->assertSame('This slip has been used before.', $this->gave($check($this->slip(['duplicate' => true]), []), 'pay')['reason']);
    }

    public function test_a_slip_is_taken_once_by_an_owner_whichever_workflow_checks_it_and_never_by_a_test_run()
    {
        $user = User::factory()->create();
        $steps = [$this->node('pay', 'payments.check', ['slip' => '{{ trigger.slip }}', 'once' => 'yes'])];

        // A test run takes nothing
        $this->assertTrue($this->gave($this->runChain($user, $steps, ['slip' => $this->slip()]), 'pay')['ok']);
        $this->assertTrue($this->gave($this->runChain($user, $steps, ['slip' => $this->slip()], live: true), 'pay')['new']);
        // Another workflow of the same owner, the same slip: used
        $again = $this->gave($this->runChain($user, $steps, ['slip' => $this->slip()], live: true), 'pay');
        $this->assertSame([false, false, 'This slip has been used before.'], [$again['ok'], $again['new'], $again['reason']]);
        // Someone else's is their own
        $this->assertTrue($this->gave($this->runChain(User::factory()->create(), $steps, ['slip' => $this->slip()], live: true), 'pay')['ok']);
        $this->assertSame(2, \DB::table('payment_slips')->count());
    }

    public function test_signs_of_a_fake_slip_are_found_in_its_picture()
    {
        $user = User::factory()->create();
        $real = SlipQr::write('014', '2026102114051234567');
        $good = $this->file($user, 'slip.png', PromptPay::png($real, 900), 'image/png');
        $edited = $this->file($user, 'slip2.png', PromptPay::png(SlipQr::write('014', '9999999999'), 300)."\nAdobe Photoshop 25.0", 'image/png');

        $run = $this->runChain($user, [
            $this->node('fine', 'payments.slip_signs', ['slip' => $good->ref_id, 'checked' => '{{ trigger.slip }}', 'read_text' => 'no']),
            $this->node('fake', 'payments.slip_signs', ['slip' => $edited->ref_id, 'checked' => '{{ trigger.slip }}', 'first_time' => 'yes', 'read_text' => 'no']),
        ], ['slip' => $this->slip()]);

        $this->assertSame(['none', []], [$this->gave($run, 'fine')['level'], $this->gave($run, 'fine')['signs']]);
        $fake = $this->gave($run, 'fake');
        $this->assertSame('high', $fake['level']);
        $this->assertSame([
            'Its QR code is for another transfer than the one the bank found.',
            'The picture was saved by Photoshop, an editing app.',
            'The picture is only 300×300: a bank\'s app saves its slips larger.',
        ], $fake['signs']);
        $this->assertSame(['It is from someone paying for the first time.'], $fake['odd']);
    }

    public function test_baht_are_written_in_thai_words_as_a_receipt_writes_them()
    {
        $this->assertSame('สามร้อยห้าสิบบาทถ้วน', BahtText::of(350));
        $this->assertSame('ยี่สิบเอ็ดบาทห้าสิบสตางค์', BahtText::of(21.5));
        $this->assertSame('หนึ่งล้านเอ็ดบาทถ้วน', BahtText::of(1_000_001));
        $this->assertSame('ห้าสิบสตางค์', BahtText::of(0.5));
        $this->assertSame('ศูนย์บาทถ้วน', BahtText::of(0));

        $run = $this->runChain(User::factory()->create(), [$this->node('words', 'data.number', ['value' => '฿1,250.75', 'style' => 'baht'])]);
        $this->assertSame('หนึ่งพันสองร้อยห้าสิบบาทเจ็ดสิบห้าสตางค์', $this->gave($run, 'words')['value']);
    }

    public function test_a_bank_statement_is_matched_to_orders()
    {
        $user = User::factory()->create();
        // As a Thai bank exports it: a title above, Thai headers, Buddhist years, money in and out apart
        $csv = "รายการเดินบัญชี,,,,\n"
            ."วันที่,รายการ,ถอน,ฝาก,รายละเอียด\n"
            ."20/10/2569,โอนเข้า,,350.00,PromptPay A7 from SOMCHAI\n"
            ."21/10/2569,โอนเข้า,,350.00,PromptPay from SUDA\n"
            ."21/10/2569,ค่าธรรมเนียม,15.00,,Fee\n"
            ."21/10/2569,โอนเข้า,,99.00,PromptPay\n";
        $statement = $this->file($user, 'statement.csv', $csv, 'text/csv');

        $run = $this->runChain($user, [$this->node('match', 'payments.reconcile', ['statement' => $statement->ref_id, 'orders' => '{{ trigger.orders }}', 'order_ref' => 'id', 'order_date' => 'on', 'days' => 3])], ['orders' => [
            ['id' => 'A8', 'amount' => 350, 'on' => '2026-10-21'],
            ['id' => 'A7', 'amount' => '350.00', 'on' => '2026-10-20'],
            ['id' => 'A9', 'amount' => 500, 'on' => '2026-10-21'],
        ]]);

        $out = $this->gave($run, 'match');
        $this->assertSame(['matched' => 2, 'orders_only' => 1, 'statement_only' => 1], $out['counts']);
        $this->assertSame([['A8', 'amount', 'PromptPay from SUDA'], ['A7', 'reference', 'PromptPay A7 from SOMCHAI']], array_map(fn ($one) => [$one['order']['id'], $one['by'], $one['line']['รายละเอียด']], $out['matched']));
        $this->assertSame('A9', $out['orders_only'][0]['id']);
        // The fee went out: no payment, and not left over
        $this->assertSame(['99.00'], array_column($out['statement_only'], 'ฝาก'));
    }

    public function test_a_couriers_cod_payout_is_read_from_excel()
    {
        $user = User::factory()->create();
        $path = tempnam(sys_get_temp_dir(), 'cod').'.xlsx';
        $writer = new Writer;
        $writer->openToFile($path);
        $writer->addRow(Row::fromValues(['Flash Express COD Statement']));
        $writer->addRow(Row::fromValues(['เลขพัสดุ', 'เลขที่คำสั่งซื้อ', 'ยอด COD', 'ค่าธรรมเนียม', 'วันที่โอน']));
        $writer->addRow(Row::fromValues(['TH0123456789A', 'A7', 350, 10.5, '21/10/2569']));
        $writer->addRow(Row::fromValues(['TH0123456790B', 'A8', '1,200.00', 36, '21/10/2569']));
        $writer->close();
        $report = $this->file($user, 'flash-cod.xlsx', (string) file_get_contents($path), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        @unlink($path);

        $out = $this->gave($this->runChain($user, [$this->node('cod', 'payments.cod_report', ['report' => $report->ref_id])]), 'cod');

        $this->assertSame([2, 1550.0, 46.5, 1503.5], [$out['count'], (float) $out['total'], (float) $out['fees'], (float) $out['net']]);
        $this->assertSame(['TH0123456789A', 'A7', 2026], [$out['parcels'][0]['tracking'], $out['parcels'][0]['order'], (int) substr($out['parcels'][0]['paid_on'], 0, 4)]);
    }

    public function test_the_bank_of_thailand_gives_rates_and_holidays()
    {
        Http::fake([
            'gateway.api.bot.or.th/Stat-ExchangeRate/*' => Http::response(['result' => ['data' => ['data_header' => ['last_updated' => '2026-10-20'], 'data_detail' => [
                ['period' => '2026-10-19', 'currency_id' => 'USD', 'currency_name_eng' => 'US Dollar', 'buying_sight' => '33.10', 'buying_transfer' => '33.20', 'selling' => '33.60', 'mid_rate' => '33.40'],
                ['period' => '2026-10-20', 'currency_id' => 'USD', 'currency_name_eng' => 'US Dollar', 'buying_sight' => '33.00', 'buying_transfer' => '33.10', 'selling' => '33.50', 'mid_rate' => '33.30'],
            ]]]]),
            'gateway.api.bot.or.th/financial-institutions-holidays/*' => Http::response(['result' => ['data' => [
                ['Date' => '2026-10-23', 'HolidayDescription' => 'Chulalongkorn Day', 'HolidayDescriptionThai' => 'วันปิยมหาราช', 'HolidayWeekDay' => 'Friday'],
            ]]]),
        ]);
        $user = User::factory()->create();
        $bot = Connection::factory()->for($user)->create(['name' => 'BoT', 'service' => Services::BOT, 'settings' => [], 'secrets' => ['rates_token' => 'rates-t', 'holidays_token' => 'hol-t']])->ref_id;

        $run = $this->runChain($user, [
            $this->node('rate', 'bot.exchange_rate', ['connection' => $bot, 'currency' => 'usd']),
            $this->node('days', 'bot.holidays', ['connection' => $bot, 'year' => '2569']),
            $this->node('open', 'bot.banking_day', ['connection' => $bot, 'date' => '2026-10-22']),
        ]);

        $this->assertSame(['2026-10-20', 33.3], [$this->gave($run, 'rate')['latest']['date'], (float) $this->gave($run, 'rate')['latest']['mid']]);
        $this->assertSame(['วันปิยมหาราช', 2026], [$this->gave($run, 'days')['next']['name_th'], $this->gave($run, 'days')['year']]);
        // A Thursday before a Friday holiday: open, and next open on Monday
        $this->assertSame([true, '2026-10-26'], [$this->gave($run, 'open')['open'], $this->gave($run, 'open')['next_open']]);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'DAILY_AVG_EXG_RATE') && $request->hasHeader('Authorization', 'rates-t') && str_contains($request->url(), 'currency=USD'));
    }

    public function test_the_thai_payment_templates_are_made_of_steps_the_app_has()
    {
        foreach (['line-slip-check', 'line-promptpay-qr', 'kbank-paid-telegram', 'promptpay-refund'] as $key) {
            $template = Templates::all()[$key];
            $this->assertNotEmpty($template['definition']['nodes'], $key);

            foreach ($template['definition']['nodes'] as $node) {
                $this->assertNotNull(NodeTypes::get($node['type']), "{$key}: {$node['type']}");
            }
        }
    }
}
