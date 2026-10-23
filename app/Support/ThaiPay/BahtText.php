<?php

namespace App\Support\ThaiPay;

/**
 * An amount of baht in Thai words, as a receipt, a cheque or a tax invoice
 * writes it: 350 is สามร้อยห้าสิบบาทถ้วน, 21.50 is ยี่สิบเอ็ดบาทห้าสิบสตางค์ --
 * the way Excel's BAHTTEXT does: เอ็ด for a one after tens, ยี่ for a two in
 * the tens, millions counted again from the start.
 */
final class BahtText
{
    private const DIGITS = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];

    private const PLACES = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];

    public static function of(float $amount): string
    {
        $minus = $amount < 0;
        $satang = (int) round(abs($amount) * 100);
        $baht = intdiv($satang, 100);
        $satang %= 100;

        $words = match (true) {
            $baht === 0 && $satang === 0 => 'ศูนย์บาทถ้วน',
            $baht === 0 => self::number($satang).'สตางค์',
            default => self::number($baht).'บาท'.($satang === 0 ? 'ถ้วน' : self::number($satang).'สตางค์'),
        };

        return ($minus ? 'ลบ' : '').$words;
    }

    /** A whole number in Thai words, as it is said: 21 is ยี่สิบเอ็ด, 0 ศูนย์. */
    public static function words(int $number): string
    {
        return $number === 0 ? 'ศูนย์' : ($number < 0 ? 'ลบ' : '').self::number(abs($number));
    }

    /** A whole number in Thai words, millions read again from the start. */
    private static function number(int $number, bool $higher = false): string
    {
        if ($number >= 1_000_000) {
            return self::number(intdiv($number, 1_000_000), $higher).'ล้าน'.self::below($number % 1_000_000, true);
        }

        return self::below($number, $higher);
    }

    /** Under a million: each digit and its place; a lone trailing one is เอ็ด after anything bigger. */
    private static function below(int $number, bool $higher): string
    {
        $digits = array_reverse(str_split((string) $number));
        $words = '';

        foreach ($digits as $place => $digit) {
            $digit = (int) $digit;

            if ($digit < 1 || $digit > 9) {
                continue;
            }

            $words = match (true) {
                $place === 0 && $digit === 1 && ($number > 1 || $higher) => 'เอ็ด',
                $place === 1 && $digit === 1 => 'สิบ',
                $place === 1 && $digit === 2 => 'ยี่สิบ',
                default => self::DIGITS[$digit].self::PLACES[$place],
            }.$words;
        }

        return $words;
    }
}
