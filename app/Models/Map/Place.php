<?php

namespace App\Models\Map;

use App\Jobs\MakeThumbnail;
use App\Models\Concerns\BelongsToOwner;
use App\Models\Concerns\HasRefId;
use App\Models\Concerns\RecordsEditor;
use App\Models\Concerns\TellsLists;
use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use App\Models\Owner;
use App\Support\Drive\Thumbnails;
use App\Support\Live\Listed;
use App\Support\Note\PageLinks;
use Database\Factories\Map\PlaceFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Support\Carbon;

/**
 * A saved place: where it is, what it's called, what it is in a few words
 * ("note"), the notes that say more, and what Google says of it once looked
 * up. It belongs to whoever its list belongs to.
 *
 * @property int $id
 * @property string $ref_id
 * @property int $list_id
 * @property string $name
 * @property string $address
 * @property string $kind
 * @property string|null $note
 * @property float $lat
 * @property float $lng
 * @property array<string, mixed>|null $details
 * @property string|null $photo
 * @property list<string>|null $photos
 * @property list<string>|null $videos
 * @property-read Collection<int, Note> $notes
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
#[Fillable(['name', 'address', 'kind', 'note', 'lat', 'lng', 'details', 'photo', 'photos', 'videos'])]
class Place extends Model
{
    /** @use HasFactory<PlaceFactory> */
    use BelongsToOwner, HasFactory, HasRefId, RecordsEditor, TellsLists;

    /**
     * Mirror the column defaults so new instances match what the database stores.
     *
     * @var array<string, mixed>
     */
    protected $attributes = [
        'address' => '',
        'kind' => '',
    ];

    /**
     * A photo of its own, as the map draws it for everyone who opens it: a
     * picture in the Drive ("/drive/files/<ref_id>") or an https link.
     */
    public const PHOTO = '#^(/drive/files/[A-Za-z0-9]+|https://\S+)$#';

    /** What is said when a photo is neither. */
    public const PHOTO_MESSAGE = 'A photo is a picture in the Drive, as "/drive/files/<ref_id>", or an https link.';

    /** The most notes a place links to. */
    public const MOST_NOTES = 10;

    /** The most photos a place keeps. */
    public const MOST_PHOTOS = 30;

    /** The most videos a place keeps. */
    public const MOST_VIDEOS = 10;

    /**
     * A video of its own, written as a photo is: a video in the Drive, or an
     * https link -- to a video file, or to YouTube.
     */
    public const VIDEO_MESSAGE = 'A video is one in the Drive, as "/drive/files/<ref_id>", or an https link to a video file or to YouTube.';

    /**
     * The photos and the cover kept as one: given the photos, the cover is
     * the first of them; given only a cover, it goes first, ahead of the rest
     * (none, a cover taken off, takes them all off).
     */
    protected static function booted(): void
    {
        static::saving(function (Place $place) {
            if ($place->isDirty('photos')) {
                $photos = array_values(array_unique(array_filter($place->photos ?? [], fn ($one) => $one !== '')));
            } elseif ($place->isDirty('photo')) {
                $before = $place->getOriginal('photo');
                $rest = array_values(array_filter($place->photos ?? [], fn ($one) => $one !== $before && $one !== $place->photo));
                $photos = $place->photo ? [$place->photo, ...$rest] : [];
            } else {
                return;
            }

            $photos = array_slice($photos, 0, self::MOST_PHOTOS);
            $place->photos = $photos ?: null;
            $place->photo = $photos[0] ?? null;
        });

        // Its cover is drawn small on the map: made ready, not at its first sight
        static::saved(function (Place $place) {
            if (($place->wasRecentlyCreated || $place->wasChanged('photo')) && preg_match('#^/drive/files/([A-Za-z0-9]+)$#', (string) $place->photo, $at)) {
                $file = DriveFile::query()->where('ref_id', $at[1])->first();

                if ($file !== null && $file->kind === 'image' && Thumbnails::toMake($file, Thumbnails::PIN)) {
                    MakeThumbnail::dispatch($file->id, Thumbnails::PIN);
                }
            }
        });

        // Its videos without blanks or the same one twice; none is null
        static::saving(function (Place $place) {
            if ($place->isDirty('videos')) {
                $videos = array_values(array_unique(array_filter($place->videos ?? [], fn ($one) => $one !== '')));
                $place->videos = array_slice($videos, 0, self::MOST_VIDEOS) ?: null;
            }
        });
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'lat' => 'float',
            'lng' => 'float',
            'details' => 'array',
            'photos' => 'array',
            'videos' => 'array',
        ];
    }

    /**
     * The list it is saved in.
     *
     * @return BelongsTo<PlaceList, $this>
     */
    public function list(): BelongsTo
    {
        return $this->belongsTo(PlaceList::class, 'list_id');
    }

    /**
     * The notes that say more of it, in order: pages of the same owner's.
     *
     * @return BelongsToMany<Note, $this>
     */
    public function notes(): BelongsToMany
    {
        return $this->belongsToMany(Note::class, 'note_place')->orderByPivot('position');
    }

    /**
     * What to load of them to show them by name: a note's pages are long.
     */
    public const NOTES_SHOWN = 'notes:notes.id,notes.ref_id,notes.title,notes.user_id,notes.project_id';

    /**
     * Those of them still its owner's: one moved to another space isn't for
     * this one's people to see.
     *
     * @return list<Note>
     */
    public function notesHere(): array
    {
        return array_values($this->notes
            ->filter(fn (Note $note) => $note->user_id === $this->user_id && $note->project_id === $this->project_id)
            ->all());
    }

    /**
     * Links it to these notes and no others, each by its ref_id or its title
     * among the owner's. Answers the names no note was found for.
     *
     * @param  list<string>  $named
     * @return list<string>
     */
    public function linkNotes(array $named, Owner $owner): array
    {
        $missing = [];
        $ids = [];

        foreach ($named as $name) {
            $note = PageLinks::find($owner, $name, 'note');

            if ($note === null) {
                $missing[] = $name;
            } else {
                $ids[$note->getKey()] = ['position' => count($ids)];
            }
        }

        $changed = $this->notes()->sync($ids);
        $this->unsetRelation('notes');

        if (array_filter($changed) !== [] && ! $this->wasRecentlyCreated) {
            // Others with the map open see it too
            Listed::changed($this);
        }

        return $missing;
    }

    /**
     * The place as the map page reads it.
     *
     * @return array<string, mixed>
     */
    public function toMap(): array
    {
        return [
            'ref_id' => $this->ref_id,
            'list' => $this->list?->ref_id,
            'name' => $this->name,
            'address' => $this->address,
            'kind' => $this->kind,
            'note' => (string) $this->note,
            'notes' => $this->relationLoaded('notes')
                ? array_map(fn (Note $note) => ['ref_id' => $note->ref_id, 'title' => $note->title, 'url' => PageLinks::url($note)], $this->notesHere())
                : [],
            'lat' => $this->lat,
            'lng' => $this->lng,
            'details' => $this->details,
            'photo' => $this->photo,
            'photos' => $this->photos ?? [],
            'videos' => $this->videos ?? [],
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
