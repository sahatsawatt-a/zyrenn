"""
The readers in server.py for posts yt-dlp can't read the photos of (Lemon8, X, TikTok photo posts), on pages made
here: nothing is fetched. Run in the video container (it has yt-dlp and Flask):

    docker compose cp docker/video/test_server.py video:/tmp/test_server.py
    docker compose exec -w /srv -e PYTHONPATH=/srv video python -m unittest /tmp/test_server.py
"""
import io
import json
import unittest
from urllib.parse import quote

import server


class Answer(io.BytesIO):
    headers: dict = {}


class Pages:
    """A stand-in for yt-dlp's YoutubeDL: urlopen answers from a dict of link -> text; extract_info says it was asked."""

    def __init__(self, pages: dict[str, str]):
        self.pages = pages
        self.asked = []

    def urlopen(self, url: str):
        for start, text in self.pages.items():
            if url.startswith(start):
                return Answer(text.encode())
        raise OSError(f"not found: {url}")

    def extract_info(self, url: str, download: bool = False):
        self.asked.append(url)
        return {"_type": "video", "title": "From yt-dlp", "formats": [{"url": "https://v.example/a.mp4", "vcodec": "h264", "height": 720, "width": 1280}]}


def lemon8_page(images: list[dict]) -> str:
    state = {"state": {"loaderData": {"article": {"groupId": "7426383679917785601", "title": "Shanghai EP 2 &amp; desserts",
                                                   "author": {"nickName": "getfatwithsf"}, "imageList": images}}}}
    return f"<html><script>{quote(json.dumps(state))}</script></html>"


def tiktok_page(item: dict) -> str:
    data = {"__DEFAULT_SCOPE__": {"webapp.video-detail": {"itemInfo": {"itemStruct": item}}}}
    return f'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">{json.dumps(data)}</script>'


class Lemon8(unittest.TestCase):
    url = "https://www.lemon8-app.com/@getfatwithsf/7426383679917785601?region=th"

    def test_a_post_is_its_photos_in_order(self):
        ydl = Pages({self.url: lemon8_page([{"url": f"https://p16.example/{n}.webp", "width": 1080, "height": 1442} for n in (1, 2, 3)])})
        looked = server.looked(server.read(ydl, self.url))

        self.assertEqual(looked["kind"], "post")
        self.assertEqual(looked["site"], "Lemon8")
        self.assertEqual(looked["title"], "Shanghai EP 2 & desserts")
        self.assertEqual(looked["uploader"], "getfatwithsf")
        self.assertEqual([i["picture"] for i in looked["items"]], [f"https://p16.example/{n}.webp" for n in (1, 2, 3)])
        self.assertEqual(ydl.asked, [])

    def test_a_page_with_no_post_is_said_plainly(self):
        ydl = Pages({self.url: "<html>nothing</html>"})

        with self.assertRaisesRegex(server.Refused, "doesn't show a post"):
            server.read(ydl, self.url)


class X(unittest.TestCase):
    url = "https://x.com/reviewchina_th/status/1122386018898812928"
    data = "https://cdn.syndication.twimg.com/tweet-result?id=1122386018898812928"

    def post(self, media: list[dict]) -> dict:
        return {self.data: json.dumps({"text": "M&amp;M's, Shanghai https://t.co/abc", "user": {"name": "reviewchina"}, "mediaDetails": media})}

    def test_photos_come_at_their_full_size_with_a_video_among_them(self):
        ydl = Pages(self.post([
            {"type": "photo", "media_url_https": "https://pbs.twimg.com/media/A.jpg", "original_info": {"width": 750, "height": 600}},
            {"type": "video", "media_url_https": "https://pbs.twimg.com/v.jpg", "video_info": {"variants": [
                {"content_type": "application/x-mpegURL", "url": "https://video.twimg.com/v.m3u8"},
                {"content_type": "video/mp4", "bitrate": 832000, "url": "https://video.twimg.com/v.mp4"}]}},
        ]))
        info = server.read(ydl, self.url)
        looked = server.looked(info)

        self.assertEqual([i["kind"] for i in looked["items"]], ["photo", "video"])
        self.assertEqual(looked["items"][0]["picture"], "https://pbs.twimg.com/media/A?format=jpg&name=orig")
        self.assertEqual(looked["title"], "reviewchina - M&M's, Shanghai")
        self.assertEqual([f["url"] for f in info["entries"][1]["formats"]], ["https://video.twimg.com/v.mp4"])
        self.assertEqual(ydl.asked, [])

    def test_a_post_with_no_photo_is_left_to_yt_dlp(self):
        ydl = Pages(self.post([{"type": "video", "video_info": {"variants": []}}]))

        self.assertEqual(server.read(ydl, self.url)["title"], "From yt-dlp")
        self.assertEqual(ydl.asked, [self.url])

    def test_when_x_says_nothing_yt_dlp_is_asked(self):
        ydl = Pages({})

        self.assertEqual(server.read(ydl, "https://twitter.com/a/status/42")["title"], "From yt-dlp")


class TikTok(unittest.TestCase):
    url = "https://www.tiktok.com/@someone/photo/7400000000000000000"

    def test_a_photo_post_is_its_photos(self):
        images = [{"imageURL": {"urlList": [f"https://p16-sign.example/{n}.jpeg", "https://backup.example"]}, "imageWidth": 1080, "imageHeight": 1440} for n in (1, 2)]
        ydl = Pages({self.url: tiktok_page({"desc": "Shanghai cafes", "author": {"nickname": "someone"}, "imagePost": {"images": images}})})
        looked = server.looked(server.read(ydl, self.url))

        self.assertEqual(looked["kind"], "post")
        self.assertEqual(looked["site"], "TikTok")
        self.assertEqual([i["picture"] for i in looked["items"]], ["https://p16-sign.example/1.jpeg", "https://p16-sign.example/2.jpeg"])
        self.assertEqual(ydl.asked, [])

    def test_a_video_is_left_to_yt_dlp(self):
        ydl = Pages({self.url: tiktok_page({"desc": "a video", "video": {"id": "1"}})})

        self.assertEqual(server.read(ydl, self.url)["title"], "From yt-dlp")


class Video(unittest.TestCase):
    def test_a_page_with_nothing_to_download_is_refused(self):
        with self.assertRaisesRegex(server.Refused, "no video or photo"):
            server.looked({"title": "Words alone", "formats": []})


if __name__ == "__main__":
    unittest.main()
