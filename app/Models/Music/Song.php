<?php

namespace App\Models\Music;

use App\Events\SongChanged;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\KeepsRevisions;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Support\Music\SongContent;
use Database\Factories\Music\SongFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A song: tracks of drums, instruments and recorded takes, played and made
 * in the browser (SongContent says what it holds). Filed in folders like a
 * design.
 *
 * @property int $id
 * @property string $ref_id
 * @property int|null $folder_id
 * @property string $title
 * @property array{tempo: float, beats: int, bars: int, metronome: bool, fx?: array<string, float>, master?: float, tuning?: array<string, mixed>, buses?: list<array<string, mixed>>, mastering?: array<string, mixed>, check?: array<string, mixed>, key?: string, scale?: string, lyrics?: list<array{t: float|null, text: string}>, sections?: list<array{bar: int, name: string}>, tempos?: list<array{bar: int, bpm: float, ramp: bool}>, swing?: float, tracks: list<array<string, mixed>>} $content (key, scale and lyrics are missing from songs saved before them)
 * @property int $revision
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['title', 'content'])]
class Song extends Model
{
    /** What its lists show of it: other saves, made while it is edited, aren't told. */
    public const LISTED_BY = ['title', 'folder_id'];

    /** @use HasFactory<SongFactory> */
    use BelongsToOwner, HasFactory, HasRefId, KeepsRevisions, RecordsEditor, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'title' => '',
        'revision' => 0,
    ];

    protected function revisedBy(): array
    {
        return ['title', 'content', 'folder_id'];
    }

    protected function changed(string $what): SongChanged
    {
        return new SongChanged($this, $what);
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'content' => 'array',
            'revision' => 'integer',
        ];
    }

    /** What its list says of it: its tracks and how long it plays. */
    public function summary(): string
    {
        $content = $this->content;
        $tracks = count($content['tracks']);
        $seconds = (int) round(SongContent::seconds($content));

        return trans_choice(':count track|:count tracks', $tracks).' · '.sprintf('%d:%02d', intdiv($seconds, 60), $seconds % 60);
    }

    /**
     * Get the folder the song is filed in, if any.
     *
     * @return BelongsTo<SongFolder, $this>
     */
    public function folder(): BelongsTo
    {
        return $this->belongsTo(SongFolder::class, 'folder_id');
    }
}
