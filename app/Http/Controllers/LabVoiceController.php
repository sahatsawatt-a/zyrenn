<?php

namespace App\Http\Controllers;

use App\Models\Voice\Voice;
use App\Models\Voice\VoiceTake;
use App\Support\Tts\Tts;
use App\Support\Voice\Voices;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use RuntimeException;

/**
 * The Lab's Voice tab: text-to-speech tried plainly (#83) -- any text, in any
 * engine and voice -- and a voice of one's own (#87): record sentences, have
 * them checked, let it learn at night, listen, and pick what it speaks with.
 * One's voices are one's own.
 */
class LabVoiceController extends Controller
{
    /** What the tab opens on: the engines, one's voices, and the sentences to record. */
    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'on' => Tts::on(),
            'engines' => Tts::catalog()['engines'],
            'voices' => Voices::of($request->user())->map(fn (Voice $v) => self::summary($v))->values(),
            'sentences' => count(Voices::sentences()),
        ]);
    }

    /** Text said by an engine, in a voice: a built-in one, or one of one's own ("<ref_id>" or "<ref_id>@<update>"). */
    public function speak(Request $request): Response|JsonResponse
    {
        abort_unless(Tts::on(), 422, 'Speech is not set up on this machine.');
        $request->validate([
            'text' => ['required', 'string', 'max:2000'],
            'engine' => ['required', 'string', Rule::in(array_column(Tts::catalog()['engines'], 'key'))],
            'voice' => ['nullable', 'string', 'max:64'],
            'lang' => ['required', Rule::in(['th', 'en', 'mixed'])],
            'speed' => ['nullable', 'numeric', 'between:0.5,2'],
        ]);

        $voice = (string) $request->string('voice');
        $clip = null;
        $clips = [];

        // One's own voice, by its ref_id here: its id in text-to-speech goes there -- at a saved point
        // ("@600"), as its copy alone ("@copy"), or as it was picked to speak
        if (preg_match('/^([a-z0-9]{10})(?:@(\d+|copy))?$/', $voice, $m)) {
            $mine = Voice::query()->where('ref_id', $m[1])->firstOrFail();
            abort_unless($mine->user_id === $request->user()->id, 403);
            abort_if($mine->tts_voice === null, 422, 'Keep a first recording of it before it speaks.');
            $at = $m[2] ?? ($mine->picked !== null ? (string) $mine->picked : 'copy');
            $voice = $mine->tts_voice.($at === 'copy' ? '' : '@'.$at);
            $clip = $mine->clip;
            $clips = $mine->clips ?? [];
        }

        try {
            $said = Tts::speak((string) $request->string('text'), (string) $request->string('engine'), $voice,
                (string) $request->string('lang'), (float) ($request->input('speed') ?? 1.0), $clip, $clips);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 502);
        }

        return response($said['wav'], 200, [
            'Content-Type' => 'audio/wav',
            'X-Took-Ms' => (string) $said['ms'],
            'X-Seconds' => (string) $said['seconds'],
            'Cache-Control' => 'no-store',
        ]);
    }

    /** A new voice of one's own. */
    public function store(Request $request): JsonResponse
    {
        $request->validate(['name' => ['required', 'string', 'max:80']]);
        $voice = Voice::query()->forceCreate(['user_id' => $request->user()->id, 'name' => trim((string) $request->string('name'))]);

        return response()->json(self::detail($voice), 201);
    }

    /**
     * One of one's voices, whole: its recordings, the next sentence to record
     * (after `after`, when one was skipped), its learning.
     */
    public function show(Request $request, Voice $voice): JsonResponse
    {
        $this->mine($request, $voice);

        return response()->json(self::detail(Voices::refresh($voice), (int) $request->query('after', '0')));
    }

    /** Its name, its nightly learning hours, or the saved point it speaks with. */
    public function update(Request $request, Voice $voice): JsonResponse
    {
        $this->mine($request, $voice);
        $request->validate([
            'name' => ['sometimes', 'string', 'max:80'],
            'nightly' => ['sometimes', 'boolean'],
            'train_from' => ['sometimes', 'date_format:H:i'],
            'train_to' => ['sometimes', 'date_format:H:i'],
            'picked' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'clip' => ['sometimes', Rule::in([Voice::CLIP_MATCH, Voice::CLIP_FIRST])],
            // The recording a language copies, or null to have one chosen: one of its own kept, of that language
            'clips' => ['sometimes', 'array:th,en,mixed'],
            'clips.*' => ['nullable', 'integer'],
        ]);

        foreach ($request->input('clips', []) as $lang => $n) {
            abort_if($n !== null && ! $voice->takes()->where('n', $n)->where('lang', $lang)->where('state', VoiceTake::KEPT)->exists(), 422, "Recording {$n} isn't a kept one of that language.");
        }

        $voice->update([
            ...$request->only(['name', 'nightly', 'train_from', 'train_to', 'picked', 'clip']),
            ...($request->has('clips') ? ['clips' => array_filter([...$voice->clips ?? [], ...$request->input('clips')], fn ($n) => $n !== null) ?: null] : []),
        ]);

        return response()->json(self::detail($voice));
    }

    public function destroy(Request $request, Voice $voice): JsonResponse
    {
        $this->mine($request, $voice);
        $voice->delete();

        return response()->json(['ok' => true]);
    }

    /** A sentence recorded: kept in one's Drive and checked in turn. */
    public function record(Request $request, Voice $voice): JsonResponse
    {
        $this->mine($request, $voice);
        $request->validate([
            'n' => ['required', 'integer', 'min:1', 'max:'.count(Voices::sentences())],
            'audio' => ['required', 'file', 'max:'.(10 * 1024)],
        ]);
        $upload = $request->file('audio');

        try {
            $take = Voices::record($voice, (int) $request->integer('n'), (string) $upload->getRealPath(), $upload->getClientOriginalName() ?: 'take.webm');
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 422);
        }

        return response()->json(self::take($take), 201);
    }

    /** A recording let go of: out of the Drive and out of what it learns from. */
    public function forget(Request $request, Voice $voice, int $n): JsonResponse
    {
        $this->mine($request, $voice);
        $take = $voice->takes()->where('n', $n)->firstOrFail();

        if ($take->learnt_from && $voice->tts_voice !== null) {
            try {
                Tts::dropTake($voice->tts_voice, $n);
            } catch (RuntimeException) {
                // Gone here all the same
            }
        }

        // "Let go of": gone at once, not left in the trash
        $take->file?->forceDelete();
        $take->delete();

        return response()->json(self::detail($voice));
    }

    /** Learn now, for so many hours (or until its morning's hour). */
    public function train(Request $request, Voice $voice): JsonResponse
    {
        $this->mine($request, $voice);
        $request->validate(['hours' => ['nullable', 'numeric', 'between:0.1,14']]);
        $until = $request->filled('hours') ? now()->addMinutes((int) round((float) $request->input('hours') * 60)) : Voices::endOfNight($voice);

        try {
            Voices::train($voice, $until);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 422);
        }

        return response()->json(self::detail($voice->refresh()));
    }

    public function stop(Request $request, Voice $voice): JsonResponse
    {
        $this->mine($request, $voice);

        if ($voice->tts_voice !== null) {
            try {
                Tts::stop($voice->tts_voice);
            } catch (RuntimeException $e) {
                return response()->json(['message' => $e->getMessage().'.'], 502);
            }
        }

        return response()->json(self::detail(Voices::refresh($voice)));
    }

    private function mine(Request $request, Voice $voice): void
    {
        abort_unless($voice->user_id === $request->user()->id, 403);
    }

    /** @return array<string, mixed> */
    private static function summary(Voice $voice): array
    {
        return [
            'ref_id' => $voice->ref_id,
            'name' => $voice->name,
            'kept' => (int) ($voice->kept_count ?? $voice->takes()->where('state', VoiceTake::KEPT)->count()),
            'speaks' => $voice->tts_voice !== null,
            'picked' => $voice->picked,
            'clip' => $voice->clip,
            'clips' => (object) ($voice->clips ?? []),
            'state' => $voice->progress['state'] ?? null,
        ];
    }

    /** @return array<string, mixed> */
    private static function detail(Voice $voice, int $after = 0): array
    {
        $takes = $voice->takes()->with('file')->orderBy('n')->get();
        $done = $takes->pluck('n')->all();
        // The next sentence not yet said, after a skipped one, of any language or of one
        $left = fn (?string $lang) => collect(Voices::sentences())->filter(fn (array $s) => ($lang === null || $s['lang'] === $lang) && ! in_array($s['n'], $done, true));
        $next = fn (?string $lang) => $left($lang)->first(fn (array $s) => $s['n'] > $after) ?? $left($lang)->first();
        $langs = ['th', 'mixed', 'en'];
        $kept = $takes->where('state', VoiceTake::KEPT);

        return [
            ...self::summary($voice),
            'kept' => $kept->count(),
            'minutes' => round($kept->sum('seconds') / 60, 1),
            'learns_from' => Voice::LEARNS_FROM,
            'nightly' => $voice->nightly,
            'train_from' => $voice->train_from ?? '22:00',
            'train_to' => $voice->train_to ?? '07:00',
            'progress' => $voice->progress,
            'next' => $next(null),
            'next_in' => array_combine($langs, array_map($next, $langs)),
            'left' => array_combine($langs, array_map(fn (string $lang) => $left($lang)->count(), $langs)),
            'takes' => $takes->map(fn (VoiceTake $t) => self::take($t))->values(),
        ];
    }

    /** @return array<string, mixed> */
    private static function take(VoiceTake $take): array
    {
        return [
            'n' => $take->n,
            'lang' => $take->lang,
            'text' => $take->text,
            'state' => $take->state,
            'seconds' => $take->seconds,
            'heard' => $take->heard,
            'cer' => $take->cer,
            'problems' => $take->problems ?? [],
            'url' => $take->file?->url(),
            'at' => Carbon::parse($take->updated_at)->toIso8601String(),
        ];
    }
}
