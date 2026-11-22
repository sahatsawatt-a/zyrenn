<?php

namespace App\Support\ThaiPay;

use App\Support\Spreadsheet\Workbook;

/**
 * The rows of a spreadsheet a bank or a courier sends -- CSV, or an Excel
 * or OpenDocument book, read by Workbook -- each a record named by its header: the first row that names
 * enough columns, not a title above it. And which of a row's columns is
 * which, by what the bank or courier calls it, in Thai or English.
 */
final class Sheet
{
    /** The most rows read from one file. */
    public const MOST = 20000;

    /**
     * @return list<array<string, string>>
     *
     * @throws \RuntimeException when it cannot be read
     */
    public static function rows(string $path, string $name): array
    {
        $grid = self::grid($path, $name);

        // The header: the first row with three or more named columns
        $at = null;

        foreach ($grid as $index => $row) {
            if (count(array_filter($row, fn ($one) => trim((string) $one) !== '')) >= 3) {
                $at = $index;
                break;
            }
        }

        if ($at === null) {
            return [];
        }

        $names = array_map(fn ($one) => trim((string) $one), $grid[$at]);
        $rows = [];

        foreach (array_slice($grid, $at + 1, self::MOST) as $row) {
            if (count(array_filter($row, fn ($one) => trim((string) $one) !== '')) === 0) {
                continue;
            }

            $named = [];

            foreach ($names as $index => $one) {
                if ($one !== '') {
                    $named[$one] = trim((string) ($row[$index] ?? ''));
                }
            }

            $rows[] = $named;
        }

        return $rows;
    }

    /**
     * Which column of `$row` holds a thing, by the names it goes by -- the
     * one asked for first, then each synonym, ignoring case and spaces.
     *
     * @param  array<string, mixed>  $row
     * @param  list<string>  $names
     */
    public static function column(array $row, array $names, string $asked = ''): ?string
    {
        $plain = fn (string $one) => mb_strtolower(preg_replace('/[\s_\-.()]+/u', '', $one) ?? $one);
        $keys = array_keys($row);

        foreach (array_filter([$asked, ...$names]) as $name) {
            foreach ($keys as $key) {
                if ($plain((string) $key) === $plain($name)) {
                    return (string) $key;
                }
            }
        }

        // A header that has the name in it: "ยอดเงินเข้า (บาท)", "COD Amount"
        foreach (array_filter([$asked, ...$names]) as $name) {
            foreach ($keys as $key) {
                if (mb_strlen($name) >= 3 && str_contains($plain((string) $key), $plain($name))) {
                    return (string) $key;
                }
            }
        }

        return null;
    }

    /**
     * The first sheet's cells: a CSV's as written, a book's as values
     * (numbers as numbers, dates as "Y-m-d H:i:s").
     *
     * @return list<list<mixed>>
     */
    private static function grid(string $path, string $name): array
    {
        $csv = in_array(Workbook::ext($name), ['csv', 'tsv', 'tab', 'txt'], true);
        $sheet = Workbook::read($path, $csv ? 'file.csv' : $name)['sheets'][0] ?? null;

        if ($sheet === null) {
            return [];
        }

        return array_values(array_map(
            fn (array $row) => array_values(array_map(fn (?array $cell) => $csv ? ($cell['v'] ?? null) : Workbook::value($cell), $row)),
            array_slice($sheet['grid'], 0, self::MOST + 50),
        ));
    }
}
