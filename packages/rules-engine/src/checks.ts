import type { CheckRequest, CheckResult, DiceSource, LoggedResult } from '@kadat/contracts';
import { resolveEffects, resolveModifiers } from './context.js';
import { rollDie } from './dice.js';
import { resolutionLog } from './log.js';
import { integer } from './validation.js';

/**
 * Target number of a check without a roll: applicable modifiers and check effects, the ±60 cap
 * of the summed modifier (author ruling), base + modifier. Pure; `resolveCheck` uses it, so the
 * formula lives in one place. Used by the client's attack preview (ADR 0007).
 */
export function checkTarget(request: CheckRequest) {
  integer(request.baseValue, 'check base value', 0);
  integer(request.finalSuper, 'check Super-characteristic', 0);
  const effectTraces = resolveEffects(request.context);
  const checkEffects = request.context.effects.flatMap((effect, index) => {
    if (
      effect.definition.target.kind !== 'check' ||
      effect.targetActor.actorId !== request.context.actor.actorId
    )
      return [];
    if (effect.definition.operation !== 'add') throw new Error('Check effect must be additive');
    const contribution = effectTraces[index];
    return contribution ? [contribution] : [];
  });
  const modifiers = [...resolveModifiers(request.context), ...checkEffects];
  const rawModifierSum = modifiers.reduce(
    (total, modifier) => total + (modifier.included ? modifier.value : 0),
    0,
  );
  integer(rawModifierSum, 'raw check modifier sum');
  // Author ruling: cap once, after applicability and source overrides; never cap the target.
  const finalModifier = Math.max(-60, Math.min(60, rawModifierSum));
  const target = request.baseValue + finalModifier;
  integer(target, 'check target');
  return { modifiers, rawModifierSum, finalModifier, target };
}

export function resolveCheck(request: CheckRequest, source: DiceSource): LoggedResult<CheckResult> {
  const { modifiers, rawModifierSum, finalModifier, target } = checkTarget(request);
  const roll = rollDie(100, source);
  // The die still determines hit location. An automatic outcome is not a critical.
  const automatic = request.automaticFailure ? undefined : request.automaticSuccessDegrees;
  const criticalBand =
    request.automaticFailure || automatic !== undefined
      ? 'none'
      : roll.value <= 5
        ? 'success'
        : roll.value >= 96
          ? 'failure'
          : 'none';
  const success =
    automatic !== undefined ||
    (!request.automaticFailure &&
      (criticalBand === 'success' || (criticalBand !== 'failure' && roll.value <= target)));
  const rescued = criticalBand === 'success' && roll.value > target;
  const baseDegrees =
    automatic ?? (rescued ? 1 : success ? 1 + Math.floor((target - roll.value) / 10) : 0);
  const superDegrees =
    automatic === undefined && success && !rescued ? Math.floor(request.finalSuper / 2) : 0;
  const result: CheckResult = {
    ...(automatic !== undefined ? { automaticSuccess: true } : {}),
    rawRoll: roll.value,
    baseValue: request.baseValue,
    finalSuper: request.finalSuper,
    modifiers,
    rawModifierSum,
    finalModifier,
    target,
    criticalBand,
    outcome: success ? 'success' : 'failure',
    baseDegrees,
    superDegrees,
    totalDegrees: baseDegrees + superDegrees,
    ...(!success && !request.automaticFailure
      ? { failureDegrees: 1 + Math.floor((roll.value - target) / 10) }
      : {}),
  };
  return {
    result,
    log: resolutionLog('check', request.context, {
      dice: [roll],
      baseValues: { baseValue: request.baseValue, finalSuper: request.finalSuper },
      modifiers,
      checkModifiers: { rawModifierSum, finalModifier },
      target,
      degrees: {
        base: baseDegrees,
        super: superDegrees,
        total: result.totalDegrees,
        ...(result.failureDegrees !== undefined ? { failure: result.failureDegrees } : {}),
      },
    }),
  };
}
