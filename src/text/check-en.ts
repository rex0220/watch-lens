import type { DriveEnd, Expected, HandKind, Part, PartSet, StopReason } from '../engine';
import type { CheckTexts, FieldNames, Tell } from './check-ja';
import { en } from './en';
import { counted, digits, fixed, longSpan, orLess, shown, span } from './format';

// 機構の検査の文の、英語の辞書。形は check-ja.ts と同じ。

const TYPES: Readonly<Record<Part['type'], string>> = {
  mainspring: 'Mainspring',
  gear: 'Gear',
  escapement_wheel: 'Escape wheel',
  pallet_fork: 'Pallet fork',
  balance: 'Balance',
  click: 'Click',
  hand: 'Hand',
  heart_cam: 'Heart cam',
  column_wheel: 'Column wheel',
  hammer: 'Hammer',
  stop_lever: 'Stop lever',
  battery: 'Battery',
  crystal: 'Crystal',
  circuit: 'Circuit',
  coil: 'Coil',
  stator: 'Stator',
  rotor: 'Rotor',
};
const SETS: Readonly<Record<PartSet, string>> = {
  escapement: 'escape wheel, pallet fork and balance',
  winding: 'mainspring, ratchet wheel and click',
  stopwatch: 'column wheel, hammer and stop lever',
  motor: 'battery, crystal, circuit, coil, stator and rotor',
};
const ENDS: Readonly<Record<DriveEnd, string>> = { spring: 'the mainspring', escape: 'the escape wheel', rotor: 'the rotor', minute: 'the minute hand' };
const HANDS: Readonly<Record<HandKind, string>> = { hour: 'hour hand', minute: 'minute hand', second: 'second hand' };
/** 満巻きの時計が、動き出さないか、ほどけ切る前に止まるわけ */
const STOPS: Readonly<Record<StopReason, string>> = {
  held: 'The lever holds the balance.',
  'mainspring-empty': 'The mainspring does not store enough turns for a single beat.', // 動き出さないときだけ使う
  'unlock-not-reached': 'The balance swings so little that the impulse jewel does not reach the pallet fork.',
  'unlock-blocked': 'The balance does not have enough energy to release the pallet from the tooth.',
  'impulse-incomplete': 'The escape wheel pushes too weakly, and the balance turns back during the impulse.',
  'out-of-model':
    'The calculation cannot handle the motion that would follow (for example, the balance swings so far that the impulse jewel hits the outside of the pallet fork, or so little that it turns back before the escape wheel tooth has landed).',
  'run-down': 'The mainspring has no force left, and the balance comes to rest.',
};
/** 1 日のずれ */
const drift = (seconds: number): string => (Math.abs(seconds) < 0.05 ? 'less than 0.1 s' : longSpan(Math.abs(seconds), en.span, Math.abs(seconds) < 60 ? 1 : 0));
const COUNTS: Readonly<Record<number, string>> = { 1: 'one', 2: 'two', 3: 'three' };
/** ふつうは「heart cam」、数が 2 つ以上なら「heart cams」 */
const typeName = (type: Part['type'], count = 1): string => `${TYPES[type].toLowerCase()}${count === 1 ? '' : 's'}`;

function expectedText(expected: Expected): string {
  switch (expected.kind) {
    case 'integer':
      return `Use a whole number from ${expected.min} to ${expected.max}.`;
    case 'between':
      return `Use a number from ${expected.min} to ${expected.max}.`;
    case 'above':
      return `Use a number greater than ${expected.min} and no more than ${expected.max}.`;
    case 'angle':
      return 'Use a number of at least 0 and less than 360.';
    case 'only':
      return `Only ${expected.value} can be used here.`;
    case 'spot':
      return `Use two numbers (mm), each from −${expected.most} to ${expected.most}.`;
    case 'hand':
      return 'Use "hour", "minute" or "second".';
    case 'text':
      return 'Use a string that is not empty.';
    case 'short':
      return `Use no more than ${expected.most} characters.`;
    case 'plain':
      return 'Line breaks and other control characters, characters that change the direction of text, and broken characters cannot be used.';
    case 'time':
      return 'Use a time of day in the form "HH:MM:SS".';
    case 'most':
      return `Use no more than ${expected.most}.`;
    case 'ends':
      return expected.count === 'named' ? 'List two or more parts (one is enough if it only gives the arbor a name).' : `List exactly ${COUNTS[expected.count] ?? expected.count} parts.`;
    case 'less':
      return expected.by === null ? `Use a value less than ${expected.field} (${expected.value}).` : `Use a value at least ${expected.by} less than ${expected.field} (${expected.value}).`;
    case 'half-pitch':
      return `Use a value less than half the spacing of the escape wheel teeth (${counted(expected.limit, 'degree')}).`;
    case 'free-swing':
      return `Use a value no more than 360 − liftAngle / 2 (${counted(expected.limit, 'degree')}).`;
    case 'quartz-beats':
      return 'For a quartz movement, use 3600 (once a second).';
  }
}

const tell: Tell = {
  'wrong-format': () => 'The format must be "watch-lens-movement".',
  'wrong-version': () => 'Only version 1 can be read.',
  'wrong-type': ({ expected }) =>
    ({
      movement: 'The movement JSON must be an object.',
      list: 'This must be an array.',
      part: 'A part must be an object.',
      connection: 'A connection must be an object.',
      ids: 'This must be an array of part IDs.',
      id: 'This must be the ID of a part (a string that is not empty).',
    })[expected],
  'missing-field': () => 'This field is missing.',
  'unknown-field': () => 'This field is unknown.',
  'unknown-type': ({ of }) => (of === 'part' ? 'This type of part is unknown.' : 'This type of connection is unknown.'),
  'out-of-range': ({ expected }) => expectedText(expected),
  duplicate: (problem) => {
    switch (problem.of) {
      case 'id':
        return `There is more than one part with the ID "${shown(problem.id)}".`;
      case 'slip':
        return `"${shown(problem.id)}" already sits on another arbor.`;
      case 'hand':
        return 'There can be only one hand of each kind.';
      case 'part':
        return 'The same part is listed twice.';
      case 'mesh':
        return 'The same two gears are meshed twice.';
    }
  },
  'unknown-part': ({ id }) => `There is no part "${shown(id)}".`,
  'not-a-gear': ({ id }) => `"${shown(id)}" is not a gear.`,
  'wrong-part': (problem) => {
    switch (problem.why) {
      case 'loose':
        return `"${shown(problem.id)}" is not a part that can be fixed to an arbor and turn with it.`;
      case 'axis':
        return `"${shown(problem.id)}" is not a part of an arbor that can carry a heart cam.`;
      case 'ratchet':
        return `"${shown(problem.id)}" is the ratchet wheel, so it cannot be connected to parts of the gear train.`;
      case 'order':
        return `Number ${problem.nth} in the list must be the ${problem.expected === 'gear' ? 'ratchet wheel' : typeName(problem.expected)} (${problem.expected}).`;
      case 'slip':
        return 'Number 2 in the list must be a heart cam (heart_cam).';
      case 'apart':
        return 'A heart cam must be held on an arbor by friction (slip).';
    }
  },
  'module-mismatch': ({ modules: [first, second] }) => `These gears cannot mesh because their modules differ (${first} and ${second}).`,
  'wrong-count': (problem) => {
    switch (problem.of) {
      case 'part':
        return `${problem.stopwatch ? 'A stopwatch' : 'The movement'} must have exactly ${COUNTS[problem.count] ?? problem.count} ${typeName(problem.type, problem.count)} (${problem.type}).`;
      case 'connection':
        return `The movement must have exactly one connection of the ${SETS[problem.type]} (${problem.type}).`;
      case 'hand':
        return `${problem.stopwatch ? 'A stopwatch' : 'A quartz movement'} needs a "${problem.hand}" hand.`;
    }
  },
  'not-a-stopwatch': (problem) => {
    switch (problem.why) {
      case 'hour':
        return 'A stopwatch cannot have an "hour" hand.';
      case 'start':
        return 'The starting time of a stopwatch must be "00:00:00".';
      case 'part':
        return `A ${typeName(problem.type)} (${problem.type}) can be used only in a movement with a stopwatch connection.`;
    }
  },
  'mixed-kinds': () => 'Parts of a mechanical movement and of a quartz movement are mixed. Use only one kind.',
  'two-names': ({ names }) => `One arbor has ${COUNTS[names.length] ?? names.length} names (${names.map(shown).join(', ')}).`,
  locked: () => 'This movement cannot turn. At this mesh, the gear ratio or the direction disagrees with another path.',
  misplaced: ({ gap, allowed }) => `The arbors do not line up. The position given by this mesh and the one given by another path differ by ${(gap - allowed).toPrecision(2)} mm more than the ${allowed} mm allowed.`,
  'not-driven': ({ from, to }) => `There is no connection from ${ENDS[from]} to ${ENDS[to]}.`,
  'wrong-slip': ({ why }) =>
    ({
      axis: 'A heart cam must be held by friction on an arbor that turns with other parts.',
      hand: 'The arbor of a heart cam must carry exactly one hand.',
      unreached: 'No force reaches the arbor that carries this heart cam.',
    })[why],
  'multiple-paths': ({ from, to }) => `This movement is not supported. The force can travel from ${ENDS[from]} to ${ENDS[to]} along more than one path, so how the load is shared cannot be decided.`,
  unreached: ({ hands }) => `No force reaches these parts.${hands.length === 0 ? '' : ` The figure does not show the ${hands.map((hand) => HANDS[hand]).join(' or the ')}.`}`,
  'unsolved-motor': () =>
    'This movement is not supported. With the fixed time step of the calculation, the energy of the motor does not balance. Check the resistance and inductance of the coil, and the inertia, drag and load of the rotor.',
  'over-turn': () => 'This movement is not supported. One pulse turns the rotor by more than half a turn, or backwards.',
  'no-step': () => 'A normal pulse does not turn the rotor. Check the battery voltage, the pulse width, the coil and the load of the gear train.',
  'wrong-step': () => 'A pulse of the wrong polarity turns the rotor. Check the strength and the direction in which the magnet is held.',
  'stopwatch-parts': () => 'A movement with stopwatch parts cannot be run yet.',
  'no-minute': ({ why }) => (why === 'missing' ? 'There is no minute hand. The time of the watch is read from the minute hand.' : 'No force reaches the minute hand, so the time cannot be read.'),
  'too-large': ({ of, count, most }) =>
    `This movement is too large to run. ${{ parts: 'The number of parts', connections: 'The number of connections', teeth: 'The total number of teeth on the gears and the escape wheel' }[of]} is ${count.toLocaleString('en-US')}; use no more than ${most.toLocaleString('en-US')}.`,
  'hand-speed': (problem) => {
    if (problem.hand !== 'minute') {
      const [name, times] = [HANDS[problem.hand], Math.abs(problem.times)];
      const speed = times === 1 ? '' : ` Relative to the minute hand, it turns at ${digits(times, 4)} times the correct speed.`;
      return problem.times < 0 ? `The ${name} turns backwards.${speed}` : `The ${name} does not agree with the minute hand.${speed}`;
    }
    const { times, daily } = problem;
    return `The minute hand does not turn once an hour. ${daily === null ? `It turns at ${digits(times, 4)} times the correct speed.` : `The gear ratios alone make the watch ${daily > 0 ? 'gain' : 'lose'} ${drift(daily)} a day.`}`;
  },
  'off-center': ({ hand, distance }) => `The arbor of the ${HANDS[hand]} is ${orLess(distance, 3, en.less)} mm away from the arbor of the minute hand.`,
  'hands-only': () => `The hands and the motion work cannot turn together correctly. “${en.controls.sync}” moves only the hands.`,
  'out-of-accuracy': (problem) => {
    const { value, min, max } = problem;
    const swing = (after: number | null): string => (after === null ? `The settled amplitude (${fixed(value, 0)}°)` : `The amplitude after ${counted(after.toLocaleString('en-US'), 'beat')} (${fixed(value, 0)}°, still changing)`);
    const [what, unit] = problem.of === 'beats' ? [`The beat rate (${counted(value.toLocaleString('en-US'), 'beat')} per hour)`, ''] : [swing(problem.after), '°'];
    return `${what} is outside the range in which the error of the calculation was checked (${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}${unit}). Treat the daily rate and other values as a guide.`;
  },
  stops: ({ reason, seconds, amplitude }) =>
    `${seconds === 0 ? 'The watch does not start, even fully wound.' : `From fully wound, the watch stops after about ${span(seconds, en.span)}, before the mainspring runs down. The amplitude just before it stops is ${fixed(amplitude, 0)}°.`} ${STOPS[reason]}`,
  unsure: ({ why }) =>
    why === 'quality'
      ? 'Whether the watch stops before the mainspring runs down was not checked. The balance has a high Q factor, so the amplitude takes a long time to settle.'
      : 'Whether the watch stops before the mainspring runs down was not checked. The watch would run for a very long time.',
  'uneven-mesh': (problem) =>
    problem.why === 'teeth'
      ? `The loop of meshed gears does not close exactly. At this mesh, the teeth and the gaps are off by ${digits(problem.shift * 100, 2)}% of a tooth. A real movement could not be assembled, and the teeth overlap in the figure.`
      : 'Within a loop of meshed gears, these two gears cannot be placed at the same height. They look separated in the 3D figure.',
};

const fields: FieldNames = {
  mainspring: { turns: 'Turns when fully wound', torqueFull: 'Torque when fully wound', torqueEmpty: 'Torque when unwound' },
  gear: { teeth: 'Teeth', module: 'Module' },
  escapement_wheel: { teeth: 'Teeth', diameter: 'Diameter across the tips', inertia: 'Moment of inertia (with the gear train)' },
  pallet_fork: {
    liftAngle: 'Balance angle, unlocking and impulse',
    unlockAngle: 'of which unlocking',
    unlockRatio: 'Resistance ratio of the unlocking',
    drop: 'Angle of the drop',
    efficiency: 'Efficiency of the impulse',
    travel: 'Swing',
  },
  balance: { inertia: 'Moment of inertia', quality: 'Q factor', amplitude: 'Starting amplitude' },
  click: {},
  hand: { kind: 'Kind of hand' },
  heart_cam: { low: 'Radius at the notch', high: 'Radius at the tip' },
  column_wheel: { columns: 'Columns', diameter: 'Diameter', position: 'Position' },
  hammer: { position: 'Position of the pivot', push: 'Direction of the push', nose: 'Direction of the nose' },
  stop_lever: { position: 'Position of the pivot', nose: 'Direction of the nose', swing: 'Swing', kick: 'Strength of the flick' },
  battery: { voltage: 'Voltage', capacity: 'Capacity', diameter: 'Diameter', position: 'Position' },
  crystal: {
    frequency: 'Frequency',
    turnover: 'Temperature of the highest frequency',
    coefficient: 'Change with temperature',
    position: 'Position',
    length: 'Length',
    diameter: 'Thickness',
    angle: 'Direction',
  },
  circuit: { pulse: 'Pulse width (crystal vibrations)', current: 'Current always used', position: 'Position', size: 'Side length' },
  coil: {
    turns: 'Turns',
    resistance: 'Resistance',
    inductance: 'Inductance',
    coupling: 'Coupling to the magnet',
    position: 'Position',
    length: 'Length',
    diameter: 'Thickness',
  },
  stator: { detent: 'Holding strength', rest: 'Resting direction' },
  rotor: { inertia: 'Moment of inertia', diameter: 'Diameter', drag: 'Air and bearing drag', load: 'Load of the gear train' },
};

export const checkEn: CheckTexts = { types: TYPES, sets: SETS, fields, tell };
