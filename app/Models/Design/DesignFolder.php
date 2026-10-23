<?php

namespace App\Models\Design;

use App\Models\Folder;
use Database\Factories\Design\DesignFolderFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;

class DesignFolder extends Folder
{
    /** @use HasFactory<DesignFolderFactory> */
    use HasFactory;

    /**
     * @return HasMany<Design, $this>
     */
    public function designs(): HasMany
    {
        return $this->hasMany(Design::class, 'folder_id');
    }

    protected function itemModel(): string
    {
        return Design::class;
    }
}
