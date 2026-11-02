<?php

namespace App\Support;

use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;

/** Words handed over as a .txt file to keep: a note's, a transcript's. */
final class TextFile
{
    /** `$text` as `$name`.txt, anything but a slash in the name kept. */
    public static function download(string $text, string $name): Response
    {
        $name = str_replace(['/', '\\'], '-', trim($name) ?: 'Untitled');

        return response($text, 200, [
            'Content-Type' => 'text/plain; charset=utf-8',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $name.'.txt',
                // Headers are ASCII; a Thai name still arrives through filename*
                (Str::slug($name) ?: 'text').'.txt',
            ),
            'Cache-Control' => 'private, no-store',
        ]);
    }
}
