<?php

namespace App\Support\ThaiPay;

use OpenSpout\Reader\XLSX\Reader;
use Throwable;

/**
 * The rows of a spreadsheet a bank or a courier sends -- CSV, or Excel's
 * XLSX -- each a record named by its header: the first row that names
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
        $grid = strtolower(pathinfo($name, PATHINFO_EXTENSION)) === 'xlsx' ? self::xlsx($path) : self::csv($path);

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

    /** @return list<list<mixed>> */
    private static function csv(string $path): array
    {
        $text = (string) file_get_contents($path);
        // Thai banks' exports are often in Windows-874, not UTF-8
        $text = mb_check_encoding($text, 'UTF-8') ? $text : (string) mb_convert_encoding($text, 'UTF-8', 'CP874');
        $text = preg_replace('/^\xEF\xBB\xBF/', '', $text) ?? $text;
        $first = strtok($text, "\n") ?: '';
        $by = substr_count($first, "\t") > substr_count($first, ',') ? "\t" : (substr_count($first, ';') > substr_count($first, ',') ? ';' : ',');
        $grid = [];
        $handle = fopen('php://temp', 'r+') ?: throw new \RuntimeException('It could not be read.');
        fwrite($handle, $text);
        rewind($handle);

        while (($row = fgetcsv($handle, null, $by, '"', '')) !== false && count($grid) <= self::MOST + 50) {
            $grid[] = $row;
        }

        fclose($handle);

        return $grid;
    }

    /** @return list<list<mixed>> */
    private static function xlsx(string $path): array
    {
        $reader = new Reader;

        try {
            $reader->open($path);
            $grid = [];

            foreach ($reader->getSheetIterator() as $sheet) {
                foreach ($sheet->getRowIterator() as $row) {
                    $grid[] = array_map(fn ($cell) => $cell instanceof \DateTimeInterface ? $cell->format('Y-m-d H:i:s') : $cell, $row->toArray());

                    if (count($grid) > self::MOST + 50) {
                        break;
                    }
                }

                break;
            }

            return $grid;
        } catch (Throwable $e) {
            throw new \RuntimeException('It could not be read as an Excel file: '.$e->getMessage());
        } finally {
            $reader->close();
        }
    }
}
