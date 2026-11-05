<?php

namespace App\Mcp\Tools;

use App\Models\Knowledge\KnowledgeBase;
use App\Models\Owner;

/**
 * A knowledge base: what an AI answers from, read from notes, tables and Drive
 * files every hour.
 */
abstract class KnowledgeTool extends SpaceTool
{
    protected function base(Owner $owner, string $refId): ?KnowledgeBase
    {
        return KnowledgeBase::query()->of($owner)->where('ref_id', $refId)->first();
    }

    /**
     * @return array<string, mixed>
     */
    protected function described(KnowledgeBase $base): array
    {
        return [
            ...$base->only(['ref_id', 'title', 'sources', 'embed_model', 'state', 'problem']),
            'connection' => $base->connection?->ref_id,
            'read_at' => $base->read_at?->toIso8601String(),
            'passages' => $base->chunks()->count(),
        ];
    }
}
