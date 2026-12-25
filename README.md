# Watch Lens

**See inside every tick.** — [日本語](README.ja.md)

Watch Lens is a mechanical watch that runs in your browser. Step it forward one beat at a time, step it back, and see how force travels from the mainspring to the balance. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which does the same for a Z80 CPU, one instruction at a time.

**Try it:** <https://rex0220.github.io/watch-lens/>

![The Learn screen: on the left the gear train with the hands on top and the escapement, on the right an explanation of the current stage and the values of the selected third wheel](docs/images/learn-en.png)

## What you can do

- **Go forward and back.** `Step` moves one beat and `Step Back` undoes it. It also undoes winding, setting the hands, adding a fault, restoring a part and pressing the stopwatch button, and from the middle of a beat it goes back to the start of that beat. The history slider jumps to any of the last 100,000 records.
- **Look inside a beat.** A beat has five stages: rest, unlocking, impulse, drop and rest. Move through them with the stage buttons or the slider, and read what happens in each one.
- **Follow the force.** The drawing shows its path from the barrel to the balance. Select a part to see the values that apply to it, such as speed, torque, gear ratio and center distances.
- **See how it is stacked.** Switch the drawing of the watch from *Front* to *3D* or *Exploded*, and drag to turn it. *Exploded* pulls the layers apart, so you can follow the force from one wheel to the next, down to the balance. You can look from the back as well.
- **Advance time.** Jump ahead by up to a day at once and watch the mainspring run down, the amplitude drop and the rate change. Wind it, one turn at a time, and they gradually recover.
- **Switch watches.** There are five models: small seconds, center seconds, a low-beat watch, an 8-day watch and a stopwatch.
- **Time something.** With the *Stopwatch* model, one button starts, stops and resets the hands in turn. You can see the lever flick the balance into motion and press on it to stop it, and the hammer push on heart-shaped cams to return the hands to 0. The measured time is shown next to the time the balance actually ran.
- **Break it.** In *Lab* you can put faults into the watch models. Sliders set how strong dry pivots and pallets, a magnetized hairspring or a beat error are, and you can also remove the pallet fork or the click, or break a tooth off a wheel. Press the same button again to take the watch back to before that. The timegrapher works out the rate, the amplitude and the beat error from the times of the ticking sounds and a few fixed values of each model. *Back to before the faults* takes you back to before any of them. If a link does not say what the watch was like before its faults (such as one made with v1.5.0 or earlier), *Open a watch without faults* appears instead and starts again.
- **Choose a layout.** *One screen* fits the controls, drawings, explanation and values into one window, and can enlarge the watch or the escapement alone. *All panels* lists every value down the page.
- **Just watch.** The *Watch* mode sets the hands of a watch to your local time and fills the window with the dial, the gear train or the escapement. Ticking is optional, with five sounds to choose from, such as a wristwatch and a wall clock. Full screen is available too. With the stopwatch, you can time things for real.
- **Share a moment.** `Copy URL` makes a link that opens the same watch at the same point of the same beat, in the same view. It includes the angle of the 3D or exploded drawing, what the drawing shows, the chosen part, the faults and, when it is known, the watch before those faults. In a different window size or layout, another drawing may be shown large.
- **Read the guide.** `?` in the top right opens a guide with first steps and an explanation of the screen you are on, plus what sets each model apart, what each part does and watch terms. The watch keeps running while you read.

*Stop* on the stopwatch and `Pause` are different things. *Stop* presses the lever on the balance. `Pause` stops only the time on the screen, so you can go on with the same measurement.

The interface is in English and Japanese.

![The Watch mode: the dial next to a close-up of the escapement](docs/images/enjoy-en.png)

![The Learn screen in the Exploded view: the layers of the watch pulled apart, from the dial and hands on one side to the balance and hairspring on the other](docs/images/spread-en.png)

![The Lab screen: on the left the watch and the escapement, on the right the fault sliders, the amplitude and rate before and after the fault, and the timegrapher plotting how far each tick is off](docs/images/lab-en.png)

![The Stopwatch model: on the left the 60-second and 30-minute dials with the button mechanism and a close-up of the lever holding the balance, on the right an explanation of the stop and the values of the lever](docs/images/stopwatch-en.png)

## What is real and what is not

- The motion and the numbers on screen are calculated: gear ratios as exact fractions, and each beat from the balance, the hairspring and the torque of the mainspring.
- The dimensions and physical values of the models are **placeholders** of a realistic order of magnitude. They are not measurements of a real watch, and no model reproduces an existing caliber. The strength of the flick that starts the stopwatch and the strength of the faults are placeholders too.
- The drawing of the escapement is schematic, and all five ticking sounds are synthesized.
- In *3D* and *Exploded*, the heights of the layers and the thickness of the parts are schematic too: parts are stacked in the order they mesh. The button mechanism of the stopwatch is drawn on the dial side; in most real ones it is on the case-back side.
- *Real time* also sets the seconds hand to the current second. In a real watch of this kind, with the seconds hand on the fourth wheel, turning the hour and minute hands does not let you set the seconds hand. The friction of the cannon pinion on the gear train while the hands are being set is not calculated.
- The stopwatch cannot have faults. A hand that jumps because of a missing tooth is assumed to do so in no time.
- You cannot build your own watch yet. That is planned.

Everything runs in the browser. The state of the watch and your settings are not sent to a server; your language, layout and sound preferences are stored locally. It has been tested in Chrome on macOS.

## Development

Requires Node.js 22.12 or later (except 23).

```sh
npm install
npm run dev        # development server
npm run typecheck
npm run lint
npm test
npm run build
```

The engine in `src/engine/` is plain TypeScript with no DOM, and also runs in Node.js. A watch is defined as parts and connections in JSON; see [`src/samples/`](src/samples/).

The [requirements](docs/requirements.md) and the [design](docs/architecture.md) are written in Japanese.

## License

[MIT](LICENSE). The licenses of the bundled libraries are published with the site: [React](https://rex0220.github.io/watch-lens/third-party-licenses.md) and [Tailwind CSS](https://rex0220.github.io/watch-lens/tailwindcss-license.txt).
