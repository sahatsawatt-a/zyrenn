<?php

namespace App\Support\Ai;

/**
 * The tokens an answer used, as its host reports them: what was read
 * (input) and what was written (output). Null where the host said nothing:
 * never guessed at (#162).
 *
 * @phpstan-type Tokens array{input: int, output: int}
 */
final class Usage
{
    /**
     * What a host's "usage" says, in the chat-completions dialect.
     *
     * @return Tokens|null
     */
    public static function of(mixed $usage): ?array
    {
        if (! is_array($usage)) {
            return null;
        }

        $input = $usage['prompt_tokens'] ?? $usage['input_tokens'] ?? null;
        $output = $usage['completion_tokens'] ?? $usage['output_tokens'] ?? null;

        if (! is_numeric($input) && ! is_numeric($output)) {
            return null;
        }

        return ['input' => max(0, (int) $input), 'output' => max(0, (int) $output)];
    }

    /**
     * Two answers' tokens together; one not reported counts as nothing,
     * both not reported is still not reported.
     *
     * @param  Tokens|null  $one
     * @param  Tokens|null  $other
     * @return Tokens|null
     */
    public static function add(?array $one, ?array $other): ?array
    {
        if ($one === null || $other === null) {
            return $one ?? $other;
        }

        return ['input' => $one['input'] + $other['input'], 'output' => $one['output'] + $other['output']];
    }
}
