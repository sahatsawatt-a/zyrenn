<?php

namespace App\Http\Controllers\Drive;

use App\Http\Controllers\Controller;
use App\Support\Cutout\Cutout;
use App\Support\Cutout\CutoutBusy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use RuntimeException;

/**
 * "Remove background" in the photo editor: the photo as the page shows it,
 * answered with what to keep of it, which the page makes the photo's mask.
 * Nothing is kept here. While the graphics card is taken it says so at once
 * (202, `waiting`), and the page asks again: no request is held for it.
 */
class PhotoCutoutController extends Controller
{
    public function __invoke(Request $request): JsonResponse|Response
    {
        abort_unless(Cutout::on(), 404);

        $request->validate([
            'photo' => ['required', 'file', 'mimetypes:image/jpeg,image/png,image/webp', 'max:10240', 'dimensions:max_width=4096,max_height=4096'],
        ]);

        try {
            $kept = Cutout::kept((string) $request->file('photo')->getContent());
        } catch (CutoutBusy $busy) {
            return response()->json(['waiting' => $busy->getMessage()], 202);
        } catch (RuntimeException $problem) {
            return response()->json(['message' => $problem->getMessage()], 502);
        }

        return response($kept, 200, ['Content-Type' => 'image/png', 'Cache-Control' => 'no-store']);
    }
}
