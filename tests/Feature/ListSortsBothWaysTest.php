<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Note\Note;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Every order a list can be put in, the other way round too: least recently
 * edited, oldest created and Z to A for the lists kept in folders, Z to A and
 * smallest first in the Drive -- and remembered as the others are.
 */
class ListSortsBothWaysTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_folder_list_sorts_each_way_and_remembers_it()
    {
        $user = User::factory()->create();
        $make = fn (string $title, int $madeDaysAgo, int $editedDaysAgo) => Note::factory()->for($user)->create([
            'title' => $title,
            'created_at' => now()->subDays($madeDaysAgo),
            'updated_at' => now()->subDays($editedDaysAgo),
        ]);
        $make('Banana', 3, 1);
        $make('apple', 1, 3);
        $make('Cherry', 2, 2);

        $titles = fn (array $query = []) => collect($this->actingAs($user)->get(route('notes.index', $query))->viewData('page')['props']['notes'])
            ->pluck('title')->all();

        $this->assertSame(['Banana', 'Cherry', 'apple'], $titles(['sort' => 'edited']));
        $this->assertSame(['apple', 'Cherry', 'Banana'], $titles(['sort' => 'edited_oldest']));
        $this->assertSame(['apple', 'Cherry', 'Banana'], $titles(['sort' => 'created']));
        $this->assertSame(['Banana', 'Cherry', 'apple'], $titles(['sort' => 'created_oldest']));

        $az = $titles(['sort' => 'title']);
        $this->assertSame(array_reverse($az), $titles(['sort' => 'title_desc']));
        // Remembered: the list opens the way it was left
        $this->assertSame(array_reverse($az), $titles());

        $this->actingAs($user)->get(route('notes.index', ['sort' => 'title_up']))->assertSessionHasErrors('sort');
    }

    public function test_the_drive_sorts_z_to_a_and_smallest_first()
    {
        $user = User::factory()->create();
        DriveFile::factory()->for($user)->create(['name' => 'b.png', 'size' => 10]);
        DriveFile::factory()->for($user)->create(['name' => 'a.png', 'size' => 999]);
        DriveFile::factory()->for($user)->create(['name' => 'c.pdf', 'mime' => 'application/pdf', 'kind' => 'pdf', 'size' => 50]);

        $names = fn (array $query) => array_column(
            $this->actingAs($user)->get(route('drive.index', $query))->viewData('page')['props']['files'],
            'name',
        );

        $this->assertSame(['c.pdf', 'b.png', 'a.png'], $names(['sort' => 'name_desc']));
        $this->assertSame(['b.png', 'c.pdf', 'a.png'], $names(['sort' => 'smallest']));
        $this->assertSame(['b.png', 'c.pdf', 'a.png'], $names([]));
    }
}
