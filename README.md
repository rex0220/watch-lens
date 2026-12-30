# Watch Lens

**See inside every tick.** — [日本語](README.ja.md)

Watch Lens is a watch that runs in your browser. Step it forward one beat at a time, step it back, and see how force travels through it: from the mainspring to the balance in a mechanical watch, or from the battery through a motor to the hands in a quartz watch. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which does the same for a Z80 CPU, one instruction at a time.

**Try it:** <https://rex0220.github.io/watch-lens/>

![The Learn screen: on the left the gear train with the hands on top and the escapement, on the right an explanation of the current stage and the values of the selected third wheel](docs/images/learn-en.png)

## What you can do

- **Go forward and back.** `Step` moves one beat and `Step Back` undoes it. It also undoes winding, setting the hands, adding a fault, restoring a part, changing an experiment and pressing the stopwatch button, and from the middle of a beat it goes back to the start of that beat. The history slider jumps to any of the last 100,000 records.
- **Look inside a beat.** In a mechanical watch a beat has five stages: rest, unlocking, impulse, drop and rest. In the quartz watch a beat is one second and has four: count, push, settle and wait. If you turn on correction in *Lab*, a beat in which the rotor did not turn gets a fifth stage, push again. Move through them with the stage buttons or the slider, and read what happens in each one.
- **Follow the force.** The drawing shows its path: from the barrel to the balance, or from the battery to the wheel of the minute hand in the quartz watch. Select a part to see the values that apply to it, such as speed, torque, gear ratio and center distances.
- **See how it is stacked.** Switch the drawing of the watch from *Front* to *3D* or *Exploded*, and drag to turn it. *Exploded* pulls the layers apart, so you can follow the force from one wheel to the next. You can look from the back as well.
- **Advance time.** Jump ahead by up to a day at once. In a mechanical watch you can see the mainspring run down, the amplitude drop and the rate change. Wind it, one turn at a time, and they gradually recover.
- **Switch watches.** There are six models. Five are mechanical: small seconds, center seconds, a low-beat watch, an 8-day watch and a stopwatch. The sixth is a quartz watch with hands.
- **Look inside a quartz watch.** The crystal vibrates 32,768 times a second. You can see the circuit divide that by two, 15 times over, down to once a second, and then turn the motor by half a turn. The rotor moves for only about 0.02 s of each second, so *Stretched* slows down just the fast stages, by up to about 170 times (about 350 times for a short pulse). The current in the coil, where the energy from the battery goes and the average current are shown too.
- **Time something.** With the *Stopwatch* model, one button starts, stops and resets the hands in turn. You can see the lever flick the balance into motion and press on it to stop it, and the hammer push on heart-shaped cams to return the hands to 0. The measured time is shown next to the time the balance actually ran.
- **Break it.** In *Lab* you can put faults into the mechanical watches. Sliders set how strong dry pivots and pallets, a magnetized hairspring or a beat error are, and you can also remove the pallet fork or the click, or break a tooth off a wheel. Press the same button again to take the watch back to before that. The timegrapher works out the rate, the amplitude and the beat error from the times of the ticking sounds and a few fixed values of each watch. *Back to before the faults* takes you back to before any of them. If a link does not say what the watch was like before its faults (such as one made with v1.5.0 or earlier), *Open a watch without faults* appears instead and starts again.
- **Experiment with the quartz watch.** Choose the quartz watch in *Lab* to change the battery wear, the gear train load, the temperature, and the length and direction of the pulses, or to catch the gear train once. If the rotor cannot pass its peak at 90°, it misses a step. When a watch that normally turns misses just once, its hands end up 2 seconds behind: the pulses alternate in direction, so the next one has the wrong direction too. Short pulses use less than half the power. With *Short + correction*, the circuit detects from the coil current that the rotor did not turn, and pushes again. The pulse record marks each of the last 60 beats as turned, missed, or turned after a second pulse.
- **Build your own.** In *Build* you copy a model, change the values of its parts and run it as your own watch. Every change is checked, and if the movement cannot run, you are shown why and where. A watch with the wrong gear ratios runs too: take one of the 75 teeth off the third wheel of the small seconds model, and you are told that the gear ratios alone make it gain 19 minutes 28 seconds a day. The time each hand takes for a turn, the time until the watch stops, the amplitude and more are listed next to those of the model you copied. To add, remove or reconnect parts, edit the JSON of the movement in place. You can also copy instructions that explain the JSON and contain your movement and the results of the checks, and give them to an AI of your choice. One draft stays in the browser, and you can save it to a file.
- **Choose a layout.** *One screen* fits the controls, drawings, explanation and values into one window, and can enlarge just the watch or just the escapement (the motor in the quartz watch). *All panels* lists every value down the page.
- **Just watch.** The *Watch* mode sets the hands of a watch to your local time and fills the window with the dial, the gear train or the escapement (the motor in the quartz watch). Ticking is optional, with five sounds to choose from, such as a wristwatch and a wall clock. Full screen is available too. With the stopwatch, you can time things for real. *Demo* keeps changing the view and the model at a set interval. A URL ending in `?demo` starts it right away.
- **Share a moment.** `Copy URL` makes a link that opens the same watch at the same point of the same beat, in the same view. It includes the angle of the 3D or exploded drawing, what the drawing shows, the chosen part, the settings of the quartz experiments, how far the hands are behind, the faults and, when it is known, the watch before those faults. For a watch you built, it contains the whole movement. In a different window size or layout, another drawing may be shown large.
- **Read the guide.** `?` in the top right opens a guide with first steps and an explanation of the screen you are on, plus what sets each model apart, what each part does and watch terms. The watch keeps running while you read.

*Stop* on the stopwatch and `Pause` are different things. *Stop* presses the lever on the balance. `Pause` stops only the time on the screen, so you can go on with the same measurement.

The interface is in English and Japanese.

![The Watch mode: the dial next to a close-up of the escapement](docs/images/enjoy-en.png)

![The Learn screen in the Exploded view: the layers of the watch pulled apart, from the dial and hands on one side to the balance and hairspring on the other](docs/images/spread-en.png)

![The Lab screen: on the left the watch and the escapement, on the right the fault sliders, the amplitude and rate before and after the fault, and the timegrapher plotting how far each tick is off](docs/images/lab-en.png)

![The Build screen: on the left the watch with the third wheel cut to 74 teeth, on the right the fields for the teeth and module of each gear, notes that the minute hand does not turn once an hour, and a table of the values of the copied model next to the current ones](docs/images/build-en.png)

![The Quartz model: on the left the gear train and motor with the hands on top, and a close-up of the motor with the crystal, 15 lamps, the coil, the rotor and the line of the current; on the right an explanation of the push and the values of the coil](docs/images/quartz-en.png)

![The Lab screen of the Quartz model: on the left the watch and the motor, on the right the experiment sliders and the pulse record, a row of marks for turned, missed and turned after a second pulse. The line of the coil current shows a short pulse and the longer one sent after it](docs/images/quartz-lab-en.png)

![The Stopwatch model: on the left the 60-second and 30-minute dials with the button mechanism and a close-up of the lever holding the balance, on the right an explanation of the stop and the values of the lever](docs/images/stopwatch-en.png)

## What is real and what is not

- The motion and the numbers on screen are calculated: gear ratios as exact fractions, and each beat from the balance, the hairspring and the torque of the mainspring, or, in the quartz watch, by solving the equations of the motor and its circuit.
- The dimensions and physical values of the models are **placeholders** of a realistic order of magnitude. They are not measurements of a real watch, and no model reproduces an existing caliber. The quartz watch also uses values from data sheets and estimates from the dimensions, and the values of each part say which is which. The strength of the flick that starts the stopwatch, the strength of the faults and the steps of the quartz experiments are placeholders too.
- The drawing of the escapement is schematic, and all five ticking sounds are synthesized.
- In *3D* and *Exploded*, the heights of the layers and the thickness of the parts are schematic too: parts are stacked in the order they mesh. The button mechanism of the stopwatch is drawn on the dial side; in most real ones it is on the case-back side.
- *Real time* also sets the seconds hand to the current second. In a real watch of this kind, with the seconds hand on the fourth wheel, turning the hour and minute hands does not let you set the seconds hand. The friction of the cannon pinion on the gear train while the hands are being set is not calculated.
- The battery voltage of the quartz watch drops only when you move the slider, not with time. A real battery stays almost flat, then drops sharply at the end. Changes in the coil as its iron core saturates are left out. The close-up of the motor is schematic, with changed proportions.
- The stopwatch cannot have faults. A hand that jumps because of a missing tooth is assumed to do so in no time.
- *Build* runs watches that show the time with hands; the stopwatch cannot be copied. A movement has at most 100 parts, 200 connections and 10,000 teeth in all. The checks tell you whether the movement can be calculated and run. They do not tell you whether parts would collide or whether it could really be made.

Everything runs in the browser. The state of the watch and your settings are not sent to a server; your language, layout, sound and demo interval preferences and your draft in *Build* are stored locally. The instructions for an AI are only copied, not sent from the page. It has been tested in Chrome and Safari on macOS.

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
