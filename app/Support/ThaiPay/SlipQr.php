<?php

namespace App\Support\ThaiPay;

use Throwable;
use Zxing\QrReader;

/**
 * The small QR code on a Thai bank's transfer slip. It pays nothing: it
 * holds what a bank's API looks the transfer up by -- the sending bank and
 * the transfer's reference -- written in the EMVCo way under tag 00, the
 * country under 51 and a CRC under 91. TrueMoney's slips hold its own
 * fields under the same tags.
 */
final class SlipQr
{
    /**
     * The text of the QR in a picture (a slip photographed or saved from a
     * bank's app), or null when none can be read.
     */
    public static function fromPicture(string $bytes): ?string
    {
        if ($bytes === '' || ! function_exists('imagecreatefromstring')) {
            return null;
        }

        try {
            $text = (new QrReader($bytes, QrReader::SOURCE_TYPE_BLOB))->text();
        } catch (Throwable) {
            return null;
        }

        return is_string($text) && trim($text) !== '' ? trim($text) : null;
    }

    /**
     * What a slip's QR says, or null when the text is not one.
     *
     * @return array{kind: 'bank'|'truemoney', sending_bank: string|null, sending_bank_name: string|null, reference: string, date: string|null, country: string|null}|null
     */
    public static function parse(string $payload): ?array
    {
        $payload = trim($payload);
        $root = Emv::read($payload);

        if ($root === null || ! isset($root['00'])) {
            return null;
        }

        $inner = Emv::read($root['00']) ?? [];

        // TrueMoney: 00 and 01 both "01", then the kind of event, the id and the date
        if (($inner['00'] ?? null) === '01' && ($inner['01'] ?? null) === '01' && isset($inner['03'])) {
            $date = $inner['04'] ?? null;

            return [
                'kind' => 'truemoney',
                'sending_bank' => null,
                'sending_bank_name' => 'TrueMoney Wallet',
                'reference' => $inner['03'],
                'date' => $date !== null && preg_match('/^(\d{2})(\d{2})(\d{4})$/', $date, $d) ? "{$d[3]}-{$d[2]}-{$d[1]}" : null,
                'country' => $root['51'] ?? null,
            ];
        }

        if (! isset($inner['01'], $inner['02']) || $inner['02'] === '') {
            return null;
        }

        return [
            'kind' => 'bank',
            'sending_bank' => $inner['01'],
            'sending_bank_name' => Banks::name($inner['01']),
            'reference' => $inner['02'],
            'date' => null,
            'country' => $root['51'] ?? null,
        ];
    }

    /** A slip QR's text for a transfer, as a bank writes it: for tests and checks. */
    public static function write(string $sendingBank, string $reference): string
    {
        $text = Emv::field('00', Emv::field('00', '000001').Emv::field('01', $sendingBank).Emv::field('02', $reference))
            .Emv::field('51', 'TH')
            .'9104';

        return $text.Emv::crc($text);
    }
}
