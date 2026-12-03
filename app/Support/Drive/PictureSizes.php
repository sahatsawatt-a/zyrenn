<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use App\Models\User;

/**
 * How large the pictures a note shows are, told with its page: each is left
 * its room before it has come, so the words under it don't move, and one far
 * down isn't fetched until it is read to (MediaView).
 */
final class PictureSizes
{
    /**
     * Each Drive picture in the note whose size is known, by its ref_id:
     * its width and height in pixels. Those of the note's own space, and the
     * reader's own.
     *
     * @param  array<string, mixed>|null  $content  what it says, when not as it is kept (its synced blocks opened)
     * @return array<string, array{int, int}>
     */
    public static function in(Note $note, ?User $reader = null, ?array $content = null): array
    {
        // Looked for in the text it is kept as: a long note isn't read into
        // arrays only for this
        $json = $content === null
            ? (string) $note->getRawOriginal('content')
            : (string) json_encode($content, JSON_UNESCAPED_SLASHES);

        if (! preg_match_all('#/drive/files/([A-Za-z0-9]+)#', str_replace('\/', '/', $json), $found)) {
            return [];
        }

        return DriveFile::query()
            ->whereIn('ref_id', array_values(array_unique($found[1])))
            ->whereNotNull('width')
            ->where(fn ($any) => $any
                ->where(fn ($own) => $own->where('user_id', $note->user_id)->where('project_id', $note->project_id))
                ->when($reader !== null, fn ($query) => $query->orWhere('user_id', $reader?->id)))
            ->get(['ref_id', 'width', 'height'])
            ->mapWithKeys(fn (DriveFile $file) => [$file->ref_id => [(int) $file->width, (int) $file->height]])
            ->all();
    }
}
