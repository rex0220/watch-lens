# Watch Lens

**See inside every tick.** — [日本語](README.ja.md)

Watch Lens is a mechanical watch that runs in your browser. Step it forward one beat at a time, step it back, and see how force travels from the mainspring to the balance. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which does the same for a Z80 CPU, one instruction at a time.

**Try it:** <https://rex0220.github.io/watch-lens/>

![The Learn screen: on the left the gear train with the hands on top and the escapement, on the right an explanation of the current stage and the values of the selected third wheel](docs/images/learn-en.png)

## What you can do

- **Go forward and back.** `Step` moves one beat and `Step Back` undoes it. It also undoes winding and setting the hands, and from the middle of a beat it goes back to the start of that beat. The history slider jumps to any of the last 100,000 records.
- **Look inside a beat.** A beat has five stages: rest, unlocking, impulse, drop and rest. Move through them with the stage buttons or the slider, and read what happens in each one.
- **Follow the force.** The drawing shows its path from the barrel to the balance. Select a part to see the values that apply to it, such as speed, torque, gear ratio and center distances.
- **See how it is stacked.** Switch the drawing of the watch from *Front* to *3D* or *Exploded*, and drag to turn it. *Exploded* pulls the layers apart, so you can follow the force from one wheel to the next, down to the balance. You can look from the back as well.
- **Advance time.** Jump ahead by up to a day at once and watch the mainspring run down, the amplitude drop and the rate change. Wind it, one turn at a time, and they gradually recover.
- **Switch watches.** There are four samples: small seconds, center seconds, a low-beat watch and an 8-day watch.
- **Choose a layout.** *One screen* fits the controls, drawings, explanation and values into one window, and can enlarge the watch or the escapement alone. *All panels* lists every value down the page.
- **Just watch.** The *Watch* mode sets the hands to your local time and fills the window with the dial, the gear train or the escapement. Ticking is optional, with five sounds to choose from, such as a wristwatch and a wall clock. Full screen is available too.
- **Share a moment.** `Copy URL` makes a link that opens the same watch at the same point of the same beat.

The interface is in English and Japanese.

![The Watch mode: the dial next to a close-up of the escapement](docs/images/enjoy-en.png)

![The Learn screen in the Exploded view: the layers of the watch pulled apart, from the dial and hands on one side to the balance and hairspring on the other](docs/images/spread-en.png)

## What is real and what is not

- The motion and the numbers on screen are calculated: gear ratios as exact fractions, and each beat from the balance, the hairspring and the torque of the mainspring.
- The dimensions and physical values of the samples are **placeholders** of a realistic order of magnitude. They are not measurements of a real watch, and no sample reproduces an existing caliber.
- The drawing of the escapement is schematic, and all five ticking sounds are synthesized.
- In *3D* and *Exploded*, the heights of the layers and the thickness of the parts are schematic too: parts are stacked in the order they mesh.
- You cannot build your own watch or break parts on screen yet. Both are planned.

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
