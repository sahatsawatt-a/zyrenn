<?php

namespace App\Events;

use App\Models\Drive\DriveFile;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Broadcasting\PresenceChannel;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;

/**
 * A spreadsheet open in the Spreadsheets app changed, told to everyone else
 * who has it open so their grid follows (SheetLive). Sent at once.
 *
 * - "edited": edits saved, by someone in the app or Claude over MCP -- the
 *   version now, who (`by`: id, name, via app or claude), the cells they
 *   reached as they show now (`cells`, by sheet name), and `reload` when
 *   rows, columns, sheets, sizes or pictures moved
 * - "version": its bytes changed some other way (a file put in its place)
 */
class SheetChanged implements ShouldBroadcastNow
{
    use InteractsWithSockets;

    /** @param array<string, mixed> $details */
    public function __construct(
        public DriveFile $file,
        public string $change,
        public array $details = [],
    ) {}

    public function broadcastOn(): PresenceChannel
    {
        return new PresenceChannel("sheets.{$this->file->ref_id}");
    }

    public function broadcastAs(): string
    {
        return 'changed';
    }

    /** @return array<string, mixed> */
    public function broadcastWith(): array
    {
        return ['change' => $this->change, ...$this->details];
    }
}
