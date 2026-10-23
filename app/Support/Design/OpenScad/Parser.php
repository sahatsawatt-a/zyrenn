<?php

namespace App\Support\Design\OpenScad;

/**
 * OpenSCAD's words read into statements and expressions, by its grammar:
 * assignments, module and function definitions, calls of modules with what
 * they wrap, for, if and let; expressions with OpenSCAD's precedence --
 * ?: below ||, &&, comparisons, + -, * / %, a sign in front, ^, then
 * calls, [i] and .x.
 *
 * A statement is ['kind' => assign|module|function|call|block|for|if|let,
 * 'line' => ..., ...]; an expression ['e' => num|str|id|bool|undef|vec|
 * range|un|bin|tern|call|index|member|let, ...].
 */
final class Parser
{
    private int $at = 0;

    /** @param  list<array{0: string, 1: string, 2: int}>  $tokens */
    public function __construct(private array $tokens) {}

    /** @return list<array<string, mixed>> */
    public function statements(): array
    {
        $statements = [];

        while (! $this->is('eof')) {
            if (($statement = $this->statement()) !== null) {
                $statements[] = $statement;
            }
        }

        return $statements;
    }

    /** @return ?array<string, mixed> */
    private function statement(): ?array
    {
        $line = $this->line();

        if ($this->take(';')) {
            return null;
        }

        if ($this->take('{')) {
            return ['kind' => 'block', 'body' => $this->until('}'), 'line' => $line];
        }

        $word = $this->peek();

        if ($word[0] === 'id') {
            switch ($word[1]) {
                case 'module':
                    $this->next();
                    $name = $this->name();
                    $params = $this->params();

                    return ['kind' => 'module', 'name' => $name, 'params' => $params, 'body' => $this->child(), 'line' => $line];
                case 'function':
                    $this->next();
                    $name = $this->name();
                    $params = $this->params();
                    $this->expect('=');
                    $body = $this->expression();
                    $this->expect(';');

                    return ['kind' => 'function', 'name' => $name, 'params' => $params, 'body' => $body, 'line' => $line];
                case 'include':
                case 'use':
                    throw new Failed("{$word[1]} brings in another file, which a design can't; paste what it uses in", $line);
                case 'for':
                case 'intersection_for':
                    $this->next();

                    if ($word[1] === 'intersection_for') {
                        throw new Failed('intersection_for() isn\'t something a Zyrenn design can make yet', $line);
                    }

                    return ['kind' => 'for', 'assigns' => $this->assigns(), 'child' => $this->wrapped(), 'line' => $line];
                case 'if':
                    $this->next();
                    $this->expect('(');
                    $test = $this->expression();
                    $this->expect(')');
                    $then = $this->wrapped();
                    $else = null;

                    if ($this->peek()[0] === 'id' && $this->peek()[1] === 'else') {
                        $this->next();
                        $else = $this->wrapped();
                    }

                    return ['kind' => 'if', 'test' => $test, 'then' => $then, 'else' => $else, 'line' => $line];
                case 'let':
                    $this->next();

                    return ['kind' => 'let', 'assigns' => $this->assigns(), 'child' => $this->wrapped(), 'line' => $line];
            }

            // name = value;
            if ($this->tokens[$this->at + 1][1] === '=' && $this->tokens[$this->at + 1][0] === 'op') {
                $name = $this->name();
                $this->expect('=');
                $value = $this->expression();
                $this->expect(';');

                return ['kind' => 'assign', 'name' => $name, 'value' => $value, 'line' => $line];
            }
        }

        $modifier = null;

        while ($this->peek()[0] === 'op' && in_array($this->peek()[1], ['!', '#', '%', '*'], true)) {
            $modifier = $this->next()[1];
        }

        $name = $this->name();
        $args = $this->args();

        return ['kind' => 'call', 'name' => $name, 'args' => $args, 'children' => $this->child(), 'modifier' => $modifier, 'line' => $line];
    }

    /**
     * What a module call wraps: nothing (;), a block, or one statement.
     *
     * @return list<array<string, mixed>>
     */
    private function child(): array
    {
        if ($this->take(';')) {
            return [];
        }

        if ($this->take('{')) {
            return $this->until('}');
        }

        $statement = $this->statement();

        return $statement === null ? [] : [$statement];
    }

    /**
     * for's and if's one statement, as a block of what it wraps.
     *
     * @return array<string, mixed>
     */
    private function wrapped(): array
    {
        return ['kind' => 'block', 'body' => $this->child(), 'line' => $this->line()];
    }

    /** @return list<array<string, mixed>> */
    private function until(string $close): array
    {
        $statements = [];

        while (! $this->take($close)) {
            if ($this->is('eof')) {
                throw new Failed("a \"{$close}\" is missing at the end", $this->line());
            }

            if (($statement = $this->statement()) !== null) {
                $statements[] = $statement;
            }
        }

        return $statements;
    }

    /** @return list<array{0: string, 1: mixed}> */
    private function params(): array
    {
        $this->expect('(');
        $params = [];

        while (! $this->take(')')) {
            $name = $this->name();
            $default = $this->take('=') ? $this->expression() : null;
            $params[] = [$name, $default];

            if (! $this->take(',') && ! $this->sees(')')) {
                throw new Failed('a "," or ")" is missing between the parameters', $this->line());
            }
        }

        return $params;
    }

    /** @return list<array{0: ?string, 1: mixed}> */
    private function args(): array
    {
        $this->expect('(');
        $args = [];

        while (! $this->take(')')) {
            $name = null;

            if ($this->peek()[0] === 'id' && $this->tokens[$this->at + 1][0] === 'op' && $this->tokens[$this->at + 1][1] === '=') {
                $name = $this->next()[1];
                $this->next();
            }

            $args[] = [$name, $this->expression()];

            if (! $this->take(',') && ! $this->sees(')')) {
                throw new Failed('a "," or ")" is missing between the arguments', $this->line());
            }
        }

        return $args;
    }

    /** @return list<array{0: string, 1: mixed}> */
    private function assigns(): array
    {
        $this->expect('(');
        $assigns = [];

        while (! $this->take(')')) {
            $name = $this->name();
            $this->expect('=');
            $assigns[] = [$name, $this->expression()];

            if (! $this->take(',') && ! $this->sees(')')) {
                throw new Failed('a "," or ")" is missing', $this->line());
            }
        }

        return $assigns;
    }

    // --- Expressions --------------------------------------------------------------------------

    /** @return array<string, mixed> */
    private function expression(): array
    {
        $test = $this->binary(0);

        if ($this->take('?')) {
            $a = $this->expression();
            $this->expect(':');

            return ['e' => 'tern', 'c' => $test, 'a' => $a, 'b' => $this->expression()];
        }

        return $test;
    }

    private const LEVELS = [['||'], ['&&'], ['==', '!='], ['<', '<=', '>', '>='], ['+', '-'], ['*', '/', '%']];

    /** @return array<string, mixed> */
    private function binary(int $level): array
    {
        $ops = self::LEVELS[$level] ?? null;

        if ($ops === null) {
            return $this->unary();
        }

        $left = $this->binary($level + 1);

        while ($this->peek()[0] === 'op' && in_array($this->peek()[1], $ops, true)) {
            $op = $this->next()[1];
            $left = ['e' => 'bin', 'op' => $op, 'a' => $left, 'b' => $this->binary($level + 1)];
        }

        return $left;
    }

    /** @return array<string, mixed> */
    private function unary(): array
    {
        if ($this->peek()[0] === 'op' && in_array($this->peek()[1], ['-', '+', '!'], true)) {
            $op = $this->next()[1];

            return ['e' => 'un', 'op' => $op, 'a' => $this->unary()];
        }

        return $this->power();
    }

    /** @return array<string, mixed> */
    private function power(): array
    {
        $base = $this->postfix();

        if ($this->take('^')) {
            return ['e' => 'bin', 'op' => '^', 'a' => $base, 'b' => $this->unary()];
        }

        return $base;
    }

    /** @return array<string, mixed> */
    private function postfix(): array
    {
        $e = $this->primary();

        while (true) {
            if ($this->take('[')) {
                $e = ['e' => 'index', 'a' => $e, 'i' => $this->expression()];
                $this->expect(']');
            } elseif ($this->take('.')) {
                $e = ['e' => 'member', 'a' => $e, 'm' => $this->name()];
            } elseif ($this->sees('(') && $e['e'] === 'id') {
                $e = ['e' => 'call', 'name' => $e['name'], 'args' => $this->args()];
            } else {
                return $e;
            }
        }
    }

    /** @return array<string, mixed> */
    private function primary(): array
    {
        $t = $this->next();

        if ($t[0] === 'num') {
            return ['e' => 'num', 'v' => (float) $t[1]];
        }

        if ($t[0] === 'str') {
            return ['e' => 'str', 'v' => $t[1]];
        }

        if ($t[0] === 'id') {
            return match ($t[1]) {
                'true' => ['e' => 'bool', 'v' => true],
                'false' => ['e' => 'bool', 'v' => false],
                'undef' => ['e' => 'undef'],
                'let' => $this->letExpression(),
                'function', 'each' => throw new Failed("{$t[1]} in an expression isn't something a design can read yet", $t[2]),
                default => ['e' => 'id', 'name' => $t[1]],
            };
        }

        if ($t[1] === '(') {
            $e = $this->expression();
            $this->expect(')');

            return $e;
        }

        if ($t[1] === '[') {
            return $this->listed($t[2]);
        }

        throw new Failed("\"{$t[1]}\" can't start a value", $t[2]);
    }

    /** @return array<string, mixed> */
    private function letExpression(): array
    {
        $assigns = $this->assigns();

        return ['e' => 'let', 'assigns' => $assigns, 'body' => $this->expression()];
    }

    /**
     * [a, b, c], [from : to] or [from : step : to].
     *
     * @return array<string, mixed>
     */
    private function listed(int $line): array
    {
        if ($this->take(']')) {
            return ['e' => 'vec', 'items' => []];
        }

        if ($this->peek()[0] === 'id' && in_array($this->peek()[1], ['for', 'each', 'if'], true)) {
            throw new Failed('a list made by a for inside it isn\'t something a design can read yet; write the items out', $line);
        }

        $first = $this->expression();

        if ($this->take(':')) {
            $second = $this->expression();

            if ($this->take(':')) {
                $third = $this->expression();
                $this->expect(']');

                return ['e' => 'range', 'from' => $first, 'step' => $second, 'to' => $third];
            }

            $this->expect(']');

            return ['e' => 'range', 'from' => $first, 'step' => null, 'to' => $second];
        }

        $items = [$first];

        while ($this->take(',')) {
            if ($this->sees(']')) {
                break;
            }

            $items[] = $this->expression();
        }

        $this->expect(']');

        return ['e' => 'vec', 'items' => $items];
    }

    // --- Tokens -------------------------------------------------------------------------------

    /** @return array{0: string, 1: string, 2: int} */
    private function peek(): array
    {
        return $this->tokens[$this->at];
    }

    /** @return array{0: string, 1: string, 2: int} */
    /**
     * @return array{0: string, 1: string, 2: int}
     *
     * @phpstan-impure
     */
    private function next(): array
    {
        $t = $this->tokens[$this->at];

        if ($t[0] !== 'eof') {
            $this->at++;
        }

        return $t;
    }

    private function line(): int
    {
        return $this->tokens[$this->at][2];
    }

    private function is(string $kind): bool
    {
        return $this->tokens[$this->at][0] === $kind;
    }

    private function sees(string $op): bool
    {
        return $this->tokens[$this->at][0] === 'op' && $this->tokens[$this->at][1] === $op;
    }

    /** @phpstan-impure */
    private function take(string $op): bool
    {
        if ($this->sees($op)) {
            $this->at++;

            return true;
        }

        return false;
    }

    private function expect(string $op): void
    {
        if (! $this->take($op)) {
            $t = $this->peek();

            throw new Failed("a \"{$op}\" is missing".($t[0] === 'eof' ? ' at the end' : " before \"{$t[1]}\""), $t[2]);
        }
    }

    private function name(): string
    {
        $t = $this->next();

        if ($t[0] !== 'id') {
            throw new Failed('a name is wanted here, not "'.$t[1].'"', $t[2]);
        }

        return $t[1];
    }
}
