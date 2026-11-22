<?php

namespace Tests\Feature;

use App\Models\User;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Support\Maps\TownPlan;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * "DPT: town-plan zone at a point": the zone at a latitude and longitude
 * from DPT's map service -- asked gently, each point once, a new point after
 * the last by a few seconds, and never again soon after DPT asks to slow
 * down. The answers faked are what DPT gave for these points on 2026-11-21.
 */
class WorkflowDptZoneTest extends TestCase
{
    use RefreshDatabase;

    /** DPT's answers on layer 5 (provincial zones), by "lng,lat"; layer 4 was empty for all. */
    private const KHON_KAEN = [
        '102.81991,16.42309' => [4400.0, '1.17'],
        '102.44409,16.48966' => [4400.0, '1.14'],
        '102.46568,16.50305' => [8700.0, '4.3'],
        '102.74233,16.12252' => [8600.0, '3.8'],
    ];

    /** @var list<array{layer: int, point: string}> */
    private array $asked = [];

    /** A status DPT answers every question with from now, when set. */
    private ?int $status = null;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
    }

    /**
     * DPT as it answered, with a city plan's zone where $city says -- or
     * $this->status, once a test sets it.
     *
     * @param  array<string, array{0: float, 1: string}>  $city
     */
    private function fakeDpt(array $city = []): void
    {
        Http::fake(function (Request $request) use ($city) {
            $this->assertStringStartsWith(TownPlan::PROXY.'?'.TownPlan::SERVICE.'/', $request->url());
            $this->assertSame(TownPlan::REFERER, $request->header('Referer')[0]);
            $this->assertStringContainsString('Mozilla/5.0', $request->header('User-Agent')[0]);
            preg_match('#MapServer/(\d+)/query\?geometry=([\d.]+,[\d.]+)&#', $request->url(), $m);
            $this->asked[] = ['layer' => (int) $m[1], 'point' => $m[2]];

            if ($this->status !== null) {
                return Http::response('Too many requests', $this->status);
            }

            $features = match ((int) $m[1]) {
                TownPlan::CITY => isset($city[$m[2]]) ? [['attributes' => ['PL_USE' => $city[$m[2]][0], 'PL_BLOCK' => $city[$m[2]][1], 'PL_FAR_MAX' => 5.0, 'PL_BCR_MAX' => 0.0]]] : [],
                TownPlan::PROVINCE => isset(self::KHON_KAEN[$m[2]]) ? [['attributes' => ['PL_USE' => self::KHON_KAEN[$m[2]][0], 'PL_BLOCK' => self::KHON_KAEN[$m[2]][1], 'PL_FAR_MAX' => null, 'PL_BCR_MAX' => null]]] : [],
                TownPlan::PLANS => [
                    ['attributes' => ['NAME' => 'ผังเมืองรวมจังหวัดขอนแก่น']],
                    ...isset($city[$m[2]]) ? [['attributes' => ['NAME' => 'ผังเมืองรวมเมืองขอนแก่น']]] : [],
                ],
            };

            return Http::response(['features' => $features]);
        });
    }

    private function zone(User $user, string $lat, string $lng, string $level = 'auto'): WorkflowRun
    {
        return $this->runInLine($user, ['zone' => ['dpt.zone', ['latitude' => $lat, 'longitude' => $lng, 'level' => $level]]]);
    }

    private function step(WorkflowRun $run, string $key = 'zone'): WorkflowNodeRun
    {
        return $run->steps()->where('node_key', $key)->sole();
    }

    public function test_the_zone_at_a_point_is_dpts_with_its_thai_name_colour_block_and_plan()
    {
        $this->fakeDpt();
        $user = User::factory()->create();

        $run = $this->zone($user, '16.42309', '102.81991');

        $this->assertSame(RunStatus::Succeeded, $run->status, json_encode($this->step($run)->error));
        $this->assertSame([
            'found' => true, 'code' => 4400, 'name' => 'ชุมชน', 'colour' => '#f57d96', 'colour_th' => 'สีชมพู', 'block' => '1.17',
            'plan' => 'ผังเมืองรวมจังหวัดขอนแก่น', 'level' => 'provincial', 'far' => null, 'bcr' => null, 'lat' => 16.42309, 'lng' => 102.81991,
        ], $this->step($run)->output);
        // The city plan's zones first, then the province's, then the plan's name
        $this->assertSame([TownPlan::CITY, TownPlan::PROVINCE, TownPlan::PLANS], array_column($this->asked, 'layer'));

        // The same point again is answered from what was kept, even written longer
        $this->travel(TownPlan::GAP + 1)->seconds();
        $again = $this->zone($user, '16.423091', '102.819912');
        $this->assertSame('ชุมชน', $this->step($again)->output['name']);
        $this->assertCount(3, $this->asked);
    }

    public function test_the_known_khon_kaen_points_come_out_as_dpt_gave_them()
    {
        $this->fakeDpt();
        $user = User::factory()->create();
        $points = [
            ['16.489658', '102.44409', 4400, '1.14', 'สีชมพู'],
            ['16.5030517', '102.4656777', 8700, '4.3', 'สีขาวมีกรอบและเส้นทแยงสีเขียว'],
            ['16.122522', '102.742331', 8600, '3.8', 'สีเขียว'],
        ];

        foreach ($points as [$lat, $lng, $code, $block, $colour]) {
            $this->travel(TownPlan::GAP + 1)->seconds();
            $out = $this->step($this->zone($user, $lat, $lng, 'provincial'))->output;

            $this->assertSame([$code, $block, $colour, 'provincial'], [$out['code'], $out['block'], $out['colour_th'], $out['level']]);
        }

        // Provincial only: the city plan's layer is never asked
        $this->assertSame([5, 2, 5, 2, 5, 2], array_column($this->asked, 'layer'));
    }

    public function test_a_city_plan_comes_first_and_says_its_own_name_and_limits()
    {
        $this->fakeDpt(city: ['102.81991,16.42309' => [2000.0, '2.3']]);
        $user = User::factory()->create();

        $out = $this->step($this->zone($user, '16.42309', '102.81991'))->output;

        $this->assertSame([2000, 'พาณิชยกรรมและที่อยู่อาศัยหนาแน่นมาก', 'สีแดง', 'city', 'ผังเมืองรวมเมืองขอนแก่น', 5, null], [$out['code'], $out['name'], $out['colour_th'], $out['level'], $out['plan'], $out['far'], $out['bcr']]);
        $this->assertSame([TownPlan::CITY, TownPlan::PLANS], array_column($this->asked, 'layer'));
    }

    public function test_a_point_no_plan_covers_is_not_found_and_one_outside_thailand_is_never_asked()
    {
        $this->fakeDpt();
        $user = User::factory()->create();

        $none = $this->step($this->zone($user, '15.0', '101.0'))->output;
        $this->assertFalse($none['found']);
        $this->assertNull($none['code']);
        $this->assertCount(2, $this->asked);

        $tokyo = $this->step($this->zone($user, '35.6812', '139.7671'))->output;
        $this->assertFalse($tokyo['found']);
        $this->assertCount(2, $this->asked);

        $swapped = $this->step($this->zone($user, '102.81991', '16.42309'));
        $this->assertSame(NodeStatus::Failed, $swapped->status);
        $this->assertStringContainsString('swapped', json_encode($swapped->error, JSON_UNESCAPED_UNICODE));
    }

    public function test_a_new_point_waits_its_turn_rather_than_ask_dpt_fast()
    {
        $this->fakeDpt();
        $user = User::factory()->create();

        $run = $this->runInLine($user, [
            'one' => ['dpt.zone', ['latitude' => '16.42309', 'longitude' => '102.81991', 'level' => 'provincial']],
            'two' => ['dpt.zone', ['latitude' => '16.489658', 'longitude' => '102.44409', 'level' => 'provincial']],
        ]);

        $this->assertSame(NodeStatus::Succeeded, $this->step($run, 'one')->status);
        $this->assertSame(NodeStatus::Waiting, $this->step($run, 'two')->status);
        $this->assertCount(2, $this->asked);

        $this->travel(TownPlan::GAP + 1)->seconds();
        $this->work();

        $this->assertSame(RunStatus::Succeeded, $run->fresh()->status);
        $this->assertSame('1.14', $this->step($run, 'two')->output['block']);
        $this->assertCount(4, $this->asked);
    }

    public function test_dpt_asking_to_slow_down_fails_plainly_and_leaves_it_alone_a_while()
    {
        $this->fakeDpt();
        $user = User::factory()->create();
        $this->zone($user, '16.42309', '102.81991', 'provincial');

        $this->travel(TownPlan::GAP + 1)->seconds();
        $this->status = 429;
        $slowed = $this->step($this->zone($user, '16.489658', '102.44409', 'provincial'));

        $this->assertSame(NodeStatus::Failed, $slowed->status);
        $this->assertStringContainsString('slow down', json_encode($slowed->error));
        $this->assertSame(1, $slowed->attempt);
        $this->assertCount(3, $this->asked);

        // A new point isn't asked at all for a while; one already kept is still answered
        $this->travel(TownPlan::GAP + 1)->seconds();
        $this->assertSame(NodeStatus::Failed, $this->step($this->zone($user, '16.122522', '102.742331', 'provincial'))->status);
        $this->assertSame('1.17', $this->step($this->zone($user, '16.42309', '102.81991', 'provincial'))->output['block']);
        $this->assertCount(3, $this->asked);
    }
}
