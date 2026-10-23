<?php

namespace App\Support\Tickets;

use App\Models\Browser\BrowserRun;
use App\Models\Chat\ChatMessage;
use App\Models\Product\ProductRequest;
use App\Models\Ticket\Ticket;
use App\Support\Browser\SuiteRun;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/**
 * What has happened to a ticket, newest first, from what the app keeps
 * already: who filed it and where it was asked, the requests made of it,
 * its browser check's runs, what has been said in its discussion (where the
 * updates on it go: comment-on-ticket), and where it stands now -- no
 * history of its own is kept.
 */
final class Activity
{
    /** How many of each kind a ticket shows: the latest. */
    private const RUNS = 5;

    private const MESSAGES = 10;

    /** How much of a message a line shows. */
    private const WORDS = 280;

    /**
     * @return list<array{kind: string, who: string|null, text: string, at: Carbon|null}>
     */
    public static function of(Ticket $ticket): array
    {
        $ticket->loadMissing(['creator:id,name', 'askedIn:id,ref_id,title', 'room', 'suite']);
        $lines = [];

        $lines[] = [
            'kind' => 'filed',
            'who' => $ticket->creator?->name,
            'text' => ($ticket->creator->name ?? 'Someone').' filed it'
                .($ticket->askedIn ? " from the chat “{$ticket->askedIn->title}”" : ''),
            'at' => $ticket->created_at,
        ];

        foreach (self::requests($ticket) as $request) {
            $lines[] = [
                'kind' => 'request',
                'who' => $request->from_name,
                'text' => "Kept as request {$request->code}",
                'at' => $request->created_at,
            ];
        }

        foreach (self::runs($ticket) as $run) {
            $result = collect($run->results ?? [])->firstWhere('id', $ticket->browser_check);

            $lines[] = [
                'kind' => 'check',
                'who' => $run->creator?->name,
                'text' => match (true) {
                    $result === null => 'The browser check stopped before it got there',
                    (bool) $result['ok'] => 'The browser check passed',
                    default => 'The browser check: '.Str::lcfirst(SuiteRun::verdict($result)),
                },
                'at' => $run->ended_at ?? $run->created_at,
            ];
        }

        if ($ticket->room) {
            $said = ChatMessage::query()
                ->where('chat_room_id', $ticket->room->id)
                ->with('author:id,name')
                ->latest('id')
                ->limit(self::MESSAGES)
                ->get();

            foreach ($said as $message) {
                $lines[] = self::said($message);
            }
        }

        // Where it stands, when that is news: on hold or turned down, or done
        if ($ticket->isClosed()) {
            $lines[] = [
                'kind' => 'status',
                'who' => null,
                'text' => $ticket->status === Ticket::DONE
                    ? 'Done'
                    : "Won’t do: {$ticket->reason}",
                'at' => $ticket->closed_at,
            ];
        } elseif ($ticket->status === Ticket::ON_HOLD) {
            $lines[] = [
                'kind' => 'status',
                'who' => null,
                'text' => "On hold: {$ticket->reason}",
                'at' => $ticket->updated_at,
            ];
        }

        usort($lines, fn (array $a, array $b) => ($b['at']?->getTimestamp() ?? 0) <=> ($a['at']?->getTimestamp() ?? 0));

        return $lines;
    }

    /**
     * The latest thing said in its discussion, for beside the button that
     * opens it -- as a note draws it, when it was written as Markdown; null
     * while nothing has been.
     *
     * @return array{kind: string, who: string|null, text: string, at: Carbon|null, doc: array<string, mixed>|null}|null
     */
    public static function latestSaid(Ticket $ticket): ?array
    {
        $message = $ticket->room?->messages()->with('author:id,name')->reorder()->latest('id')->first();

        return $message ? [...self::said($message), 'doc' => $message->toChat()['doc']] : null;
    }

    /**
     * A message of its discussion as a line: who, and what they said in plain
     * words -- a comment's Markdown read as the words it shows.
     *
     * @return array{kind: string, who: string|null, text: string, at: Carbon|null}
     */
    private static function said(ChatMessage $message): array
    {
        $name = $message->role === ChatMessage::USER
            ? ($message->author->name ?? 'Someone')
            : (string) ($message->meta['name'] ?? 'An agent');
        $words = (string) Str::of(strip_tags(Str::markdown((string) $message->content)))->squish();
        $words = html_entity_decode($words, ENT_QUOTES | ENT_HTML5);

        return [
            'kind' => 'said',
            'who' => $message->role === ChatMessage::USER ? $message->author?->name : $name,
            'text' => match (true) {
                $words !== '' => "{$name}: ".Str::limit($words, self::WORDS).(isset($message->meta['file']) ? ' (with a picture)' : ''),
                isset($message->meta['file']) => "{$name} showed a picture",
                default => "{$name} said something",
            },
            'at' => $message->created_at,
        ];
    }

    /**
     * The product requests made of it, oldest first.
     *
     * @return Collection<int, ProductRequest>
     */
    public static function requests(Ticket $ticket)
    {
        return ProductRequest::query()
            ->where('project_id', $ticket->project_id)
            ->where('ticket_id', $ticket->id)
            ->orderBy('id')
            ->get();
    }

    /**
     * The latest runs that did its browser check.
     *
     * @return list<BrowserRun>
     */
    private static function runs(Ticket $ticket): array
    {
        if ($ticket->suite === null || $ticket->browser_check === null) {
            return [];
        }

        $runs = $ticket->suite->allRuns()
            ->with('creator:id,name')
            ->whereNotNull('ended_at')
            ->latest('id')
            ->limit(30)
            ->get()
            ->filter(fn (BrowserRun $run) => collect($run->results ?? [])->contains(fn (array $one) => ($one['id'] ?? null) === $ticket->browser_check))
            ->take(self::RUNS)
            ->values()
            ->all();

        return array_values($runs);
    }
}
