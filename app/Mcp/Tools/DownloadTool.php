<?php

namespace App\Mcp\Tools;

use App\Models\Downloads\Download;
use App\Models\Drive\DriveFolder;
use App\Models\User;
use App\Support\Video\Downloads;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\JsonSchema\Types\Type;
use Illuminate\Support\Sleep;
use Laravel\Mcp\Response;

/**
 * Base for the Downloader's tools: a person's own downloads from links, which
 * go into their own Drive -- so none takes a "project".
 */
abstract class DownloadTool extends UserTool
{
    /** The longest one call waits for a download. */
    protected const LONGEST_WAIT = 120;

    protected function found(User $user, string $ref): Download|Response
    {
        return Download::query()->where('user_id', $user->id)->where('ref_id', $ref)->first()
            ?? Response::error("There is no download {$ref}: get-download without a \"ref_id\" lists the latest.");
    }

    protected function waitArgument(JsonSchema $schema, int $default): Type
    {
        return $schema->integer()->min(0)->max(self::LONGEST_WAIT)->default($default)->description('Seconds to wait for it to end.');
    }

    /** The download once it has ended, or as it is when `$seconds` have passed. */
    protected function waited(Download $download, int $seconds): Download
    {
        $until = now()->addSeconds($seconds);

        while ($download->going() && now()->lt($until)) {
            Sleep::for(1)->second();
            $download = $download->fresh() ?? $download->forceFill(['status' => Download::STOPPED]);
        }

        return $download;
    }

    /**
     * A download as a tool answers with it: what there is to say at this
     * point, and once done the file, or the folder a post's files are in.
     *
     * @return array<string, mixed>
     */
    protected function told(Download $download): array
    {
        $shown = Downloads::shown($download);
        $going = $download->going();
        $folder = $download->driveFolder;

        return array_filter([
            ...array_intersect_key($shown, array_flip(['ref_id', 'url', 'title', 'quality', 'status', 'error'])),
            'percent' => $going ? (int) $shown['percent'] : null,
            'seconds_left' => $going ? $shown['eta'] : null,
            'files' => $shown['files'] ?: null,
            'bytes' => $shown['bytes'],
            'folder' => $folder === null ? null : implode('/', array_map(fn (DriveFolder $one) => $one->name, $folder->ancestry())),
            // A post's are all in its folder; a video is this one (its cover beside it)
            'file' => $download->driveFile === null ? null : array_intersect_key(
                DriveTool::summary($download->driveFile),
                array_flip(['ref_id', 'name', 'url', 'markdown']),
            ),
        ], fn ($value) => $value !== null);
    }
}
