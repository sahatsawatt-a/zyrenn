<?php

namespace App\Support;

use Illuminate\Http\Response;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;

/** Words handed over as a file to keep: a note's, a transcript's. */
final class TextFile
{
    /** `$text` as `$name`.txt (or another kind of text), anything but a slash in the name kept. */
    public static function download(string $text, string $name, string $extension = 'txt', string $type = 'text/plain'): Response
    {
        $name = str_replace(['/', '\\'], '-', trim($name) ?: 'Untitled');

        return response($text, 200, [
            'Content-Type' => $type.'; charset=utf-8',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $name.'.'.$extension,
                // Headers are ASCII; a Thai name still arrives through filename*
                (Str::slug($name) ?: 'text').'.'.$extension,
            ),
            'Cache-Control' => 'private, no-store',
        ]);
    }
}
