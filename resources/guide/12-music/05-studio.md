# Studio: mixing and sound check

**Where to find it:** Menu > **Music** > open a song > **Studio**, at the top right next to **Simple** and **Full**. **Arrange**, **Mixer** and **Sound check** are the tabs below the top bar.

Mixing means setting how each track sits with the others, so everything can be heard and the song has shape. Choose **Studio** at the top of a song, next to Simple and Full.

Studio has three views:

| View            | What it's for                                      |
| --------------- | -------------------------------------------------- |
| **Arrange**     | The tracks and editors you already know            |
| **Mixer**       | Loudness and sound of every track, side by side    |
| **Sound check** | What the app can measure about how the song sounds |

It fits any screen. On a computer the mixer is a console with a panel beside it. On a tablet, the panel slides in when you open a track. On a phone, each track is a card with its fader across, and the panel takes most of the screen.

## The mixer

![The Mixer in Studio view: a fader for each track and the master on the left, the picked track's sound on the right](/images/guide/music-mixer.png)

Each track has a **fader**, a live **meter**, and **M** and **S** buttons. Press **Play** and move the faders while you listen.

Drag a fader, or focus it and use the arrow keys. The meter turns red when a track is too hot.

A simple way to start:

1. Pull every fader down a little.
2. Bring up the most important part, usually the voice or the lead.
3. Bring the others up under it until each can just be heard clearly.

**Master** is the level of the whole song.

## One track's sound

Click a track's name to open its panel. These run in the order the sound goes through them.

| Control                   | What it does                                     | Try it for                                 |
| ------------------------- | ------------------------------------------------ | ------------------------------------------ |
| **Loudness**              | How loud the track is                            | Balancing tracks                           |
| **Left or right**         | Where it sits between your speakers              | Giving two similar parts their own space   |
| **EQ: Low, Middle, High** | More or less of those sounds. **Flat** resets it | Turning down low rumble, adding brightness |
| **Compressor**            | Evens out loud and soft notes                    | A voice that jumps in level                |
| **Duck under the kick**   | Dips the track each time the kick hits           | A bass that clashes with the kick          |
| **Reverb**                | How much goes into the room                      | Distance and space                         |
| **Echo**                  | How much goes to the repeats                     | Width on a lead                            |
| **Loudness over time**    | A level you draw over the song                   | A quiet verse and a bigger chorus          |

The compressor adds 6 milliseconds of delay while it's on. Turned off, it adds nothing.

On a phone, the mixer's tracks become cards, one under another:

![The mixer on a phone: each track a card of its own](/images/guide/music-mixer-phone.png)

## Draw loudness over time

1. Tap the lane to put a point at that bar.
2. Drag a point to move it. The line runs straight from one point to the next.
3. Pick a point and press **Remove** to take it away.

A point stops at its neighbours, so dragging can't delete another point.

## Loudness

**Where to find it:** the **Studio** view > **Mixer** > press **Master**.

These are measured the way streaming services and broadcasters do it (EBU R128), from what reaches your speakers, counting from each press of **Play**:

| Reading        | What it tells you                                                               |
| -------------- | ------------------------------------------------------------------------------- |
| **Momentary**  | The last 0.4 seconds, in LUFS                                                   |
| **Short-term** | The last 3 seconds, in LUFS                                                     |
| **Integrated** | The whole song so far, leaving out silence. This is the number services compare |
| **Range**      | How far apart the loud and quiet parts are, in LU                               |
| **True peak**  | The highest peak, including between samples, in dBTP                            |

**Aim for** picks a target, such as Spotify's -14 LUFS. A song louder than its target isn't louder on the service, because the service turns it down. **Check the sound** gives the same numbers for the whole song without you having to listen to it.

## Master chain

Under the loudness readings, three parts process the whole song, in this order. Each stays out of the sound until you switch it on, and an export sounds the same as what you hear.

| Part                  | Controls                                                                  | Try it for                                                             |
| --------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Master EQ**         | Low, middle and high, each with its frequency, and how wide the middle is | A gentle lift or cut across the whole song                             |
| **Master compressor** | Threshold, ratio, knee, attack, release and make-up                       | Holding the mix together. Start at 2 : 1 and aim to take off 1 to 3 dB |
| **Master limiter**    | Gain into it, and a ceiling that nothing passes                           | Reaching your loudness target without going over the true peak         |

The compressor and limiter each show how many dB they're taking off as the song plays. The limiter adds 5 ms of delay while it's on, which matters only if you record with it on.

**To reach a target:** switch on the limiter, leave **Ceiling** at -1.5 dB, because peaks between samples can go slightly over it, play the loudest part, and raise **Gain into it** until **Integrated** reaches your target. If it's taking off more than a few dB, the mix will start to sound squashed, so turn the tracks down or use the compressor first.

## Buses and sends

**Where to find it:** the **Studio** view > **Mixer** > **Add a bus**, at the end of the channels.

A bus is one more channel, with its own fader, pan, EQ, compressor and limiter. Use one in two ways:

- **To group tracks:** open a track and set **Goes to** to the bus. One fader then moves them all, and one compressor can glue them together.
- **To work on a copy:** leave the track going to the master and raise **Send to** for the bus. This is how parallel compression is done: send drums to a bus, compress the bus hard, and blend it in with its fader.

Press a bus's name to open its settings. **Remove this bus** sends what went to it back to the master.

## Every setting of a track

Open a track and scroll down. Each of these stays out of the sound until you switch it on.

| Control                          | What it does                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Your own synth**               | Choose **Your own synth** as the instrument to set its wave, stacked oscillators, envelope, filter and vibrato                            |
| **Your own sample**              | Choose **Your own sample** as the instrument, then pick a sound. It plays across the keys, from the key you say it was recorded at        |
| **Filter**                       | Low-pass or high-pass, with frequency and resonance                                                                                       |
| **Draw a setting over the song** | Draw left or right, reverb, echo, or the filter (switch the filter on first), bar by bar                                                  |
| **Its own groove**               | Swing for this track alone, on eighths or sixteenths, plus loose timing and loudness. **Roll the chances again** picks a different result |
| **Sustain pedal, by bar**        | Press a bar to hold the pedal down through it                                                                                             |
| **EQ**                           | Three bands, each with its frequency, and how wide the middle is                                                                          |
| **Compressor**                   | Threshold, ratio, knee, attack, release and make-up, with how much it's taking off                                                        |
| **Limiter**                      | Gain into it and a ceiling                                                                                                                |

**Sidechain:** under **Compressor**, set **Listens to** to another track. The compressor then comes down when that track is loud, even if that track is muted. A bass that listens to the kick gets out of its way.

Looseness and chance are worked out from each note, so a song plays and exports the same way every time. The notes' written positions don't change.

## What a tap changes

**Where to find it:** the menu above the drum steps and the piano roll, which starts on **Put or remove**.

Choose what tapping a step or note does, and each tap moves to the next choice:

- **Change loudness:** 100%, 80%, 50%, 25%.
- **Change chance:** how likely it is to play: 100%, 75%, 50%, 25%.
- **Change how it's played:** staccato (short), legato (held to the next note), accent (louder) or ghost (barely there).

Remember to set it back to **Put or remove** to add notes again.

## Tuning

**Where to find it:** the **Studio** view > **Mixer** > **Master**, at the end of the panel.

Set **A above middle C** for another concert pitch, such as 432 or 415 Hz. Choose a tuning from the list, or **Use a Scala (.scl) file** for your own. A scale of seven steps goes on the white keys. Otherwise each key is the next step. Drums aren't tuned.

## Reverb and echo for the whole song

Open **Master** to set what the whole song shares:

- **Reverb length:** how long the room rings. Short sounds close, and long sounds like a hall.
- **Echo time:** how long before each repeat. Timed choices like 1/8 follow the tempo.
- **Echo repeats:** how much comes back each time.

Too much reverb or echo blurs a track. If a part sounds washed out, lower its **Reverb** and **Echo** first.

## Sound check

![The results of a sound check](/images/guide/music-sound-check.png)

**Check the sound** plays the whole song and then each track by itself, silently, and tells you in words what it found. A full song can take several minutes, and you can press **Stop**.

It can tell you when:

- the song reaches the ceiling and its loudest moments get squashed
- the song is quiet overall
- a track is much quieter than the rest, or makes almost no sound
- one track is nearly all that's heard
- every section is about as loud as the others
- a track has a lot of reverb or echo, or plays very few different rhythms

Press **Open** beside a note to go to that track. You also get loudness by section, and each track's loudest moment.

If you change the song afterwards, the page says the result is out of date. Press **Check again**.

:::callout 💡
Sound check only knows what can be measured. It can't tell you whether a song is good or feels right, so trust your ears on that. It also measures a track as a whole, so one quiet drum inside a shared drum track may not be flagged. Put it on its own track to check it.
:::
