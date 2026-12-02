<?php

namespace App\Http\Controllers;

use App\Models\Drive\DriveFile;
use App\Support\Dino\Dino;
use App\Support\Drive\PictureLooks;
use App\Support\Layout\Examples;
use App\Support\Layout\Layout;
use App\Support\Ocr\Ocr;
use App\Support\Tts\Tts;
use App\Support\Whisper\Whisper;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The Lab (#79): the models on this machine tried plainly -- DINO on
 * pictures, Whisper on recordings, Tesseract on pictures and PDFs, and each
 * way of reading a document's layout (#86) -- on a file uploaded or picked
 * from the Drive. Nothing is kept. (Its Videos tab is the Downloader app now,
 * DownloadController's: /lab?tab=videos opens it.)
 */
class LabController extends Controller
{
    // Live (the camera) needs no model here: the browser reads it
    private const TABS = ['pictures', 'speech', 'text', 'documents', 'pdf', 'voice', 'live', 'hands', 'animation'];

    /** How big a file each takes, in kilobytes. */
    private const PICTURE_KB = 20 * 1024;

    private const RECORDING_KB = 100 * 1024;

    private const DOCUMENT_KB = 50 * 1024;

    /** How alike two pictures look, in words, from the most alike down. */
    private const ALIKE_WORDS = [
        [PictureLooks::SAME, 'Almost the same picture'],
        [0.5, 'Very alike: most likely the same kind of thing'],
        [PictureLooks::ALIKE, 'Somewhat alike'],
        [-1.0, 'Not alike'],
    ];

    public function index(Request $request): Response|RedirectResponse
    {
        $tab = $request->query('tab');

        // The Videos tab grew into the Downloader app (#199): old links still arrive
        if ($tab === 'videos') {
            return redirect()->route('downloads.index');
        }

        return Inertia::render('lab/Index', [
            'tab' => in_array($tab, self::TABS, true) ? $tab : 'pictures',
            // Which models this machine has
            'on' => ['pictures' => Dino::on(), 'speech' => Whisper::on(), 'text' => Ocr::on(), 'documents' => Layout::on() || Examples::there(), 'pdf' => Ocr::on(), 'voice' => Tts::on(), 'live' => true, 'hands' => true, 'animation' => true],
            'languages' => Ocr::LANGUAGES,
        ]);
    }

    /**
     * Where DINO looks in one picture -- or two, and how alike they are.
     */
    public function pictures(Request $request): JsonResponse
    {
        abort_unless(Dino::on(), 422, 'The picture model is not set up on this machine.');

        $first = $this->given($request, 'first', self::PICTURE_KB);
        $second = $this->given($request, 'second', self::PICTURE_KB, required: false);
        $started = microtime(true);

        try {
            $looks = array_map(fn (array $one) => [...Dino::attention($one['bytes']), 'name' => $one['name']], array_filter([$first, $second]));
            $alike = null;

            if ($second !== null) {
                ['results' => $vectors] = Dino::embed([$first['bytes'], $second['bytes']]);
                $alike = is_array($vectors[0] ?? null) && is_array($vectors[1] ?? null)
                    ? round(array_sum(array_map(fn (float $a, float $b) => $a * $b, $vectors[0], $vectors[1])), 4)
                    : null;
            }
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 502);
        }

        return response()->json([
            'pictures' => array_values($looks),
            'alike' => $alike,
            'says' => $alike === null ? null : collect(self::ALIKE_WORDS)->first(fn (array $words) => $alike >= $words[0])[1],
            'ms' => (int) round((microtime(true) - $started) * 1000),
        ]);
    }

    /**
     * A recording made into words by Whisper, streamed to the page as it is
     * made out: one JSON a line -- progress, each piece, then the whole.
     */
    public function speech(Request $request): StreamedResponse
    {
        abort_unless(Whisper::on(), 422, 'Speech-to-text is not set up on this machine.');

        $request->validate(['language' => ['nullable', Rule::in(['auto', 'th', 'en'])]]);
        $recording = $this->given($request, 'recording', self::RECORDING_KB, bytes: false);
        $language = $request->string('language', 'auto')->toString();

        return response()->stream(function () use ($recording, $language) {
            $send = function (array $line) {
                echo json_encode($line)."\n";

                if (ob_get_level() > 0) {
                    ob_flush();
                }

                flush();
            };
            $started = microtime(true);

            try {
                $heard = Whisper::transcribe(
                    $recording['path'],
                    $recording['name'],
                    fn (int $percent) => $send(['type' => 'progress', 'pct' => $percent]),
                    fn (string $words, string $at) => $send(['type' => 'segment', 'text' => $words, 't' => $at]),
                    $language,
                );
                $send(['type' => 'result', ...$heard, 'ms' => (int) round((microtime(true) - $started) * 1000)]);
            } catch (RuntimeException $e) {
                $send(['type' => 'error', 'message' => $e->getMessage().'.']);
            }
        }, 200, [
            'Content-Type' => 'application/x-ndjson',
            'Cache-Control' => 'no-cache, no-transform',
            // Out to the page as it is written, not when it is all done
            'X-Accel-Buffering' => 'no',
        ]);
    }

    /**
     * The words Tesseract reads in a picture or a PDF -- and a PDF's own text beside them.
     */
    public function text(Request $request): JsonResponse
    {
        abort_unless(Ocr::on(), 422, 'Reading text is not set up on this machine.');

        $request->validate(['lang' => ['nullable', Rule::in(array_keys(Ocr::LANGUAGES))]]);
        $document = $this->given($request, 'document', self::DOCUMENT_KB, bytes: false);

        try {
            return response()->json(Ocr::read($document['path'], $document['name'], $request->string('lang', 'tha+eng')->toString()));
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 502);
        }
    }

    /**
     * A digital PDF taken apart, as the Drive does it (#77): each page's own
     * text or what the page is instead (empty, a scan, an old OCR layer), and
     * the pictures it holds, which the page then fetches through pdfPicture
     * from the reader's own short-lived copy. Nothing is read by OCR, and
     * nothing is kept here.
     */
    public function pdf(Request $request): JsonResponse
    {
        abort_unless(Ocr::on(), 422, 'Reading PDFs is not set up on this machine.');

        $document = $this->given($request, 'document', self::DOCUMENT_KB, bytes: false);
        $started = microtime(true);

        try {
            $got = Ocr::extract($document['path'], $document['name']);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 422);
        }

        // Each picture with where the page fetches it from
        $pictures = [];

        foreach (array_values((array) ($got['pictures'] ?? [])) as $n => $picture) {
            $pictures[] = [...(array) $picture, 'url' => route('lab.pdf.picture', ['extract' => $got['id'], 'n' => $n], absolute: false)];
        }

        return response()->json([
            'kind' => $got['kind'] ?? null,
            'page_count' => $got['page_count'] ?? null,
            'pages' => $got['pages'] ?? [],
            'pictures' => $pictures,
            'ms' => (int) round((microtime(true) - $started) * 1000),
        ]);
    }

    /** One picture of a PDF read in the Lab, from the reader's copy (let go of within the hour). */
    public function pdfPicture(string $extract, int $n): StreamedResponse
    {
        abort_unless(Ocr::on() && preg_match('/^[0-9a-f]{32}$/', $extract), 404);

        $temp = tempnam(sys_get_temp_dir(), 'labpdf');

        try {
            Ocr::picture($extract, $n, $temp);
        } catch (RuntimeException) {
            @unlink($temp);
            abort(404);
        }

        $type = mime_content_type($temp) ?: 'application/octet-stream';

        return response()->stream(function () use ($temp) {
            readfile($temp);
            @unlink($temp);
        }, 200, ['Content-Type' => $type, 'Cache-Control' => 'private, max-age=3600']);
    }

    /**
     * The document-layout test (#86) as the Documents tab opens on it: its
     * example pages, every method run on them with its mean scores, and the
     * methods this machine can run on a page of your own.
     */
    public function documents(): JsonResponse
    {
        return response()->json([
            'pages' => Examples::there() ? Examples::pages() : [],
            'methods' => Examples::there() ? Examples::methods() : [],
            'summary' => Examples::there() ? Examples::summary() : (object) [],
            // Every method's score on every page, for the results to be opened page by page
            'scores' => Examples::there() ? Examples::scores() : (object) [],
            'live' => Layout::methods(),
        ]);
    }

    /** One example page: its answer, and each method's reading with its scores. */
    public function documentsPage(string $page): JsonResponse
    {
        $found = Examples::page($page);
        abort_if($found === null, 404);

        return response()->json($found);
    }

    /** An example page's picture. */
    public function documentsPicture(string $page): BinaryFileResponse
    {
        $path = Examples::picture($page);
        abort_if($path === null, 404);

        return response()->file($path, ['Cache-Control' => 'private, max-age=86400']);
    }

    /** One method's reading of a picture or PDF of your own (a PDF's first page). */
    public function documentsRead(Request $request): JsonResponse
    {
        abort_unless(Layout::on(), 422, 'Reading documents is not set up on this machine.');

        $request->validate([
            'method' => ['required', 'string', Rule::in(array_column(Layout::methods(), 'key'))],
            'variant' => ['nullable', 'string', 'max:40'],
            'lang' => ['nullable', Rule::in(['tha+eng', 'eng+tha', 'tha', 'eng'])],
        ]);
        $document = $this->given($request, 'document', self::DOCUMENT_KB, bytes: false);

        try {
            return response()->json(Layout::read($document['path'], $document['name'], $request->string('method')->toString(),
                $request->string('lang', 'tha+eng')->toString(), $request->filled('variant') ? $request->string('variant')->toString() : null));
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage().'.'], 502);
        }
    }

    /**
     * The file a tool is given as `$field`: uploaded, or one of the Drive's
     * the person may see, picked as `{$field}_drive` by its ref_id. Its path
     * on this machine and name, and, with `$bytes`, what it holds. An upload
     * is PHP's own to take away once the request is done.
     *
     * @return array{path: string, name: string, bytes: string}|null
     */
    private function given(Request $request, string $field, int $maxKb, bool $required = true, bool $bytes = true): ?array
    {
        $request->validate([
            $field => ['nullable', 'file', 'max:'.$maxKb],
            "{$field}_drive" => ['nullable', 'string', 'max:32'],
        ]);

        $upload = $request->file($field);

        if ($upload instanceof UploadedFile) {
            $path = (string) $upload->getRealPath();
            $name = $upload->getClientOriginalName();
        } elseif ($request->filled("{$field}_drive")) {
            $file = DriveFile::query()->where('ref_id', $request->string("{$field}_drive"))->first()
                ?? throw ValidationException::withMessages(["{$field}_drive" => 'That file is gone.']);
            Gate::authorize('view', $file);

            abort_if($file->size > $maxKb * 1024, 422, 'That file is too big to try here.');

            $path = Storage::disk(DriveFile::DISK)->path($file->path);
            $name = $file->name;
        } elseif ($required) {
            throw ValidationException::withMessages([$field => 'Choose a file first.']);
        } else {
            return null;
        }

        return [
            'path' => $path,
            'name' => $name,
            'bytes' => $bytes ? (string) file_get_contents($path) : '',
        ];
    }
}
