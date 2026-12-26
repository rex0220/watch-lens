import { expect, it } from 'vitest';
import { DRIVES, type Trial } from '../src/engine';
import { find, LEVELS, pushAt, testGrid } from './quartz-grid';

testGrid('wide', LEVELS);

it('太いパルスは、電池の減りも重さも 9 まで、細いパルスは、3 と 2 まで回る。細い＋補正は、太いパルスの回るところまで回る（QTZ-12）', () => {
  const most = (drive: Trial['drive'], knob: 'battery' | 'load'): readonly number[] => LEVELS.filter((level) => find(pushAt({ drive, [knob]: level }, true)).step === 1);
  const upTo = (last: number): readonly number[] => LEVELS.slice(0, last + 1);
  expect(DRIVES.map((drive) => [most(drive, 'battery'), most(drive, 'load')])).toEqual([[upTo(9), upTo(9)], [upTo(3), upTo(2)], [upTo(9), upTo(9)]]);
});
