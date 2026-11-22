<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Drive\DriveShareController;
use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Note\Note;
use App\Models\Owner;
use App\Models\User;
use App\Support\PublicLink;
use App\Support\Sharing\ShareByEmail;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\Mime\Address;

/**
 * What is shared sent by email from the share dialogs: a Drive file (a
 * spreadsheet too) attached or by its link, and a note, an exercise or a
 * folder of exercises by its link once it has one. Whoever may share it may
 * send it, from a mail server of theirs (ShareByEmail).
 */
class ShareEmailController extends Controller
{
    /** Whom a Drive file may be sent from. */
    public function fileSenders(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);

        return $this->senders($request->user(), $file->owner(), $file->name, [
            'attach' => ($file->size ?? 0) <= ShareByEmail::MOST_ATTACHED,
            'most_attached_mb' => ShareByEmail::MOST_ATTACHED / 1024 / 1024,
        ]);
    }

    /**
     * A Drive file sent: attached, or by its link -- shared first, for as
     * long as asked, when it isn't yet or its link has ended.
     */
    public function file(Request $request, DriveFile $file): JsonResponse
    {
        Gate::authorize('update', $file);
        $asked = $this->asked($request, [
            'how' => ['required', 'in:attach,link'],
            'for' => ['nullable', 'in:'.implode(',', array_keys(DriveShareController::LASTS))],
        ]);

        $link = null;

        if ($asked['how'] === 'link') {
            if (($file->shared()['ended'] ?? true) === true) {
                $days = DriveShareController::LASTS[$asked['for'] ?? '7d'];
                $file->forceFill([
                    'share_token' => $file->share_token ?? Str::random(48),
                    'share_until' => $days === null ? null : now()->addDays($days),
                ])->saveQuietly();
            }

            $link = PublicLink::to('drive.files.public', $file->share_token);
        }

        return $this->send($request, $file->owner(), $file->name, $link, $asked, $asked['how'] === 'attach' ? $file : null, [
            'shared' => $file->shared(),
        ]);
    }

    public function noteSenders(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('update', $note);

        return $this->senders($request->user(), $note->owner(), $note->title ?: 'Untitled note');
    }

    public function note(Request $request, Note $note): JsonResponse
    {
        Gate::authorize('update', $note);

        return $this->send($request, $note->owner(), $note->title ?: 'Untitled note', $note->shareUrl(), $this->asked($request));
    }

    public function exerciseSenders(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        return $this->senders($request->user(), $exercise->owner(), $exercise->title ?: 'Untitled exercise');
    }

    public function exercise(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        return $this->send($request, $exercise->owner(), $exercise->title ?: 'Untitled exercise', $exercise->shareUrl(), $this->asked($request));
    }

    public function folderSenders(Request $request, ExerciseFolder $folder): JsonResponse
    {
        Gate::authorize('update', $folder);

        return $this->senders($request->user(), $folder->owner(), $folder->name);
    }

    public function folder(Request $request, ExerciseFolder $folder): JsonResponse
    {
        Gate::authorize('update', $folder);

        return $this->send($request, $folder->owner(), $folder->name, $folder->shareUrl(), $this->asked($request));
    }

    /**
     * @param  array<string, mixed>  $more
     */
    private function senders(User $user, Owner $owner, string $what, array $more = []): JsonResponse
    {
        return response()->json([
            'senders' => ShareByEmail::described($user, $owner),
            'add_url' => route('connections.index'),
            // What it is headed when they leave the subject empty
            'subject' => ShareByEmail::subject($user, $what),
            ...$more,
        ]);
    }

    /**
     * @param  array<string, mixed>  $rules
     * @return array<string, mixed>
     */
    private function asked(Request $request, array $rules = []): array
    {
        return $request->validate([
            'from' => ['nullable', 'string', 'max:20'],
            'to' => ['required', 'string', 'max:4000'],
            'subject' => ['nullable', 'string', 'max:200'],
            'message' => ['nullable', 'string', 'max:5000'],
            ...$rules,
        ]);
    }

    /**
     * @param  array<string, mixed>  $asked
     * @param  array<string, mixed>  $more
     */
    private function send(Request $request, Owner $owner, string $what, ?string $link, array $asked, ?DriveFile $attached = null, array $more = []): JsonResponse
    {
        if ($link === null && $attached === null) {
            throw ValidationException::withMessages(['to' => 'Share its link first.']);
        }

        $user = $request->user();
        $to = ShareByEmail::addresses((string) $asked['to']);
        $smtp = ShareByEmail::sender($user, $owner, $asked['from'] ?? null);

        ShareByEmail::send($smtp, $user, $to, $what, $link, $asked['message'] ?? null, $attached, $asked['subject'] ?? null);

        return response()->json([
            'sent' => array_map(fn (Address $one) => $one->getAddress(), $to),
            'from' => $smtp->ref_id,
            ...$more,
        ]);
    }
}
