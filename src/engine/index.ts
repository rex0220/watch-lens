// エンジンの公開 API（docs/architecture.md 3 章・4 章）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export { type Ratio, ratio, toNumber, ZERO } from './ratio';
export type * from './movement/types';
export { accepts, alongAxis, BEATS_PER_HOUR, type Field, type FieldOf, LINK_FIELDS, MAX_CONNECTIONS, MAX_NAME, MAX_PARTS, PART_FIELDS, type Unit } from './movement/fields';
export { FORMAT, parseMovement, type ParseResult, SETS, VERSION } from './movement/parse';
export {
  type Body,
  centerDistance,
  compileMovement,
  type CompileResult,
  type Control,
  type Escapement,
  type HeartAxis,
  type MechanicalMovement,
  type MeshLink,
  type Motor,
  type Movement,
  type Position,
  type QuartzMovement,
  type Winding,
} from './movement/compile';
export { DIAL_SECONDS, handBody, isPaced, paceOf, type Setting, settingOf } from './hands';
export { Uncomputable, type UncomputableReason, whenComputable } from './uncomputable';
export { AHEAD, rehearse } from './rehearse';
export { finished, forecast, type Forecast } from './forecast';
export { checkMovement, type CheckResult, gearDrift, type HandPeriod, MOST, reviewForecast, SAME_CENTER, SURE_AMPLITUDE, type Spec, specOf } from './review';
export {
  clockAfter,
  clockGained,
  clockJumped,
  clockRun,
  clockTime,
  DAY,
  initialState,
  isUnwound,
  type Jumping,
  jumpingOf,
  ratchetAngle,
  ratchetTeeth,
  remainingTurns,
  roomTeeth,
  setHands,
  settingFraction,
  settingTurns,
  springTorque,
  type Held,
  type Quartz,
  quartzOf,
  type State,
  type Stopwatch,
  type Zero,
  windMainspring,
} from './state';
export {
  type Beat,
  type BeatEnergy,
  beatFrom,
  carryPlace,
  energyOf,
  type MechanicalBeat,
  type MechanicalPhase,
  type MechanicalPose,
  type Phase,
  type Place,
  placeOf,
  type Pose,
  poseAt,
  restingPose,
  secondsOf,
  type Segment,
  shareOf,
  type StopReason,
} from './beat';
export { type Pulse, type Push, pulseOf, REACH, RESEND, runPulse, turnAt, TURNED_CURRENT, WATCHED } from './motor';
export { changeTrial, comingTrial, type Consumption, consumptionOf, driftAt, QUARTZ_PHASES, type QuartzBeat, quartzBeat, type QuartzPhase, type QuartzPose, quartzClock, quartzRate, quartzRun, type QuartzStage, restartCount, secondAt, shownTrial, trialOf, usualPush } from './quartz';
export { type Dial, DIAL_RANGE, DIALS, type Drive, DRIVES, isSameTrial, NO_TRIAL, type Snag, SNAGS, type Trial, type TrialChange, trialEffect } from './trial';
export {
  type Breakable,
  breakable,
  changeFault,
  type FaultChange,
  type Faults,
  hasFault,
  isLevel,
  type Knob,
  KNOBS,
  MAX_LEVEL,
  type MissingTooth,
  NO_FAULTS,
  type RemovablePart,
} from './faults';
export { beatsLeft, jumpsAt, SPIN_SECONDS, type Spin, type Train, turnedAt } from './train';
export { BALANCE_DRAG, MAGNET_STIFFNESS, PALLET_LOSS, TRAIN_LOSS } from './works';
export { type ButtonAction, type ButtonCause, kickOf, type Measured, measure, nextAction, pressButton } from './stopwatch';
export { isEarlier, MAX_SHARED_BEATS, restoreState } from './restore';
export { MAX_SHARED_SECONDS } from './quartz';
export { type BodyReading, dialSeconds, type HandReading, inspect, type MechanicalReading, type QuartzReading, type Reading } from './inspect';
export {
  type Before,
  type Cause,
  createSession,
  DEFAULT_HISTORY_LIMIT,
  type FaultResult,
  type HistoryRecord,
  type Loss,
  type Lost,
  type Restored,
  type Session,
  type SessionOptions,
} from './session';
