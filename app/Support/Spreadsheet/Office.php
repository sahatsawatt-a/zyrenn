<?php

namespace App\Support\Spreadsheet;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * LibreOffice, run headless by the `office` service (docker/office): makes
 * a spreadsheet PhpSpreadsheet can't read -- Apple Numbers, Excel's binary
 * xlsb, StarOffice, Lotus -- into an xlsx it can (Workbook), and an
 * OpenDocument one both ways, whose number formats PhpSpreadsheet mostly
 * loses. Its bytes are sent to it and the made file comes back in the
 * answer: it never fetches from the app.
 */
final class Office
{
    /** How long one file may take to be made over. */
    public const TIMEOUT = 120;

    /** Whether this machine has it: services.office.url is set. */
    public static function on(): bool
    {
        return filled(config('services.office.url'));
    }

    /**
     * The file at `$path` made an xlsx (or `$to`: ods), in a file of its
     * own the caller deletes.
     *
     * @throws RuntimeException when it is off, cannot be reached, or could not
     */
    public static function convert(string $path, string $name, string $to = 'xlsx'): string
    {
        if (! self::on()) {
            throw new RuntimeException('Reading “.'.Workbook::ext($name).'” files isn’t set up on this machine.');
        }

        // A spreadsheet is small: sent whole
        $bytes = @file_get_contents($path);

        if ($bytes === false) {
            throw new RuntimeException('The file couldn’t be read.');
        }

        try {
            $response = Http::timeout(self::TIMEOUT)->connectTimeout(5)
                ->attach('file', $bytes, $name)
                ->post(rtrim((string) config('services.office.url'), '/').'/convert', ['to' => $to]);
        } catch (ConnectionException) {
            throw new RuntimeException('LibreOffice, which reads “.'.Workbook::ext($name).'” files, isn’t running.');
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'LibreOffice answered '.$response->status().'.');
        }

        $made = tempnam(sys_get_temp_dir(), 'sheet') ?: throw new RuntimeException('No room to make it over.');
        file_put_contents($made, $response->body());

        return $made;
    }
}
