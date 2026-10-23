<?php

namespace App\Support\ThaiPay;

use BaconQrCode\Renderer\GDLibRenderer;
use BaconQrCode\Writer;
use InvalidArgumentException;

/**
 * A PromptPay QR code: what any Thai bank's app scans to pay -- to a phone
 * number, a national or tax ID, an e-wallet, or a company's biller ID with
 * the references it is paid by. Written as the Thai QR Payment standard
 * has it (EMVCo, tag 29 to a person, tag 30 to a biller), with no bank or
 * account of the shop's own: nothing is asked of anyone to make one.
 */
final class PromptPay
{
    /** PromptPay's application ids: to a person, to a biller. */
    private const PERSON = 'A000000677010111';

    private const BILLER = 'A000000677010112';

    /**
     * The QR's text. `$to` is a phone number (0812345678, +66812345678), a
     * national or tax ID of 13 digits, an e-wallet ID of 15, or -- with
     * `$biller` -- a biller ID of 15, paid with ref1 and ref2. An amount
     * makes it a QR for that amount, scanned once; without one, the payer
     * types it, and it can be printed and used again.
     *
     * @throws InvalidArgumentException when `$to` is none of those
     */
    public static function payload(string $to, ?float $amount = null, bool $biller = false, string $ref1 = '', string $ref2 = ''): string
    {
        $digits = preg_replace('/\D/', '', $to) ?? '';

        if ($biller) {
            if (strlen($digits) !== 15) {
                throw new InvalidArgumentException('A biller ID has 15 digits.');
            }

            $ref1 = strtoupper(trim($ref1));
            $ref2 = strtoupper(trim($ref2));

            if ($ref1 === '' || ! preg_match('/^[A-Z0-9]{1,20}$/', $ref1) || ($ref2 !== '' && ! preg_match('/^[A-Z0-9]{1,20}$/', $ref2))) {
                throw new InvalidArgumentException('A bill is paid with a first reference -- and maybe a second -- of letters A to Z and digits, at most 20 each.');
            }

            $account = Emv::field('30', Emv::field('00', self::BILLER).Emv::field('01', $digits).Emv::field('02', $ref1).($ref2 !== '' ? Emv::field('03', $ref2) : ''));
        } else {
            $account = Emv::field('29', Emv::field('00', self::PERSON).self::proxy($digits));
        }

        if ($amount !== null && ($amount <= 0 || $amount > 9_999_999_999.99)) {
            throw new InvalidArgumentException('The amount is more than nothing, and less than ten billion baht.');
        }

        $text = Emv::field('00', '01')
            // 11: kept and scanned again; 12: for one payment, of its amount
            .Emv::field('01', $amount === null ? '11' : '12')
            .$account
            .Emv::field('53', '764')
            .($amount === null ? '' : Emv::field('54', number_format($amount, 2, '.', '')))
            .Emv::field('58', 'TH')
            .'6304';

        return $text.Emv::crc($text);
    }

    /** The QR drawn, as a PNG: black on white, with the quiet border scanners want. */
    public static function png(string $payload, int $size = 512): string
    {
        return (new Writer(new GDLibRenderer($size, 4)))->writeString($payload);
    }

    /** Whom it pays, as PromptPay names them: a phone, an ID, an e-wallet. */
    private static function proxy(string $digits): string
    {
        return match (true) {
            // 0812345678 or 66812345678: 0066812345678
            strlen($digits) === 10 && $digits[0] === '0' => Emv::field('01', '0066'.substr($digits, 1)),
            strlen($digits) === 11 && str_starts_with($digits, '66') => Emv::field('01', '00'.$digits),
            strlen($digits) === 13 => Emv::field('02', $digits),
            strlen($digits) === 15 => Emv::field('03', $digits),
            default => throw new InvalidArgumentException('Pay to a phone number (10 digits), a national or tax ID (13) or an e-wallet ID (15).'),
        };
    }
}
