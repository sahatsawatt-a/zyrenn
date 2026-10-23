<?php

namespace App\Support\Workflow\Steps;

use App\Support\Drive\PictureLooks;

/**
 * Compare two pictures: how alike two of the Drive's pictures look, 0 to 1,
 * and whether they are almost the same picture -- a copy resized,
 * recompressed or cropped a little -- as the picture model sees them (PictureLooks).
 */
final class PictureCompare implements Step
{
    public function run(StepContext $step): StepResult
    {
        $one = DriveSteps::file($step, 'first');
        $other = DriveSteps::file($step, 'second');
        $alike = PictureSimilar::asking(fn () => PictureLooks::compare($one, $other));

        if ($alike === null) {
            throw new StepFailed('One of them is not a picture the model can read (an SVG, or not a picture at all).');
        }

        return new StepResult([
            'alike' => $alike,
            'same' => $alike >= PictureLooks::SAME,
            'first' => DriveSteps::summary($one),
            'second' => DriveSteps::summary($other),
        ]);
    }
}
