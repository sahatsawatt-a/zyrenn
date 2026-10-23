<?php

namespace App\Support\Design\OpenScad;

/**
 * Names and their values, inside one another as OpenSCAD's blocks are; and
 * the children a module was called with, for children().
 */
final class Scope
{
    /** @var array<string, array<int, mixed>> */
    private array $names = [];

    /** @var ?array{statements: list<array<string, mixed>>, scope: Scope, name: ?string} */
    public ?array $children = null;

    private function __construct(private ?Scope $outer) {}

    public static function top(): self
    {
        $top = new self(null);
        $top->set('PI', Formula::constant('pi', M_PI));

        return $top;
    }

    public function inner(): self
    {
        return new self($this);
    }

    /** @param  array<int, mixed>  $value */
    public function set(string $name, array $value): void
    {
        $this->names[$name] = $value;
    }

    /** @return ?array<int, mixed> */
    public function get(string $name): ?array
    {
        return $this->names[$name] ?? $this->outer?->get($name);
    }

    /** @return ?array{statements: list<array<string, mixed>>, scope: Scope, name: ?string} */
    public function childrenOf(): ?array
    {
        return $this->children ?? $this->outer?->childrenOf();
    }
}
