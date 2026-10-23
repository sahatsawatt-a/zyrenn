<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\Ocr\Ocr;
use App\Support\ThaiPay\SlipQr;
use App\Support\Workflow\Template;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * "Look for signs of a fake slip": what in a slip's picture does not fit --
 * its QR naming another transfer than the one the bank found, an editing
 * app's mark in the file, a picture far smaller than a bank's app saves, the
 * amount written on it not the bank's (read when the machine has the text
 * reader) -- and what is only odd: paid in the small hours, by someone new.
 * It decides nothing: it gives out the signs and how many, for a person or a
 * later step to weigh.
 */
final class SlipSigns implements Step
{
    /** What editing apps write into the pictures they save. */
    private const EDITORS = ['Photoshop', 'Adobe ImageReady', 'GIMP', 'PicsArt', 'Picsart', 'Snapseed', 'Canva', 'Lightroom', 'Pixlr', 'Meitu', 'Polarr', 'Fotor', 'PhotoDirector', 'Affinity Photo', 'paint.net'];

    public function run(StepContext $step): StepResult
    {
        $picture = DriveSteps::fileIfAny($step, 'slip')
            ?? throw new StepFailed('Give it the slip\'s picture: a Drive file, or the picture a chat message brought.');
        $bytes = (string) Storage::disk(DriveFile::DISK)->get($picture->path);
        $checked = $step->template('checked');
        $checked = is_array($checked) ? $checked : null;
        $signs = [];
        $odd = [];

        // --- Its QR, against the transfer the bank found ---
        $payload = SlipQr::fromPicture($bytes);
        $qr = $payload === null ? null : SlipQr::parse($payload);

        if ($qr === null) {
            $signs[] = 'No slip QR code can be read in the picture.';
        } elseif ($checked !== null) {
            if (is_string($checked['reference'] ?? null) && $checked['reference'] !== '' && $checked['reference'] !== $qr['reference']) {
                $signs[] = 'Its QR code is for another transfer than the one the bank found.';
            }

            $bank = $checked['sender']['bank'] ?? null;

            if (is_string($bank) && $bank !== '' && $qr['sending_bank'] !== null && $bank !== $qr['sending_bank']) {
                $signs[] = 'Its QR code names another bank than the one the bank found.';
            }
        }

        // --- The file itself ---
        $head = substr($bytes, 0, 262144).substr($bytes, -65536);

        foreach (self::EDITORS as $editor) {
            if (stripos($head, $editor) !== false) {
                $signs[] = "The picture was saved by {$editor}, an editing app.";
                break;
            }
        }

        $size = @getimagesizefromstring($bytes);

        if (is_array($size) && max($size[0], $size[1]) < 500) {
            $signs[] = sprintf('The picture is only %d×%d: a bank\'s app saves its slips larger.', $size[0], $size[1]);
        }

        // --- What is written on it, when the machine can read it ---
        $read = null;

        if ($step->setting('read_text') !== 'no' && Ocr::on() && is_numeric($checked['amount'] ?? null)) {
            $read = self::amountsOn($picture);
            $amount = round((float) $checked['amount'], 2);

            if ($read !== null && $read !== [] && ! in_array($amount, $read, true)) {
                $signs[] = sprintf('The amount written on it (%s) is not the bank\'s (%s).', implode(', ', array_map(fn (float $one) => number_format($one, 2), $read)), number_format($amount, 2));
            }
        }

        // --- Only odd ---
        $paidAt = is_string($checked['paid_at'] ?? null) ? $checked['paid_at'] : null;

        try {
            $hour = $paidAt === null ? null : Carbon::parse($paidAt, 'Asia/Bangkok')->setTimezone('Asia/Bangkok')->hour;
        } catch (Throwable) {
            $hour = null;
        }

        if ($hour !== null && $hour < 5) {
            $odd[] = 'It was paid between midnight and five in the morning.';
        }

        if (StepContext::truthy($step->template('first_time'))) {
            $odd[] = 'It is from someone paying for the first time.';
        }

        return new StepResult([
            'level' => match (true) {
                count($signs) >= 2 => 'high',
                count($signs) === 1 => 'medium',
                $odd !== [] => 'low',
                default => 'none',
            },
            'signs' => $signs,
            'odd' => $odd,
            'count' => count($signs),
            'reference' => $qr['reference'] ?? null,
            'amounts_written' => $read,
        ]);
    }

    /**
     * The amounts of baht written on the picture, as the text reader reads
     * them: numbers with two decimals, like 1,250.00. Null when it could not.
     *
     * @return list<float>|null
     */
    private static function amountsOn(DriveFile $picture): ?array
    {
        try {
            $read = Ocr::read(Storage::disk(DriveFile::DISK)->path($picture->path), $picture->name, 'tha+eng', 1);
        } catch (RuntimeException) {
            return null;
        }

        $text = implode("\n", array_map(fn ($page) => Template::text($page['text'] ?? ''), (array) ($read['pages'] ?? [])));
        preg_match_all('/(?<![\d.,])(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})(?![\d])/', $text, $found, PREG_SET_ORDER);

        return array_values(array_unique(array_map(fn (array $one) => round((float) (str_replace(',', '', $one[1]).'.'.$one[2]), 2), $found), SORT_REGULAR));
    }
}
