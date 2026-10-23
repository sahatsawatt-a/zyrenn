<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFolder;
use App\Support\Dino\Dino;
use App\Support\Drive\PictureLooks;
use App\Support\Folders;
use RuntimeException;

/**
 * Find similar pictures: the pictures in the workflow's Drive -- or in one
 * folder of it -- that look like one picture, most alike first, as the
 * picture model sees them (PictureLooks). A customer's photo against a
 * folder of products, say.
 */
final class PictureSimilar implements Step
{
    private const MOST = 50;

    public const EMPTY = ['files' => [], 'best' => null, 'count' => 0];

    public function run(StepContext $step): StepResult
    {
        $file = DriveSteps::file($step);
        $path = trim($step->text('folder'));
        $folder = $path === '' ? null : Folders::at($step->owner()->driveFolders(), $path);

        // No such folder holds no pictures
        if ($folder === false) {
            return new StepResult(self::EMPTY);
        }

        $found = self::asking(fn () => PictureLooks::similar(
            $file,
            max(1, min(self::MOST, (int) ($step->setting('limit') ?: 5))),
            $folder instanceof DriveFolder ? $folder : null,
        ));

        $files = array_map(fn (array $one) => [
            ...DriveSteps::summary($one['file']),
            'alike' => $one['score'],
            'same' => $one['score'] >= PictureLooks::SAME,
        ], $found);

        return new StepResult(['files' => $files, 'best' => $files[0] ?? null, 'count' => count($files)]);
    }

    /**
     * What the picture model answers, its being down a failure tried again.
     *
     * @template T
     *
     * @param  callable(): T  $ask
     * @return T
     *
     * @throws StepFailed
     */
    public static function asking(callable $ask): mixed
    {
        if (! Dino::on()) {
            throw new StepFailed('Pictures can\'t be compared on this machine: the picture model is not set up (docker-compose.dino.yml).');
        }

        try {
            return $ask();
        } catch (RuntimeException $e) {
            throw new StepFailed($e->getMessage().'.', retryable: true);
        }
    }
}
