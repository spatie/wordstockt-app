import { requireOptionalNativeModule } from 'expo';

// The player's chosen rhythm. No experimental preferences enter gameplay.
export const PLAY_HOLD = {
  durationMs: 2000,
  rampStart: 0.65,
  firstIntervalMs: 200,
  lastIntervalMs: 20,
  pulseStart: 0.45,
  pulseEnd: 1,
  rampFrom: 0.5,
  rampTo: 1,
  sharpnessFrom: 0.25,
  sharpnessTo: 1,
  snap: 1,
} as const;

export const holdHaptics = requireOptionalNativeModule<{
  start(settings: typeof PLAY_HOLD): Promise<boolean>;
  complete(): Promise<void>;
  stop(): Promise<void>;
}>('HoldHaptics');
