<?php

namespace App\Mcp\Tools\Media;

use App\Mcp\Tools\DriveTool;
use App\Support\Drive\MediaEdit;
use App\Support\Media\Media;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description(<<<'TEXT'
A Drive video or sound as the media editor sees it: how long it is (seconds), a video's size and
frame rate, whether it has sound, the edit it was made by when it is an edit of others (edit-media
takes the same), and pictures of it -- a video's frames at the "times" given, or spread evenly
through it ("pictures": how many); a sound's wave, whole. Look before cutting, to see where things
happen. A photo is the photo editor's: get-file reads it.
TEXT)]
class GetMedia extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'times' => $schema->array()->items($schema->number()->min(0))->max(12)->description('Seconds into it to see a picture at.'),
            'pictures' => $schema->integer()->min(0)->max(12)->default(4)->description('Without "times": this many pictures spread through it. 0 for none.'),
            'width' => $schema->integer()->min(120)->max(960)->default(480)->description('How wide each picture is, in pixels.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'times' => ['nullable', 'array', 'max:12'],
            'times.*' => ['numeric', 'min:0'],
            'pictures' => ['nullable', 'integer', 'between:0,12'],
            'width' => ['nullable', 'integer', 'between:120,960'],
        ]);
        $file = $this->findFile($owner, $validated['ref_id']);

        if (! $file || ! in_array($file->kind, ['video', 'audio'], true)) {
            return Response::error("There is no video or sound {$validated['ref_id']} here: list-drive finds the Drive's media.");
        }

        try {
            $info = Media::probe($file);
            $times = $validated['times'] ?? null;
            $count = (int) ($validated['pictures'] ?? 4);
            $times ??= $count === 0 || ! $info['video'] ? [] : array_map(fn (int $at) => round($info['duration'] * ($at + 0.5) / $count, 2), range(0, $count - 1));
            $pictures = $times === [] ? [] : Media::frames($file, array_values(array_map('floatval', $times)), (int) ($validated['width'] ?? 480));
            // A sound: its wave, whole
            $wave = ! $info['video'] && $count > 0 ? Media::wave($file, 0, null, (int) ($validated['width'] ?? 480) * 2, 120) : null;
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }

        $edit = $file->source_id !== null && is_array($file->edit) && isset($file->edit['pieces']) ? $file->edit : null;
        $parts = [Response::text("\"{$file->name}\": ".MediaEdit::clock($info['duration']).' long'.($info['video'] ? ", {$info['width']}×{$info['height']}" : ', a sound').($info['audio'] ? ', with sound' : ', no sound').'.')];

        if (is_string($wave ?? null)) {
            $parts[] = Response::text('Its sound, start to end:');
            $parts[] = Response::image((string) base64_decode(substr($wave, strpos($wave, ',') + 1)), 'image/png');
        }

        foreach ($pictures as $at => $picture) {
            if (is_string($picture)) {
                $parts[] = Response::text('At '.MediaEdit::clock((float) $times[$at]).' ('.$times[$at].' s):');
                $parts[] = Response::image((string) base64_decode(substr($picture, strpos($picture, ',') + 1)), 'image/jpeg');
            }
        }

        return Response::make($parts)->withStructuredContent([
            ...self::summary($file),
            'duration' => $info['duration'],
            ...($info['video'] ? ['width' => $info['width'], 'height' => $info['height'], 'fps' => $info['fps']] : []),
            'sound' => $info['audio'],
            'edit' => $edit,
            'edit_says' => $edit !== null ? MediaEdit::say($edit) : null, // @phpstan-ignore argument.type (kept as MediaEdit::checked() made it)
            'pictures_at' => array_values(array_map('floatval', $times)),
        ]);
    }
}
