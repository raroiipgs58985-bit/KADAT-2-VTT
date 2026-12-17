import type { ActionRequest, AimState } from './actions.js';
import type { CheckResult } from './checks.js';
import type { DiceRoll } from './dice.js';
import type { ActorReference, Provenance, SourceReference } from './identity.js';
import type { ResolutionContext } from './resolution.js';
import type { DamageProfileReference, FireMode, PenetrationReference } from './weapons.js';

export type BodyLocation =
  'Eyes' | 'Head' | 'Right Arm' | 'Left Arm' | 'Torso' | 'Right Leg' | 'Left Leg';
export type CalledLocation = BodyLocation | 'Armor Joints';
export type HitGroup = 'Head' | 'Arm' | 'Torso' | 'Leg';
export type RangeBand = 'point-blank' | 'short' | 'optimal' | 'long' | 'extreme';

export interface RangeResult {
  readonly distance: number;
  readonly optimal: number;
  readonly band: RangeBand;
  readonly modifier: number;
}

export interface RangedAttackRequest extends ActionRequest {
  readonly vulnerableTarget?: true;
  readonly automaticMiss?: true;
  readonly type: 'ranged-attack' | 'called-attack';
  readonly target: ActorReference;
  readonly weaponId: string;
  readonly mode: FireMode;
  readonly shotsRequested: number;
  readonly distance: number;
  readonly calledLocation?: CalledLocation;
  readonly dodgeable: boolean;
  readonly dodge?: { readonly id: string; readonly context: ResolutionContext };
  /** Basic (ОС) weapon held in one hand: −20 («Бой» A31). */
  readonly oneHanded?: boolean;
  /** Extra degrees of success for burst hits (talent «Шквал лазогня»). */
  readonly bonusDegrees?: number;
  /** «Перегрев» from this НС roll on (91; «Знаток Плазменного оружия» 99, ruling 137). */
  readonly overheatFrom?: number;
  /** «Символ Святости» (ruling 194): a jam on this shot does not happen. */
  readonly ignoreMalfunction?: boolean;
  /** «Аварийные клапаны» (ruling 197): an overheat on this shot is vented, the shot fires. */
  readonly ignoreOverheat?: boolean;
  /** The weapon stands on a support by its mount («Лафет», ruling 194). */
  readonly mounted?: boolean;
  /** Charges spent per shot in a power mode (ruling 197); absent — 1. */
  readonly ammoPerShot?: number;
  /**
   * Tactical advance («Бой» A62): 2 ОД, movement in a mode other than Run/Sprint plus the shot;
   * НС +0 step (Полудвижение), −10 fast step (Полное), −20 charge (Натиск, СКР × 3).
   */
  readonly tacticalAdvance?: { readonly movementMode: 'half-move' | 'full-move' | 'charge' };
  /**
   * Wide arc («Бой» A61): burst with rate −2 (ammo unchanged), dodge −20, 45° sector. One test
   * per target (ruling 39): the first target pays OD and ammo; each next one names `primaryId`.
   */
  readonly wideArc?: { readonly primaryId?: string };
  /**
   * Two weapons («Бой» H52–L56): one attack action, one roll per weapon (ruling 40); −30 without
   * the talent «Парное оружие (Стрелковое)». The second weapon's shot names `primaryId`.
   */
  readonly dualWield?: { readonly primaryId?: string };
  /**
   * «Модуль одного выстрела» (Арсенал, «Дополнения к оружию», строка 53; решение автора 215):
   * the built-in pistol fired for the turn's Free Action with the melee attack `primaryId` of
   * this turn — no ОД, not a new attack; a test of its own (НС).
   */
  readonly oneShotModule?: { readonly primaryId: string };
  /** C32: touching large combatants may have centres more than 3 m apart. */
  readonly meleeBuckshot?: true;
}

export interface HitLocationResult {
  readonly ordinal: number;
  readonly location: CalledLocation;
  readonly sequenceGroup?: HitGroup;
  readonly secondarySide?: { readonly roll: DiceRoll; readonly side: 'Left' | 'Right' };
}

export interface HitRecord extends HitLocationResult {
  readonly id: string;
  readonly attackId: string;
  readonly attacker: ActorReference;
  readonly target: ActorReference;
  readonly weaponInstanceId: string;
  readonly weaponTemplate: SourceReference;
  readonly ammo: SourceReference;
  readonly sourceAttackRoll: number;
  readonly degrees: Pick<CheckResult, 'baseDegrees' | 'superDegrees' | 'totalDegrees'>;
  readonly mode: FireMode;
  readonly called: boolean;
  readonly unresolvedDamage: DamageProfileReference;
  readonly unresolvedPenetration: PenetrationReference;
  readonly context: ResolutionContext;
  readonly provenance: readonly Provenance[];
}

export interface DodgeResult {
  readonly check: CheckResult;
  readonly generatedHits: number;
  readonly dodgeDegrees: number;
  readonly cancelledHits: number;
  readonly survivingHits: number;
}

export interface RangedAttackResult {
  readonly weaponInstanceId: string;
  readonly ammoContainerId: string;
  readonly ammo: SourceReference;
  readonly check: CheckResult;
  readonly range: RangeResult;
  readonly mode: FireMode;
  readonly modeModifier: number;
  readonly aim: AimState | null;
  readonly shotsRequested: number;
  readonly shotsFired: number;
  readonly ammoSpent: number;
  readonly malfunction: boolean;
  /** A jam that `ignoreMalfunction` cancelled. */
  readonly malfunctionIgnored?: boolean;
  /** An overheat that `ignoreOverheat` vented. */
  readonly overheatIgnored?: boolean;
  /** «Перегрев»: no shot, no ammo spent; the hand takes the weapon's damage (ruling 137). */
  readonly overheated?: boolean;
  readonly jammed: boolean;
  readonly hitsGenerated: number;
  readonly dodge: DodgeResult | null;
  readonly cancelledHits: number;
  readonly survivingHits: number;
  readonly firstLocation: CalledLocation | null;
  readonly reversedRoll: number | null;
  readonly hits: readonly HitRecord[];
  /** Metres moved by a tactical advance before the shot. */
  readonly movementDistance?: number;
}
