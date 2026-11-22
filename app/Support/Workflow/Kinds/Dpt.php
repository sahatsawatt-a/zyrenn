<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * The Department of Public Works and Town & Country Planning's map service:
 * Thailand's town-planning zone (สีผังเมือง) at a point. No account. Run by
 * Steps\DptZone.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Dpt
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [
            Kind::of('dpt.zone', Steps\DptZone::class, 'DPT: town-plan zone at a point', 'map-pinned', 'Thailand\'s town-planning zone (สีผังเมือง) at a latitude and longitude, from DPT\'s own map service. No account is needed. Gives out found (no when no plan covers the point), code (4400), name (ชุมชน), colour (#f57d96), colour_th (สีชมพู), block (1.17), plan (ผังเมืองรวมจังหวัดขอนแก่น), level (city or provincial), far and bcr (the most floor area and building cover, when DPT says), lat and lng. DPT has a rate limit: each point\'s answer is kept for half a year, and a new point waits a few seconds after the last one asked.', [
                ['name' => 'latitude', 'label' => 'Latitude', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.location.lat }}', 'help' => 'Degrees, like 16.42309.'],
                ['name' => 'longitude', 'label' => 'Longitude', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.location.lng }}', 'help' => 'Degrees, like 102.81991.'],
                ['name' => 'level', 'label' => 'Plan', 'type' => 'choice', 'required' => true, 'default' => 'auto', 'options' => ['auto' => 'A city plan where there is one, else the province\'s', 'provincial' => 'The province\'s plan only', 'city' => 'A city or community plan only']],
            ]),
        ];
    }
}
