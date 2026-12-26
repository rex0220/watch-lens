import type { HelpTexts } from './help-ja';

// 使い方の案内の文の英語。鍵の意味と、文の中の印は help-ja.ts にある。

export const helpEn: HelpTexts = {
  open: 'Help',
  titles: { learn: 'Help (Learn)', lab: 'Help (Lab)', enjoy: 'Help (Watch)', stopwatch: 'Help (Stopwatch)', quartz: 'Help (Quartz)', quartzLab: 'Help (Quartz Lab)' },
  close: 'Close',
  tabList: 'Help topics',
  tabs: { start: 'Getting started', screen: 'Reading the screen', time: 'Moving time', models: 'Models and sharing', parts: 'What the parts do', words: 'Watch terms' },
  links: { readme: 'More details (README)', newTab: '(opens in a new tab)' },
  start: {
    intro: {
      learn: 'See how force travels through a mechanical watch and moves its hands, one beat at a time. One beat is a single “tick” or “tock”. Try these steps in order.',
      lab: 'Put faults into a watch and see how its swing, its timekeeping and its ticking change. Try these steps in order.',
      enjoy: 'When you choose [Watch], the hands are set to the current time and the watch runs at real speed. You can also change the speed or pause it.',
      stopwatch: 'This is a mechanical stopwatch. The button at the left end of the controls changes with each press: [Start] → [Stop] → [Back to 0]. A measurement keeps running while this help is open.',
      quartz: 'This is a battery-powered quartz watch with hands. It counts the vibrations of a crystal and turns its motor just once a second. Here that one second is one beat. Try these steps in order.',
      quartzLab: 'Change the battery, the gear train, the temperature or the way the motor is driven, and see whether the rotor still turns, whether the hands fall behind and how many years a battery would last. Try these steps in order.',
    },
    before: {
      learn: 'The steps assume a model you have just chosen. If the watch is running, press [Pause]. [Reset] takes you back to the initial state (the history is lost). If you opened a shared URL, [Reset] takes you back to the state in that URL. Instead, choose another watch under [Model] and then this one again.',
      lab: 'If the watch is running, press [Pause]. Then press [Reset] to start with no faults and no history. If you opened a shared URL, [Reset] takes you back to the state in that URL. Instead, choose another watch under [Model] and then this one again.',
      stopwatch: 'If the button at the left end does not say [Start], press it until it does (the measured time is lost).',
      quartz: 'The steps assume that you are in [Learn] and have just chosen this model. If the watch is running, press [Pause]. [Reset] takes you back to the initial state (the history is lost). If you opened a shared URL, [Reset] takes you back to the state in that URL. Instead, choose another watch under [Model] and then [Quartz] again.',
      quartzLab: 'If the watch is running, press [Pause]. Then press [Reset] to start with the usual settings and no history. If you opened a shared URL, [Reset] takes you back to the state in that URL. Instead, choose another watch under [Model] and then [Quartz] again.',
    },
    steps: {
      learn: [
        ['Press [Step]', 'The watch moves on by one beat, slowly enough to see a tooth of the escape wheel slip off its pallet and push the balance through the pallet fork. If your device is set to reduce motion, you only see the result.'],
        ['Press [Next stage] a few times', 'You stop at each stage of the beat in turn: [Rest], [Unlocking], [Impulse], [Drop] and [Rest]. [Current stage] tells you what is happening.'],
        ['Press [Step Back]', 'You go back. From the middle of a beat, you first return to its beginning.'],
        ['Press [Run], then [Pause]', 'The watch keeps running until you stop it. Change how fast with [Speed].'],
        ['Click a gear in the drawing', '[Part details] or [Part] shows its teeth, speed, torque and more. Click it again to clear the choice. If the drawing of the watch is not shown, choose [Both].'],
        ['Press [1 day] next to [Advance]', 'A whole day is calculated at once. The mainspring runs down, the [Amplitude] drops and the [Rate] changes.'],
        ['Press [Wind 1 turn], then [1 h] next to [Advance]', 'Some of the force is back, and the [Amplitude] grows again.'],
        ['Choose [3D] or [Exploded]', 'You can see how the gears are stacked. Drag the drawing to turn it. These are not available with [Dial].'],
      ],
      lab: [
        ['Set [Speed] to [Real speed] and press [Run]', 'The ticking appears in the [Timegrapher] as a line of dots. If you cannot see it with [One screen], choose [Sound].'],
        ['Move the [Beat error] slider to the right', 'The line splits in two, because “tick” and “tock” are no longer evenly spaced.'],
        ['Move the [Dry balance pivots] slider to the right', 'Friction increases. The [Amplitude] gradually drops and the watch loses time, as the [Rate] shows. To see it sooner, press [Pause] and then [1 min] next to [Advance].'],
        ['Press [Pause] if the watch is running, then [Back to before the faults]', 'You return to the watch as it was before any fault. The faults do not come back when you press [Run] from here.'],
        ['Choose [Fourth wheel] under [Wheel to break a tooth off], press [Break a tooth], then [1 h] next to [Advance]', 'The hands jump each time the gap comes round, about once a minute. [Hand jumps] shows how often and by how much. The sound does not change, so the dots do not show it.'],
        ['Press [Back to before the faults], then [Remove fork] and [Run]', 'Nothing holds the teeth any more, so the gears keep racing until the mainspring has run down.'],
        ['Press [Restore fork]', '[Remove fork] has changed to [Restore fork]. It takes the watch back to before the fork was removed. If the watch is running, it keeps running.'],
      ],
      enjoy: [
        ['Choose [Dial], [Escapement] or another view', 'The drawing changes. With [Overlay] and [Gear train] you can also choose [3D] or [Exploded].'],
        ['Press [♪ Sound]', 'The watch ticks (or goes silent, if it was already ticking). Choose the type of sound in the box next to it.'],
        ['Press [Full screen]', 'The watch fills the screen. Press {Esc} or [Leave full screen] to return. The button does not appear if your browser cannot do this.'],
        ['Set [Speed] to [1/10 speed]', 'Everything slows down. Press [Real time] to set the hands to the current time and run at real speed again.'],
        ['Choose [Learn] and press [Pause]', 'You can go through the same watch one beat at a time with [Step].'],
      ],
      stopwatch: [
        ['In [Learn], press [Start]', 'The lever moves away and flicks the balance, and the stopwatch starts. The time on the screen starts too. Change how fast it runs with [Speed].'],
        ['Press [Stop]', 'The lever presses on the rim of the balance and stops it. [Measured time] is what the hands show.'],
        ['Press [Step Back] twice, then [Step]', 'The first press takes you to just before you pressed “Stop”, and the second to the beginning of that beat. [Step] then shows it stopping once more.'],
        ['Press [Back to 0]', 'The hammer pushes on the heart-shaped cams, which turn both hands back to 0. The gears and the balance do not move.'],
        ['Choose [Watch] and press [Start]', 'It runs at real speed, so you can really time something. It keeps going while you look at other browser tabs. Read the time from the hands, or go back to [Learn] to see it in figures.'],
      ],
      quartz: [
        ['Press [Step]', 'The watch moves on by one second. When the circuit has counted enough vibrations, a very short current flows through the coil, the rotor makes half a turn, and the seconds hand moves by one mark. The parts that are too fast to see are stretched. If your device is set to reduce motion, you only see the result.'],
        ['Press [Next stage] a few times', 'You stop at each stage of the beat in turn: [Count], [Push], [Settle] and [Wait]. [Current stage] tells you what is happening.'],
        ['Under [Current stage] choose [Push], then move the [Within the beat] slider slowly to the right', 'The rotor turns. If the drawing of the motor is not shown, choose “Motor” for the drawing. The line under [Coil current (µA)] dips and then rises again. The dashed line is the current when the pulse has the wrong direction and the rotor does not turn.'],
        ['Look at the middle of [Push] in the next beat too', 'The arrows now point the other way. The N and S poles of the rotor change places with each half turn, so the current has to change direction every time.'],
        ['Click the [Coil] in the drawing', '[Part details] or [Part] shows its number of turns, its resistance and more. “Data sheet”, “estimate” and “placeholder” tell you where each value comes from. Click it again to clear the choice.'],
        ['Look at [Power use]', 'It shows what happens to the energy the battery gives in one beat. Most of it heats the coil, and only a little turns the gear train. With [One screen], choose it above the values.'],
        ['Press [1 day] next to [Advance]', 'A whole day is calculated at once. Unlike in a mechanical watch, the force does not weaken and the [Rate] stays the same (here the battery voltage does not drop).'],
        ['Press [Real time]', 'The hands are set to the current time and the watch runs at real speed. The seconds hand moves just once a second.'],
        ['Choose [Watch] and press [♪ Sound]', 'You hear one tick a second, each time the rotor turns (or the sound stops, if it was already on). Choose [Dial and motor] to see the seconds hand and the rotor together.'],
      ],
      quartzLab: [
        ['Under [Catch the train once], press [Hard]. Then press [Step] three times', 'In the first beat the caught gear train is so heavy that the rotor cannot pass the 90° peak (a missed step). In the second, the pulse has the wrong direction, so it misses again. In the third, the rotor turns. The [Pulse record] shows two × and one ●, and [Hands behind] is 2 s.'],
        ['Under [Pulse], press [Short]', 'The pulse is now half as long. The [Average current] falls from 2.48 µA to 1.1 µA, and the [Life of a fresh battery] grows from 1.3 to 2.9 years.'],
        ['Press [Lightly], then [Step] three times', 'With a long pulse the rotor would pass this light catch. With the short one it misses, and the hands lose another 2 s: [Hands behind] is now 4 s.'],
        ['Press [Short + correction] and [Lightly], then [Step]', 'From the coil current, the circuit detects that the rotor did not turn, and sends a long pulse within the same second. The [Pulse record] gets a ▲, and the hands lose nothing.'],
        ['Press [Lightly] once more and choose [Push again] under [Current stage]', 'The second pulse appears under [Coil current (µA)] in the motor drawing; if it is not shown, choose “Motor”. The dashed line is the usual current.'],
        ['Press [Back to usual], then move the [Battery wear] slider to the right', 'The voltage drops. The rotor turns up to 9 and suddenly stops turning at 10. [Current stage] tells you what will happen next.'],
        ['Press [Back to usual], then move the [Temperature (°C)] slider', 'The rotor turns as before; only the [Rate] changes. Away from 25°C the watch loses time, whether it is colder or warmer.'],
        ['Press [Real time]', 'The hands are set to the current time, and [Hands behind] returns to 0 s.'],
      ],
    },
    notes: [
      'Close this help to try a step, then open it again to go on from where you were.',
      'With [One screen] in a narrow window, [Reset], [Speed], [Advance], [Real time] and others are under [More controls].',
      '[Learn], [Lab], [Watch], the stopwatch and the quartz watch each have their own steps. Switch first, then open this help to see them.',
    ],
  },
  screen: {
    intro: 'These are the things in the view you have open.',
    rows: {
      button: ['[Start], [Stop], [Back to 0]', 'The button of the stopwatch. It is a single button that does something different with each press.'],
      stage: ['[Current stage]', 'Where you are within the beat and what is happening there. It also tells you what your last action changed.'],
      figures: ['[Both], [Watch], [Escapement]', 'Choose which drawing to enlarge. The escapement drawing is a close-up of the part that makes each beat.'],
      views: ['[Overlay], [Gear train], [Dial]', 'What the drawing of the watch shows. [Overlay] puts the hands on top of the gears.'],
      enjoyViews: ['[Overlay], [Gear train], [Dial], [Escapement], [Dial and escapement]', 'Choose what to look at.'],
      stances: ['[Front], [3D], [Exploded]', '[3D] shows the watch at an angle, and [Exploded] pulls its layers apart. Drag the drawing to turn it; you can look from behind too. Available with [Overlay] and [Gear train].'],
      layers: [{ fit: '[What to show]', all: '[Path of force], [Names], [Sizes] and others' }, 'Show or hide the path of force (yellow dashed arrows), the names of the parts, their sizes and more in the drawing.'],
      clock: ['[Time on the watch], [Ahead of real time]', 'The time the hands show (while they are still turning into place, the time they are being set to). While the watch is running in [Real time], you also see how much it has gained (+) or lost (−) since the hands were set.'],
      meters: ['[Amplitude], [Rate], [Mainspring], [Beats]', 'Figures that tell you how the watch is doing. [Watch terms] explains amplitude and rate.'],
      timing: ['[Measured time], [Time the balance ran], [Difference]', 'What the hands show, how long the stopwatch really ran, and the difference. The difference is split into the part from the 1/5-second steps of the hand and the part from the rate of the balance.'],
      part: [{ fit: '[Part]', all: '[Part details]' }, 'Click a part in the drawing, or its name, to see its teeth, diameter, speed, torque and more.'],
      force: [{ fit: '[Path of force]', all: '[Path of force and motion of the parts]' }, 'A table of the parts in the order the force passes through them, from the barrel to the balance.'],
      energy: [{ fit: '[Energy]', all: '[Energy of the balance (this beat)]' }, 'The energy the balance receives and spends during one beat.'],
      faults: ['[Faults]', 'This is where you put faults in. The sliders go from 0 to 10, and 0 means no fault. The amplitude and rate before the faults and now are shown below. Press the button for a removed part or a broken tooth again to take the watch back to before that. It does not refit the part in place. [Back to before the faults] goes back to before any fault. If you open a URL that does not say what the watch was like before its faults (such as one made with v1.5.0 or earlier), [Open a watch without faults] appears instead. It gives you a new, fully wound watch, and the history is lost.'],
      timegrapher: ['[Timegrapher]', 'Works out the rate, the amplitude and the beat error from the times of the ticking sounds and values fixed for each model, without looking inside the watch. With [One screen], choose [Sound] to see it. If the line of dots rises to the right, the watch is gaining; if it falls, it is losing.'],
      jumps: ['[Hand jumps]', 'How many times the hands jumped at a missing tooth, and by how much time. With some wheels, no hand jumps.'],
      sound: ['[♪ Sound]', 'Turns the ticking on and off.'],
      fullscreen: ['[Full screen]', 'Fills the whole screen. Press {Esc} or [Leave full screen] to return. It does not appear if your browser cannot do this.'],
      notice: ['“Faults: …”', 'Appears while there are still faults in the watch. Press it to go to [Lab].'],
      layout: ['[One screen], [All panels]', '[One screen] fits into the window and shows only the values you choose. [All panels] lists every value down the page.'],
      stretch: ['“Shown about 170× longer than real” and the like', 'How much longer the current stage is shown than it really takes. Within each second the rotor moves for only about 0.02 s, so each stage has its own factor. With [Step] and [Step Back], [Count] runs faster than real. You can also choose [Real speed] under [Speed].'],
      motorFigures: ['[Both], [Watch], [Motor]', 'Choose which drawing to enlarge. The motor drawing is a close-up from the crystal to the rotor.'],
      motorViews: ['[Overlay], [Gear train], [Dial], [Motor], [Dial and motor]', 'Choose what to look at.'],
      motor: ['The motor drawing', 'From top to bottom: the crystal, the circuit with its 15 divide-by-two stages, the coil and the rotor. The lamps show the count in binary: filled is 1, and outline only is 0. Hatched stages change too fast to tell. The arrows show the direction of the magnetic force from the coil. They are left out when the current is very weak. The line of the current is drawn so that up is always the direction of the pulse in this beat. In the figure for the current, the direction of the first pulse is positive. Normally the direction changes with every beat. A pulse sent again by the correction goes the same way as the first one. After a pulse ends, a small current still flows for a moment, changing direction. [Watch] leaves out the values and the line of the current. The dashed line is normally the current when the pulse has the wrong direction for the rotor. In a beat with a changed voltage or gear train load, or with the wrong direction, it is the usual current for the same pulse instead. With correction, the time in which the circuit checks the rotor is marked below the line.'],
      motorLayers: [{ fit: '[What to show]', all: '[Motor], [Battery and circuit], [Path of force] and others' }, 'Show or hide the path of force, the names of the parts, their sizes and more in the drawing. The path has two parts: orange dotted arrows where electricity flows, and yellow dashed arrows where the gears pass on the force.'],
      power: ['[Rate], [Battery voltage], [Average current], [Life of a fresh battery], [Beats]', 'Figures that tell you how the watch is doing. Only the frequency of the crystal decides how many seconds it gains or loses in a day. [Experiments] and [Hands behind] also appear while settings are changed in [Lab] or the hands are behind.'],
      motorForce: [{ fit: '[Path of force]', all: '[Path of force and motion of the parts]' }, 'A table of the parts in the order the force passes through them, from the rotor to the wheel of the minute hand. Each one turns more slowly and more strongly than the one before.'],
      uses: [{ fit: '[Power use]', all: '[Where the power goes (this beat)]' }, 'The energy the battery gives during one beat, and where it goes.'],
      trial: ['[Experiments]', 'Change the settings here. [Battery wear] lowers the voltage, [Gear train load] makes the rotor harder to turn, and [Temperature (°C)] changes the frequency of the crystal. [Pulse] is how long the voltage lasts; with [Short + correction], a long pulse is sent again only when the rotor did not turn. If [Pulse direction] is [Always the same], the rotor can turn once at most; after that, the pulses only push it back. [Catch the train once] makes the gear train heavier for the next beat only; press it again to cancel. Changes normally take effect from the next pulse. If you make one after the pulse has started, the panel says [Takes effect from the next beat.] While it does, anything else you change also waits for the next beat, even if you go back to [Count]. After a change, the panel compares the average current and the battery life with the usual settings, as they would be if you kept the new ones. [Back to usual] does not move the hands back to the right time.'],
      pulses: ['[Pulse record]', 'Each mark is one beat: ● turned, × missed, ▲ turned after a second pulse. The newest is at the bottom right, and the record covers the 60 beats up to the current position. [Hands behind] is the seconds lost to missed steps since the hands were last set; [Real time] returns it to 0. If you press it after a missed step, the next pulse may still have the wrong direction, and the hands fall 1 s behind at once. With settings that let the rotor turn, press it again after that to set them right.'],
      trialNotice: ['“Experiment: …”', 'Appears while there are still changed settings. Press it to go to [Lab].'],
    },
  },
  time: [
    {
      heading: 'Going forward',
      rows: [
        ['[Step]', 'Moves on by one beat, shown slowly so that you can follow it. If your device is set to reduce motion, you only see the result.'],
        ['[Run], [Pause]', 'One keeps the watch running, and the other stops it.'],
        ['[Speed]', 'How fast [Run] goes: real speed, 1/10 or 1/50. The quartz watch has [Real speed] and [Stretched], which slows down only the fast parts.'],
        ['[Advance]', 'Calculates from 1 minute to 1 day at once, without showing the motion in between. On the stopwatch, it goes from 10 seconds to 1 hour.'],
      ],
      note: 'While the watch is running, [Step] and [Advance] are not available. Press [Pause] first. [Watch] has neither of these, nor the controls under “Going back” and “Looking inside a beat” below.',
    },
    {
      heading: 'Going back',
      rows: [
        ['[Step Back]', 'Undoes the last beat or the last action, such as winding, setting the hands, adding a fault or restoring a part. From the middle of a beat, it returns to the beginning of that beat.'],
        ['[History]', 'Move the slider to go to an earlier record. [Latest] returns to the newest one.'],
        ['After going back', '[Step] and [Run] follow the records again. They stop where you restored a part or a tooth, or pressed [Back to before the faults]. Press again to move on to that earlier watch. If you do something new after going back, or choose [Watch] with a watch, the records after that point are lost.'],
      ],
      note: 'The newest 100,000 records are kept. For a watch with 8 beats per second, that is about three and a half hours, so after advancing by [1 day] you cannot return to where you started. The quartz watch has one beat per second, so a whole day fits: 86,400 records.',
    },
    {
      heading: 'Looking inside a beat',
      rows: [
        ['[Previous stage], [Next stage]', 'Go to the beginning of a stage. You can also press the name of a stage.'],
        ['[Within the beat]', 'Move the slider to go anywhere within the beat.'],
      ],
    },
    {
      heading: 'Winding, setting and starting over',
      rows: [
        ['[Wind 1 turn]', 'Winds the mainspring. The time on the watch does not move. The quartz watch does not have this.'],
        ['[Real time]', 'Sets the hands to the current time and runs at real speed. The motion work turns with the hands. To see it, choose [Exploded] in [Overlay], or show [Motion work], before you press the button. Choosing [Watch] with a watch also sets the hands. In the quartz watch, the circuit starts counting again too, so the seconds hand moves as each second of the current time begins. The stopwatch does not have this.'],
        ['[Reset]', 'Returns the watch to the state it started in: fully wound if it is mechanical, or as in the shared URL if you opened one. The history is lost.'],
      ],
    },
  ],
  models: [
    {
      heading: 'What each model is like',
      rows: [
        [
          '[Small seconds]',
          'The basic model. The seconds hand turns on a small dial of its own near 6 o’clock. It sits directly on the fourth wheel, which turns once a minute. 8 beats per second, and about 42 hours when fully wound.',
          'Look for: the [Path of force] arrows, from the barrel to the escape wheel.',
        ],
        [
          '[Center seconds]',
          'The hour, minute and seconds hands all turn at the center. The gears have the same numbers of teeth as in the small seconds model, and it runs the same way. Only the layout differs: the fourth wheel shares the center with the center wheel.',
          'Look for: the stack at the center, in [3D] or [Exploded].',
        ],
        [
          '[Low beat]',
          'A watch that swings slowly, with 5 beats per second. Compared with [Small seconds], its balance has four times the moment of inertia, so it is harder to turn, and its escape wheel has 15 teeth instead of 20. Runs for about 42 hours.',
          'Look for: the wider gap between ticks, with [♪ Sound] on in [Watch]. The seconds hand moves in steps of 1/5 second.',
        ],
        [
          '[8-day]',
          'Runs for about 8 days when fully wound. An intermediate wheel between the barrel and the center wheel makes the barrel turn four times slower, once in 24 hours. A mainspring four times stronger makes up for the force this costs. 8 beats per second.',
          'Look for: how little the [Amplitude] drops when you [Advance] by [1 day]: from 284° to about 275°, while the small seconds model drops to about 240°.',
        ],
        [
          '[Stopwatch]',
          'A model for timing things, with a 60-second dial and a 30-minute dial. With 5 beats per second, it moves in steps of 1/5 second. A single button starts it, stops it and returns it to 0. It does not tell the time, and faults cannot be put into it.',
          'Look for: the [Column wheel], which turns with each press and changes what the [Stop lever] and the [Hammer] do.',
        ],
        [
          '[Quartz]',
          'A battery-powered watch with three hands at the center. It differs from a mechanical watch in four ways. The beat comes from a crystal that vibrates 32,768 times a second, not from a balance. The force does not push all the time like a mainspring: a motor pushes just once a second, and each gear along the way turns more slowly and more strongly (in a mechanical watch, faster and more weakly). Between beats, the magnet of the rotor holds everything still, not an escapement. The rate depends on the temperature of the crystal, and the error is usually far smaller than in a mechanical watch.',
          'Look for: the magnetic force in the [Motor] drawing, which changes direction with every half turn of the rotor. In [Lab], see it stop turning when the battery is weak or the gear train is heavy.',
        ],
      ],
      note: 'Choose a model in the bar at the top. The dimensions and forces are placeholders of a realistic order of magnitude. The models do not reproduce real watches. [Quartz] also uses values from data sheets, and [Part details] or [Part] tells you where each value comes from.',
    },
    {
      heading: 'Showing someone else',
      rows: [['[Copy URL]', 'Makes a link that opens the current state and view: the same position within the beat, the same faults, the watch before those faults, the settings of the quartz experiments and how far its hands are behind, and the same angle and chosen part in the drawing. The language, [One screen] or [All panels], the speed and the sound stay as the other person has them. In a different window size or layout, another drawing may be shown large, and other values may be in view. The history is not included. While [Open a watch without faults] is showing, the watch before the faults is not known, so the link cannot include it.']],
    },
    {
      heading: 'What is lost and what is kept',
      rows: [
        ['The state of the watch and the history', 'Lost when you change the model, or close or reload the page. To keep a state, make a link with [Copy URL].'],
        ['Your settings', 'The browser remembers the language, [One screen] or [All panels], and whether the sound is on and which one it is.'],
      ],
    },
  ],
  parts: [
    {
      heading: 'Storing the force',
      rows: [
        ['[Barrel]', 'A toothed drum with the mainspring inside. The unwinding spring turns it, and that drives the watch. It turns once in 6 hours (24 hours in the [8-day] model).'],
        ['[Ratchet wheel]', 'The gear that winds the mainspring. It sits on the barrel arbor and turns only during winding.'],
        ['[Click]', 'A small pawl that rests in the teeth of the ratchet wheel and keeps the wound mainspring from unwinding backward.'],
      ],
      note: 'Click a part in the drawing, or its name under [Part details] or [Part], to see its teeth, speed and more.',
    },
    {
      heading: 'Passing the force on (gear train)',
      rows: [
        ['[Intermediate wheel]', 'In the [8-day] model, it sits between the barrel and the center wheel and makes the barrel turn slowly. The stopwatch has a different one, described below.'],
        ['[Center wheel]', 'Turns once an hour. In the watches, it drives the minute hand through the cannon pinion fitted on its arbor.'],
        ['[Third wheel]', 'Steps up the speed between the center wheel and the fourth wheel. It turns once in 7.5 minutes and carries no hand.'],
        ['[Fourth wheel]', 'Turns once a minute, so it can carry the seconds hand. It passes the force to the escape wheel.'],
      ],
      note: 'In the [Quartz] model the force goes the other way: from the [Rotor] to the [Fifth wheel], the [Fourth wheel], the [Third wheel] and the [Center wheel], turning more slowly at each step.',
    },
    {
      heading: 'Keeping time (escapement and balance)',
      rows: [
        ['[Escape wheel]', 'The last wheel of the gear train. The pallet fork stops its teeth, so it moves on by only half the distance between two teeth with each beat.'],
        ['[Pallet fork]', 'Stops the teeth of the escape wheel and lets them go with its two pallets, [Entry] and [Exit]. When a freed tooth pushes it, it passes that push to the balance.'],
        ['Impulse jewel', 'A small jewel on the balance, drawn as a small red circle in the escapement drawing. It pushes the pallet fork to pull the pallet clear of the tooth, and a moment later the fork pushes it back.'],
        ['[Balance]', 'A wheel that swings to and fro. Each swing takes almost the same time, and that sets the pace of the watch.'],
        ['[Hairspring]', 'A thin spiral spring that pulls the balance back toward the middle. The stronger it is, the faster the balance swings.'],
      ],
    },
    {
      heading: 'Moving the hour hand (motion work)',
      rows: [
        ['[Minute wheel]', 'Slows down the motion of the center wheel and passes it to the hour wheel. It sits just behind the dial.'],
        ['[Hour wheel]', 'Turns once in 12 hours and carries the hour hand.'],
      ],
    },
    {
      heading: 'Parts found only in the quartz watch',
      rows: [
        ['[Battery]', 'A button cell that supplies the circuit and the motor. It gives 1.55 V.'],
        ['[Crystal]', 'A tiny part that vibrates at a fixed pace when electricity is applied. It vibrates 32,768 times a second, and that sets the pace of the watch.'],
        ['[Circuit]', 'Divides the vibrations by two, 15 times in a row, down to once a second. Each time, it sends a short burst of electricity to the coil.'],
        ['[Coil]', '10,000 turns of thin wire. It is a magnet only while a current flows through it.'],
        ['[Stator]', 'A plate that leads the magnetic force of the coil to both sides of the rotor. Small notches in its hole decide where the magnet of the rotor comes to rest.'],
        ['[Rotor]', 'The smallest gear, with a magnet on it. The coil pulls it round by half a turn once a second. In the drawing of the watch, the white dot marks the N pole.'],
        ['[Fifth wheel]', 'Steps down the speed between the rotor and the fourth wheel. It turns once in 12 seconds.'],
      ],
    },
    {
      heading: 'Parts found only in the stopwatch',
      rows: [
        ['[Column wheel]', 'A wheel with columns that turns a little with each press of the button. The position of its columns decides what the stop lever and the hammer do.'],
        ['[Stop lever]', 'Presses on the rim of the balance to stop it. As it moves away, it flicks the balance to start it.'],
        ['[Hammer]', 'Pushes on two heart cams (heart-shaped plates) at once to return both hands to 0.'],
        ['[Seconds hand arbor], [Minute hand arbor]', 'Each carries a hand and its heart cam. Held by friction, they normally turn with their gears. When the hammer pushes, they turn alone and leave the gears where they are.'],
        ['[Intermediate wheel], [Minute counter wheel]', 'Slow down the motion of the fourth wheel for the 30-minute dial. The minute counter wheel turns once in 30 minutes.'],
      ],
    },
  ],
  words: [
    {
      heading: 'How the watch is doing',
      rows: [
        ['Beat', 'One swing of the balance, from one turning point to the next. Each beat makes one “tick” or “tock”. In the quartz watch, one beat is one second: 32,768 vibrations of the crystal.'],
        ['Amplitude', 'How far the balance swings, from its middle position to where it turns back. It drops when the mainspring weakens or friction increases.'],
        ['Rate', 'How many seconds the watch would gain (+) or lose (−) in a day if it went on as it is now.'],
        ['Beat error', '“Tick” and “tock” are not evenly spaced.'],
      ],
    },
    {
      heading: 'Names of the mechanisms',
      rows: [
        ['Gear train', 'The row of gears that carries the force from the barrel to the escape wheel. Each one turns faster than the one before.'],
        ['Escapement', 'The escape wheel and the pallet fork together. It lets the gear train move on a little with each beat and pushes the balance each time.'],
        ['Motion work', 'The gears that branch off from the center wheel to move the hour hand.'],
        ['Cannon pinion', 'A small gear held on the arbor of the center wheel by friction. It normally turns with the arbor and drives the minute hand and the minute wheel. When the hands are set, it slips on the arbor, so the gear train does not have to turn with the hands.'],
      ],
    },
    {
      heading: 'The stages of a beat',
      rows: [
        ['[Rest]', 'A pallet holds a tooth of the escape wheel, so the gear train stands still and is not moving the hands. The balance keeps swinging.'],
        ['[Unlocking]', 'The balance pushes the pallet fork and pulls the pallet clear of the tooth.'],
        ['[Impulse]', 'The freed tooth pushes along the slope of the pallet and gives the balance a boost.'],
        ['[Drop]', 'The tooth leaves the pallet, and the escape wheel turns until another tooth lands on the other pallet.'],
        ['The second [Rest]', 'The other pallet has caught a tooth, and the balance swings on until it turns back.'],
      ],
    },
    {
      heading: 'The stages of a beat (quartz)',
      rows: [
        ['[Count]', 'The circuit is counting the vibrations of the crystal. No current flows through the coil, and the rotor stands still.'],
        ['[Push]', 'A short voltage across the coil turns the rotor. This short voltage is called a pulse.'],
        ['[Settle]', 'After the voltage ends, the rotor settles: in its next resting position if it gets past the peak, or back where it started if it does not. It may swing back and forth before it stops.'],
        ['[Push again]', 'Only in a beat where correction, chosen in [Lab], detects that the rotor did not turn: the circuit sends a long pulse in the same direction. The correction stays on when you go to [Learn].'],
        ['[Wait]', 'The rotor rests until the next pulse. The circuit has been counting the next second ever since the pulse began.'],
      ],
    },
    {
      heading: 'Words about the motor',
      rows: [
        ['The 90° peak', 'The point 90° from where the rotor was resting. Here the pull of the magnet changes direction: before it, the rotor is pulled back, and beyond it, the rotor is pulled on toward its next resting position.'],
        ['Missed step', 'The rotor returns without passing the peak, because the pulse had the wrong direction or was too weak. The seconds hand returns to its mark instead of moving on to the next one.'],
        ['Correction', 'Sending a long pulse at once after a missed step. The usual pulse can then be short, which saves energy. If a weak battery or a heavy gear train makes the circuit send it every time, it can use more than long pulses alone.'],
      ],
    },
    {
      heading: 'Other words',
      rows: [
        ['Torque', 'How strongly something tries to turn a shaft. The torque of the mainspring weakens as it runs down.'],
        ['Moment of inertia', 'How hard something is to turn. It is larger for a larger or heavier wheel. With the same spring, a balance with more of it swings more slowly.'],
        ['Magnetized hairspring', 'The coils of the hairspring stick together because of magnetism. The watch gains a lot of time.'],
        ['Timegrapher', 'An instrument that listens to the ticking to measure how a watch is doing.'],
      ],
    },
  ],
};
