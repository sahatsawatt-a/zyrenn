# Browser checks

**Where to find it:** Menu > **Browser checks**.

A browser check is a real browser going through a site as a customer would: clicking, typing and checking what it sees. Run one quickly as a test, or film it as a captioned demo.

<video src="/images/guide/tour-browser-checks.webm" title="Show me: Start a suite of checks"></video>

![The Browser checks page, with New suite at the top](/images/guide/browser-checks.png)

## In short

- A **suite** is a set of checks for one site.
- A **check** is a list of steps, such as logging in or buying something.
- Build one by clicking on the page, with no code.
- Run it now or on a timetable. A failure can file a ticket.

## Make a check

1. Open **Browser checks**, then make a suite and give it **The suite's name**.
2. Add a check, and give it **The check's name**.
3. Use **Add steps by clicking on the page**. The page opens, and each thing you do becomes a step.
4. Use **Try this check, keeping nothing** to test it without leaving a run behind.

Steps can open a page, click, point at something, type, choose, add a file, press a key, go back, scroll, expect to see something, check the address, take a picture, and press, move and let go.

Good checks go by what a person reads on the page, so they keep working when the page's code changes.

## Test or film

- **A test** is quick, and keeps a picture where a check fails.
- **A demo** is filmed. The pointer glides, typing is visible, and each step's note is shown as a caption.

For a film people can follow, write a short caption on each step. **Stays on screen** sets how long it's up, and is automatic from the caption's length unless you set it. Waits for the site are cut from the film, with a note saying how long was skipped.

A step that only sets things up, such as putting sample data back before what the film shows, can be ticked **Leave out of a demo film**. It's still done, quickly and with no caption, and its time is cut from the film, so each filmed check can set itself up without the film showing it. A test runs it like any other step.

At demo pace a caption stays up for a few seconds, which can outlast a short message such as a toast. So a **see** right after a captioned step looks for its words from the moment that step is done. A message that came and went while the caption was up still counts.

Runs keep their films and pictures in the Drive. **Open its folder in the Drive** takes you there.

Under each film, **The film at a glance** opens a strip of pictures taken every few seconds. Each picture shows its time and the caption that was up then, so you can check the captions match the screen without playing the film. Click a picture to play the film from there. The strip is made a moment after a filmed run ends and kept in the run's Drive folder.

**Join the films into one video**, on a filmed run, makes one video of the suite: an opening card with its name, then for each check a card with its name and the check's latest film, every film fitted whole on one background, whatever its shape. Filming one check again and joining again changes just that part. The video is kept in the run's Drive folder and opens in the media editor like any other edit, to change and make again.

## Slow sites

If a site is slow, raise the suite's time limits in **Settings**, or set **Gives up after** on one step.

## Sign in as someone

A suite can sign in as different people, such as a member and an admin. Hidden values keep passwords out of the steps and the film. **Whom it starts signed in as** chooses for each check, and **Signed out** tests the sign-in page itself.

## Run it by itself

Set a timetable under **Settings**: every 15 minutes, every hour, every day or on weekdays. Then watch **Health**, **Last run** and **Next run**. Every 15 minutes runs on the quarter hours, and a time is let pass while the last run is still going. A failed check can file a bug ticket with what it saw, in a project.

## Phones and tablets

**The screen it is done on** sets a desktop, tablet or phone size. Checks on a real **Android device** are for admins, on a device connected to the server.

## Versions

Each change is kept as a version, and each run is marked with the version it tested. If a check starts failing, you can see whether the check changed or the site did.

## Try a failing check again

In a suite's settings, **Try a failing check again** tries a failing check up to three more times, so a moment's trouble on the site isn't a failure. A check that passes on a later try says which try. Filmed runs aren't tried again.
