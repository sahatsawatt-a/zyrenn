<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use App\Support\Drive\PhotoLayers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Pictures from the photo editor. The browser does the cropping, turning and
 * colour, and sends the picture it made. It is kept as a new file beside the
 * original, which stays as it was -- so a note or board that shows the old
 * one is untouched -- or put in the place of the picture opened, which every
 * note and board showing it then shows. Either way the next edit can start
 * from the whole original: one replaced is kept beside it as it was.
 *
 * A photo with layers can have its layered file kept beside it too
 * (`layered`): OpenRaster, which GIMP and Krita open and the editor opens
 * again, made from the same original by the same edit.
 */
class PhotoEditController extends Controller
{
    use ActsForOwner;

    /** The expert tone controls measured from -100 to 100. */
    private const TONE = ['highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint'];

    private const CURVES = ['rgb', 'r', 'g', 'b'];

    private const HUES = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'];

    /** Where the pictures a photo's layers are made of are kept, in each Drive. */
    public const PARTS = 'Photo editor parts';

    /**
     * A picture a photo's layer is made of -- one uploaded or pasted onto it,
     * part of it copied or filled, a mask -- kept in the Drive of wherever
     * the page is, in a folder of their own, so the photo's layers point at
     * the Drive and everyone who can see the photo sees them.
     */
    public function part(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'file' => ['required', 'file', 'mimetypes:image/jpeg,image/png,image/webp,image/gif', 'max:'.DriveFile::MAX_KB],
            'name' => ['nullable', 'string', 'max:200'],
        ]);

        $folder = $owner->driveFolders()->whereNull('parent_id')->where('name', self::PARTS)->first();

        if ($folder === null) {
            $folder = (new DriveFolder(['name' => self::PARTS]))->ownedBy($owner, $request->user());
            $folder->save();
        }

        // Named before it is kept, so it is never taken for one already there
        $upload = $request->file('file');
        $ext = strtolower($upload->getClientOriginalExtension() ?: $upload->guessExtension() ?: 'png');
        $name = trim((string) ($validated['name'] ?? '')) ?: $upload->getClientOriginalName();
        $file = DriveFile::store($upload, $owner, $folder, $request->user(),
            DriveFile::freeName($owner, $folder->id, pathinfo($name, PATHINFO_FILENAME), $ext));

        return response()->json(['file' => $file->card()], 201);
    }

    /**
     * Keep an edited picture in the Drive of wherever the page is.
     */
    public function store(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'source' => ['nullable', 'string', 'max:16'],
            ...self::rules(),
        ]);

        // The picture the editor started from, if it is a Drive picture this
        // person may see -- the edit is kept as made from it
        $original = filled($validated['source'] ?? null)
            ? DriveFile::query()->where('ref_id', $validated['source'])->first()
            : null;

        if ($original && Gate::denies('view', $original)) {
            $original = null;
        }

        $sameOwner = $original
            && $original->getAttribute($owner->ownerColumn()) === $owner->getKey();

        $folder = $sameOwner ? $original->folder : null;
        $file = DriveFile::store($request->file('file'), $owner, $folder, $request->user());
        $file->fill([
            // Each copy a name of its own: (edited), (edited 2), ...
            'name' => DriveFile::freeName($owner, $folder?->id, ($original ? pathinfo($original->name, PATHINFO_FILENAME) : 'Photo').' (edited)', $file->ext),
            'source_id' => $original?->id,
            'edit' => $original ? $this->edit($validated['edit'] ?? null) : null,
        ])->save();

        $layered = $this->keepLayered($request, $owner, $file);

        return response()->json(['file' => $file->card(), 'layered' => $layered?->card()], 201);
    }

    /**
     * Put the edited picture in the place of the one opened: the same file,
     * the same link, other bytes. One that was an original is kept beside it
     * as it was, as what the edit was made from, so nothing is lost and the
     * edit can be changed again.
     */
    public function replace(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);
        abort_unless($file->kind === 'image', 422);

        $validated = $request->validate(self::rules());
        $owner = $file->owner();

        DB::transaction(function () use ($request, $file, $owner, $validated) {
            $before = $file->path;
            // An original keeps its bytes, under a file of its own
            $kept = $file->keepOriginal();

            $upload = $request->file('file');
            $ext = strtolower($upload->getClientOriginalExtension() ?: $upload->guessExtension() ?: 'png');
            $file->fill([
                'path' => $upload->storeAs($owner->driveDirectory(), Str::random(32).'.'.$ext, DriveFile::DISK),
                'mime' => $upload->getMimeType() ?: $upload->getClientMimeType(),
                'ext' => $ext,
                'size' => $upload->getSize(),
                // Its own name, in the type it is now
                'name' => pathinfo($file->name, PATHINFO_FILENAME).'.'.$ext,
                'edit' => $this->edit($validated['edit'] ?? null),
            ]);
            $file->updated_by = $request->user()?->id;
            $file->save();

            // The bytes it had go, unless they are the original's now
            if (! $kept) {
                Storage::disk(DriveFile::DISK)->delete($before);
            }
        });

        $file->refresh();
        $layered = $this->keepLayered($request, $owner, $file);

        return response()->json(['file' => $file->card(), 'layered' => $layered?->card()]);
    }

    /**
     * The layered file sent with an edited picture, kept beside it under its
     * name (`road (edited).ora`), made from the same original by the same
     * edit -- so opening it in the editor starts from the original, as the
     * picture does. Saved again in its place, the one kept before takes the
     * new bytes. None when none was sent.
     */
    private function keepLayered(Request $request, Owner $owner, DriveFile $picture): ?DriveFile
    {
        $upload = $request->file('layered');

        if (! $upload instanceof UploadedFile) {
            return null;
        }

        $base = pathinfo($picture->name, PATHINFO_FILENAME);
        $kept = $owner->driveFiles()
            ->where('folder_id', $picture->folder_id)
            ->where('ext', 'ora')
            ->where('name', $base.'.ora')
            ->first();

        if ($kept !== null && Gate::allows('update', $kept)) {
            $kept->replaceWith($upload);
        } else {
            $kept = DriveFile::store($upload, $owner, $picture->folder, $request->user(),
                DriveFile::freeName($owner, $picture->folder_id, $base, 'ora'));
        }

        $kept->fill([
            'source_id' => $picture->source_id,
            'edit' => $picture->edit,
        ])->save();

        return $kept;
    }

    /**
     * Whether an upload is an OpenRaster file: a zip whose first entry,
     * not squeezed, says so.
     */
    private static function isLayered(UploadedFile $upload): bool
    {
        $start = (string) file_get_contents((string) $upload->getRealPath(), false, null, 0, 128);

        return str_starts_with($start, "PK\x03\x04") && str_contains($start, 'mimetype') && str_contains($start, 'image/openraster');
    }

    /**
     * What an edit may be: the picture made, and how it was made.
     *
     * @return array<string, mixed>
     */
    private static function rules(): array
    {
        return [
            'file' => ['required', 'file', 'mimetypes:image/jpeg,image/png,image/webp', 'max:'.DriveFile::MAX_KB],
            // Its layered file, as made in the browser
            'layered' => ['nullable', 'file', 'max:'.DriveFile::MAX_KB, function (string $attribute, mixed $value, \Closure $fail) {
                if (! $value instanceof UploadedFile || ! self::isLayered($value)) {
                    $fail('The layered file isn’t an OpenRaster (.ora) file.');
                }
            }],
            'edit' => ['nullable', 'array'],
            'edit.crop' => ['required_with:edit', 'array'],
            'edit.crop.x' => ['required_with:edit', 'numeric', 'between:0,1'],
            'edit.crop.y' => ['required_with:edit', 'numeric', 'between:0,1'],
            'edit.crop.width' => ['required_with:edit', 'numeric', 'between:0,1'],
            'edit.crop.height' => ['required_with:edit', 'numeric', 'between:0,1'],
            'edit.rotate' => ['required_with:edit', 'integer', 'in:0,90,180,270'],
            'edit.flipX' => ['required_with:edit', 'boolean'],
            'edit.flipY' => ['required_with:edit', 'boolean'],
            'edit.brightness' => ['required_with:edit', 'integer', 'between:0,200'],
            'edit.contrast' => ['required_with:edit', 'integer', 'between:0,200'],
            'edit.saturation' => ['required_with:edit', 'integer', 'between:0,200'],
            'edit.warmth' => ['required_with:edit', 'integer', 'between:-100,100'],
            'edit.vignette' => ['required_with:edit', 'integer', 'between:0,100'],
            'edit.angle' => ['required_with:edit', 'numeric', 'between:-45,45'],
            'edit.shape' => ['required_with:edit', 'string', 'in:rect,rounded,circle'],
            // 0 for as it is, or any longest side a canvas can have
            'edit.maxSide' => ['required_with:edit', 'integer', 'between:0,32767'],
            // Areas blurred, pixelated or blacked out; a form sends none at all
            // when there are none
            'edit.hidden' => ['nullable', 'array', 'max:50'],
            'edit.hidden.*.x' => ['required', 'numeric', 'between:0,1'],
            'edit.hidden.*.y' => ['required', 'numeric', 'between:0,1'],
            'edit.hidden.*.width' => ['required', 'numeric', 'between:0,1'],
            'edit.hidden.*.height' => ['required', 'numeric', 'between:0,1'],
            'edit.hidden.*.style' => ['required', 'string', 'in:blur,pixelate,fill'],
            'edit.hidden.*.shape' => ['nullable', 'string', 'in:rect,rounded,circle'],
            // Numbers, labels and arrows drawn over it, where on the picture
            // each is and what it points at
            'edit.marks' => ['nullable', 'array', 'max:50'],
            'edit.marks.*.kind' => ['required', 'string', 'in:number,label,arrow'],
            'edit.marks.*.x' => ['required', 'numeric', 'between:0,1'],
            'edit.marks.*.y' => ['required', 'numeric', 'between:0,1'],
            'edit.marks.*.to' => ['nullable', 'array'],
            'edit.marks.*.to.x' => ['nullable', 'numeric', 'between:0,1'],
            'edit.marks.*.to.y' => ['nullable', 'numeric', 'between:0,1'],
            'edit.marks.*.text' => ['nullable', 'string', 'max:80'],
            'edit.marks.*.colour' => ['required', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'edit.markSize' => ['nullable', 'string', 'in:small,medium,large'],
            'edit.markKey' => ['nullable', 'boolean'],
            'edit.keyPlace' => ['nullable', 'string', 'in:below,side'],
            ...self::expertRules(),
            // Pictures, words and shapes laid over it
            ...PhotoLayers::rules(),
        ];
    }

    /**
     * What an expert may set beyond the simple sliders. All of it may be left
     * out: a page built before these existed sends none, and a form sends
     * nothing at all for an empty list.
     *
     * @return array<string, mixed>
     */
    private static function expertRules(): array
    {
        $number = fn (float $least, float $most) => ['nullable', 'numeric', "between:{$least},{$most}"];

        $rules = [
            'edit.expert' => ['nullable', 'array'],
            'edit.expert.exposure' => $number(-5, 5),
            'edit.expert.curves' => ['nullable', 'array'],
            'edit.expert.levels' => ['nullable', 'array'],
            'edit.expert.levels.inBlack' => $number(0, 255),
            'edit.expert.levels.gamma' => $number(0.1, 10),
            'edit.expert.levels.inWhite' => $number(0, 255),
            'edit.expert.levels.outBlack' => $number(0, 255),
            'edit.expert.levels.outWhite' => $number(0, 255),
            'edit.expert.hsl' => ['nullable', 'array'],
            'edit.expert.sharpen' => ['nullable', 'array'],
            'edit.expert.sharpen.amount' => $number(0, 300),
            'edit.expert.sharpen.radius' => $number(0.3, 5),
            'edit.expert.sharpen.threshold' => $number(0, 64),
            'edit.expert.noise' => ['nullable', 'array'],
            'edit.expert.noise.luminance' => $number(0, 100),
            'edit.expert.noise.colour' => $number(0, 100),
            'edit.expert.format' => ['nullable', 'string', 'in:original,jpeg,png,webp'],
            'edit.expert.quality' => $number(1, 100),
        ];

        foreach (self::TONE as $key) {
            $rules["edit.expert.{$key}"] = $number(-100, 100);
        }

        foreach (self::CURVES as $channel) {
            $rules["edit.expert.curves.{$channel}"] = ['nullable', 'array', 'max:16'];
            $rules["edit.expert.curves.{$channel}.*.x"] = $number(0, 1);
            $rules["edit.expert.curves.{$channel}.*.y"] = $number(0, 1);
        }

        foreach (self::HUES as $band) {
            $rules["edit.expert.hsl.{$band}"] = ['nullable', 'array'];

            foreach (['hue', 'saturation', 'luminance'] as $key) {
                $rules["edit.expert.hsl.{$band}.{$key}"] = $number(-100, 100);
            }
        }

        return $rules;
    }

    /**
     * Where to start editing a picture: the original it was made from, when
     * there is one this person may see, and the edit that made it.
     */
    public function original(DriveFile $file): JsonResponse
    {
        Gate::authorize('view', $file);

        $source = $file->source;
        $visible = $source && Gate::allows('view', $source);

        return response()->json([
            'file' => $file->card(),
            'source' => $visible ? $source->card() : null,
            'edit' => $visible ? $file->edit : null,
        ]);
    }

    /**
     * The edit as kept: numbers as numbers, whatever the form sent.
     *
     * @param  array<string, mixed>|null  $edit
     * @return array<string, mixed>|null
     */
    private function edit(?array $edit): ?array
    {
        if ($edit === null) {
            return null;
        }

        return [
            'crop' => array_map('floatval', array_intersect_key($edit['crop'], array_flip(['x', 'y', 'width', 'height']))),
            'rotate' => (int) $edit['rotate'],
            'flipX' => filter_var($edit['flipX'], FILTER_VALIDATE_BOOLEAN),
            'flipY' => filter_var($edit['flipY'], FILTER_VALIDATE_BOOLEAN),
            'brightness' => (int) $edit['brightness'],
            'contrast' => (int) $edit['contrast'],
            'saturation' => (int) $edit['saturation'],
            'warmth' => (int) $edit['warmth'],
            'vignette' => (int) $edit['vignette'],
            'angle' => (float) $edit['angle'],
            'shape' => $edit['shape'],
            'maxSide' => (int) $edit['maxSide'],
            'hidden' => array_map(fn (array $area) => [
                ...array_map('floatval', array_intersect_key($area, array_flip(['x', 'y', 'width', 'height']))),
                'style' => $area['style'],
                'shape' => $area['shape'] ?? 'rect',
            ], array_values($edit['hidden'] ?? [])),
            'marks' => array_map(fn (array $mark) => [
                'kind' => $mark['kind'],
                'x' => (float) $mark['x'],
                'y' => (float) $mark['y'],
                ...(isset($mark['to']['x'], $mark['to']['y'])
                    ? ['to' => ['x' => (float) $mark['to']['x'], 'y' => (float) $mark['to']['y']]]
                    : []),
                'text' => (string) ($mark['text'] ?? ''),
                'colour' => strtolower($mark['colour']),
            ], array_values($edit['marks'] ?? [])),
            'markSize' => $edit['markSize'] ?? 'medium',
            'markKey' => filter_var($edit['markKey'] ?? true, FILTER_VALIDATE_BOOLEAN),
            'keyPlace' => $edit['keyPlace'] ?? 'below',
            ...(($expert = $this->expert($edit['expert'] ?? null)) ? ['expert' => $expert] : []),
            ...(($layers = PhotoLayers::clean($edit['layers'] ?? null)) ? ['layers' => $layers] : []),
        ];
    }

    /**
     * An expert's settings as kept: numbers as numbers, only what was sent, and
     * nothing at all when that comes to nothing.
     *
     * @param  array<string, mixed>|null  $expert
     * @return array<string, mixed>
     */
    private function expert(?array $expert): array
    {
        if (! $expert) {
            return [];
        }

        // Only the named numbers that were sent
        $numbers = fn (mixed $from, array $keys) => array_map(
            'floatval',
            array_filter(
                array_intersect_key(is_array($from) ? $from : [], array_flip($keys)),
                fn (mixed $value) => $value !== null,
            ),
        );

        // A point needs both its numbers, and a curve at least two points
        $curves = [];

        foreach (self::CURVES as $channel) {
            $points = array_values(array_filter(
                $expert['curves'][$channel] ?? [],
                fn (mixed $point) => isset($point['x'], $point['y']),
            ));

            if (count($points) >= 2) {
                $curves[$channel] = array_map(fn (array $point) => ['x' => (float) $point['x'], 'y' => (float) $point['y']], $points);
            }
        }

        $hsl = [];

        foreach (self::HUES as $band) {
            if ($shift = $numbers($expert['hsl'][$band] ?? null, ['hue', 'saturation', 'luminance'])) {
                $hsl[$band] = $shift;
            }
        }

        return array_filter([
            ...$numbers($expert, ['exposure', ...self::TONE]),
            'curves' => $curves,
            'levels' => $numbers($expert['levels'] ?? null, ['inBlack', 'gamma', 'inWhite', 'outBlack', 'outWhite']),
            'hsl' => $hsl,
            'sharpen' => $numbers($expert['sharpen'] ?? null, ['amount', 'radius', 'threshold']),
            'noise' => $numbers($expert['noise'] ?? null, ['luminance', 'colour']),
            'format' => $expert['format'] ?? null,
            ...$numbers($expert, ['quality']),
        ], fn (mixed $value) => $value !== null && $value !== []);
    }
}
