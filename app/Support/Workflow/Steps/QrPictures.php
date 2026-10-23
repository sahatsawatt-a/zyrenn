<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;

/**
 * A QR's picture a payment gateway drew -- given as bytes, not text to draw
 * it from (ThaiPayCalls::keepQr does that) -- kept in the Drive under the
 * step's "folder", to send in a chat.
 */
final class QrPictures
{
    /**
     * @return array<string, mixed>|null what the step gives out about the file; null when there are no bytes
     */
    public static function keep(StepContext $step, string $bytes, string $name): ?array
    {
        if ($bytes === '') {
            return null;
        }

        $temp = (string) tempnam(sys_get_temp_dir(), 'workflow-qr-');
        file_put_contents($temp, $bytes);

        try {
            $file = DriveFile::keep($temp, DriveFile::nameOnly($name) ?: 'QR.png', $step->owner(), DriveSteps::folder($step), $step->run->actor());
        } finally {
            @unlink($temp);
        }

        return DriveSteps::summary($file);
    }
}
