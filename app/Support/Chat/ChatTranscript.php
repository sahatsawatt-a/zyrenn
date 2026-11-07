<?php

namespace App\Support\Chat;

use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * A room's messages as one Markdown file to keep: under a heading for each
 * day, who said each and when, in the reader's own time zone, then what was
 * said as it was written. A file, a place or a sticker is said in words. A
 * customer's chat may leave out the notes its team wrote among themselves,
 * for a copy to hand the customer.
 */
final class ChatTranscript
{
    /** The most messages a file holds: the latest ones, when a room has more. */
    public const MOST = 20000;

    /**
     * @param  string  $zone  the time zone the times are written in
     * @param  string|null  $from  the first day kept, Y-m-d in that zone
     * @param  string|null  $to  the last day kept, Y-m-d in that zone
     * @param  bool  $notes  whether a customer's chat keeps its team's notes
     */
    public static function of(
        ChatRoom $room,
        User $reader,
        string $zone,
        ?string $from = null,
        ?string $to = null,
        bool $notes = true,
        ?Carbon $now = null,
    ): string {
        $kept = $room->messages()
            ->when($from, fn (Builder $q) => $q->where('created_at', '>=', Carbon::parse($from, $zone)->startOfDay()->utc()))
            ->when($to, fn (Builder $q) => $q->where('created_at', '<=', Carbon::parse($to, $zone)->endOfDay()->utc()));

        // The team's notes are left out as they are read: meta is JSON text
        // in one database and jsonb in another
        $total = (clone $kept)->count();
        $messages = $kept->with('author:id,name')
            ->reorder('id', 'desc')
            ->limit(self::MOST)
            ->get()
            ->reverse()
            ->filter(fn (ChatMessage $message) => $notes || ! $message->isInternal())
            ->values();

        $files = DriveFile::whereIn('ref_id', $messages->pluck('meta.file')->filter()->unique()->values())
            ->pluck('name', 'ref_id');

        $lines = ['# '.self::plain($room->titleFor($reader) ?: 'Chat'), ''];
        $lines[] = self::about($messages, $total, $zone, $from, $to, $notes, $room, $now);

        $day = null;

        foreach ($messages as $message) {
            $at = $message->created_at?->copy()->setTimezone($zone);
            $today = $at?->format('Y-m-d');

            if ($today !== $day) {
                $day = $today;
                array_push($lines, '', '## '.($at ? $at->format('l j F Y') : 'Undated'));
            }

            $said = self::said($message, $files);

            array_push(
                $lines,
                '',
                '**'.self::plain(self::who($message)).'**'.($at ? ' · '.$at->format('H:i') : '').($message->isInternal() ? ' · _note among the team_' : ''),
                '',
                $said === '' ? '_(nothing written)_' : $said,
            );
        }

        return implode("\n", $lines)."\n";
    }

    /**
     * The line under the title: when it was taken, how many, which days, what was left out.
     *
     * @param  Collection<int, ChatMessage>  $messages
     */
    private static function about(Collection $messages, int $total, string $zone, ?string $from, ?string $to, bool $notes, ChatRoom $room, ?Carbon $now): string
    {
        $count = $messages->count();
        $parts = [
            'Downloaded '.($now ?? now())->setTimezone($zone)->format('j M Y, H:i').' ('.$zone.')',
            $count === 1 ? '1 message' : number_format($count).' messages',
        ];

        if ($total > self::MOST) {
            $parts[] = 'the latest '.number_format(self::MOST).' of '.number_format($total);
        }

        if ($from || $to) {
            $day = fn (string $date) => Carbon::parse($date, $zone)->format('j M Y');
            $parts[] = match (true) {
                $from && $to => $day($from).' to '.$day($to),
                (bool) $from => 'from '.$day($from),
                default => 'up to '.$day((string) $to),
            };
        }

        if (! $notes && $room->kind === ChatRoom::CUSTOMER) {
            $parts[] = 'without the team’s notes';
        }

        return '_'.implode(' · ', $parts).'_';
    }

    /** Who said it, by name: a person, the agent, or a workflow (an outside sender's name, when it carried theirs). */
    private static function who(ChatMessage $message): string
    {
        return match ($message->role) {
            ChatMessage::USER => $message->author->name ?? 'Deleted user',
            ChatMessage::WORKFLOW => (string) ($message->meta['name'] ?? 'Workflow'),
            default => 'Agent',
        };
    }

    /**
     * What it said: its words as written, then any file, place or sticker in
     * words of its own.
     *
     * @param  Collection<string, string>  $files  names of the files by ref_id
     */
    private static function said(ChatMessage $message, Collection $files): string
    {
        $said = array_filter([trim($message->content)]);
        $meta = $message->meta ?? [];

        if (isset($meta['file'])) {
            $name = $files[$meta['file']] ?? null;
            $said[] = $name === null ? '_A file, no longer in the Drive_' : '_A file:_ '.self::plain($name);
        }

        if ($place = ChatMessage::placeOf($meta['place'] ?? null)) {
            $where = implode(', ', array_filter([$place['title'], $place['address']]));
            $said[] = '_A place:_ '.self::plain($where !== '' ? $where : 'pinned')
                .' ('.round($place['lat'], 6).', '.round($place['lng'], 6).')';
        }

        if ($meta['sticker'] ?? false) {
            $said[] = '_A sticker_';
        }

        if (is_string($meta['error'] ?? null) && $meta['error'] !== '') {
            $said[] = '_Not answered: '.self::plain($meta['error']).'_';
        }

        return implode("\n\n", $said);
    }

    /** A name or label kept as itself in Markdown: its marks not taken for bold, a link or a heading. */
    private static function plain(string $words): string
    {
        return (string) preg_replace('/([\\\\`*_\[\]#<>|~])/u', '\\\\$1', trim((string) preg_replace('/\s+/u', ' ', $words)));
    }
}
