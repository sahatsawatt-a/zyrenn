<?php

namespace App\Support\Spreadsheet;

use ZipArchive;

/**
 * An open Excel package's parts, read and changed by name, its changes held
 * here until written: ZipArchive hands back a part as it was before a change
 * in the same opening, so a part changed twice would lose the first change.
 */
final class Package
{
    /** @var array<string, string> parts changed or added, by name */
    private array $changed = [];

    public function __construct(private readonly ZipArchive $zip) {}

    public function get(string $name): string|false
    {
        return $this->changed[$name] ?? $this->zip->getFromName($name);
    }

    public function put(string $name, string $bytes): void
    {
        $this->changed[$name] = $bytes;
    }

    public function has(string $name): bool
    {
        return isset($this->changed[$name]) || $this->zip->locateName($name) !== false;
    }

    public function count(): int
    {
        return $this->zip->numFiles;
    }

    public function nameAt(int $index): string
    {
        return (string) $this->zip->getNameIndex($index);
    }

    /** Its changes into the package; written out when it is closed. */
    public function write(): void
    {
        foreach ($this->changed as $name => $bytes) {
            $this->zip->addFromString($name, $bytes);
        }
    }
}
