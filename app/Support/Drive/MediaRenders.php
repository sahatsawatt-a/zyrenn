<?php

namespace App\Support\Drive;

use App\Jobs\RenderMedia;
use App\Models\Drive\DriveFile;
use App\Models\Owner;
use App\Models\Project;
use App\Models\User;
use App\Support\Media\Media;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;

/**
 * Edits of videos and sounds being made (MediaEdit, by RenderMedia on its own
 * queue), followed by an id: waiting, making (how far), done (the file) or
 * failed (why). An edit is kept as a copy in the Drive -- beside the video
 * opened when it is the same Drive's -- or put in the place of the video
 * opened, which every note and board showing it then shows; one that was an
 * original is kept beside it as it was, so the edit can be changed again
 * from it. As the photo editor does (PhotoEditController).
 *
 * @phpstan-import-type Edit from MediaEdit
 *
 * @phpstan-type Render array{state: string, by: int, opened: string, as: string, say: string, duration: float, done?: float, file?: array<string, mixed>, error?: string, loudness?: array<string, mixed>}
 */
final class MediaRenders
{
    public const AS = ['copy', 'replace'];

    private const KEPT_HOURS = 24;

    /**
     * Starts making `$edit` of the videos opened: as a copy kept in
     * `$owner`'s Drive, named `$name` (or "<opened> (edited)"), or in the
     * place of `$opened`. Answers the render's id.
     *
     * @param  array<string, mixed>  $given  what passed MediaEdit::rules()
     *
     * @throws ValidationException when it cannot be
     */
    public static function start(DriveFile $opened, array $given, string $as, User $by, Owner $owner, ?string $name = null): string
    {
        if ($as === 'replace' && Gate::forUser($by)->denies('update', $opened)) {
            throw ValidationException::withMessages(['as' => 'Only those who may change it can put the edit in its place: keep it as a copy.']);
        }

        ['edit' => $edit, 'duration' => $duration, 'kind' => $kind] = MediaEdit::checked($given, $by);

        // In its place only as what it is: a video made a sound, or a sound a video, is a copy
        if ($as === 'replace' && $opened->kind !== $kind) {
            throw ValidationException::withMessages(['as' => "\"{$opened->name}\" is a {$opened->kind}, and the edit makes a ".($kind === 'audio' ? 'sound' : 'video').': keep it as a copy.']);
        }
        $id = (string) Str::uuid();

        Cache::put(self::key($id), [
            'state' => 'waiting',
            'by' => $by->id,
            'opened' => $opened->ref_id,
            'as' => $as,
            'say' => MediaEdit::say($edit),
            'duration' => $duration,
            'kind' => $kind,
        ], now()->addHours(self::KEPT_HOURS));

        RenderMedia::dispatch($id, $edit, $kind, $opened->id, $as, $by->id, $owner instanceof Project ? ['project', $owner->id] : ['user', $owner->getKey()], $name);

        return $id;
    }

    /**
     * How a render is going, for whoever started it: null for one that is not theirs, or gone.
     *
     * @return Render|null
     */
    public static function of(string $id, User $by): ?array
    {
        /** @var Render|null $render */
        $render = Cache::get(self::key($id));

        if ($render === null || $render['by'] !== $by->id) {
            return null;
        }

        // How far it is, from the video service while it is made
        if (in_array($render['state'], ['waiting', 'making'], true)) {
            $now = Media::progress($id);
            $render['done'] = (float) $now['done'];
            $render['state'] = in_array($now['state'], ['fetching', 'making'], true) ? 'making' : $render['state'];
        }

        return $render;
    }

    /**
     * Makes the edit and keeps it, as RenderMedia asks: the file it is in.
     *
     * @param  Edit  $edit
     */
    public static function make(string $id, array $edit, string $kind, DriveFile $opened, string $as, User $by, Owner $owner, ?string $name): DriveFile
    {
        self::put($id, ['state' => 'making', 'done' => 0]);
        // (array_column passes over title cards: they have no file)
        $refs = array_values(array_unique(array_column($edit['pieces'], 'source')));
        $videos = DriveFile::query()->whereIn('ref_id', $refs)->get()->keyBy('ref_id')->all();
        $music = $edit['sound']['music'] ? DriveFile::query()->where('ref_id', $edit['sound']['music'])->first() : null;
        $out = (string) tempnam(sys_get_temp_dir(), 'media');

        try {
            $made = Media::render($id, $edit, $videos, $music, $out);
            $ext = $kind === 'audio' ? 'm4a' : 'mp4';
            $file = $as === 'replace'
                ? self::replace($opened, $out, $edit, $ext, $by)
                : self::copy($opened, $out, $edit, $ext, $by, $owner, $name);
        } finally {
            @unlink($out);
        }

        // Kept as the page and MCP read it: dates as text, not objects
        self::put($id, [
            'state' => 'done',
            'done' => 1,
            'file' => json_decode((string) json_encode(($file->fresh() ?? $file)->card()), true),
            ...($made['loudness'] !== null ? ['loudness' => $made['loudness']] : []),
        ]);

        return $file;
    }

    public static function failed(string $id, string $why): void
    {
        self::put($id, ['state' => 'failed', 'error' => $why]);
    }

    /**
     * The edit kept as a new file: beside the video opened when it is the
     * same Drive's, made from the original the video opened was made from.
     *
     * @param  Edit  $edit
     */
    private static function copy(DriveFile $opened, string $out, array $edit, string $ext, User $by, Owner $owner, ?string $name): DriveFile
    {
        $sameOwner = $opened->getAttribute($owner->ownerColumn()) === $owner->getKey();
        $folder = $sameOwner ? $opened->folder : null;
        $base = trim((string) $name) !== '' ? pathinfo(DriveFile::nameOnly((string) $name), PATHINFO_FILENAME) : pathinfo($opened->name, PATHINFO_FILENAME).' (edited)';
        $file = DriveFile::keep($out, DriveFile::freeName($owner, $folder?->id, $base, $ext), $owner, $folder, $by);
        // What it is, as made -- not guessed from its bytes, which may take a sound for a video
        $file->fill([
            'source_id' => ($opened->source ?? $opened)->id,
            'edit' => $edit,
            'mime' => $ext === 'm4a' ? 'audio/mp4' : 'video/mp4',
            'kind' => $ext === 'm4a' ? 'audio' : 'video',
        ])->save();

        return $file;
    }

    /**
     * The edit put in the place of the video opened: the same file and link,
     * other bytes. One that was an original is kept beside it as it was, and
     * the edit's pieces of it point there.
     *
     * @param  Edit  $edit
     */
    private static function replace(DriveFile $file, string $out, array $edit, string $ext, User $by): DriveFile
    {
        $owner = $file->owner();

        DB::transaction(function () use ($file, $out, $edit, $ext, $by, $owner) {
            $before = $file->path;
            $kept = false;

            if ($file->source_id === null) {
                $original = $file->replicate(['ref_id', 'source_id', 'edit']);
                $original->name = DriveFile::freeName($owner, $file->folder_id, pathinfo($file->name, PATHINFO_FILENAME).' (original)', $file->ext ?? $ext);
                $original->save();
                $file->source_id = $original->id;
                $kept = true;

                // What was made of it is made of the original now
                $edit['pieces'] = array_map(fn (array $piece) => ($piece['source'] ?? null) === $file->ref_id ? [...$piece, 'source' => $original->ref_id] : $piece, $edit['pieces']);
            }

            $path = $owner->driveDirectory().'/'.Str::random(32).".{$ext}";
            $stream = fopen($out, 'r') ?: throw new RuntimeException('The video made could not be read.');
            Storage::disk(DriveFile::DISK)->writeStream($path, $stream);
            fclose($stream);
            $file->fill([
                'path' => $path,
                'mime' => $ext === 'm4a' ? 'audio/mp4' : 'video/mp4',
                'kind' => $ext === 'm4a' ? 'audio' : 'video',
                'ext' => $ext,
                'size' => (int) filesize($out),
                'name' => pathinfo($file->name, PATHINFO_FILENAME).".{$ext}",
                'edit' => $edit,
            ]);
            $file->updated_by = $by->id;
            $file->save();

            if (! $kept) {
                Storage::disk(DriveFile::DISK)->delete($before);
            }
        });

        return $file;
    }

    /** @param  array<string, mixed>  $changes */
    private static function put(string $id, array $changes): void
    {
        /** @var Render|null $render */
        $render = Cache::get(self::key($id));

        if ($render !== null) {
            Cache::put(self::key($id), [...$render, ...$changes], now()->addHours(self::KEPT_HOURS));
        }
    }

    private static function key(string $id): string
    {
        return "media-render:{$id}";
    }
}
