# Automatism

An automatic drawing machine, in the surrealists' sense. Claude works the controls of a virtual ink brush and never sees the sheet. The page is called *Motor babble*.

**Live:** https://linglab.org/automatism/

## What happens

Claude sets eight controls (speed, bend, press, width, water, shake, flick and ink) and murmurs a word or two with each move. No number is a position, so the line goes wherever the controls add up to. It is open loop, like signing your name with your eyes shut.

- **Next** plays the notebook: eight sittings Claude wrote on 24 December 2026, each in one pass and before any had been drawn. After those it sleepwalks, recombining gestures from the notebook without end.
- **Hold a fader** or **touch the paper** to interfere. White marks are Claude's and red marks are yours. The red fader is the leash, a gain on what Claude does.
- **Save** makes a print with the control traces along the bottom.
- The **workshop** (the sliders icon) changes inks and paper, even on a finished drawing, and shows the raw score to edit and replay.

Live drawing, where Claude writes a new score while the brush follows it, only works in the version that runs inside Claude. On this site the Unleash button stays hidden.

## The score

One gesture per line: a length in tenths of a second, eight controls from 0 to 99, then a murmur.

```
12 38 56 58 12 32 0 0 0 settle
```

In order: length, speed, bend, press, width, water, shake, flick, ink. Bend 50 is straight. Ink 0, 33, 66 and 99 are the four pots, and anything between loads two at once.

The murmur steers as well. The first letter of its last word pulls the arm toward that letter on the alphabet around the sheet. Spiky sounds throw corners and round ones curl.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page and its styles |
| `engine.js` | Paper, water and pigment, in WebGL 2 |
| `hand.js` | The motor model that turns controls into movement, plus sleepwalking |
| `sittings.js` | The notebook: Claude's eight scores |
| `app.js` | Faders, tracing, the visible brush, sound, live drawing, prints, workshop |

There is no build step. Serve the folder with anything, for example `python3 -m http.server`, and open it. Pushing to `main` publishes the site.
