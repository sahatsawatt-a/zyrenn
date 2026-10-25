<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Drive\DriveFile;
use App\Models\Owner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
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
 */
class PhotoEditController extends Controller
{
    use ActsForOwner;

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
            'name' => self::freeName($owner, $folder?->id, ($original ? pathinfo($original->name, PATHINFO_FILENAME) : 'Photo').' (edited)', $file->ext),
            'source_id' => $original?->id,
            'edit' => $original ? $this->edit($validated['edit'] ?? null) : null,
        ])->save();

        return response()->json(['file' => $file->card()], 201);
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
            $kept = false;

            // An original keeps its bytes, under a file of its own
            if ($file->source_id === null) {
                $original = $file->replicate(['ref_id', 'source_id', 'edit']);
                $original->name = self::freeName($owner, $file->folder_id, pathinfo($file->name, PATHINFO_FILENAME).' (original)', $file->ext ?? 'png');
                $original->save();
                $file->source_id = $original->id;
                $kept = true;
            }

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

        return response()->json(['file' => $file->fresh()->card()]);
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
            'edit.maxSide' => ['required_with:edit', 'integer', 'in:0,1024,1600,2560'],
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
        ];
    }

    /**
     * A name no other file in the folder has: the name as it is, or with a
     * number after it -- "Photo (edited)", "Photo (edited 2)", ...
     */
    private static function freeName(Owner $owner, ?int $folderId, string $base, string $ext): string
    {
        // Every name it might be: "Photo (edited" covers "(edited)" and "(edited 2)"
        $stem = str_ends_with($base, ')') ? substr($base, 0, -1) : $base;
        $like = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], mb_strtolower($stem)).'%';
        $taken = $owner->driveFiles()
            ->where('folder_id', $folderId)
            ->whereRaw('lower(name) like ?', [$like])
            ->pluck('name')
            ->map(fn (string $name) => mb_strtolower($name))
            ->all();

        // The number inside the brackets when the name ends in them: "(edited 2)"
        $withNumber = fn (int $n) => str_ends_with($base, ')')
            ? substr($base, 0, -1)." {$n})"
            : "{$base} {$n}";

        for ($n = 1; ; $n++) {
            $name = ($n === 1 ? $base : $withNumber($n)).'.'.$ext;

            if (! in_array(mb_strtolower($name), $taken, true)) {
                return $name;
            }
        }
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
        ];
    }
}
