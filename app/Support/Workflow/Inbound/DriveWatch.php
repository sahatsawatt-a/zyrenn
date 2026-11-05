<?php

namespace App\Support\Workflow\Inbound;

use App\Jobs\Workflow\FireDriveFile;
use App\Mcp\Tools\DriveTool;
use App\Models\Drive\DriveFile;
use App\Models\Owner;
use App\Models\Workflow\WorkflowListener;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Ingest;
use App\Support\Workflow\Listeners;
use Illuminate\Support\Str;

/**
 * Workflows started by a file coming into a Drive, in a folder or anywhere,
 * however it came. A workflow never starts itself with a file it saved, and
 * runs that set each other off stop at Engine::MAX_DEPTH.
 */
final class DriveWatch
{
    /** Who listens for files of this owner. */
    public static function key(Owner $owner): string
    {
        return $owner->ownerColumn().':'.$owner->getKey();
    }

    public static function came(DriveFile $file): void
    {
        $listening = WorkflowListener::where('kind', 'drive')->where('key', self::key($file->owner()))->exists();

        if ($listening) {
            FireDriveFile::dispatch($file->id, Engine::$stepping?->id)->afterCommit();
        }
    }

    public static function fire(DriveFile $file, ?WorkflowRun $origin): int
    {
        $summary = collect(DriveTool::summary($file))->except(['user_id', 'project'])->all();

        return Ingest::fire(
            'drive:'.self::key($file->owner()),
            $file->ref_id,
            ['file' => $summary],
            Listeners::for('drive', self::key($file->owner())),
            fn (WorkflowListener $listener) => $listener->workflow_id !== $origin?->workflow_id
                && self::inFolder((string) ($summary['folder'] ?? ''), (string) ($listener->settings['folder'] ?? ''))
                && in_array($listener->settings['kind'] ?? 'any', ['any', $summary['kind'] ?? null], true),
            $origin,
        );
    }

    /** In the folder wanted or one inside it; with none wanted, anywhere. */
    private static function inFolder(string $folder, string $wanted): bool
    {
        $wanted = trim($wanted, '/');

        return $wanted === '' || $folder === $wanted || Str::startsWith($folder, "{$wanted}/");
    }
}
