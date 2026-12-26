import type { HandKind, Rule } from '../engine';
import type { BuildTexts } from './build-ja';
import { counted } from './format';

// 「作る」の画面の、英語の文。形は build-ja.ts と同じ。

const number = (value: number): string => (Math.abs(value) >= 1000 ? value.toLocaleString('en-US') : String(value));
const HANDS: Readonly<Record<HandKind, string>> = { hour: 'Hour hand', minute: 'Minute hand', second: 'Second hand' };

export const buildEn: BuildTexts = {
  controls: 'Movement controls',
  run: '▶ Run this movement',
  why: 'Why it cannot run',
  undo: 'Undo',
  redo: 'Redo',
  copyFrom: 'Copy from',
  copy: 'Copy',
  running: (name) => `Current movement: ${name}`,
  save: 'Export to file',
  load: 'Import from file',

  figure: 'Watch',
  stale: 'The figure shows the last movement that passed the checks.',
  pick: ' Choose parts from the list.',
  noFigure: 'The figure appears here once the movement passes the checks.',
  edit: 'Movement contents',
  tabs: { parts: 'Parts', json: 'JSON', ask: 'Ask an AI' },

  parts: {
    choose: 'Choose a part to change',
    whole: 'Whole watch',
    all: 'List of parts',
    links: 'List of connections',
    movement: 'Whole movement',
    nth: (n) => `Part no. ${n}`,
    gear: 'Gear',
    ratchet: 'Ratchet wheel',
    meshing: (partners) => `Gear meshing with ${partners}`,
    and: ' and ',
    onAxis: (gear, axis) => `${gear} (on ${axis})`,
    withId: (name, id) => `${name} [${id}]`,
    sameId: (id, n) => `${id}, part no. ${n}`,
    mesh: (one, two) => `Mesh: ${one} → ${two}`,
    connections: { fixed: 'Parts on the same arbor', slip: 'Friction fit', escapement: 'Placement of the pallet fork and balance', winding: 'Placement of the click', stopwatch: 'Stopwatch set', motor: 'Placement of the coil' },
    link: (n) => `Connection no. ${n}`,
    hands: HANDS,
    nothing: 'There is nothing to change here.',
    field: (part, field) => `${part} › ${field}`,
  },
  fields: {
    name: 'Name of the movement',
    beatsPerHour: 'Beat rate (beats per hour)',
    start: 'Starting time (h:m:s)',
    version: 'JSON format version',
    angle: 'Direction',
    efficiency: 'Mesh efficiency',
    x: 'Horizontal position (right is positive)',
    y: 'Vertical position (down is positive)',
    withUnit: (name, unit) => `${name} (${unit})`,
    range: (rule: Rule) => {
      switch (rule.kind) {
        case 'integer':
          return `Whole number, ${number(rule.min)} to ${number(rule.max)}`;
        case 'between':
          return `${number(rule.min)} to ${number(rule.max)}`;
        case 'above':
          return `Above ${number(rule.min)}, up to ${number(rule.max)}`;
        case 'angle':
          return '0 or more, below 360';
        case 'only':
          return 'Fixed';
        case 'spot':
          return `−${number(rule.most)} to ${number(rule.most)}`;
        case 'hand':
          return '';
      }
    },
    startRange: '00:00:00 to 23:59:59',
    nameRange: (most) => `Up to ${most} characters`,
    fixed: 'Fixed',
    more: (part) => `Add one tooth: ${part}`,
    fewer: (part) => `Remove one tooth: ${part}`,
    together: (count) => `Changes all ${count} gears that mesh together.`,
    angleNote: { mesh: (one, two) => `Direction of ${two} seen from ${one}. 12 o’clock is 0°, clockwise.`, other: '12 o’clock is 0°, clockwise.' },
    broken: 'The JSON cannot be read, so the fields are not available. Correct the JSON.',
    openJson: 'Open the JSON',
    unwritable: 'Correct this value in the JSON.',
  },
  json: {
    label: 'Movement JSON',
    note: 'One part or one connection per line. Changes are checked at once and shown in the fields and the figure.',
  },
  ask: {
    note: 'Instructions for an AI of your choice to write a movement as JSON. Copy them and paste them there. Nothing is sent from this page.',
    steps: [
      'Press “Copy instructions” and paste them into your AI. Below “Request:” at the top, write the watch you want, or what to change.',
      'Copy the JSON you get back, press “Open the place to paste JSON” and paste it. It replaces your current draft. “Undo” takes you back.',
      'If the checks show an error, press “Copy instructions” again and give them to the AI. They then contain the current movement and the results of the checks.',
    ],
    copy: 'Copy instructions',
    copied: 'Copied.',
    manual: 'Copying failed. Select the text below and copy it.',
    paste: 'Open the place to paste JSON',
    label: 'Instructions for an AI',
  },

  check: {
    title: 'Checks',
    ok: '○ It can run',
    warned: (count) => `△ It can run (${count} ${count === 1 ? 'caution' : 'cautions'})`,
    refused: (count) => `✕ It cannot run (${count} ${count === 1 ? 'problem' : 'problems'})`,
    unread: '✕ It cannot run (the JSON cannot be read)',
    unfinished: '… Unfinished entry, so it cannot run yet',
    able: 'This movement can run.',
    unable: 'This movement cannot run.',
    waiting: 'An entry is unfinished, so this movement cannot run yet.',
    severity: { error: 'Error', unsupported: 'Unsupported', warning: 'Caution' },
    clean: 'Nothing to report.',
    list: 'Results of the checks',
    more: (count) => `${count.toLocaleString('en-US')} more`,
    related: (names) => `Related: ${names}`,
    at: (line, column) => `Line ${line}, column ${column}`,
    trouble: {
      empty: 'Nothing is written.',
      end: 'The JSON ends too early. Check the closing brackets and quotation marks.',
      syntax: 'This is not valid JSON. Check the commas, colons, quotation marks and brackets around here.',
      deep: 'The nesting is too deep.',
      duplicate: (name) => `The item "${name}" appears twice.`,
      large: (size, most) => `It is too large to check (${size}). Keep it within ${most}.`,
    },
    center: (hand) => `Center the ${hand.toLowerCase()}`,
    centered: (hand, module, gears, angle) => `Centered the arbor of the ${hand.toLowerCase()}: the module of ${gears} changed from ${module[0]} to ${module[1]}, and the direction of the mesh from ${angle[0]}° to ${angle[1]}°.`,
  },

  spec: {
    title: 'Figures of the movement',
    now: 'Now',
    rows: {
      hour: 'One turn of the hour hand',
      minute: 'One turn of the minute hand',
      second: 'One turn of the second hand',
      running: 'From fully wound until it stops',
      unwinding: 'Until fully unwound (calculated)',
      amplitude: 'Amplitude when fully wound',
      rate: 'Rate at that amplitude',
      energy: 'Electricity used per second',
      current: 'Average current',
    },
    none: '—',
    noHand: 'No such hand',
    still: 'Does not turn',
    backwards: (time) => `${time} (backwards)`,
    working: 'Calculating…',
    unsure: 'Not checked',
    stopped: 'Does not start',
    noRate: 'Cannot be determined',
    unsettled: (value, beats) => `${value} (after ${counted(beats, 'beat')}; still changing)`,
    differs: '(differs)',
    noBase: 'There is no model to compare with (you copied a shared movement, or the copied model is unknown).',
    otherKind: (name) => `The copied model, “${name}”, is not of the same kind (mechanical or quartz), so the figures are not compared.`,
  },

  notices: {
    copied: (name) => `Copied “${name}”. Use “Undo” to return to your previous draft.`,
    same: (name) => `“${name}” is the same as your current draft.`,
    loaded: (name) => `Imported “${name}”. Use “Undo” to return to your previous draft.`,
    tooLarge: (most) => `The file is too large and was not read. The limit is ${most}.`,
    notText: 'The file could not be read as UTF-8 text. Your draft has not changed.',
    unreadableFile: 'The file could not be read. Your draft has not changed.',
    failed: 'This change is not saved in the browser. Export it to a file before closing the page.',
    unreadable: 'The draft saved in the browser could not be read. It has been kept, but changing a value here replaces it with a new draft.',
    elsewhere: 'The draft was changed in another tab. Changes in this tab are not being saved for now.',
    adopt: 'Load it',
    keep: 'Save the contents of this tab',
  },
};
