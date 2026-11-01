<?php

namespace App\Support\Layout;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The document reader: the `layout` service (docker/layout, #86), on a
 * machine that loads docker/layout/compose.yml. Each way of reading a page's
 * layout -- Tesseract alone, a layout model with Tesseract, a whole pipeline,
 * a vision-language model -- on its own, answering the same shape. Asked
 * through here by the Lab's Documents tab.
 */
final class Layout
{
    /** Whether this machine has it: services.layout.url is set. */
    public static function on(): bool
    {
        return filled(config('services.layout.url'));
    }

    /**
     * The methods it offers, as docker/layout/server.py lists them: [{key,
     * name, about, variants}]. Empty when it is off or not answering.
     *
     * @return list<array<string, mixed>>
     */
    public static function methods(): array
    {
        if (! self::on()) {
            return [];
        }

        return Cache::remember('layout.methods', 60, function () {
            try {
                $methods = Http::timeout(5)->connectTimeout(2)->get(self::url('/health'))->json('methods');
            } catch (ConnectionException) {
                return [];
            }

            return is_array($methods) ? array_values(array_filter($methods, is_array(...))) : [];
        });
    }

    /**
     * One method's reading of the picture or PDF at `$path` (a PDF's first
     * page): {regions: [{kind, box, text, order}], text, markdown, tables,
     * notes, ms, width, height}.
     *
     * @return array<string, mixed>
     *
     * @throws RuntimeException when it is off, cannot be reached, or could not
     */
    public static function read(string $path, string $name, string $method, string $lang = 'tha+eng', ?string $variant = null): array
    {
        if (! self::on()) {
            throw new RuntimeException('Reading documents is not set up on this machine');
        }

        $file = fopen($path, 'r') ?: throw new RuntimeException('The file could not be read');

        try {
            // A vision-language model on a whole page can take minutes, the first time with its loading
            $response = Http::timeout(600)->connectTimeout(5)
                ->attach('file', $file, $name)
                ->post(self::url('/read'), array_filter(['method' => $method, 'lang' => $lang, 'variant' => $variant]));
        } catch (ConnectionException) {
            throw new RuntimeException('The document reader is not running');
        } finally {
            if (is_resource($file)) {
                fclose($file);
            }
        }

        if (! $response->successful()) {
            $said = $response->json('error');

            throw new RuntimeException(is_string($said) && $said !== '' ? $said : 'The document reader answered '.$response->status());
        }

        return (array) $response->json();
    }

    private static function url(string $path): string
    {
        return rtrim((string) config('services.layout.url'), '/').$path;
    }
}
