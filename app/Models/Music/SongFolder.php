<?php

namespace App\Models\Music;

use App\Models\Folder;
use Database\Factories\Music\SongFolderFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SongFolder extends Folder
{
    /** @use HasFactory<SongFolderFactory> */
    use HasFactory;

    /**
     * @return HasMany<Song, $this>
     */
    public function songs(): HasMany
    {
        return $this->hasMany(Song::class, 'folder_id');
    }

    protected function itemModel(): string
    {
        return Song::class;
    }
}
