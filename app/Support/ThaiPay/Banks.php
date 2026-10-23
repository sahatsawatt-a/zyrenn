<?php

namespace App\Support\ThaiPay;

/**
 * Thailand's banks by the three-digit code the Bank of Thailand gives each:
 * what a slip's QR code names its sending bank by, and what the banks'
 * own APIs ask for.
 */
final class Banks
{
    /** @var array<string, array{short: string, name: string}> */
    public const ALL = [
        '002' => ['short' => 'BBL', 'name' => 'Bangkok Bank'],
        '004' => ['short' => 'KBANK', 'name' => 'Kasikornbank'],
        '006' => ['short' => 'KTB', 'name' => 'Krungthai Bank'],
        '011' => ['short' => 'TTB', 'name' => 'TMBThanachart Bank'],
        '014' => ['short' => 'SCB', 'name' => 'Siam Commercial Bank'],
        '022' => ['short' => 'CIMBT', 'name' => 'CIMB Thai Bank'],
        '024' => ['short' => 'UOBT', 'name' => 'United Overseas Bank (Thai)'],
        '025' => ['short' => 'BAY', 'name' => 'Bank of Ayudhya (Krungsri)'],
        '030' => ['short' => 'GSB', 'name' => 'Government Savings Bank'],
        '033' => ['short' => 'GHB', 'name' => 'Government Housing Bank'],
        '034' => ['short' => 'BAAC', 'name' => 'Bank for Agriculture and Agricultural Cooperatives'],
        '066' => ['short' => 'IBANK', 'name' => 'Islamic Bank of Thailand'],
        '067' => ['short' => 'TISCO', 'name' => 'TISCO Bank'],
        '069' => ['short' => 'KKP', 'name' => 'Kiatnakin Phatra Bank'],
        '070' => ['short' => 'ICBCT', 'name' => 'ICBC (Thai)'],
        '071' => ['short' => 'TCRB', 'name' => 'Thai Credit Bank'],
        '073' => ['short' => 'LHB', 'name' => 'Land and Houses Bank'],
        '098' => ['short' => 'SME', 'name' => 'SME Development Bank'],
    ];

    /** A bank's name, by its code (002) or its short name (BBL); null when unknown. */
    public static function name(?string $code): ?string
    {
        return self::find($code)['name'] ?? null;
    }

    /** A bank's code, by its code or its short name; null when unknown. */
    public static function code(?string $given): ?string
    {
        $given = strtoupper(trim((string) $given));

        foreach (self::ALL as $code => $bank) {
            if ($given === $code || $given === ltrim($code, '0') || $given === $bank['short']) {
                return $code;
            }
        }

        return null;
    }

    /** @return array{short: string, name: string}|null */
    private static function find(?string $given): ?array
    {
        $code = self::code($given);

        return $code === null ? null : self::ALL[$code];
    }
}
