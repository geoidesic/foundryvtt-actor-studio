import { MODULE_ID } from '~/src/helpers/constants';
import { safeGetSetting } from '~/src/helpers/Utility';

export const HIT_POINT_ADVANCEMENT_MODES = Object.freeze({
  ALLOW: 'allow',
  AVERAGE: 'average',
  ROLL: 'roll',
  ROLL_AUTO: 'rollAuto'
});

const VALID_MODES = new Set(Object.values(HIT_POINT_ADVANCEMENT_MODES));

/**
 * Resolve the world HP advancement mode.
 * Honors legacy `forceTakeAverageHitPoints` when the new setting is still `allow`.
 */
export function getHitPointAdvancementMode() {
  const mode = safeGetSetting(
    MODULE_ID,
    'hitPointAdvancementMode',
    HIT_POINT_ADVANCEMENT_MODES.ALLOW
  );

  if (VALID_MODES.has(mode) && mode !== HIT_POINT_ADVANCEMENT_MODES.ALLOW) {
    return mode;
  }

  if (safeGetSetting(MODULE_ID, 'forceTakeAverageHitPoints', false)) {
    return HIT_POINT_ADVANCEMENT_MODES.AVERAGE;
  }

  return HIT_POINT_ADVANCEMENT_MODES.ALLOW;
}

export function isHitPointAdvancementForced() {
  return getHitPointAdvancementMode() !== HIT_POINT_ADVANCEMENT_MODES.ALLOW;
}

/** Modes where the player no longer has a meaningful HP decision. */
export function isHitPointAdvancementFullyAutomated() {
  const mode = getHitPointAdvancementMode();
  return mode === HIT_POINT_ADVANCEMENT_MODES.AVERAGE
    || mode === HIT_POINT_ADVANCEMENT_MODES.ROLL_AUTO;
}

/**
 * Persist the new mode and keep the legacy boolean in sync for older clients/tests.
 */
export async function setHitPointAdvancementMode(mode) {
  const nextMode = VALID_MODES.has(mode) ? mode : HIT_POINT_ADVANCEMENT_MODES.ALLOW;
  await game.settings.set(MODULE_ID, 'hitPointAdvancementMode', nextMode);
  await game.settings.set(
    MODULE_ID,
    'forceTakeAverageHitPoints',
    nextMode === HIT_POINT_ADVANCEMENT_MODES.AVERAGE
  );
  return nextMode;
}
