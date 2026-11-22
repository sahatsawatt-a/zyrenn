<?php

namespace App\Support\Ocr;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The text reader: the `ocr` service (docker/ocr, Tesseract and poppler), on
 * a machine that loads docker/ocr/compose.yml. It reads the words in a
 * picture, and in a PDF both the text it holds and what is read off its
 * pages. Asked through here by the Lab, a slip's workflow step, and
 * PdfExtracting, which takes a Drive PDF apart (#77).
 */
final class Ocr
{
    /** The languages it reads, as Tesseract names them, and what they are called. */
    public const LANGUAGES = ['tha+eng' => 'Thai and English', 'eng' => 'English', 'tha' => 'Thai'];

    /** Whether this machine has it: services.ocr.url is set. */
    public static function on(): bool
    {
        return filled(config('services.ocr.url'));
    }

    /**
     * The words of the picture or PDF at `$path`, as docker/ocr/server.py
     * gives them: {kind, lang, page_count, pages: [{width, height, text,
     * confidence, words, picture?, embedded?, embedded_quality?}], ms}.
     *
     * @return array<string, mixed>
     *
     * @throws RuntimeException when it is off, cannot be reached, or could not
     */
    public static function read(string $path, string $name, string $lang = 'tha+eng', int $pages = 5): array
    {
        if (! self::on()) {
            throw new RuntimeException('Reading text is not set up on this machine');
        }

        $file = fopen($path, 'r') ?: throw new RuntimeException('The file could not be read');

        try {
            $response = Http::timeout(300)->connectTimeout(5)
                ->attach('file', $file, $name)
                ->post(rtrim((string) config('services.ocr.url'), '/').'/read', ['lang' => $lang, 'pages' => $pages]);
        } catch (ConnectionException) {
            throw new RuntimeException('The text reader is not running');
        } finally {
            if (is_resource($file)) {
                fclose($file);
            }
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The text reader answered '.$response->status());
        }

        return (array) $response->json();
    }

    /** How long a whole PDF may take: its text and pictures, no OCR -- seconds, a long one a minute. */
    public const EXTRACT_TIMEOUT = 300;

    /**
     * The digital PDF at `$path` taken apart (#77): {id, page_count, kind
     * (digital|mixed|scanned|empty), pages: [{kind: text|empty|scan|ocr-layer,
     * text}], pictures: [{page, width, height, ext}], ms}. Nothing is read by
     * OCR. Its pictures are fetched with picture() by the `id`, then
     * forgetExtract().
     *
     * @return array<string, mixed>
     *
     * @throws RuntimeException
     */
    public static function extract(string $path, string $name): array
    {
        if (! self::on()) {
            throw new RuntimeException('Reading text is not set up on this machine');
        }

        $file = fopen($path, 'r') ?: throw new RuntimeException('The file could not be read');

        try {
            $response = Http::timeout(self::EXTRACT_TIMEOUT)->connectTimeout(5)
                ->attach('file', $file, $name)
                ->post(self::url('/extract'));
        } catch (ConnectionException) {
            throw new RuntimeException('The text reader is not running');
        } finally {
            if (is_resource($file)) {
                fclose($file);
            }
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The text reader answered '.$response->status());
        }

        return (array) $response->json();
    }

    /**
     * The n-th picture an extract found (from 0), copied to `$to`.
     *
     * @throws RuntimeException
     */
    public static function picture(string $extract, int $n, string $to): void
    {
        try {
            $response = Http::timeout(60)->connectTimeout(5)->withOptions(['sink' => $to])->get(self::url("/extracts/{$extract}/pictures/{$n}"));
        } catch (ConnectionException) {
            throw new RuntimeException('The text reader is not running');
        }

        if (! $response->successful()) {
            throw new RuntimeException('A picture from the PDF couldn’t be taken');
        }
    }

    /** Lets go of an extract's work on the reader. */
    public static function forgetExtract(string $extract): void
    {
        rescue(fn () => Http::timeout(10)->connectTimeout(5)->delete(self::url("/extracts/{$extract}")), report: false);
    }

    private static function url(string $path): string
    {
        return rtrim((string) config('services.ocr.url'), '/').$path;
    }
}
