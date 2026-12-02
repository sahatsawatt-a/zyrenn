# Media editor

**Where to find it:** Menu > **Media editor**. It also opens from a file in **Drive**.

The Media editor cuts, joins, captions and scores videos and sounds, and edits photos. What you make is kept in your Drive beside the original.

<video src="/images/guide/tour-media-editor.webm" title="Show me: Find the Media editor"></video>

![The Media editor page, with tabs for your videos, sounds and photos](/images/guide/media-editor.png)

## In short

- **Media editor** in the menu lists your videos, sounds and photos.
- A file opens in its editor on a page of its own; **Back**, at the top left, returns to the list.
- The same editor opens from a file in the Drive, or from a video in a note, filling the screen.
- **Edited** shows what you've already made.
- The **Graphics** tab holds designs made from nothing or a template: posts, stories, slides, pages of A4. See [Graphics](/guide/media-editor/graphics).
- Your original isn't changed unless you choose to replace it.

No files yet? **Add them in the Drive**. See [Files and folders](/guide/drive/files-and-folders).

## Edit a video or a sound

1. Open **Media editor** and pick a file. Use **Find by name** if you have many.
2. On the timeline, trim the piece's start and end.
3. Add more pieces to join them, and put them in order.
4. For each piece, you can change its speed or mute it.
5. Set the framing, add captions and text, add a sound or music underneath, and add fades.
6. Save it.

A video among the pieces makes an MP4. Sounds alone make an M4A. A sound placed in a video shows black while it plays.

### Title cards, and films of different shapes

- **A title card** is words on a plain background, shown between pieces: in **Cut**, choose a piece and press **Add a title card after this**, then set **Its words** and how long it's **Shown for** (up to 10 seconds). It shows on the timeline and in the preview like any piece.
- **Films of different shapes**, such as a phone's upright film beside a desktop's wide one, can each be shown whole instead of cut to fill the shape: in **Frame**, turn on **Fit each film whole, on a background** and choose its colour. Title cards are drawn on the same colour.

## Around the video

- **At the top:** its name, **Undo**, and saving at the right; while it is being made, how far along it is.
- **In the middle:** the preview, with play, **Split** and **Add** under it, then the timeline.
- **On the right:** the tools, **Cut**, **Words**, **Frame** and **Sound**, one at a time, and how it is made.

## Save it

- **Save as new** keeps your original, and adds the result beside it.
- **Replace** swaps the file everywhere it's used, keeping the first version as "(original)".

Be careful with **Replace** on a file that's shown elsewhere, because those places change too.

Making the result takes a while on long videos, and it runs in the background. You can reopen an edit later and change it, because the steps are kept with the file.

## Expert controls

For people who know video, each tool has a part marked **Expert**, folded away until you open it. Leave them closed and your video is made just as it always was. A fold you open stays open the next time.

### Colour of a piece

**Where to find it:** Menu > **Media editor** > a video > **Cut** > choose a piece on the timeline > **Expert: colour, transition**.

- **Exposure** is in stops. **Contrast** and **Saturation** are 1 when unchanged.
- **Temperature** goes from cooler to warmer, and **Tint** from green to magenta.
- **Lift**, **Gamma** and **Gain** each have red, green and blue. For each colour, out = gain × (in + lift × (1 − in)) ^ (1 / gamma), on values as they are stored, not in linear light.
- **Apply to all pieces** puts this piece's colour on every piece. **Reset colour** takes it off this piece.

The preview shows the colour with the same numbers the saved video is made with.

### Transitions

**Where to find it:** Menu > **Media editor** > a video or a sound > **Cut** > choose a piece on the timeline > **Expert: colour, transition** > **Into the next piece**.

A transition goes from the chosen piece into the next: a cross fade, a dissolve, through black, a wipe or a slide. Sounds crossfade.

- The two pieces overlap for as long as the transition takes, so the whole edit gets that much shorter. Captions and fades go by the shorter time.
- A transition can't be longer than either piece it joins. Two transitions on one piece have to fit in that piece.
- The preview shows a hard cut at each transition. The saved video has the transition itself.

### Sound

**Where to find it:** Menu > **Media editor** > a video or a sound > **Sound** > **Expert: sound**.

- **Piece's gain** changes how loud the chosen piece is, in dB. Choose the piece on the timeline first.
- **Loudness** brings the whole result to -14 LUFS (streaming), -16 LUFS (podcasts) or -23 LUFS (broadcast), with true peaks no higher than -1 dBTP. It measures the sound first and then sets the level, so saving takes a little longer. The message when it's saved says the level it reached. It also tells you if one steady level would have passed the peak limit and the level had to vary instead.
- **Music drops under its own sound** lowers the music while the video's own sound is playing, by about the dB you set. It shows once there's music.
- **Low-cut** takes out rumble below the frequency you set, on the video's own sound.
- **Noise reduction** lowers steady background noise on the video's own sound. Too much can make voices sound thin.

The preview plays the piece's gain. The rest you hear in the saved file.

### Export

**Where to find it:** Menu > **Media editor** > a video or a sound > **Expert: export**, under whichever tool is open.

- **Codec** is H.264 or H.265. H.265 makes smaller files and takes longer. Anyone whose browser can't play it is shown an H.264 copy, made beside it.
- **Quality by** is **CRF** (a steady quality, lower is better and larger) or **Bitrate** (a steady size, in kbps).
- **Preset** is how long the encoder takes: slower makes a smaller file at the same quality. The slowest can take many times the video's length, and an edit may take 30 minutes at most.
- **Frame rate** is as the source, or 24, 25, 30, 50 or 60.
- **Sound bitrate** is from 96 to 320 kbps. A sound alone has only this one.
- **Colour tagged BT.709** converts the colours to BT.709 and labels the file so.

The result stays an MP4 that starts playing straight away. Its size is set under **Frame**.

## Edit a photo

Photos open in the photo editor, for cropping, adjusting light, hiding areas and marking parts. See [The photo editor](/guide/drive/photo-editor).
