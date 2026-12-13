# Tessel

**Design fabric with your head, your mouth and your voice.**

![Tessel: a small tile of coloured squares on the left, and the same pattern printed on a tote bag on the right](docs/tote.jpg)

Tessel is a pattern design studio for people who can't use their hands. A webcam follows your head, opening your mouth paints, and your voice does the rest. You draw one small tile. Tessel repeats it into cloth, shows it on a tote bag, a phone case, a cushion and a wall, and makes the files a print-on-demand site needs.

Designing patterns is something many people do for love, and print-on-demand sites print and post the cloth themselves. So the artist never has to handle fabric, ink or parcels, only the design. Drawing freehand without hands is hard. Researchers who tried it with people's eyes mostly got scribbles. A grid asks for less: the pointer only has to land somewhere inside a square, and mirroring and repeating turn a few careful squares into a whole cloth.

Everything on the cloth comes from the person using it. Nothing is generated.

## Try it

You need Chrome on a laptop or desktop, and [Node.js](https://nodejs.org) 22 or later.

```sh
npm install
npm run dev
```

Then open <http://localhost:5173>.

- **Start with my camera** is the real thing. It asks for the camera and microphone once, then spends about twenty seconds learning how you move.
- **Watch a demo** needs no camera. A simulated person draws a flower, going through exactly the same code a real one would.
- **Use a mouse** lets you look around.

### The first time, with someone who can click

Chrome asks a few questions that only a click can answer. It asks each of them once:

1. Press **Start with my camera**, and allow the camera and microphone.
2. Wait for the top of the screen to say **Voice on this computer**. The first time, Chrome fetches a speech pack of about 60 MB.
3. Say "export" twice. At the second one Chrome asks whether Tessel may save more than one file. Choose **Allow**, or Chrome will hold back every file after the first. ("Ask where to save each file" has to be off in Chrome's settings, which is how it comes.)

After that Tessel starts by itself whenever the page is opened. If the camera is unplugged, or another app takes it, Tessel keeps asking for it back.

## Using it

Every button can be pressed by saying the words on it, or by holding the pointer still on it.

| To | Do this | Or this, without a word |
|---|---|---|
| Paint | Open your mouth, or say "pen down" and "pen up" | Raise your eyebrows (in Settings) |
| Choose a colour | "Teal" | Hold still on the swatch |
| Draw a quarter and get the rest | "Mirror both" | Hold still on Mirror |
| Fill a shape | Point at it and say "fill" | Hold still on Fill, then open your mouth on the shape |
| Change a colour everywhere | "Swap coral for navy" | Hold still on Swap, then on a swatch |
| See it as cloth | "Repeat" | Hold still on Fabric |
| See it on something | "Show tote", "show phone case" | Hold still on a tab |
| Rest | "Pause", then "resume" | Hold still on Pause, then on Resume |
| Get the files | "Export" | Hold still on Export |

Two habits help. Leave half a second of quiet before a command, and don't stop just after a word like "pause" or "undo" if it's only the start of a sentence. And if someone else is talking, or there's a television on, hold your mouth open for a full second to paint.

Keys work too, for a presenter or a helper: `1` to `0` for colours, `Space` for the pen, `R` to repeat, `Z` to undo. If you already use a head mouse or another pointing aid, choose **System pointer** in Settings and Tessel will follow that instead.

![The same studio showing a Nordic star pattern as wallpaper](docs/wallpaper.jpg)

## Privacy

- **The camera picture never leaves your computer.** The site's security policy stops the page, and the worker that follows your face, from contacting any other site. The browser enforces that, and a test checks it.
- **Your voice doesn't either**, unless you choose **Voice online** in Settings, which uses Google's servers and says so on screen. Otherwise Chrome recognises speech on your computer.
- Designs and settings are kept in your browser. There are no accounts and nothing is uploaded.
- Face tracking uses MediaPipe 0.10.35. Later versions send usage data to Google, so don't upgrade it without dealing with that.

## How it works

- **Following a head.** Tessel works out which way your head is turned from the parts of your face furthest from your jaw. Even so, the face model thinks the head tips when the mouth opens, so any tilt that the gap between your lips can account for is ignored while your mouth is moving. Straight ahead is the middle of the tile, and your own comfortable range reaches the edges of the screen.
- **Telling painting from talking.** Both open the mouth. Painting waits for a quiet, steady moment, about a fifth of a second, and takes itself back if a voice follows. A voice heard while your own mouth is shut must be someone else's, so it only makes painting slower to start. The pointer is held while your mouth moves, because opening it tips your head.
- **Understanding commands.** A command counts only if it's the whole of what you said, so you can talk to people while you work. When in doubt, nothing happens.
- **Repeating.** Straight, half-drop and mirror repeats are all turned into one block that repeats plainly. What's on screen, on the products and in the files is always that same block.

## What has been tested, and what hasn't

More than 570 automated tests cover the logic, many of them driven by a simulated person with a shaky head, a jaw that tips it, and a voice that arrives late. In 5,000 simulated sentences of someone presenting, none left a stray mark; in a harder set of 5,000 phrases, 24 did. The simulated limits include a third of the usual neck movement, a tremor, a mouth that rests open, no voice and no microphone. Another set runs the finished app in Chrome and takes things away from it: the camera, the network, the microphone's permission, the graphics driver.

**Those are simulations.** Tessel has not yet been tried by disabled artists, and they are the ones who will find out what's wrong with it. That's the next step.

## Working on it

```sh
npm test                # logic, and recorded sessions
npm run test:browser    # the production build in your installed Chrome
npm run build           # into dist/
```

The landing page is `/`. The others can be opened directly: `/studio`, `/calibrate`, `/demo` and `/mouse`. Add `?design=almost` to the studio's address to open a flower that one more line will finish.

Press `D` in the app for the debug panel: live readings, every adjustable number, target practice and recording.

To fit Tessel to someone, choose **Guided recording** there. It asks for about five minutes of particular movements and words, then saves a file. Put that in `recordings/`, which git ignores because it contains what was said as text, and run:

```sh
node scripts/analyse.mjs recordings/<file>.session.json
```

It reports how steady the pointer was, how many cells were painted as intended, which commands were misheard, and which settings would have done better.

The code is in four layers: `src/core` is the engine, with no browser in it; `src/io` is the camera, microphone, speech and storage; `src/render` draws; and `src/ui` is the interface. `src/app/runtime.ts` joins them up.

## Credits

Face tracking is [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0), including the landmark positions in `src/core/head/rotationFit.ts`. Text is set in [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/) by the Braille Institute (SIL Open Font License). The finding that drawing freehand with the eyes mostly produces scribbles is from [EyeDraw](https://www.cs.uoregon.edu/research/cm-hci/EyeDraw) by Anthony Hornof and Anna Cavender.
