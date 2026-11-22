<?php

namespace App\Support\Workflow\Steps;

use App\Support\Maps\TownPlan;
use App\Support\Maps\TownPlanBusy;
use App\Support\Maps\TownPlanFailed;

/**
 * "DPT: town-plan zone at a point": Thailand's town-planning zone at a
 * latitude and longitude, from DPT's own map service (Maps\TownPlan). A
 * point another run asked already is answered from what was kept; a new
 * one waits its turn rather than ask DPT fast, so a For Each over many rows
 * never bursts.
 */
final class DptZone implements Step
{
    public function run(StepContext $step): StepResult
    {
        $lat = self::degrees($step, 'latitude', 'Latitude');
        $lng = self::degrees($step, 'longitude', 'Longitude');
        $level = $step->setting('level');

        try {
            return new StepResult(TownPlan::zone($lat, $lng, in_array($level, ['city', 'provincial'], true) ? $level : 'auto'));
        } catch (TownPlanBusy $busy) {
            return StepResult::wait('delay', now()->addSeconds($busy->seconds));
        } catch (TownPlanFailed $failed) {
            throw new StepFailed($failed->getMessage());
        }
    }

    /**
     * Degrees, as written. Whether they make a point TownPlan says, as it
     * can tell a latitude and longitude written the other way round.
     *
     * @throws StepFailed
     */
    private static function degrees(StepContext $step, string $setting, string $label): float
    {
        $text = trim($step->text($setting));

        if (! is_numeric($text)) {
            throw new StepFailed($text === '' ? "{$label} is empty." : "{$label} \"{$text}\" is no number of degrees.");
        }

        return (float) $text;
    }
}
