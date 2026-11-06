<?php

namespace App\Jobs;

use App\Models\Drive\DriveFile;
use App\Models\Project;
use App\Models\User;
use App\Support\Drive\MediaRenders;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use RuntimeException;
use Throwable;

/**
 * Makes a media editor's edit (App\Support\Drive\MediaRenders) on a queue
 * of its own (the `media-worker` service): a long video can take minutes, and
 * neither the workflow steps the main worker runs nor a browser check -- one
 * that saves an edit, say -- may wait behind it.
 */
class RenderMedia implements ShouldQueue
{
    use Queueable;

    public int $timeout = 1800;

    public int $tries = 1;

    /**
     * @param  array<string, mixed>  $edit  checked by MediaEdit::checked()
     * @param  array{0: string, 1: int|string}  $owner  whose Drive a copy goes in: ['project'|'user', id]
     */
    public function __construct(
        public string $render,
        public array $edit,
        public string $kind,
        public int $opened,
        public string $as,
        public int $by,
        public array $owner,
        public ?string $name = null,
    ) {
        $this->onQueue('media');
    }

    public function handle(): void
    {
        try {
            $opened = DriveFile::query()->findOrFail($this->opened);
            $by = User::query()->findOrFail($this->by);
            $owner = $this->owner[0] === 'project'
                ? Project::query()->findOrFail($this->owner[1])
                : User::query()->findOrFail($this->owner[1]);

            /** @var array{pieces: list<array{source: string, from: float, to: float, speed: float, mute: bool, gain?: float, grade?: array<string, float|list<float>>, transition?: array{kind: string, duration: float}}>, frame: array{aspect: string, x: float, y: float, size: int}, texts: list<array{text: string, from: float, to: float, place: string, style: string}>, sound: array{own: float, music: string|null, music_volume: float, loudness?: int, duck?: float, low_cut?: int, noise?: float}, fade: array{in: float, out: float}, export?: array<string, mixed>} $edit */
            $edit = $this->edit;
            MediaRenders::make($this->render, $edit, $this->kind, $opened, $this->as, $by, $owner, $this->name);
        } catch (Throwable $problem) {
            MediaRenders::failed($this->render, $problem instanceof RuntimeException ? $problem->getMessage() : 'The video could not be made.');

            if (! $problem instanceof RuntimeException) {
                report($problem);
            }
        }
    }
}
