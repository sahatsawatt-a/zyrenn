<?php

namespace App\Mcp\Tools\Media;

use App\Mcp\Tools\DriveTool;
use App\Support\Drive\MediaEdit;
use App\Support\Drive\MediaRenders;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Edit a Drive video or sound, as the app's media editor does, and keep the result in the Drive -- as
a new file ("copy", the default: it stays as it is) or in its place ("replace": every note and board
showing it shows the edit; an original is kept beside it as "(original)"). With any video among its
pieces it makes an MP4; of sounds alone, an M4A. An edit:

  pieces  in order, each {source: a video's or a sound's ref_id, from: s, to: s, speed?: 0.25-4,
          mute?: bool, gain?: dB on its sound}: trim with one piece, cut a part out with two, join
          with pieces of each, reorder by order -- e.g. [{"source": "k3x9m2p7qa", "from": 2.5,
          "to": 41}]; a sound's piece in a video shows black
          grade?  its colour, each optional: exposure (stops, 0 none), contrast and saturation
                  (1 none), temperature and tint (-1 to 1, 0 none), and lift (0 none), gamma and
                  gain (1 none) each as [r, g, b]. Each channel: out = gain*(in + lift*(1-in))^(1/gamma)
          transition?  into the next piece: {kind: fade|fadeblack|wipeleft|wiperight|slideleft|
                  slideright|dissolve, duration: s}. The two overlap, so the edit is that much
                  shorter; texts' and fades' times are the shorter edit's. It may not be longer
                  than either piece it joins
  frame   (a video) {aspect: original|16:9|9:16|1:1|4:5, x, y: where the cut centres (0-1, 0.5 the
          middle), size: 0 (as it is) | 1080 | 720 | 480 -- the shorter side}
  texts   (a video) [{text, from: s, to: s, place: top|middle|bottom, style: caption|title}]: times
          are the edit's, after cutting; Thai is fine
  sound   {own: 0-2 (its own sound, 1 as it is, 0 off), music: an audio file's ref_id,
          music_volume: 0-2 (0.5 under talking), loudness?: -14|-16|-23 (LUFS, measured then set
          in two passes, true peak at most -1 dBTP; the render says how it came out), duck?: 0-18
          (dB the music drops under its own sound, about), low_cut?: Hz (its own sound),
          noise?: 0-40 (dB of noise reduction on its own sound)}
  fade    {in: s, out: s} from black and to black, sound with it
  export  optional, how it is encoded, all left out as usual: {codec: h264|hevc, crf: 10-40 for
          h264, 12-44 for hevc, or bitrate: kbps (not both), preset: ultrafast..veryslow,
          fps: 24|25|30|50|60 (left out, as the source), audio_bitrate: 96-320, bt709: bool (colour
          converted to and tagged BT.709)}. Its size is frame.size. It stays an MP4

Editing an edit starts from its "edit" (get-media): its pieces are of the originals. It waits up to
"wait" seconds and answers with the file made, or with the render to follow with get-media-edit.
TEXT)]
class EditMedia extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        $seconds = fn (string $what) => $schema->number()->min(0)->description($what);

        return [
            'ref_id' => $this->refIdArgument($schema)->description('The video or sound opened: the one a copy is named after and kept beside, or replaced.'),
            'pieces' => $schema->array()->items($schema->object([
                'source' => $schema->string()->max(16)->description('The video\'s or sound\'s ref_id; left out, the one opened.'),
                'from' => $seconds('Where the piece starts in its video.')->required(),
                'to' => $seconds('Where it ends.')->required(),
                'speed' => $schema->number()->min(0.25)->max(4)->description('1 as it is, 2 twice as fast.'),
                'mute' => $schema->boolean()->description('Its own sound off for this piece.'),
                'gain' => $schema->number()->min(-30)->max(12)->description('dB on this piece\'s own sound.'),
                'grade' => $schema->object([
                    'exposure' => $schema->number()->min(-4)->max(4),
                    'contrast' => $schema->number()->min(0.25)->max(3),
                    'saturation' => $schema->number()->min(0)->max(3),
                    'temperature' => $schema->number()->min(-1)->max(1),
                    'tint' => $schema->number()->min(-1)->max(1),
                    'lift' => $schema->array()->items($schema->number()->min(-0.5)->max(0.5))->description('[r, g, b]'),
                    'gamma' => $schema->array()->items($schema->number()->min(0.2)->max(5))->description('[r, g, b]'),
                    'gain' => $schema->array()->items($schema->number()->min(0)->max(4))->description('[r, g, b]'),
                ])->description('Its colour.'),
                'transition' => $schema->object([
                    'kind' => $schema->string()->enum(MediaEdit::TRANSITIONS),
                    'duration' => $schema->number()->min(0.04)->max(MediaEdit::LONGEST_TRANSITION),
                ])->description('Into the next piece.'),
            ]))->description('Every piece, in order. Left out, the whole of the one opened.'),
            'frame' => $schema->object([
                'aspect' => $schema->string()->enum(MediaEdit::ASPECTS),
                'x' => $schema->number()->min(0)->max(1),
                'y' => $schema->number()->min(0)->max(1),
                'size' => $schema->integer()->enum(MediaEdit::SIZES),
            ]),
            'texts' => $schema->array()->items($schema->object([
                'text' => $schema->string()->max(300)->required(),
                'from' => $seconds('When it shows, in the edit.')->required(),
                'to' => $seconds('When it goes.')->required(),
                'place' => $schema->string()->enum(MediaEdit::PLACES),
                'style' => $schema->string()->enum(MediaEdit::STYLES),
            ])),
            'sound' => $schema->object([
                'own' => $schema->number()->min(0)->max(2),
                'music' => $schema->string()->max(16)->description('An audio file\'s ref_id in the Drive.'),
                'music_volume' => $schema->number()->min(0)->max(2),
                'loudness' => $schema->integer()->enum(MediaEdit::LOUDNESS)->description('A target in LUFS; left out, none.'),
                'duck' => $schema->number()->min(0)->max(18)->description('dB the music drops under its own sound.'),
                'low_cut' => $schema->integer()->min(0)->max(400)->description('Hz, on its own sound.'),
                'noise' => $schema->number()->min(0)->max(40)->description('dB of noise reduction on its own sound.'),
            ]),
            'fade' => $schema->object([
                'in' => $schema->number()->min(0)->max(5),
                'out' => $schema->number()->min(0)->max(5),
            ]),
            'export' => $schema->object([
                'codec' => $schema->string()->enum(MediaEdit::CODECS),
                'crf' => $schema->integer()->min(0)->max(51),
                'bitrate' => $schema->integer()->min(100)->max(200000)->description('kbps; not with crf.'),
                'preset' => $schema->string()->enum(MediaEdit::PRESETS),
                'fps' => $schema->integer()->enum(MediaEdit::FRAME_RATES),
                'audio_bitrate' => $schema->integer()->min(96)->max(320),
                'bt709' => $schema->boolean(),
            ]),
            'as' => $schema->string()->enum(MediaRenders::AS)->default('copy')->description('"copy" (a new file) or "replace" (in its place).'),
            'name' => $schema->string()->max(200)->description('For a copy: its name. Left out, "<its name> (edited)".'),
            'wait' => $schema->integer()->min(0)->max(120)->default(60)->description('Seconds to wait for it to be made.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $user = $this->targetUser($request);
        $ref = trim((string) $request->get('ref_id'));
        $opened = $this->findFile($owner, $ref);

        if (! $opened || ! in_array($opened->kind, ['video', 'audio'], true)) {
            return Response::error("There is no video or sound {$ref} here: list-drive finds the Drive's media.");
        }

        $given = array_filter([
            'pieces' => array_map(fn ($piece) => is_array($piece) ? ['source' => $opened->ref_id, ...$piece] : $piece, $request->get('pieces') ?? [['from' => 0, 'to' => 24 * 3600]]),
            'frame' => $request->get('frame'),
            'texts' => $request->get('texts'),
            'sound' => $request->get('sound'),
            'fade' => $request->get('fade'),
            'export' => $request->get('export'),
        ], fn ($part) => $part !== null);
        $validated = validator([
            'edit' => $given,
            'as' => $request->get('as') ?? 'copy',
            'name' => $request->get('name'),
        ], [
            ...MediaEdit::rules(),
            'as' => ['required', Rule::in(MediaRenders::AS)],
            'name' => ['nullable', 'string', 'max:200'],
        ])->validate();

        $id = MediaRenders::start($opened, $validated['edit'], $validated['as'], $user, $owner, $validated['name'] ?? null);

        return Response::structured(GetMediaEdit::waited($id, $user, (int) ($request->get('wait') ?? 60)));
    }
}
