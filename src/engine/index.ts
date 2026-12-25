// エンジンの公開 API（docs/architecture.md 3 章・4 章）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export { type Ratio, ratio, toNumber } from './ratio';
export type * from './movement/types';
export { FORMAT, parseMovement, type ParseResult, VERSION } from './movement/parse';
export {
  type Body,
  centerDistance,
  compileMovement,
  type CompileResult,
  type Control,
  type Escapement,
  type HeartAxis,
  type MeshLink,
  type Movement,
  type Position,
  type Winding,
} from './movement/compile';
export {
  clockTime,
  DAY,
  initialState,
  isUnwound,
  ratchetAngle,
  remainingTurns,
  roomTeeth,
  setHands,
  springTorque,
  type Held,
  type State,
  type Stopwatch,
  type Zero,
  windMainspring,
} from './state';
export { type Beat, type BeatEnergy, beatFrom, energyOf, type Phase, type Place, placeOf, type Pose, poseAt, restingPose, secondsOf, type Segment, shareOf, type StopReason } from './beat';
export { type ButtonAction, type ButtonCause, kickOf, type Measured, measure, nextAction, pressButton } from './stopwatch';
export { MAX_SHARED_BEATS, restoreState } from './restore';
export { type BodyReading, DIAL_SECONDS, dialSeconds, type HandReading, inspect, type Reading } from './inspect';
export { type Cause, createSession, DEFAULT_HISTORY_LIMIT, type HistoryRecord, type Session, type SessionOptions } from './session';
