<?php

namespace App\Support\Ocr;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The text reader: the `ocr` service (docker/ocr, Tesseract and poppler), on
 * a machine that loads docker/ocr/compose.yml. It reads the words in a
 * picture, and in a PDF both the text it holds and what is read off its
 * pages. Asked through here by the Lab.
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
}
