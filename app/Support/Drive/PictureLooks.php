<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Drive\PictureVector;
use App\Support\Dino\Dino;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * How the Drive's pictures look, and which look alike: "Find similar" (#75).
 * The picture model (Dino) gives each picture a vector as it comes in
 * (MakePictureVector); a picture's look-alikes are the pictures in the same
 * Drive whose vectors point nearest its own. Compared here in PHP -- this
 * Postgres has no pgvector -- which is quick to some thousands of pictures.
 */
final class PictureLooks
{
    /**
     * How alike two pictures must be to be called alike: the dot product of
     * their vectors, 1 for the same picture. Measured 2026-10-18: two photos
     * of cats 0.50-0.59, of two kinds of dog 0.25, a cat and a dog 0.15-0.19,
     * a cat and a pizza 0.05; two screenshots of one app 0.9 or more.
     */
    public const ALIKE = 0.22;

    /**
     * At this or above, it is almost the same picture: a copy resized,
     * recompressed, cropped a little or brightened scores 0.97 to 1 -- but so
     * do two frames of one screen a moment apart (0.98), so not "the same"
     * for sure.
     */
    public const SAME = 0.97;

    /** The largest picture sent to the model; bigger ones are not looked at. */
    public const MAX_BYTES = 25 * 1024 * 1024;

    /** Whether `$file` is a picture the model can look at, on a machine that has it. */
    public static function wanted(DriveFile $file): bool
    {
        // An SVG is drawing instructions, not pixels: the model reads none
        return Dino::on()
            && $file->isImage()
            && $file->mime !== 'image/svg+xml'
            && $file->size <= self::MAX_BYTES;
    }

    /**
     * Gives each of `$files` its vector, a picture the model cannot read
     * left without one. Answers with how many got one.
     *
     * @param  iterable<DriveFile>  $files
     *
     * @throws RuntimeException when the model cannot be asked
     */
    public static function make(iterable $files): int
    {
        $disk = Storage::disk(DriveFile::DISK);
        $kept = 0;
        $some = [];

        foreach ($files as $file) {
            if (self::wanted($file) && $disk->exists($file->path)) {
                $some[] = $file;
            }

            if (count($some) === Dino::AT_ONCE) {
                $kept += self::keep($some);
                $some = [];
            }
        }

        return $kept + ($some ? self::keep($some) : 0);
    }

    /**
     * @param  list<DriveFile>  $files
     *
     * @throws RuntimeException
     */
    private static function keep(array $files): int
    {
        $disk = Storage::disk(DriveFile::DISK);
        ['model' => $model, 'results' => $results] = Dino::embed(array_map(fn (DriveFile $file) => (string) $disk->get($file->path), $files));
        $kept = 0;

        foreach ($files as $at => $file) {
            $vector = $results[$at] ?? null;

            if (is_array($vector) && $vector !== []) {
                PictureVector::query()->updateOrCreate(['drive_file_id' => $file->id], ['model' => $model, 'vector' => PictureVector::pack($vector)]);
                $kept++;
            }
        }

        return $kept;
    }

    /**
     * `$file`'s vector: the one kept, or one made now for a picture not yet
     * looked at. None for what the model cannot read.
     *
     * @throws RuntimeException when the model cannot be asked
     */
    public static function vectorOf(DriveFile $file): ?PictureVector
    {
        $kept = PictureVector::query()->where('drive_file_id', $file->id)->first();

        return $kept ?? (self::make([$file]) > 0 ? PictureVector::query()->where('drive_file_id', $file->id)->first() : null);
    }

    /**
     * How alike two pictures are, 0 to 1 -- null when the model cannot read
     * one of them, or they were looked at by different models.
     *
     * @throws RuntimeException when the model cannot be asked
     */
    public static function compare(DriveFile $a, DriveFile $b): ?float
    {
        $one = self::vectorOf($a);
        $other = $one === null ? null : self::vectorOf($b);

        return $other === null || $one->model !== $other->model
            ? null
            : round(max(0.0, min(1.0, self::alike($one->numbers(), $other->numbers()))), 4);
    }

    /**
     * The pictures in `$file`'s Drive that look like it -- or only those in
     * the folder `$within` -- most alike first, each with how alike (0 to 1).
     * A picture not yet looked at is looked at now; one the model cannot
     * read has none.
     *
     * @return list<array{file: DriveFile, score: float}>
     *
     * @throws RuntimeException when the model cannot be asked
     */
    public static function similar(DriveFile $file, int $most = 60, ?DriveFolder $within = null): array
    {
        $mine = self::vectorOf($file);

        if ($mine === null) {
            return [];
        }

        $looks = $mine->numbers();
        $scores = [];

        // Only the same Drive's pictures, and only by the same model: two
        // models' numbers mean different things
        PictureVector::query()
            ->where('model', $mine->model)
            ->where('drive_file_id', '!=', $file->id)
            ->whereIn('drive_file_id', DriveFile::query()
                ->where('user_id', $file->user_id)
                ->where('project_id', $file->project_id)
                ->when($within !== null, fn ($files) => $files->where('folder_id', $within?->id))
                ->select('id'))
            ->select(['id', 'drive_file_id', 'vector'])
            ->lazyById(500)
            ->each(function (PictureVector $other) use ($looks, &$scores) {
                $score = self::alike($looks, $other->numbers());

                if ($score >= self::ALIKE) {
                    $scores[$other->drive_file_id] = $score;
                }
            });

        arsort($scores);
        $scores = array_slice($scores, 0, $most, true);
        $files = DriveFile::query()->whereIn('id', array_keys($scores))
            ->with('source:id,ref_id,name,user_id,project_id')
            ->withCount('edits')
            ->get()
            ->keyBy('id');

        $found = [];

        foreach ($scores as $id => $score) {
            if ($files->has($id)) {
                $found[] = ['file' => $files[$id], 'score' => round(min(1.0, $score), 4)];
            }
        }

        return $found;
    }

    /**
     * How alike two unit-length vectors are: their dot product.
     *
     * @param  list<float>  $a
     * @param  list<float>  $b
     */
    private static function alike(array $a, array $b): float
    {
        $dot = 0.0;

        for ($i = 0, $n = min(count($a), count($b)); $i < $n; $i++) {
            $dot += $a[$i] * $b[$i];
        }

        return $dot;
    }
}
