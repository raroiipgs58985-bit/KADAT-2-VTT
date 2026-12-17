import type {
  BleedingActivity,
  CalledLocation,
  ConditionInstance,
  MeleeGrip,
  MeleeWeaponInstance,
  WeaponInstance,
  CombatActionState,
  CombatSession,
  DamageInput,
  DiceExpression,
  DiceRoll,
  DiceSource,
  FireMode,
  MeleeHitRecord,
  ProtectionRuntimeState,
  RangedAttackResult,
  Suppressed,
  ResolutionContext,
  WeaponTraitReference,
  WoundRuntimeState,
  DamageResolutionResult,
} from '@kadat/contracts';
import { modifierLabel } from './modifier-labels';
import { describeEngineError, engineReason } from './errors';
import {
  adjustDamageDice,
  concussion,
  instantDeath,
  destroyerDice,
  resolveKnockdown,
  resolveGrappleAction,
  opposedMeleeCheck,
  resolveHitLocations,
  talentDamage,
  talentAttackModifiers,
  criticalBonus,
  unfamiliarWeaponPenalty,
  type WeaponFamily,
  corrosiveDice,
  transferWeapon,
  resolveMeleeOpposedAction,
  twoHandedWeapon,
  radDice,
  meltingLoss,
  toxicProperty,
  gravitonDice,
  fireProperty,
  cripplingWounds,
  remainingRounds,
  afterHitTests,
  applyStunned,
  resolveCheck,
  planDeath,
  dropWeapon as coreDropWeapon,
  pickUpWeapon as corePickUpWeapon,
  putInHand,
  readyWeapon as coreReadyWeapon,
  QUICK_DRAW_TALENT,
  RAPID_RELOAD_TALENT,
  clearMalfunction,
  reloadWeapon as coreReloadWeapon,
  HEAVY_FROM_HANDS_TALENT,
  braceWeapon as coreBraceWeapon,
  armourAfterProperties,
  beginActionRound,
  beginActionTurn,
  createActionState,
  createCombatSession,
  createWoundRuntime,
  damageBonus,
  damageInputFromHit,
  emptyActionContext,
  enduranceBonusAfterProperties,
  finishActionTurn,
  hasTrait,
  parryOptions,
  impliedTraits,
  initializeMeleeState,
  resolveCombatAction,
  resolveWoundCheck,
  checkSprintFatigue,
  resolveDamageRoll,
  resolveMeleeAttack,
  activateOverwatch,
  changeMeleeStanceGrip,
  prepareMeleeAttack,
  prepareRangedAttack,
  checkTarget,
  resolvePostDamage,
  resolveProtectionDamage,
  resolveRangedAttack,
  resolveRange,
  resolveWoundAwareAction,
  resolveWoundRoundEnd,
  resolveStabilization,
  resolveWoundTurnStart,
  resolveSuppression,
  resolveSuppressionTurnStart,
  suppressionEventFromRanged,
  suppressionTrigger,
  rollDie,
  firstHitLocation,
  strengthRequirement,
} from '@kadat/rules-engine';
import {
  actorIds,
  battleWeapons,
  type BattleWeapon,
  actorName,
  fpOf,
  posOf,
  append,
  combatant,
  maxWounds,
  move,
  planRoute,
  placementProblemFor,
  sceneGeometry,
  battleMap,
  barricadeObstacleId,
  occupiedCells,
  type Barricade,
  tokenConflicts,
  weaponOf,
  type ActorId,
  type Battle,
  type Side,
  type WeaponId,
} from './model';
import {
  actorRuntime,
  bonusOf,
  meleeInstance,
  engineProvenance,
  engineSource,
  engineWeapons,
  release,
  fireModes,
  weaponKind,
  weaponProblem,
  isThrown,
  rangedTemplate,
  type WeaponKind,
} from './combatants';
import type { ArsenalWeapon } from '../../../../packages/canonical-data/src/arsenal';
import { applyPowerMode } from '../../../../packages/canonical-data/src/weapon-mods';
import { MAG, MAG_OFF } from '../../../../packages/canonical-data/src/mag-power';
import {
  arsenal,
  isBow,
  plainCounterpart,
  armourById,
  radProtectedArmour,
  sealedArmour,
  weaponById,
  weaponTraits,
  shieldZones,
} from './arsenal';
import { canonicalTalents } from './talents';
import { powerSuit, suitProblem, suitStat } from './power-armour';
import {
  hasExoticProficiency,
  hasProficiency,
  isExotic,
  PROFICIENCY_PENALTY,
  weaponKindName,
} from './proficiency';
import { characterProblems, type CharacterDocument } from './character';
import { rulings } from './rulings';
import {
  cellKey,
  cellsOf,
  footprintForSize,
  placementProblem,
  snapCenter,
  validateFootprint,
  type Footprint,
} from './grid';
import { mapProblems, segmentLine, type CoverHeight, type MapDocument } from './map';
import {
  buildGeometry,
  footprintGeometryProblem,
  initialDoorStates,
  sightLine,
  sightLineBlocker,
} from './geometry';
import { storeSnapshot } from './snapshots';

const source = engineSource;
const provenance = engineProvenance;
const ref = (actorId: string) => ({ actorId });
/** A question to the GM asked in the middle of an action; the answer resumes it (step 4). */
export interface GmQuestion {
  /** Stable key: the answer is stored under it in the command. */
  key: string;
  text: string;
  /** Fixed choices; absent — a whole number between min and max. */
  options?: { label: string; value: number }[];
  min?: number;
  max?: number;
}
export interface EngineState {
  wounds: WoundRuntimeState;
  /**
   * The battle follows the author's ruling of 2026-12-06 (`Battle.consequenceRule`): «Глаза» —
   * the HEAD table, «Сочленения» — the TORSO table, without a GM question.
   */
  consequenceTables?: true;
  protection: ProtectionRuntimeState;
  /** Suppression conditions and processed source events («Бой» A10–A15). */
  suppression: { suppressed: Suppressed[]; processedEventIds: string[] };
  /** ОБ lost by armour zones (e.g. «Цепное»), key `${actor}:${zone}`. */
  armorLoss: Record<string, number>;
  committed: string[];
  pending?: { command: AttackCommand; prefix: DiceRoll[]; reason: string; question?: GmQuestion };
  pendingTurn?: { prefix: DiceRoll[]; reason: string; kind?: 'start' };
  /** Committed movement actions; used only to detect a repeated free move in one turn. */
  moves: { turn: number; actor: ActorId; mode: MoveMode }[];
  /** `turnsStarted` of each actor's latest own turn (ruling 175: «бежит» until the next one). */
  turnStarts?: Record<string, number>;
  /** A runner failed the ЛВ test on difficult terrain: the GM picks where they fall (ruling 42). */
  pendingFall?: { actor: ActorId; commandId: string; zone: string };
  /** The own turn was ended by an action (overwatch); «Передать ход» starts the next one. */
  turnEnded?: boolean;
  /**
   * Overwatch triggers chosen by each watcher when declaring (ruling 177); `power` — the
   * «Маг-ускорение» mode (or «Выкл.») chosen for the shot (author, 2026-12-04, ruling 210).
   */
  watch?: Record<string, { triggers: WatchTrigger[]; power?: string }>;
  /**
   * An overwatch shot owed before the enemy's action goes on (rulings 177–178): the mover stops
   * at the sector entry point (`at`) and may continue to `to` afterwards; an attacker re-issues
   * the attack. `fired` — the watcher shot or passed; `done` — watchers already handled.
   */
  pendingWatch?: {
    kind: 'move' | 'attack' | 'palisade';
    sprintFatigue?: number;
    /** «Частокол»: where the charger started; it waits at the end of its run meanwhile. */
    from?: { x: number; y: number };
    watcher: ActorId;
    actor: ActorId;
    actionId: string;
    at?: { x: number; y: number };
    to?: { x: number; y: number };
    rest?: { x: number; y: number }[];
    command?: AttackCommand;
    fired: boolean;
    done: ActorId[];
  };
  /** A knocked-out weapon waits to be placed on the map (ruling 108). */
  pendingLoose?: {
    weapon: WeaponId;
    from: { x: number; y: number };
    maxDistance: number;
    /** Who chooses: the GM (random direction) or the attacker (3+ degrees). */
    chooser: 'gm' | 'attacker';
    commandId: string;
    /** 5+ degrees and a free hand: the attacker may take the weapon (ruling 114). */
    taker?: ActorId;
  };
  /** «Калечащее (Х)»: wounds lost when the actor spends the 2nd ОД in a turn (ruling 89). */
  crippling?: Record<ActorId, number>;
  /** ОД at the start of the current turn and whether «Калечащее» was applied in it. */
  turnOd?: { turn: number; start: number; applied: boolean };
  /** «Горение» (ruling 87): turns left and the ½ ОБ of the joints given by the GM. */
  burning?: Record<ActorId, { rounds: number; halfOb: number }>;
  /** «Токсичное» (rulings 95, 98): ВН drain (Хк10) or, with СверхВН, 1к10 wounds a turn. */
  toxic?: Record<ActorId, { dice: number; superWounds: boolean; rounds: number | null }>;
  /** «Рад»: accumulated rad damage and whether ВН is halved till the end of the fight. */
  rad?: Record<ActorId, { total: number; halved: boolean }>;
  /**
   * «Коррозийное» on the armour of a zone (rulings 115–117): Хк10 a turn until cleaned or the
   * armour is dropped; `hit` and `command` replay the separate wound when the ОБ is 0.
   */
  corrosion?: Record<
    string,
    { actor: ActorId; zone: Zone; dice: number; hit: DamageInput; command: AttackCommand }
  >;
  /** Smoke clouds (ruling 146): −20 to НС in, from or through them. */
  smokes?: { id: string; x: number; y: number; r: number; untilRound: number }[];
  /** «ЭМИ (Х)» fields (ruling 186): centre, radius, the к10 roll and the round it was made. */
  /** «Зубья-флешеты» used this fight, by weapon (ruling 197). */
  flechettesUsed?: Record<WeaponId, number>;
  /** «Резонатор» (ruling 197): the attack whose hits ignore the target's ОБ. */
  armourIgnored?: string;
  /** Плазма Астартес (ruling 201): shots fired in the maximal mode in a row, by weapon. */
  rmpStreak?: Record<WeaponId, number>;
  /** Ablative points left on power armour (ruling 207), by wearer. */
  ablative?: Record<ActorId, number>;
  /** Force fields out of action (overheated, overloaded) till this round, by bearer (ruling 204). */
  fieldDown?: Record<ActorId, number>;
  /** Per attack and target: a field that cancels the whole attack («отменяет все попадания»). */
  fieldAttack?: Record<string, { cancelled: boolean }>;
  /** Weapons worn by a «Бласт-модуль» shot (ruling 203). */
  blastWorn?: Record<WeaponId, true>;
  /**
   * Charge left in the source of a «Маг-ускорение» (author, 2026-12-04), by weapon; absent —
   * full (the source's capacity).
   */
  magCharge?: Record<WeaponId, number>;
  /** Charges of «Аварийные клапаны» spent this fight, by weapon (ruling 197). */
  ventsUsed?: Record<WeaponId, number>;
  /** Folded stocks («Складной приклад», ruling 197). */
  folded?: Record<WeaponId, true>;
  /** Weapons whose «Символ Святости» already cancelled the fight's first jam (ruling 194). */
  jamSpared?: Record<WeaponId, true>;
  emis?: {
    id: string;
    x: number;
    y: number;
    r: number;
    roll: number;
    fromRound: number;
    /** Mechanicus took its allies out of the field with a ТехЮз +20 test (ruling 192). */
    sparesSide?: 'a' | 'b';
  }[];
  /** «Частичное опутывание» (ruling 161): the caught body part and the СКР before it. */
  partial?: Record<string, { zone: 'arm' | 'torso' | 'head'; skr?: number }>;
  /** «Пена / Пенокрит (Х ОБ)» (ruling 162): +Х ОБ while the entanglement holds. */
  foam?: Record<string, { ob: number; condition: string }>;
  /** «Неистовый натиск»: the successful reckless attack of the actor this turn (ruling 157). */
  furious?: Record<string, { id: string; turn: number; modifier?: number }>;
  /** Rounds in each spare magazine by weapon (ruling 156); absent — the starting spares. */
  spares?: Record<string, number[]>;
  /** «След» zones (ruling 149): half damage to those inside at their turn start or entering. */
  trails?: Trail[];
  /** ОБ lost by cover (ruling 142): obstacle or wall id → loss. */
  coverLoss?: Record<string, number>;
  /** Zone ОБ before losses, recorded when corrosion starts (turn-start steps have no battle). */
  zoneArmour?: Record<string, number>;
  /** «Первоклассный стрелок» used this fight: `${actor}:${weapon kind}`. */
  firstClassUsed?: string[];
  /** Захват «Толкнуть»: the controller's cell is chosen on the map (ruling 141). */
  pendingPush?: { controller: ActorId; victim: ActorId; maxDistance: number; commandId: string };
  /** After «Перехватить» the new controller has one immediate action (core grant). */
  grappleFollowup?: { actor: ActorId; id: string };
  /** «Перегрев»: weapon → round it overheated (ruling 137). */
  overheated?: Record<WeaponId, number>;
  /** Once-a-round talent rerolls: `${actor}:${talent}` → round used. */
  rerolls?: Record<string, number>;
  /** «Проникающее» (rulings 118–120): weapons stuck in a wound, by weapon ID. */
  impaled?: Record<WeaponId, { target: ActorId; location: string; skr: boolean; skrLoss?: number }>;
}
export interface AttackCommand {
  id: string;
  actor: ActorId;
  /** «Зубья-флешеты» fired with this blow (ruling 197). */
  flechettes?: boolean;
  /**
   * «Модуль одного выстрела» (F53, решение 215): with this blow the built-in pistol is fired
   * for the turn's Free Action — a separate НС test, rule C32 (no range or sight modifiers).
   */
  oneShot?: boolean;
  /** The module shot itself: the ID of the blow it goes with (set by the engine). */
  oneShotOf?: string;
  /** Power mode of the weapon for this attack (ruling 197): its name; absent — the base one. */
  power?: string;
  /** Shot from overwatch at the triggering enemy (rulings 177–178): the reaction, no ОД. */
  overwatch?: boolean;
  /** «Частокол» (Core palisade trigger): the free blow at a charging enemy, before its charge. */
  palisade?: boolean;
  target: ActorId;
  weapon: WeaponId;
  /** Ranged fire mode and declared shots; single shot by default. */
  mode?: FireMode;
  shots?: number;
  targetActivity: BleedingActivity;
  modifier?: number;
  /**
   * Reaction of the target: none, Dodge (ЛВ, «Уклонение») or Parry (НР, «Парирование»).
   * Absent — the target decides after being hit (asked with the attack roll already made).
   */
  defense?: 'DECLINE' | 'DODGE' | 'PARRY';
  /**
   * «Избирательная атака» (2 ОД, «Бой» A52): a single shot or blow at the chosen location with
   * its modifier (Глаза −50, Голова −20, Руки −20, Торс −10, Ноги −15, Сочленения −40).
   */
  calledLocation?: CalledLocation;
  /** GM answers to questions asked during this attack, by question key. */
  answers?: Record<string, number>;
  /**
   * Counterattack after a parry: the core opportunity ID. A free melee blow out of turn at the
   * attacker; it cannot be dodged or parried.
   */
  counter?: string;
  /**
   * «Неистовый натиск» (ruling 157): one more reckless attack for the reaction after the
   * successful reckless attack with this ID, with all its bonuses and penalties.
   */
  furious?: string;
  /**
   * Two weapons (ruling 105): the weapon in the other hand strikes or shoots as a second attack
   * of the same action. Without «Парное оружие» each attack has −30 («Амбидекстрия»: −20).
   */
  second?: WeaponId;
  /** «Опционально»: one optional property activated for the Free Action (ruling 173). */
  optional?: string;
  /** War hammer: a blow with the spike — the second ББ and «Калечащее (2)» (ruling 166). */
  spike?: boolean;
  /** Internal: «Огненный натиск» — the run is done, the long burst is fired from `charge`. */
  fireCharge?: boolean;
  /** Internal: this attack is the follow-up of the two-weapon attack with this primary ID. */
  dualPrimary?: string;
  /** Internal: the other weapon of the two-weapon attack. */
  dualWith?: WeaponId;
  /**
   * «Натиск» (2 ОД, НР +20; «Бой», core base «charge»): the attacker moves in a straight line to
   * this cell next to the target (at most 3 × СКР) and strikes (ruling 132).
   */
  charge?: { x: number; y: number };
  /** Melee technique (core «Бой»): grapple, stun (ruling 140) or knockdown. */
  technique?: 'grapple' | 'stun' | 'knockdown';
  /** «Стремительная» / «Молниеносная атака» in melee (talents, ruling 130). */
  meleeBase?: 'swift' | 'lightning' | 'cautious' | 'reckless';
  /** Thrown weapons: a cell aimed at instead of a character (ruling 154). */
  at?: { x: number; y: number };
  /** Internal: «Двойной выстрел» — the first shot hit, the second gets +20 (ruling 127). */
  doubleShot?: boolean;
}
export class ContextRequired extends Error {
  override readonly name = 'ContextRequired';
}
/** The action needs a GM answer; dice already rolled are kept and the action resumes. */
export class QuestionRequired extends ContextRequired {
  constructor(readonly question: GmQuestion) {
    super(question.text);
  }
}
/** Prefix of question keys: the second weapon's attack asks its own questions (ruling 105). */
let askScope = '';
function ask(command: AttackCommand, asked: GmQuestion): number {
  const question = askScope ? { ...asked, key: askScope + asked.key } : asked;
  const answer = command.answers?.[question.key];
  if (answer === undefined) throw new QuestionRequired(question);
  if (!Number.isInteger(answer)) throw new Error('Ответ ведущего должен быть целым числом');
  return answer;
}
const engines = new WeakMap<Battle, EngineState>();
/** What the next die of an attack is rolled for; read by the dice tape for the GM view. */
type RollPhase = 'turn' | 'attack' | 'suppression' | 'damage' | 'consequence' | 'property';
let rollPhase: RollPhase = 'attack';
const setPhase = (p: RollPhase) => {
  rollPhase = p;
};
/** GM view: why a die was rolled, from the step of the attack and the die size. */
export function rollPurpose(phase: RollPhase, sides: number): string {
  if (phase === 'turn') return 'начало хода';
  if (phase === 'attack')
    return sides === 100 ? 'тест попадания' : sides === 2 ? 'сторона попадания' : 'атака';
  if (phase === 'suppression') return 'тест подавления (СВ)';
  if (phase === 'property') return 'тест против свойства оружия';
  if (phase === 'damage') return 'урон';
  return sides === 100
    ? 'тест последствия ранения'
    : sides === 2
      ? 'сторона (последствие ранения)'
      : 'бросок последствия ранения';
}
/** A short Russian line for intents the wound core cannot finish on its own. */
const intentText = (intents: readonly unknown[]) =>
  `Ранение ждёт решения: ${intents
    .map((i) => {
      const x = i as { type?: string; reason?: string };
      return [x.type, x.reason].filter(Boolean).join(' — ');
    })
    .join('; ')}`;

function participants(b: Battle, rolls?: DiceSource): CombatSession {
  const entries = actorIds(b).map((id) => {
    const c = combatant(b, id).character;
    const talents = canonicalTalents(c.talents);
    return {
      actor: ref(id),
      // «Боевое чутьё»: бВС instead of бЛВ for initiative.
      agilityBonus: bonusOf(c, talents.includes('Боевое чутьё') ? 'ВС' : 'ЛВ'),
      // «Шаг в сторону»: one more avoidance a round (not twice against one attack, ruling 128).
      reactions: talents.includes('Шаг в сторону')
        ? { capacity: 2, remaining: 2 }
        : { capacity: 1, remaining: 1 },
      // «Молниеносные рефлексы»: two initiative rolls, the higher counts.
      ...(talents.includes('Молниеносные рефлексы') ? { initiativeRolls: 2 } : {}),
    };
  });
  if (rolls) return createCombatSession('local-combat', release, entries, rolls).result;
  // Before the fight: no initiative is rolled yet, the order is the roster order.
  return {
    id: 'local-combat',
    canonicalReleaseId: release,
    roundNumber: 1,
    phase: 'ready',
    cursor: 0,
    activeActor: null,
    turn: null,
    turnsStarted: 0,
    conditions: [],
    // Equal sentinel entries only satisfy the session schema; the real roll happens at start.
    initiativeOrder: entries.map((e) => ({
      ...e,
      agilityBonus: 0,
      roll: { sides: 10, value: 1 },
      initiative: 1,
    })),
  };
}
export function getEngine(b: Battle): EngineState {
  const existing = engines.get(b);
  if (existing) return existing;
  const ids = actorIds(b);
  const actors = Object.fromEntries(ids.map((id) => [id, actorRuntime(b, id)]));
  const w = engineWeapons(b);
  let combat = createActionState(participants(b), actors, w.ranged, w.containers);
  combat = initializeMeleeState(combat, w.meleeActors, w.melee);
  // In hand at the start: the first usable weapon of each participant (ruling 81 — others
  // are put away and taken for 1 ОД).
  for (const id of ids) {
    const first = Object.keys(w.ranged)
      .concat(Object.keys(w.melee).filter((m) => w.melee[m]!.template.profile.family !== 'natural'))
      .filter((wid) => wid.startsWith(`${id}:`))
      .sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]))[0];
    combat = putInHand(combat, id, first ?? null);
    // «Свободная ладонь» (ruling 181): wrist weapons are worn, not held — in hand from the start.
    combat = setHeld(
      combat,
      Object.keys(w.melee).filter((m) => m.startsWith(`${id}:`) && freePalm(b, m)),
    );
  }
  const state: EngineState = {
    wounds: createWoundRuntime(
      combat,
      Object.fromEntries(
        ids.map((id) => [
          id,
          { maxWounds: maxWounds(b, id), damageTaken: maxWounds(b, id) - b.hp[id]! },
        ]),
      ),
    ),
    protection: { sources: {}, covers: {}, fields: [], resolvedHitIds: [] },
    armorLoss: {},
    suppression: { suppressed: [], processedEventIds: [] },
    committed: [],
    moves: [],
    ...(b.consequenceRule === 'eyes-head-joints-torso' ? { consequenceTables: true as const } : {}),
  };
  engines.set(b, state);
  return state;
}
/** Drops the cached engine (roster changed before the fight). */
export const resetEngine = (b: Battle) => engines.delete(b);
function context(combat: CombatActionState, id: string, target?: string): ResolutionContext {
  return {
    ...emptyActionContext(ref(id)),
    ...(target ? { targetActor: ref(target) } : {}),
    roundNumber: combat.session.roundNumber,
    turnNumber: combat.session.turnsStarted,
    tags: ['physical', 'vision'],
  };
}
function sync(b: Battle, state: EngineState) {
  // Underbarrel launchers (ruling 197) and module pistols (F53) are ready exactly when their
  // weapon is in hand.
  for (const w of Object.values(state.wounds.combat.weapons))
    if (w.id.endsWith(':ub') || w.id.endsWith(':os')) {
      const held = weaponInHandState(state, w.id);
      if (w.readied !== held)
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            weapons: { ...state.wounds.combat.weapons, [w.id]: { ...w, readied: held } },
          },
        };
    }
  // Ruling 83: wounds never show below 0 (at 0 the character is in Agony).
  for (const id of actorIds(b))
    b.hp[id] = Math.max(0, maxWounds(b, id) - state.wounds.actors[id]!.damageTaken);
  for (const w of Object.values(state.wounds.combat.weapons)) {
    const c = w.loadedContainerId ? state.wounds.combat.containers[w.loadedContainerId] : undefined;
    b.ammo[w.id] = c ? c.currentRounds : 0;
  }
  const active = state.wounds.combat.session.activeActor?.actorId;
  if (active) b.active = active;
  const crippled = applyCrippling(state);
  if (crippled) {
    b.hp[crippled.actor] = Math.max(
      0,
      maxWounds(b, crippled.actor) - state.wounds.actors[crippled.actor]!.damageTaken,
    );
    append(b, 'crippling', crippled);
  }
  engines.set(b, state);
}
function begin(state: EngineState, rng: DiceSource, logs: unknown[], b?: Battle) {
  if (state.wounds.combat.session.phase === 'turn-active') return;
  // Ruling 211: the pool comes back at the own turn; a replay saved before it keeps its record.
  const started = beginActionTurn(state.wounds.combat, {
    restoreReactions: !b || b.reactionRule === 'own-turn',
  });
  logs.push(...started.logs);
  state.wounds = { ...state.wounds, combat: started.state };
  const id = started.state.session.activeActor!.actorId;
  state.turnStarts = { ...state.turnStarts, [id]: started.state.session.turnsStarted };
  // No movement occurs during this hook: REST is explicit, later physical actions
  // have their own supplied activity and checks. This does not move tokens.
  const hooked = resolveWoundTurnStart(
    state.wounds,
    ref(id),
    context(started.state, id),
    { provenance, activity: 'REST' },
    rng,
  );
  logs.push(...hooked.logs);
  if (hooked.status !== 'RESOLVED')
    throw new ContextRequired(JSON.stringify(hooked.pendingIntents));
  state.wounds = hooked.state;
  // Suppressed at the start of the own turn: 1 ОД and −20 НС, a Will test from the 2nd turn.
  const sup = resolveSuppressionTurnStart(
    {
      combat: state.wounds.combat,
      equipment: [],
      suppressed: state.suppression.suppressed,
      processedEventIds: state.suppression.processedEventIds,
    },
    ref(id),
    context(state.wounds.combat, id),
    rng,
    state.wounds,
  );
  logs.push(...sup.logs);
  if (sup.status !== 'RESOLVED') throw new ContextRequired(intentText(sup.pending ?? []));
  state.wounds = { ...state.wounds, combat: sup.state.combat };
  state.suppression = {
    suppressed: [...sup.state.suppressed],
    processedEventIds: [...sup.state.processedEventIds],
  };
  burnAtTurnStart(state, id, rng, logs);
  if (b) trailDamage(b, state, id, rng, logs);
  corrodeAtTurnStart(state, id, rng, logs);
  toxinAtTurnStart(state, id, rng, logs);
  state.turnOd = {
    turn: state.wounds.combat.session.turnsStarted,
    start: state.wounds.combat.session.turn?.od ?? 0,
    applied: false,
  };
}

export type Zone = 'head' | 'torso' | 'arms' | 'legs';
const zoneOf = (location: string): Zone | null =>
  location === 'Head'
    ? 'head'
    : location === 'Torso'
      ? 'torso'
      : location.endsWith(' Arm')
        ? 'arms'
        : location.endsWith(' Leg')
          ? 'legs'
          : null; // «Armor Joints» and «Eyes» — the GM gives the ОБ and the table (ruling 75)
const zoneName: Record<Zone, string> = {
  head: 'голова',
  torso: 'торс',
  arms: 'руки',
  legs: 'ноги',
};
/**
 * ОБ of the hit location from the character (profile or armour items) minus the loss in this
 * fight. Eyes and joints without an undersuit — the GM gives the ОБ (ruling 75).
 */
function zoneArmour(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  location: string,
  withShield = false,
) {
  const c = combatant(b, command.target).character;
  const zone = zoneOf(location);
  if (!zone) {
    const under = Object.values(c.undersuit).filter((v): v is number => v !== null);
    const hint = under.length ? ` Поддоспешник по зонам: ${under.join('/')}.` : '';
    const ob = ask(command, {
      key: `armour:${location}`,
      text: `${c.name}: попадание в «${location === 'Eyes' ? 'Глаза' : 'Сочленения'}». Сколько ОБ здесь? (решение 75)${hint}`,
      min: 0,
      max: 99,
    });
    return { key: `${command.target}:${location}`, ob, base: ob, loss: 0, zone: null };
  }
  const key = `${command.target}:${zone}`;
  const base = c.armour[zone];
  const loss = state.armorLoss[key] ?? 0;
  // «Оборонительное» (ruling 180): a shield in hand adds its ОБ to the zone.
  const shield = withShield ? shieldArmour(b, state, command.target)[zone] : 0;
  // «Гарда» (ruling 197): a called attack at the arm holding the weapon meets +4 ОБ.
  const guard =
    command.calledLocation && zone === 'arms'
      ? Math.max(
          0,
          ...battleWeapons(b, command.target)
            .filter((w) => weaponInHandState(state, w.id))
            .flatMap((w) => w.combat.flatMap((e) => (e.kind === 'hand-guard' ? [e.ob] : []))),
        )
      : 0;
  // «Резонатор» (ruling 197): the target's ОБ is ignored (implant armour is not tracked).
  if (state.armourIgnored && command.id.startsWith(state.armourIgnored))
    return { key, ob: 0, base, loss, zone, shield: 0 };
  // «Укрепляющее поле Скватов» (ruling 204): ОБ of the armour worn +3.
  const squat =
    base > 0 && activeField(b, state, command.target) === 'Укрепляющее поле Скватов' ? 3 : 0;
  return { key, ob: Math.max(0, base - loss) + shield + guard + squat, base, loss, zone, shield };
}
/** ОБ by zones from the shields in the character's hands (ruling 180), the best per zone. */
export function shieldArmour(b: Battle, state: EngineState, actor: ActorId) {
  const out = { head: 0, arms: 0, torso: 0, legs: 0 };
  for (const w of battleWeapons(b, actor)) {
    if (!w.arsenal || !weaponInHandState(state, w.id)) continue;
    const t = weaponTraits(w.arsenal).traits.find((x) => x.name === 'Оборонительное');
    const z = t?.text ? shieldZones(t.text) : null;
    if (!z) continue;
    for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] = Math.max(out[k], z[k]);
  }
  return out;
}
function protectionFor(state: EngineState, input: DamageInput, ob: number) {
  const id = `armor:${input.target.actorId}:${input.location}`;
  return {
    ...state.protection,
    sources: {
      [id]: {
        id,
        owner: input.target,
        active: true,
        definition: {
          id,
          source,
          provenance: { source, reason: 'Zone ОБ of the character after weapon properties' },
          kind: 'worn-armor' as const,
          ob,
          zones: [input.location],
          tags: [],
          penetrationMode: 'WEAPON_BB' as const,
          compatibleWithTemplateIds: [],
        },
      },
    },
  };
}
function postDamage(
  state: EngineState,
  damage: DamageResolutionResult,
  command: AttackCommand,
  rng: DiceSource,
  logs: unknown[],
  critical = 0,
) {
  // «Каменная стена» (ruling 169): the consequence die of the target loses бВН, not below 1.
  // The die is peeked here and handed back to the core unchanged, so the dice tape is the same.
  let source = rng;
  const runtime = state.wounds.combat.actors[command.target];
  if (damage.criticalConsequenceDiceCount === 1 && runtime?.talents?.includes('Каменная стена')) {
    const vn = runtime.characteristics.ВН!;
    const bVN = Math.floor(vn.baseValue / 10) + vn.baseSuper;
    const die = rng.roll(10);
    const reduced = Math.max(1, die + critical - bVN);
    if (reduced !== die + critical) logs.push({ type: 'stone-wall', die, bVN, reduced });
    critical = reduced - die;
    let first = true;
    source = {
      roll(sides) {
        if (first) {
          first = false;
          return die;
        }
        return rng.roll(sides);
      },
    };
  }
  // Eye count before the injury: a fact the GM states when the consequence needs it (the core
  // asks for it — «Canonical blindness depends on eye count»). Peeked here, asked below.
  const eyesQuestion: GmQuestion = {
    key: `eyes:${command.target}`,
    text: 'Ранение глаз: сколько глаз было у цели до этого ранения? От этого зависит слепота (решает ведущий).',
    options: [
      { label: 'Два', value: 2 },
      { label: 'Один', value: 1 },
    ],
  };
  const eyesKey = askScope ? askScope + eyesQuestion.key : eyesQuestion.key;
  const eyesBefore = command.answers?.[eyesKey];
  const result = resolvePostDamage(
    {
      state: state.wounds,
      damage,
      context: context(state.wounds.combat, command.target, command.actor),
      facts: {
        provenance,
        activity: command.targetActivity,
        ...(eyesBefore !== undefined ? { eyeCountBefore: eyesBefore } : {}),
        ...(critical ? { criticalBonus: critical } : {}),
        ...(zoneOf(damage.input.location)
          ? {}
          : state.consequenceTables
            ? // Author, 2026-12-06: «Глаза да голова, сочленения торс».
              { consequenceZone: damage.input.location === 'Eyes' ? 'HEAD' : 'TORSO' }
            : {
                // A battle repeated from a replay saved before that ruling: the recorded GM answer.
                consequenceZone: (['HEAD', 'TORSO', 'ARM', 'LEG'] as const)[
                  ask(command, {
                    key: `consequence-zone:${damage.input.location}`,
                    text: `Попадание в «${damage.input.location === 'Eyes' ? 'Глаза' : 'Сочленения'}»: по какой таблице ранений считать последствия? (правило не утверждено)`,
                    options: [
                      { label: 'Голова', value: 0 },
                      { label: 'Торс', value: 1 },
                      { label: 'Рука', value: 2 },
                      { label: 'Нога', value: 3 },
                    ],
                  })
                ]!,
              }),
      },
    },
    source,
  );
  logs.push(...result.logs);
  if (
    result.result.status !== 'RESOLVED' &&
    eyesBefore === undefined &&
    result.result.pendingIntents.some((i) => /eye count/i.test(i.reason ?? ''))
  )
    ask(command, eyesQuestion);
  if (result.result.status !== 'RESOLVED')
    throw new ContextRequired(intentText(result.result.pendingIntents));
  state.wounds = result.result.status === 'RESOLVED' ? result.state : state.wounds;
  zeroWoundsAgony(state, command.target, logs);
  return result.result;
}
/** Ruling 83: wounds down to 0 — Agony as for the consequence «СМЕРТЬ» (2 × бВН rounds). */
function zeroWoundsAgony(state: EngineState, id: ActorId, logs: unknown[]) {
  const w = state.wounds.actors[id];
  if (!w || w.life.status !== 'ALIVE' || w.damageTaken < w.maxWounds) return;
  const vn = state.wounds.combat.actors[id]!.characteristics.ВН!;
  const bVN = Math.floor(vn.baseValue / 10) + vn.baseSuper;
  const planned = planDeath(
    state.wounds,
    ref(id),
    bVN,
    {
      source: { kind: 'author-ruling', id: 'Решение 83: раны 0 — агония' },
      reason: 'Wounds reached 0: Agony as for the consequence «СМЕРТЬ»',
    },
    null,
  );
  state.wounds = planned.state;
  logs.push({ type: 'zero-wounds-agony', actor: id, bVN });
}
/** Wounds without a consequence roll (fire, ruling 92): damage taken grows, Agony at 0. */
function plainWounds(state: EngineState, id: ActorId, wounds: number, logs: unknown[]) {
  const w = state.wounds.actors[id];
  if (!w || w.life.status !== 'ALIVE' || wounds <= 0) return;
  state.wounds = {
    ...state.wounds,
    actors: { ...state.wounds.actors, [id]: { ...w, damageTaken: w.damageTaken + wounds } },
  };
  zeroWoundsAgony(state, id, logs);
}
const bonusVN = (state: EngineState, id: ActorId) => {
  const vn = state.wounds.combat.actors[id]!.characteristics.ВН!;
  return Math.floor(vn.baseValue / 10) + vn.baseSuper;
};
/**
 * «Горение» at the start of the burning actor's turn (rulings 87, 90–92): 2к10 Э into the joints
 * minus ½ ОБ and бВН, without consequences; +1к5 Fatigue; СВ < 40 — a СВ test, a failure loses
 * the turn.
 */
function burnAtTurnStart(state: EngineState, id: ActorId, rng: DiceSource, logs: unknown[]) {
  const burn = state.burning?.[id];
  if (!burn || state.wounds.actors[id]?.life.status !== 'ALIVE') return;
  const dice = [rollDie(10, rng), rollDie(10, rng)];
  const wounds = Math.max(0, sum(dice) - burn.halfOb - bonusVN(state, id));
  plainWounds(state, id, wounds, logs);
  const fatigue = rollDie(5, rng);
  const combat = state.wounds.combat;
  const actor = combat.actors[id]!;
  let session = combat.session;
  const wp = actor.characteristics.СВ!;
  let panic: unknown = null;
  if (wp.baseValue < 40) {
    const check = resolveCheck(
      { baseValue: wp.baseValue, finalSuper: wp.baseSuper, context: context(combat, id) },
      rng,
    ).result;
    panic = check;
    if (check.outcome !== 'success' && session.turn)
      session = { ...session, turn: { ...session.turn, od: 0 } };
  }
  state.wounds = {
    ...state.wounds,
    combat: {
      ...combat,
      session,
      actors: { ...combat.actors, [id]: { ...actor, fatigue: actor.fatigue + fatigue.value } },
    },
  };
  const rounds = burn.rounds - 1;
  const rest = { ...state.burning };
  if (rounds > 0) rest[id] = { ...burn, rounds };
  else delete rest[id];
  state.burning = rest;
  logs.push({
    type: 'burning',
    actor: id,
    dice: dice.map((d) => d.value),
    halfOb: burn.halfOb,
    wounds,
    fatigue: fatigue.value,
    panic,
    turnLost: session.turn?.od === 0,
    roundsLeft: Math.max(0, rounds),
  });
}

/** «Токсичное» at the start of the poisoned actor's turn (rulings 95, 98). */
function toxinAtTurnStart(state: EngineState, id: ActorId, rng: DiceSource, logs: unknown[]) {
  const toxin = state.toxic?.[id];
  if (!toxin || state.wounds.actors[id]?.life.status !== 'ALIVE') return;
  let entry: Record<string, unknown>;
  if (toxin.superWounds) {
    const die = rollDie(10, rng).value;
    plainWounds(state, id, die, logs);
    entry = { wounds: die };
  } else {
    const dice = Array.from({ length: toxin.dice }, () => rollDie(10, rng).value);
    const loss = dice.reduce((a, v) => a + v, 0);
    const combat = state.wounds.combat;
    const actor = combat.actors[id]!;
    const vn = actor.characteristics.ВН!;
    const value = Math.max(0, vn.baseValue - loss);
    state.wounds = {
      ...state.wounds,
      combat: {
        ...combat,
        actors: {
          ...combat.actors,
          [id]: {
            ...actor,
            characteristics: { ...actor.characteristics, ВН: { ...vn, baseValue: value } },
          },
        },
      },
    };
    entry = { dice, vnLoss: vn.baseValue - value, vn: value };
  }
  const rest = { ...state.toxic };
  const rounds = toxin.rounds === null ? null : toxin.rounds - 1;
  if (rounds === null || rounds > 0) rest[id] = { ...toxin, rounds };
  else delete rest[id];
  state.toxic = rest;
  logs.push({ type: 'toxin', actor: id, ...entry, roundsLeft: rounds });
}

/**
 * «Калечащее (Х)» (ruling 89): the actor loses Х wounds as soon as it spends the 2nd ОД of its
 * turn; once per turn. Returns the journal record or null.
 */
function applyCrippling(state: EngineState) {
  const session = state.wounds.combat.session;
  const turn = session.turn;
  const od = state.turnOd;
  if (!turn || !od || od.turn !== session.turnsStarted || od.applied) return null;
  const id = turn.actor.actorId;
  const x = state.crippling?.[id];
  if (!x || od.start - turn.od < 2) return null;
  const w = state.wounds.actors[id];
  if (!w || w.life.status !== 'ALIVE') return null;
  state.turnOd = { ...od, applied: true };
  state.wounds = {
    ...state.wounds,
    actors: { ...state.wounds.actors, [id]: { ...w, damageTaken: w.damageTaken + x } },
  };
  const logs: unknown[] = [];
  zeroWoundsAgony(state, id, logs);
  return { actor: id, wounds: x, agony: logs.length > 0 };
}
const sum = (rolls: readonly DiceRoll[]) => rolls.reduce((s, r) => s + r.value, 0);
/**
 * The damage roll; an item with no damage in the Arsenal (count 0, ruling 155) rolls nothing and
 * deals 0 — only its properties act.
 */
function damageRoll(
  expression: DiceExpression,
  rng: DiceSource,
  ctx: ResolutionContext,
): { result: ReturnType<typeof resolveDamageRoll>['result'] } {
  if (expression.count > 0) return resolveDamageRoll(expression, rng, ctx);
  return {
    result: {
      expression,
      rolls: [],
      diceTotal: 0,
      total: expression.modifier,
      modifier: expression.modifier,
      rawDamage: expression.modifier,
      critical: false,
      criticalTriggerCountForConsequence: 0,
    },
  };
}

/** Properties the polygon does not apply automatically yet: shown to the GM after the hit. */
const MANUAL_PROPERTIES = new Set<string>();
/**
 * The damage dice of the weapon: an Arsenal record without damage («-», ruling 155) rolls none
 * (the core profile keeps 1к10 only because the core needs a die there).
 */
function damageExpression(
  b: Battle,
  weaponId: WeaponId,
  template: { damage: { expression: { count: number; sides: number; modifier: number } } },
) {
  const w = weaponOf(b, weaponId)?.arsenal;
  return w && !w.damage ? { count: 0, sides: 10, modifier: 0 } : template.damage.expression;
}
/** «Пена (2 ОБ)», «Пенокрит (4 ОБ)» of the Arsenal record (ruling 162), or 0. */
function foamRating(w: ArsenalWeapon | null | undefined) {
  for (const p of w?.properties ?? []) {
    const m = /^(?:пена|пенокрит)\s*\((\d+)\s*ОБ\)/i.exec(p.raw.trim());
    if (m) return Number(m[1]);
  }
  return 0;
}
/** «Пена» ОБ of the target while it is still entangled (ruling 162). */
function foamOb(state: EngineState, id: ActorId) {
  const f = state.foam?.[id];
  return f && state.wounds.combat.session.conditions.some((c) => c.id === f.condition) ? f.ob : 0;
}
/** «Частичное опутывание» holding the actor (ruling 161), or null. */
export function partialOf(b: Battle, id: ActorId) {
  return getEngine(b).partial?.[id] ?? null;
}

/**
 * «Незримое» of «Гамма-сердечник» (ruling 213): the condition is the result of the shooter's
 * Скрытность for this target, as the GM states it (the VTT has no Скрытность yet; nothing is
 * rolled here and line of sight is not consulted). Not detected — the dodge has the usual −30
 * for an unseen attacker, once; detected — no such penalty. Asked only when the target dodges.
 */
function unseenDodge(
  b: Battle,
  command: AttackCommand,
  weapon: BattleWeapon,
): { id: string; value: number; reason: string }[] {
  if (b.unseenRule !== 'stealth-result') return [];
  if (!weapon.combat.some((e) => e.kind === 'unseen')) return [];
  const detected = ask(command, {
    key: `unseen:${command.target}`,
    text: `«Незримое» (${weapon.name}): по результату Скрытности — обнаружил ли ${actorName(b, command.target)} стрелка (${actorName(b, command.actor)})? Если нет — уклонение с −30 за невидимого атакующего (решение 213).`,
    options: [
      { label: 'Обнаружил — без штрафа', value: 1 },
      { label: 'Не обнаружил — уклонение −30', value: 0 },
    ],
  });
  return detected
    ? []
    : [
        {
          id: `${command.id}:unseen`,
          value: -30,
          reason: 'Незримое: стрелок не обнаружен (результат Скрытности)',
        },
      ];
}
/**
 * Context of the target's reaction with its skill (ruling 49): the skill bonus is added;
 * without the skill the GM chooses the penalty (asked once per attack).
 */
function reactionContext(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  skillName: 'Уклонение' | 'Парирование',
  extra: { id: string; value: number; reason: string }[] = [],
): ResolutionContext {
  const target = combatant(b, command.target).character;
  const skill = target.skills.find((s) => s.name.toLowerCase() === skillName.toLowerCase());
  const value =
    skill?.bonus ??
    ask(command, {
      key: `untrained:${skillName}`,
      text: `${target.name}: нет навыка «${skillName}». Какой штраф к тесту? (решение 49: выбирает ведущий, например −20 или −30)`,
      min: -60,
      max: 0,
    });
  const gm = { kind: 'gm', id: `${skillName}: ${skill ? 'навык' : 'штраф ведущего'}` };
  // «Сила (Х)» (ruling 179): the attacker short of бСЛ — +10 per missing point to the defence.
  const attackerWeapon = weaponOf(b, command.weapon)?.arsenal;
  const strength = attackerWeapon
    ? strengthRequirement(
        weaponTraits(attackerWeapon).traits,
        bonusOf(combatant(b, command.actor).character, 'СЛ'),
      )
    : null;
  const strengthBonus = strength?.defenceBonus
    ? [
        {
          id: `${command.id}:strength-short`,
          value: strength.defenceBonus,
          reason: 'Сила (Х): у атакующего не хватает бСЛ',
        },
      ]
    : [];
  // «ЭМИ» (ruling 191): the defender in power armour inside a field — −20.
  const emiArmour =
    b.positions[command.target] &&
    powerArmoured(b, command.target) &&
    emiLevelFor(b, state, command.target) >= 1
      ? [{ id: `${command.id}:emi-armour`, value: -20, reason: 'ЭМИ: силовая броня' }]
      : [];
  // «Био-Резонатор» (ruling 197): an organic within 5 m of one held — −10 to ЛВ (the dodge).
  const bio =
    skillName === 'Уклонение' &&
    b.positions[command.target] &&
    machineTrait(b, command.target) === null &&
    bioResonance(b, state, command.target)
      ? [{ id: `${command.id}:bio-resonator`, value: -10, reason: 'Био-резонатор рядом' }]
      : [];
  const mods = [
    { id: `${command.id}:skill:${skillName}`, value, reason: gm.id },
    ...strengthBonus,
    ...emiArmour,
    ...bio,
    ...extra,
  ].filter((m) => m.value !== 0);
  return {
    ...context(state.wounds.combat, command.target, command.actor),
    modifiers: mods.map((m) => ({
      id: m.id,
      value: m.value,
      source: gm,
      provenance: { source: gm, reason: m.reason },
    })),
  };
}

/**
 * Parry with the target's melee weapon in hand: «Парирование» skill (ruling 49) and the
 * properties of both weapons (Гибкое cannot be parried, Громоздкое, Сбалансированное …).
 */
function parryRequest(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  attackingTraits: readonly WeaponTraitReference[],
  extra: { id: string; value: number; reason: string }[] = [],
) {
  const melee = state.wounds.combat.melee!;
  const weaponId = melee.actors[command.target]?.weaponId;
  const weapon = weaponId ? melee.weapons[weaponId] : undefined;
  // Workshop (rulings 194, 196): «Заплечный мотор», quality — one sum on the parry.
  const parryMod = ((weaponId ? weaponOf(b, weaponId)?.combat : null) ?? []).reduce(
    (sum, e) => sum + (e.kind === 'parry' ? e.value : 0),
    0,
  );
  if (parryMod)
    extra = [
      ...extra,
      { id: `${command.id}:mod-parry`, value: parryMod, reason: 'Мастерская: парирование' },
    ];
  if (!weapon || !weapon.held || weapon.template.profile.family === 'natural')
    throw new Error('Парировать нечем: у цели нет оружия ближнего боя в руке');
  const options = parryOptions({
    parrying: weapon.template.traits ?? [],
    attacking: attackingTraits,
    strengthBonus: bonusOf(combatant(b, command.target).character, 'СЛ'),
  });
  if (!options.allowed) throw new Error(options.reason ?? 'Парирование невозможно');
  return {
    id: `${command.id}:parry`,
    type: 'parry' as const,
    weaponId: weapon.id,
    pool: 'normal' as const,
    context: reactionContext(b, state, command, 'Парирование', [
      ...options.modifiers.map((m, i) => ({
        id: `${command.id}:parry-property:${i}`,
        value: m.value,
        reason: `${m.property} (${m.source})`,
      })),
      ...extra,
    ]),
  };
}

const SUPPRESSION_CLASS: Record<string, 'PISTOL' | 'BASIC' | 'HEAVY'> = {
  П: 'PISTOL',
  ОС: 'BASIC',
  ТО: 'HEAVY',
};
/**
 * Suppression after a shot («Бой» A12–A15): a single shot with 3+ degrees suppresses its target,
 * a burst everyone within 10 m of the target. The GM says for each affected participant whether
 * cover is within СКР (cover rules are not on the map yet). Problems the core cannot settle
 * (an already suppressed target and the like) are shown to the GM and change nothing.
 */
function applySuppression(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  weaponClass: string,
  result: RangedAttackResult,
  rng: DiceSource,
  logs: unknown[],
) {
  const cls = SUPPRESSION_CLASS[weaponClass];
  if (!cls) return null;
  const event = suppressionEventFromRanged({
    attackId: command.id,
    sourceActor: ref(command.actor),
    primaryTarget: ref(command.target),
    weapon: source,
    weaponClass: cls,
    result,
    provenance,
  });
  const trigger = suppressionTrigger(event);
  if (!trigger.triggered) return null;
  const at = posOf(b, command.target);
  const candidates = actorIds(b)
    .filter((id) => id !== command.actor && state.wounds.actors[id]?.life.status === 'ALIVE')
    .map((id) => {
      const p = posOf(b, id);
      return { id, distance: Math.hypot(p.x - at.x, p.y - at.y) };
    })
    .filter((c) =>
      trigger.radius === null ? c.id === command.target : c.distance <= trigger.radius,
    )
    .map((c) => ({
      actor: ref(c.id),
      distanceFromPrimaryTarget: c.distance,
      nearestCoverWithinSpeed: ask(command, {
        key: `cover:${c.id}`,
        text: `Подавление: у ${actorName(b, c.id)} есть укрытие в пределах СКР? (провал теста СВ — укрыться или лечь)`,
        options: [
          { label: 'Есть', value: 1 },
          { label: 'Нет', value: 0 },
        ],
      })
        ? ('YES' as const)
        : ('NO' as const),
      context: context(state.wounds.combat, c.id, command.actor),
      provenance,
    }));
  if (!candidates.length) return null;
  setPhase('suppression');
  const r = resolveSuppression(
    {
      combat: state.wounds.combat,
      equipment: [],
      suppressed: state.suppression.suppressed,
      processedEventIds: state.suppression.processedEventIds,
    },
    event,
    candidates,
    rng,
    state.wounds,
  );
  logs.push(...r.logs);
  const summary = r.targets
    .filter((t) => t.status !== 'NOT_AFFECTED')
    .map((t) => ({ actor: t.actor.actorId, status: t.status, modifier: t.modifier }));
  if (r.status === 'RESOLVED') {
    state.wounds = { ...state.wounds, combat: r.state.combat };
    state.suppression = {
      suppressed: [...r.state.suppressed],
      processedEventIds: [...r.state.processedEventIds],
    };
  }
  return { status: r.status, targets: summary };
}

const AFTER_HIT_NAME = { stunned: 'оглушён', blinded: 'ослеплён', immobilised: 'опутан' } as const;
/**
 * Tests the target makes after a hit (properties «Оглушающее», «Ослепляющее», «Шоковое»,
 * «Опутывающее»): ВН or ЛВ with −10 × rating. A failure gives the state for as many rounds as
 * degrees of failure; «Опутывающее» holds until the target breaks free (СЛ or ЛВ − 10 × Х).
 */
function applyAfterHit(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  traits: readonly WeaponTraitReference[],
  finalDamage: number,
  rng: DiceSource,
  logs: unknown[],
) {
  const out: { property: string; passed: boolean; state?: string; rounds?: number }[] = [];
  const life = state.wounds.actors[command.target]?.life.status;
  if (life !== 'ALIVE') return out;
  for (const test of afterHitTests(traits, finalDamage)) {
    const c = combatant(b, command.target).character.characteristics[test.characteristic];
    const gm = { kind: 'weapon-property', id: `Свойства оружия: ${test.property}` };
    const ctx = {
      ...context(state.wounds.combat, command.target, command.actor),
      modifiers: test.modifier
        ? [
            {
              id: `${command.id}:${test.property}`,
              value: test.modifier,
              source: gm,
              provenance: { source: gm, reason: `${test.property}: −10 × рейтинг` },
            },
          ]
        : [],
    };
    const check = resolveCheck(
      { baseValue: c.value, finalSuper: c.super, context: ctx },
      rng,
    ).result;
    logs.push({ type: 'after-hit-test', property: test.property, check });
    if (check.outcome === 'success') {
      out.push({ property: test.property, passed: true });
      continue;
    }
    // «Железная челюсть»: a ВН+0 test saves from being stunned (ruling 126).
    if (
      test.onFailure === 'stunned' &&
      canonicalTalents(combatant(b, command.target).character.talents).includes('Железная челюсть')
    ) {
      const vn = combatant(b, command.target).character.characteristics.ВН;
      const jaw = resolveCheck(
        {
          baseValue: vn.value,
          finalSuper: vn.super,
          context: context(state.wounds.combat, command.target, command.actor),
        },
        rng,
      ).result;
      logs.push({ type: 'iron-jaw', check: jaw });
      if (jaw.outcome === 'success') {
        out.push({ property: test.property, passed: true, state: 'Железная челюсть' });
        continue;
      }
    }
    const rounds = Math.max(1, check.failureDegrees ?? 1);
    const combat = state.wounds.combat;
    const session = combat.session;
    const id = `${command.id}:${test.property}:${command.target}`;
    const actor = ref(command.target);
    const prov = { source: gm, reason: `Провал теста против «${test.property}»` };
    let next: typeof session;
    if (test.onFailure === 'stunned') {
      next = applyStunned(session, {
        id,
        actor,
        source: gm,
        provenance: prov,
        durationRounds: rounds,
      }).result;
    } else {
      const type = test.onFailure === 'blinded' ? 'Blinded' : 'Helpless';
      // Blinded lasts the degrees of failure; entangled holds until the target breaks free.
      const duration = test.onFailure === 'blinded' ? rounds : 99;
      const effects =
        type === 'Helpless'
          ? (['action'] as const).map((permission) => ({
              id: `${id}:${permission}`,
              source: gm,
              targetActor: actor,
              provenance: prov,
              definition: {
                id: `Entangled:${permission}`,
                target: { kind: 'permission' as const, permission },
                operation: 'restrict' as const,
                value: 1,
                stage: 'temporary' as const,
                stackingGroup: `Entangled:${permission}`,
                stackingRule: 'independent' as const,
                tags: ['Entangled'],
                provenance: prov,
              },
            }))
          : [];
      next = {
        ...session,
        conditions: [
          ...session.conditions,
          {
            id,
            type,
            actor,
            sources: [gm],
            provenance: [prov],
            stackingRule: 'REJECT' as const,
            unit: 'round' as const,
            appliedRound: session.roundNumber,
            durationRounds: duration,
            expiresAfterRound: session.roundNumber + duration - 1,
            effects,
            ...(type === 'Helpless' ? { breakFree: -10 * Math.abs(test.modifier / 10) } : {}),
          } as ConditionInstance,
        ],
      };
    }
    state.wounds = { ...state.wounds, combat: { ...combat, session: next } };
    // «Пена (Х ОБ)»: the foam that holds the target also covers it (ruling 162).
    const foam =
      test.onFailure === 'immobilised' ? foamRating(weaponOf(b, command.weapon)?.arsenal) : 0;
    if (foam) state.foam = { ...state.foam, [command.target]: { ob: foam, condition: id } };
    out.push({
      property: test.property,
      passed: false,
      state: AFTER_HIT_NAME[test.onFailure],
      ...(test.onFailure === 'immobilised' ? {} : { rounds }),
    });
  }
  return out;
}

/**
 * A separate wound of Nк10 (rulings 88, 97): without armour, minus бВН, with its own consequence
 * for the location.
 */
function separateWound(
  state: EngineState,
  command: AttackCommand,
  hit: DamageInput,
  location: DamageInput['location'],
  kind: string,
  count: number,
  rng: DiceSource,
  logs: unknown[],
) {
  setPhase('damage');
  const vn = state.wounds.combat.actors[command.target]!.characteristics.ВН!;
  const expression = { count, sides: 10, modifier: 0 };
  const input: DamageInput = {
    ...hit,
    hitId: `${hit.hitId}:${kind}`,
    location,
    profile: { ...hit.profile, expression },
    penetration: { ...hit.penetration, value: 0 },
    transformations: [],
  };
  const roll = damageRoll(expression, rng, hit.context).result;
  const damage = resolveProtectionDamage(
    {
      input,
      state: protectionFor(state, input, 0),
      endurance: { baseValue: vn.baseValue, baseSuper: vn.baseSuper },
      preRolled: roll,
    },
    {
      roll: () => {
        throw new Error('Unexpected damage reroll');
      },
    },
  );
  logs.push({ type: kind, dice: roll.rolls }, ...damage.logs);
  if (damage.result.status !== 'RESOLVED')
    throw new ContextRequired(JSON.stringify(damage.result.status));
  state.protection = damage.state;
  setPhase('consequence');
  postDamage(state, damage.result, command, rng, logs);
  setPhase('property');
  return { dice: roll.rolls.map((r) => r.value), finalDamage: damage.result.finalDamage ?? 0 };
}

/**
 * One corrosion step (ruling 115–117): the zone armour loses Хк10 ОБ; when it is already 0 the
 * Хк10 go into the body as a separate wound.
 */
function corrode(state: EngineState, key: string, rng: DiceSource, logs: unknown[]) {
  const c = state.corrosion![key]!;
  const armourKey = `${c.actor}:${c.zone}`;
  const base = state.zoneArmour?.[armourKey] ?? 0;
  const ob = Math.max(0, base - (state.armorLoss[armourKey] ?? 0));
  if (ob > 0) {
    const dice = Array.from({ length: c.dice }, () => rollDie(10, rng).value);
    const loss = Math.min(
      ob,
      dice.reduce((a, v) => a + v, 0),
    );
    state.armorLoss[armourKey] = (state.armorLoss[armourKey] ?? 0) + loss;
    logs.push({ type: 'corrosion', actor: c.actor, zone: c.zone, dice, armourLoss: loss });
    return { armourLoss: loss, dice };
  }
  const wound = separateWound(
    state,
    c.command,
    { ...c.hit, hitId: `${c.hit.hitId}:corrosion:${state.wounds.combat.session.turnsStarted}` },
    c.hit.location,
    'corrosion',
    c.dice,
    rng,
    logs,
  );
  logs.push({ type: 'corrosion', actor: c.actor, zone: c.zone, wound });
  return { wound };
}
function corrodeAtTurnStart(state: EngineState, id: ActorId, rng: DiceSource, logs: unknown[]) {
  for (const key of Object.keys(state.corrosion ?? {}))
    if (state.corrosion![key]!.actor === id && state.wounds.actors[id]?.life.status !== 'DEAD')
      corrode(state, key, rng, logs);
}

/** Damage of one hit: dice, weapon properties, zone armour, endurance and wounds. */
function resolveHit(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  hit: DamageInput,
  info: {
    kind: WeaponKind;
    degrees: number;
    traits: readonly WeaponTraitReference[];
    weaponClass: string;
    distance: number;
    optimalRange: number;
    family: WeaponFamily;
  },
  rng: DiceSource,
  logs: unknown[],
  /** One damage roll shared by several targets («Спрей», «Взрыв»). */
  preRoll?: ReturnType<typeof resolveDamageRoll>['result'],
  /** «Взрыв»: ОБ of the undersuit, halvings of damage and ББ beyond Х, extra traits. */
  area?: {
    ob?: number;
    halvings: number;
    extraTraits: WeaponTraitReference[];
    /** «След»: only the damage halves, ББ stays (ruling 149). */
    keepPenetration?: boolean;
  },
) {
  const attacker = combatant(b, command.actor).character;
  const target = combatant(b, command.target).character;
  const suit = powerSuit(target);
  // «Горжет (Х)» (ruling 207): a head hit — к10 above Х, and the hit goes to the torso.
  if (suit?.gorget !== null && suit?.gorget !== undefined && hit.location === 'Head') {
    const d = rollDie(10, rng).value;
    logs.push({ type: 'gorget', actor: command.target, roll: d, rating: suit.gorget });
    if (d > suit.gorget) hit = { ...hit, location: 'Torso' };
  }
  const sl = bonusOf(attacker, 'СЛ');
  const baseTraits: readonly WeaponTraitReference[] =
    info.kind === 'melee' &&
    command.meleeBase === 'reckless' &&
    canonicalTalents(attacker.talents).includes('Громовой удар')
      ? [
          ...info.traits.filter((t) => t.name !== 'Оглушающее' || (t.value ?? 0) < 2),
          ...(info.traits.some((t) => t.name === 'Оглушающее' && (t.value ?? 0) >= 2)
            ? []
            : [{ name: 'Оглушающее', value: 2 }]),
        ]
      : info.traits;
  const traits: readonly WeaponTraitReference[] = area?.extraTraits.length
    ? [
        ...baseTraits.filter((t) => !area.extraTraits.some((x) => x.name === t.name)),
        ...area.extraTraits,
      ]
    : baseTraits;
  const armour =
    area?.ob !== undefined
      ? { key: `${command.target}:blast`, ob: area.ob, base: area.ob, loss: 0, zone: null }
      : zoneArmour(b, state, command, hit.location, true);
  setPhase('damage');
  const roll = preRoll ?? damageRoll(hit.profile.expression, rng, hit.context).result;
  // «Знаток Цепного оружия»: one more к10 for the damage, the lowest die is dropped (ruling 126).
  let rolled = roll.rolls;
  if (
    hasTrait(traits, 'Цепное') &&
    hit.profile.expression.sides === 10 &&
    canonicalTalents(attacker.talents).includes('Знаток Цепного оружия')
  ) {
    const all = [...roll.rolls, rollDie(10, rng)];
    const low = all.reduce((m, r, i) => (r.value < all[m]!.value ? i : m), 0);
    rolled = all.filter((_, i) => i !== low);
  }
  const dice = adjustDamageDice(traits, rolled, rng);
  const bonus = damageBonus(traits, {
    kind: info.kind,
    degrees: info.degrees,
    strengthBonus: sl,
    distance: info.distance,
    optimalRange: info.optimalRange,
    targetWounds: target.wounds,
    weaponClass: info.weaponClass,
  });
  const extra = Array.from({ length: bonus.extraD10 }, () => rollDie(10, rng));
  const minus = Array.from({ length: bonus.minusD10 }, () => rollDie(10, rng));
  const notes = [...bonus.notes];
  let flat = bonus.flat;
  if (info.kind === 'melee') {
    // Ruling 74: melee damage adds бСЛ with the Super-characteristic; «Порхай как бабочка,
    // жаль как оса» — бЛВ instead for bare hands (ruling 139).
    const butterfly =
      isFists(command.weapon) &&
      canonicalTalents(attacker.talents).includes('Порхай как бабочка, жаль как оса');
    const strength = butterfly ? bonusOf(attacker, 'ЛВ') : sl;
    flat += strength;
    notes.push(`${butterfly ? 'бЛВ' : 'бСЛ'}: +${strength}`);
    if (hasTrait(traits, 'Цепное')) {
      // «Цепное»: +½ бСЛ, rounded up (ruling 77).
      const half = Math.ceil(sl / 2);
      flat += half;
      notes.push(`Цепное: +${half} (½ бСЛ вверх)`);
    }
  }
  // Bows (ruling 164, the «ХТХ и примитив» sheet): the damage grows by бСЛ.
  if (info.kind === 'ranged' && isBow(weaponOf(b, command.weapon)?.arsenal)) {
    flat += sl;
    notes.push(`Лук: +${sl} (бСЛ)`);
  }
  // «Мастер Мельта-оружия»: when «Мельта» works, ББ + 2 × ½ degrees of НС, up (ruling 126).
  const meltaMaster =
    hasTrait(traits, 'Мельта') &&
    bonus.penetrationMultiplier > 1 &&
    canonicalTalents(attacker.talents).includes('Мастер Мельта-оружия')
      ? 2 * Math.ceil(Math.max(0, info.degrees) / 2)
      : 0;
  if (meltaMaster) notes.push(`Мастер Мельта-оружия: ББ +${meltaMaster}`);
  // «Громовой удар»: a reckless melee attack gets ББ + ½ бСЛ (up) and «Оглушающее (2)» (ruling 136).
  const thunder =
    info.kind === 'melee' &&
    command.meleeBase === 'reckless' &&
    canonicalTalents(attacker.talents).includes('Громовой удар')
      ? Math.ceil(sl / 2)
      : 0;
  if (thunder) notes.push(`Громовой удар: ББ +${thunder}, Оглушающее (2)`);
  // Talents (ruling 121): «Сокрушительный удар/выстрел», «Мастер Болт/Лаз/Плазменного оружия».
  const talentBonus = talentDamage({
    talents: canonicalTalents(attacker.talents),
    kind: info.kind === 'melee' ? 'melee' : 'ranged',
    family: info.family,
    nrBonus: bonusOf(attacker, 'НР'),
    nsBonus: bonusOf(attacker, 'НС'),
    degrees: info.degrees,
  });
  for (const t of talentBonus.damage) {
    flat += t.value;
    notes.push(`${t.talent}: +${t.value}`);
  }
  let total = sum(dice.rolls) + hit.profile.expression.modifier + sum(extra) - sum(minus) + flat;
  const strength = strengthRequirement(traits, sl);
  if (strength.halveDamage) {
    total = Math.ceil(total / 2);
    notes.push('Сила: бСЛ ниже нужного — урон /2');
  }
  total = Math.max(0, total);
  let penetration =
    hit.penetration.value * bonus.penetrationMultiplier +
    bonus.penetrationAdd +
    talentBonus.penetration.reduce((a, t) => a + t.value, 0) +
    meltaMaster +
    thunder;
  // «Взрыв» (ruling 143): every metre beyond Х halves damage and ББ (down).
  if (area?.halvings) {
    total = Math.floor(total / 2 ** area.halvings);
    if (!area.keepPenetration) penetration = Math.floor(penetration / 2 ** area.halvings);
    notes.push(
      area.keepPenetration
        ? 'След: урон /2'
        : `Взрыв: ${area.halvings} м за радиусом — урон и ББ /${2 ** area.halvings}`,
    );
  }
  for (const t of talentBonus.penetration) notes.push(`${t.talent}: ББ +${t.value}`);
  // Force fields (ruling 204): the field first, then the armour.
  const field = forceFieldHit(b, state, command, hit, total, rng, logs);
  // «ТД» (ruling 207): weapons whose ББ is not above the second profile of the zone — damage /2.
  const zoneKey = zoneOf(hit.location);
  if (suit?.secondProfile && zoneKey && penetration <= suit.secondProfile[zoneKey]) {
    total = Math.floor(total / 2);
    notes.push(
      `ТД: ББ ${penetration} не выше второго профиля (${suit.secondProfile[zoneKey]}) — урон /2`,
    );
  }
  if (field) {
    total = field.total;
    penetration = Math.max(0, penetration - field.penetrationMinus);
    notes.push(...field.notes);
  }
  // «Цепное»: the armour element loses ОБ equal to ББ at once (rulings 5, 16).
  if (hasTrait(traits, 'Цепное') && armour.zone) {
    state.armorLoss[armour.key] = (state.armorLoss[armour.key] ?? 0) + penetration;
    armour.ob = Math.max(0, armour.base - state.armorLoss[armour.key]!);
    notes.push(`Цепное: броня (${zoneName[armour.zone]}) −${penetration} ОБ`);
  }
  // «Плавящее» (ruling 94): as «Цепное»; what the armour lacks is added to the damage.
  const melt = meltingLoss(traits, penetration, total);
  if (melt !== null) {
    const before = armour.ob;
    if (armour.zone)
      state.armorLoss[armour.key] = (state.armorLoss[armour.key] ?? 0) + Math.min(melt, before);
    armour.ob = Math.max(0, before - melt);
    const rest = Math.max(0, melt - before);
    total += rest;
    notes.push(
      `Плавящее: броня −${Math.min(melt, before)} ОБ${rest ? `, остаток +${rest} к урону` : ''}`,
    );
  }
  // «Ловец стрел»: + бНР of the target to the ОБ against primitive ranged attacks (ruling 126).
  if (
    info.kind === 'ranged' &&
    hasTrait(traits, 'Примитивное') &&
    canonicalTalents(target.talents).includes('Ловец стрел')
  ) {
    const nr = bonusOf(target, 'НР');
    armour.ob += nr;
    notes.push(`Ловец стрел: ОБ +${nr}`);
  }
  // «Пена» (ruling 162): +Х ОБ to every zone while the foam holds.
  const foam = foamOb(state, command.target);
  if (foam) {
    armour.ob += foam;
    notes.push(`Пена: ОБ +${foam}`);
  }
  // Cover (ruling 142): its ОБ adds to the armour of the covered zones; «Навесное» comes from
  // above — no cover (ruling 171).
  const cover = hasTrait(traits, 'Навесное')
    ? null
    : coverFor(b, command.actor, command.target, state);
  const covered = cover && armour.zone && cover.zones.includes(armour.zone) && cover.ob > 0;
  if (covered) {
    armour.ob += cover.ob;
    notes.push(`Укрытие (${cover.label}): ОБ +${cover.ob}`);
    // Damage above the cover's ОБ breaks through it: the cover loses 1 ОБ (ruling 142).
    if (total > cover.ob) {
      state.coverLoss = { ...state.coverLoss, [cover.id]: (state.coverLoss?.[cover.id] ?? 0) + 1 };
      notes.push(`Укрытие пробито: −1 ОБ (осталось ${cover.ob - 1})`);
    }
  }
  // Лэнс / Примитивное change the armour before ББ; the core subtracts ББ.
  const ob = armourAfterProperties(traits, {
    armour: armour.ob,
    penetration: 0,
    weaponClass: info.weaponClass,
  });
  // «ТД (Х)», «Аблятив (Х)» (ruling 207): what passes the armour is taken off the ablative
  // points first, then the wounds.
  if (suit?.ablative) {
    const pool = state.ablative?.[command.target] ?? suit.ablative;
    const through = Math.max(0, total - Math.max(0, ob - penetration));
    const absorbed = Math.min(pool, through);
    if (absorbed > 0) {
      total -= absorbed;
      state.ablative = { ...state.ablative, [command.target]: pool - absorbed };
      notes.push(`Аблятивная прочность: −${absorbed} (осталось ${pool - absorbed})`);
    }
  }
  // Runtime ВН: «Токсичное» lowers it during the fight (ruling 95).
  const runtimeVN = state.wounds.combat.actors[command.target]!.characteristics.ВН!;
  const vn = { value: runtimeVN.baseValue, super: runtimeVN.baseSuper };
  const rending = enduranceBonusAfterProperties(
    traits,
    Math.floor(vn.value / 10) + vn.super,
    vn.super,
  );
  const endurance = {
    baseValue: vn.value,
    baseSuper: Math.max(0, vn.super - (Math.floor(vn.value / 10) + vn.super - rending)),
  };
  const input: DamageInput = {
    ...hit,
    penetration: { ...hit.penetration, value: penetration },
    transformations: [
      ...hit.transformations,
      ...(total !== roll.rawDamage
        ? [
            {
              id: `${hit.hitId}:properties`,
              type: 'add' as const,
              value: total - roll.rawDamage,
              provenance: { source, reason: notes.join('; ') || 'weapon properties' },
            },
          ]
        : []),
    ],
  };
  // No damage in the Arsenal (ruling 155): no wound at all, only the properties act.
  const noDamage =
    hit.profile.expression.count === 0 ||
    (!hit.tags.includes('overheat') && weaponOf(b, command.weapon)?.arsenal?.damage === null);
  if (noDamage) notes.push('Без урона — действуют только свойства');
  const damage = noDamage
    ? ({
        result: { status: 'RESOLVED', finalDamage: 0, bVN: 0 },
        state: state.protection,
        logs: [],
      } as unknown as ReturnType<typeof resolveProtectionDamage>)
    : resolveProtectionDamage(
        {
          input,
          state: protectionFor(state, input, ob),
          endurance,
          preRolled: roll,
        },
        {
          roll: () => {
            throw new Error('Unexpected damage reroll');
          },
        },
      );
  const manual = traits.filter((t) => MANUAL_PROPERTIES.has(t.name));
  logs.push(
    {
      type: 'hit-damage',
      location: hit.location,
      dice: roll.rolls,
      adjustedDice: dice.rolls,
      tearing: dice.tearing ?? null,
      extraD10: extra,
      minusD10: minus,
      flat,
      total,
      penetration,
      armour: { ...armour, afterProperties: ob },
      notes,
      manualProperties: manual,
    },
    ...damage.logs,
  );
  if (damage.result.status !== 'RESOLVED')
    throw new ContextRequired(JSON.stringify(damage.result.status));
  state.protection = damage.state;
  // Ruling 172: a new wound to a stabilized character — agony again (2 × бВН rounds).
  const stabilized = state.wounds.actors[command.target];
  if (stabilized?.life.status === 'STABILIZED' && (damage.result.finalDamage ?? 0) > 0) {
    state.wounds = {
      ...state.wounds,
      actors: {
        ...state.wounds.actors,
        [command.target]: {
          ...stabilized,
          life: { status: 'ALIVE' },
          damageTaken: Math.max(stabilized.damageTaken, stabilized.maxWounds),
        },
      },
    };
    zeroWoundsAgony(state, command.target, logs);
  }
  setPhase('consequence');
  // «Калечащий удар / выстрел»: +2 to the critical consequence die (ruling 123).
  const wound = noDamage
    ? ({ injuriesCreated: [] } as unknown as ReturnType<typeof postDamage>)
    : postDamage(
        state,
        damage.result,
        command,
        rng,
        logs,
        criticalBonus(
          canonicalTalents(attacker.talents),
          info.kind === 'melee' ? 'melee' : 'ranged',
        ),
      );
  setPhase('property');
  // «Деструктор (Х)» (rulings 71, 88): damage above ОБ after ББ — Хк10 as a separate wound,
  // without armour, minus бВН, with its own consequence.
  const destroyerX = destroyerDice(traits, total, Math.max(0, ob - penetration));
  let destroyer: { dice: number[]; finalDamage: number } | null = null;
  if (destroyerX > 0 && state.wounds.actors[command.target]?.life.status !== 'DEAD') {
    destroyer = separateWound(
      state,
      command,
      hit,
      hit.location,
      'destroyer',
      destroyerX,
      rng,
      logs,
    );
  }
  const effects = applyAfterHit(
    b,
    state,
    command,
    traits,
    damage.result.finalDamage ?? 0,
    rng,
    logs,
  );
  // «ЭМИ (Х)» (ruling 186): an impulse of radius Х around the target; к10 for its effect.
  const emi = traits.find((t) => t.name === 'ЭМИ');
  if (emi?.value !== undefined) {
    setPhase('property');
    const roll = rollDie(10, rng).value;
    const at = posOf(b, command.target);
    state.emis = [
      ...(state.emis ?? []),
      {
        id: `${command.id}:emi:${(state.emis ?? []).length}`,
        x: at.x,
        y: at.y,
        r: emi.value,
        roll,
        fromRound: state.wounds.combat.session.roundNumber,
      },
    ];
    // Mechanicus can take its allies out of the field: ТехЮз +20 (ruling 192).
    const attacker = combatant(b, command.actor).character;
    if ((attacker.factions ?? []).some((f) => f.trim().toLowerCase() === 'механикус')) {
      const skill = attacker.skills.find((x) => x.name.toLowerCase().startsWith('технология'));
      const bonus =
        skill?.bonus ??
        ask(command, {
          key: `emi-techuse:${command.actor}`,
          text: `${attacker.name}: нет навыка «Технология (ТехЮз)». Какой штраф к тесту? (решение 49)`,
          min: -60,
          max: 0,
        });
      const src = { kind: 'weapon-property', id: 'Свойства оружия: ЭМИ — ТехЮз +20' };
      const check = resolveCheck(
        {
          baseValue: attacker.characteristics.ИН.value,
          finalSuper: attacker.characteristics.ИН.super,
          context: {
            ...context(state.wounds.combat, command.actor),
            modifiers: [
              {
                id: `${command.id}:emi-techuse`,
                value: 20 + bonus,
                source: src,
                provenance: { source: src, reason: 'ЭМИ: исключить союзников (ТехЮз +20)' },
              },
            ],
          },
        },
        rng,
      ).result;
      logs.push({ type: 'emi-techuse', check });
      const side = b.roster[command.actor]?.side;
      if (check.outcome === 'success' && side) state.emis.at(-1)!.sparesSide = side;
    }
    logs.push({ type: 'emi', roll, radius: emi.value, stage: emiStage(roll) });
    if (emiStage(roll) >= 1) machineEmi(b, state, command, state.emis.at(-1)!, rng, logs);
  }
  // «Дуга (Х/Y)» (ruling 182): every damage die of Х or more sends a 45° arc from the target
  // onwards along the blow, Y m long: 3к10 Э into the joints, «Шоковое», «ЭМИ (1)»; dodge allowed.
  const arcTrait = traits.find((t) => t.name === 'Дуга');
  const arcs =
    arcTrait?.value !== undefined && arcTrait.text
      ? [...dice.rolls, ...extra].filter((d) => d.value >= arcTrait.value!).length
      : 0;
  const arcHits: unknown[] = [];
  if (arcs > 0 && b.positions[command.target]) {
    const reach = Number(arcTrait!.text);
    const from = posOf(b, command.actor),
      at = posOf(b, command.target);
    const heading = Math.atan2(at.y - from.y, at.x - from.x);
    const inside = actorIds(b).filter((id) => {
      if (id === command.actor || id === command.target) return false;
      if (state.wounds.actors[id]?.life.status === 'DEAD') return false;
      const p = posOf(b, id);
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d === 0 || d > reach + 1e-9) return false;
      let diff = Math.abs(Math.atan2(p.y - at.y, p.x - at.x) - heading);
      if (diff > Math.PI) diff = 2 * Math.PI - diff;
      if (diff > Math.PI / 8 + 1e-9) return false;
      return !sightLine(at, p, sceneGeometry(b)).blocker;
    });
    const src = { kind: 'weapon-property', id: 'Свойства оружия: Дуга' };
    for (let n = 0; n < arcs; n++)
      for (const id of inside) {
        if (state.wounds.actors[id]?.life.status === 'DEAD') continue;
        const arcCommand = { ...command, id: `${command.id}:arc${n}`, target: id };
        if (zoneDodge(b, state, arcCommand, id, 'arc', rng, logs)) {
          arcHits.push({ actor: id, avoided: true });
          continue;
        }
        const p = posOf(b, id);
        arcHits.push({
          actor: id,
          avoided: false,
          ...resolveHit(
            b,
            state,
            arcCommand,
            {
              hitId: `${command.id}:arc${n}:${id}`,
              attackId: command.id,
              attacker: ref(command.actor),
              target: ref(id),
              location: 'Armor Joints',
              profile: { source: src, expression: { count: 3, sides: 10, modifier: 0 } },
              penetration: { source: src, value: 0 },
              transformations: [],
              tags: ['arc'],
              context: context(state.wounds.combat, command.actor, id),
              provenance: [{ source: src, reason: 'Дуга: разряд в сочленения' }],
            },
            {
              kind: 'ranged',
              degrees: 0,
              traits: [
                { name: 'Шоковое', value: 1 },
                { name: 'ЭМИ', value: 1 },
              ],
              weaponClass: info.weaponClass,
              distance: Math.hypot(p.x - at.x, p.y - at.y),
              optimalRange: reach,
              family: 'other',
            },
            rng,
            logs,
          ),
        });
      }
    logs.push({ type: 'arc', arcs, reach, targets: inside });
  }
  // «Галлюциногенное (Х)» (ruling 170): ВН test −10 × Х; a failure — effect к10 by the GM's
  // table, for 1 + degrees of failure rounds.
  const hallucinogen = traits.find((t) => t.name === 'Галлюциногенное');
  if (hallucinogen && state.wounds.actors[command.target]?.life.status === 'ALIVE') {
    const gm = { kind: 'weapon-property', id: 'Свойства оружия: Галлюциногенное' };
    const x = hallucinogen.value ?? 0;
    const check = resolveCheck(
      {
        baseValue: vn.value,
        finalSuper: vn.super,
        context: {
          ...context(state.wounds.combat, command.target, command.actor),
          modifiers: x
            ? [
                {
                  id: `${command.id}:hallucinogen:${hit.hitId}`,
                  value: -10 * x,
                  source: gm,
                  provenance: { source: gm, reason: 'Галлюциногенное: −10 × Х' },
                },
              ]
            : [],
        },
      },
      rng,
    ).result;
    logs.push({ type: 'hallucinogen-test', check });
    if (check.outcome === 'success') effects.push({ property: 'Галлюциногенное', passed: true });
    else {
      const effect = rollDie(10, rng).value;
      const rounds = 1 + (check.failureDegrees ?? 0);
      effects.push({
        property: 'Галлюциногенное',
        passed: false,
        state: `галлюцинации: эффект ${effect} по таблице ведущего`,
        rounds,
      });
    }
  }
  // «Частичное опутывание» (ruling 161): opposed СЛ of the target against the thrower; a loss —
  // by the part hit: leg — knocked down, arm — one hand only, torso — СКР / 2 and no dodging,
  // head — choking (the GM decides by the armour).
  if (
    hasTrait(traits, 'Частичное опутывание') &&
    state.wounds.actors[command.target]?.life.status === 'ALIVE'
  ) {
    const opposed = opposedMeleeCheck(
      state.wounds.combat,
      ref(command.target),
      ref(command.actor),
      'СЛ',
      context(state.wounds.combat, command.target, command.actor),
      context(state.wounds.combat, command.actor, command.target),
      rng,
    ).result;
    logs.push({ type: 'partial-entangle', opposed });
    const caught = opposed.winner?.actorId === command.actor;
    const zone = zoneOf(hit.location);
    let what = 'вырвался';
    if (caught) {
      const runtime = state.wounds.combat.actors[command.target]!;
      if (zone === 'legs') {
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            actors: {
              ...state.wounds.combat.actors,
              [command.target]: { ...runtime, posture: 'prone' },
            },
          },
        };
        what = 'нога опутана — сбит с ног';
      } else if (zone === 'arms') {
        state.partial = { ...state.partial, [command.target]: { zone: 'arm' } };
        what = 'рука опутана — только одноручное оружие';
      } else if (zone === 'torso') {
        state.partial = {
          ...state.partial,
          [command.target]: { zone: 'torso', skr: runtime.movement },
        };
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            actors: {
              ...state.wounds.combat.actors,
              [command.target]: { ...runtime, movement: runtime.movement / 2 },
            },
          },
        };
        what = 'торс опутан — СКР / 2, уклоняться нельзя';
      } else {
        state.partial = { ...state.partial, [command.target]: { zone: 'head' } };
        what = 'голова опутана — удушение по решению ведущего';
      }
    }
    effects.push({ property: 'Частичное опутывание', passed: !caught, state: what });
  }
  if (destroyer)
    effects.push({
      property: 'Деструктор',
      passed: false,
      state: `отдельное ранение ${destroyer.dice.join('+')} → ${destroyer.finalDamage} ран`,
    });
  // «Калечащее (Х)»: unabsorbed damage — light bleeding and Х wounds at the 2nd ОД (ruling 89).
  const crippleX = cripplingWounds(traits);
  if (
    crippleX &&
    (damage.result.finalDamage ?? 0) > 0 &&
    state.wounds.actors[command.target]?.life.status === 'ALIVE'
  ) {
    state.crippling = {
      ...state.crippling,
      [command.target]: Math.max(state.crippling?.[command.target] ?? 0, crippleX),
    };
    const injury = wound.injuriesCreated[0];
    const w = state.wounds.actors[command.target]!;
    if (injury && !w.bleeding.some((x) => x.id === `${injury.id}:crippling`)) {
      const session = state.wounds.combat.session;
      state.wounds = {
        ...state.wounds,
        actors: {
          ...state.wounds.actors,
          [command.target]: {
            ...w,
            bleeding: [
              ...w.bleeding,
              {
                id: `${injury.id}:crippling`,
                injuryId: injury.id,
                consequence: injury.consequence,
                severity: 'LIGHT',
                location: injury.location,
                active: true,
                appliedRound: session.roundNumber,
                appliedTurn: session.turnsStarted,
                provenance: {
                  source: { kind: 'weapon-property', id: 'Свойства оружия: Калечащее' },
                  reason: 'Непоглощённый урон: лёгкое кровотечение',
                },
              },
            ],
          },
        },
      };
    }
    effects.push({
      property: 'Калечащее',
      passed: false,
      state: `лёгкое кровотечение, −${crippleX} ран при 2-м ОД за ход`,
    });
  }
  // «Огненное (Х/Y)» (rulings 87, 90, 92): ЛВ+0, a failure — Х without armour minus бВН and
  // without consequences; the target burns for Y rounds.
  const fire = fireProperty(traits);
  if (fire && state.wounds.actors[command.target]?.life.status === 'ALIVE') {
    const dex = suitStat(target, 'ЛВ');
    const check = resolveCheck(
      {
        baseValue: dex.value,
        finalSuper: dex.super,
        context: context(state.wounds.combat, command.target, command.actor),
      },
      rng,
    ).result;
    let burnt = 0;
    if (check.outcome !== 'success') {
      setPhase('damage');
      const rolls = Array.from({ length: fire.damage.count }, () =>
        rollDie(fire.damage.sides, rng),
      );
      burnt = Math.max(0, sum(rolls) + fire.damage.modifier - bonusVN(state, command.target));
      plainWounds(state, command.target, burnt, logs);
      setPhase('property');
    }
    logs.push({ type: 'fire-test', check, wounds: burnt });
    const halfOb = ask(command, {
      key: `burning-ob:${command.target}`,
      text: `${target.name} горит («Огненное»). Сколько это ½ ОБ сочленений? «Горение» каждый ход бьёт 2к10 Э в сочленения с ½ ОБ (решения 75, 87).`,
      min: 0,
      max: 99,
    });
    state.burning = {
      ...state.burning,
      [command.target]: {
        rounds: Math.max(state.burning?.[command.target]?.rounds ?? 0, fire.rounds),
        halfOb,
      },
    };
    effects.push({
      property: 'Огненное',
      passed: check.outcome === 'success',
      state:
        check.outcome === 'success'
          ? `увернулся от огня (ЛВ), но горит`
          : `огонь: −${burnt} ран, горит`,
      rounds: fire.rounds,
    });
  }
  // «Токсичное» (rulings 95, 98): sealed or void armour stops the toxin; otherwise any hit.
  const toxic = toxicProperty(traits);
  if (
    toxic &&
    state.wounds.actors[command.target]?.life.status === 'ALIVE' &&
    !sealedArmour(target.armourItems)
  ) {
    let superWounds = false;
    let passed = false;
    if (vn.super > 0) {
      const gm = { kind: 'weapon-property', id: 'Свойства оружия: Токсичное' };
      const check = resolveCheck(
        {
          baseValue: vn.value,
          finalSuper: vn.super,
          context: {
            ...context(state.wounds.combat, command.target, command.actor),
            modifiers: toxic.superModifier
              ? [
                  {
                    id: `${command.id}:toxic:${hit.hitId}`,
                    value: toxic.superModifier,
                    source: gm,
                    provenance: { source: gm, reason: 'СверхВН: тест ВН −5 × Х' },
                  },
                ]
              : [],
          },
        },
        rng,
      ).result;
      logs.push({ type: 'toxic-test', check });
      passed = check.outcome === 'success';
      superWounds = !passed;
    }
    if (!passed) {
      const old = state.toxic?.[command.target];
      state.toxic = {
        ...state.toxic,
        [command.target]: {
          dice: Math.max(old?.dice ?? 0, toxic.dice),
          superWounds: superWounds || (old?.superWounds ?? false),
          rounds:
            old?.rounds === null || toxic.rounds === null
              ? null
              : Math.max(old?.rounds ?? 0, toxic.rounds),
        },
      };
    }
    effects.push({
      property: 'Токсичное',
      passed,
      state: passed
        ? 'СверхВН: токсин не подействовал'
        : superWounds
          ? 'отравлен: 1к10 ран каждый ход'
          : `отравлен: ВН −${toxic.dice}к10 каждый ход`,
      ...(toxic.rounds ? { rounds: toxic.rounds } : {}),
    });
  }
  // «Рад» (rulings 101–103): pierced armour — rad damage; unpierced — it ignores armour unless
  // the armour is rad-protected, void or servo, and halves ВН till the end of the fight.
  const radCount = radDice(traits, info.weaponClass);
  if (radCount && state.wounds.actors[command.target]?.life.status === 'ALIVE') {
    const pierced = total > Math.max(0, ob - penetration);
    if (pierced || !radProtectedArmour(target.armourItems)) {
      setPhase('damage');
      const dice = Array.from({ length: radCount }, () => rollDie(10, rng).value);
      setPhase('property');
      const old = state.rad?.[command.target] ?? { total: 0, halved: false };
      let halved = old.halved;
      if (!pierced && !halved) {
        halved = true;
        const combat = state.wounds.combat;
        const actor = combat.actors[command.target]!;
        const v = actor.characteristics.ВН!;
        state.wounds = {
          ...state.wounds,
          combat: {
            ...combat,
            actors: {
              ...combat.actors,
              [command.target]: {
                ...actor,
                characteristics: {
                  ...actor.characteristics,
                  ВН: {
                    ...v,
                    baseValue: Math.floor(v.baseValue / 2),
                    baseSuper: Math.floor(v.baseSuper / 2),
                  },
                },
              },
            },
          },
        };
      }
      const raw = dice.reduce((a, v) => a + v, 0);
      const wounds = Math.max(0, raw - bonusVN(state, command.target));
      plainWounds(state, command.target, wounds, logs);
      state.rad = { ...state.rad, [command.target]: { total: old.total + raw, halved } };
      logs.push({ type: 'rad', pierced, dice, wounds, halved });
      effects.push({
        property: 'Рад',
        passed: false,
        state: `рад-урон ${radCount}к10 (${dice.join('+')}) → −${wounds} ран${!pierced ? ', ВН /2 до конца боя' : ''}; накоплено ${old.total + raw}`,
      });
    } else effects.push({ property: 'Рад', passed: true, state: 'броня защищает от радиации' });
  }
  // «Коррозийное (Х)» (rulings 115–117): the zone armour corrodes now and every turn.
  const corrosive = corrosiveDice(traits);
  if (corrosive !== null && state.wounds.actors[command.target]?.life.status === 'ALIVE') {
    if (!armour.zone)
      effects.push({
        property: 'Коррозийное',
        passed: false,
        state: 'попадание не в зону брони — ведущему вручную',
      });
    else {
      const x =
        corrosive ??
        ask(command, {
          key: `corrosive:${command.weapon}`,
          text: `«Коррозийное» без Х в Арсенале (${weaponOf(b, command.weapon)?.name ?? command.weapon}): сколько к10 урона броне?`,
          min: 1,
          max: 10,
        });
      const key = `${command.target}:${armour.zone}`;
      state.zoneArmour = { ...state.zoneArmour, [key]: armour.base };
      state.corrosion = {
        ...state.corrosion,
        [key]: {
          actor: command.target,
          zone: armour.zone,
          dice: Math.max(state.corrosion?.[key]?.dice ?? 0, x),
          hit,
          command: { ...command, answers: {} },
        },
      };
      const step = corrode(state, key, rng, logs);
      effects.push({
        property: 'Коррозийное',
        passed: false,
        state: step.wound
          ? `броня (${zoneName[armour.zone]}) разъедена: ${step.wound.finalDamage} ран`
          : `броня (${zoneName[armour.zone]}) −${step.armourLoss} ОБ, разъедает каждый ход`,
      });
    }
  }
  // «Проникающее» (rulings 118–120): the GM says whether the weapon stayed in the wound.
  if (
    hasTrait(traits, 'Проникающее') &&
    (damage.result.finalDamage ?? 0) > 0 &&
    state.wounds.actors[command.target]?.life.status === 'ALIVE' &&
    !state.impaled?.[command.weapon]
  ) {
    const stuck =
      ask(command, {
        key: `impale:${hit.hitId}`,
        text: `«Проникающее»: оружие осталось в ране ${target.name}? (решение 118)`,
        options: [
          { label: 'Осталось в ране', value: 1 },
          { label: 'Нет', value: 0 },
        ],
      }) === 1;
    if (stuck) {
      const loc = hit.location;
      const skr = loc === 'Torso' || loc.endsWith(' Leg');
      const combat = state.wounds.combat;
      const blade = combat.melee?.weapons[command.weapon];
      const runtime = combat.actors[command.target]!;
      // СКР never drops to 0 (the core needs a positive value): at most down to 0.5.
      const skrLoss = skr ? Math.max(0, Math.min(1, runtime.movement - 0.5)) : 0;
      state.impaled = {
        ...state.impaled,
        [command.weapon]: { target: command.target, location: loc, skr, skrLoss },
      };
      state.wounds = {
        ...state.wounds,
        combat: {
          ...combat,
          ...(blade && combat.melee
            ? {
                melee: {
                  ...combat.melee,
                  weapons: {
                    ...combat.melee.weapons,
                    [command.weapon]: { ...blade, held: false, readied: false, dropped: true },
                  },
                },
              }
            : {}),
          actors: skr
            ? {
                ...combat.actors,
                [command.target]: { ...runtime, movement: runtime.movement - skrLoss },
              }
            : combat.actors,
        },
      };
      effects.push({
        property: 'Проникающее',
        passed: false,
        state: `оружие в ране (${locationLabel(loc)}): ${skr ? '−1 СКР' : loc.endsWith(' Arm') ? '−10 к атакам' : 'ведущему'}`,
      });
    }
  }
  // «Гравитонное» (rulings 96, 97): СЛ −30, a failure — falls, к10 per odd degree into a leg.
  if (
    hasTrait(traits, 'Гравитонное') &&
    state.wounds.actors[command.target]?.life.status === 'ALIVE'
  ) {
    const sl = suitStat(target, 'СЛ');
    const gm = { kind: 'weapon-property', id: 'Свойства оружия: Гравитонное' };
    const check = resolveCheck(
      {
        baseValue: sl.value,
        finalSuper: sl.super,
        context: {
          ...context(state.wounds.combat, command.target, command.actor),
          modifiers: [
            {
              id: `${command.id}:graviton:${hit.hitId}`,
              value: -30,
              source: gm,
              provenance: { source: gm, reason: 'Гравитонное: СЛ −30' },
            },
          ],
        },
      },
      rng,
    ).result;
    logs.push({ type: 'graviton-test', check });
    if (check.outcome === 'success') effects.push({ property: 'Гравитонное', passed: true });
    else {
      const combat = state.wounds.combat;
      const runtime = combat.actors[command.target]!;
      state.wounds = {
        ...state.wounds,
        combat: {
          ...combat,
          actors: { ...combat.actors, [command.target]: { ...runtime, posture: 'prone' } },
        },
      };
      const count = gravitonDice(traits, check.failureDegrees ?? 1);
      const leg = ask(command, {
        key: `graviton-leg:${hit.hitId}`,
        text: `«Гравитонное»: ${target.name} падает, урон ${count}к10 в ногу. В какую?`,
        options: [
          { label: 'Левая', value: 0 },
          { label: 'Правая', value: 1 },
        ],
      });
      const w = separateWound(
        state,
        command,
        hit,
        leg === 0 ? 'Left Leg' : 'Right Leg',
        'graviton',
        count,
        rng,
        logs,
      );
      effects.push({
        property: 'Гравитонное',
        passed: false,
        state: `упал, ${count}к10 (${w.dice.join('+')}) в ногу → ${w.finalDamage} ран`,
      });
    }
  }
  // «Мгновенная смерть»: damage after absorption ≥ 2 × бВН kills on the spot.
  if (
    instantDeath(traits, damage.result.finalDamage ?? 0, damage.result.bVN ?? 0) &&
    state.wounds.actors[command.target]?.life.status !== 'DEAD'
  ) {
    state.wounds = planDeath(
      state.wounds,
      ref(command.target),
      damage.result.bVN ?? 0,
      {
        source: { kind: 'weapon-property', id: 'Свойства оружия: Мгновенная смерть' },
        reason: 'Урон после поглощения ≥ 2 × бВН',
      },
      'TORSO',
    ).state;
    effects.push({ property: 'Мгновенная смерть', passed: false, state: 'убит на месте' });
  }
  // «Контузия (Х)»: −10 × Х to НС, НР and СВ tests for ½Х rounds rounded up (ruling 73).
  const conc = concussion(traits);
  if (conc && state.wounds.actors[command.target]?.life.status === 'ALIVE') {
    const session = state.wounds.combat.session;
    const src = { kind: 'weapon-property', id: 'Свойства оружия: Контузия' };
    const prov = { source: src, reason: `Контузия: ${conc.modifier} на ${conc.rounds} р.` };
    const id = `${command.id}:Контузия:${command.target}:${hit.hitId}`;
    const effect = (tag: string) => ({
      id: `${id}:${tag}`,
      source: src,
      targetActor: ref(command.target),
      provenance: prov,
      definition: {
        id: `Concussion:${tag}`,
        target: { kind: 'check' as const },
        operation: 'add' as const,
        value: conc.modifier,
        stage: 'temporary' as const,
        condition: { requiresTags: [tag] },
        stackingGroup: `Concussion:${tag}`,
        stackingRule: 'largest' as const,
        tags: ['Concussion'],
        provenance: prov,
      },
    });
    state.wounds = {
      ...state.wounds,
      combat: {
        ...state.wounds.combat,
        session: {
          ...session,
          conditions: [
            ...session.conditions,
            {
              id,
              type: 'Concussed',
              actor: ref(command.target),
              sources: [src],
              provenance: [prov],
              stackingRule: 'REJECT',
              unit: 'round',
              appliedRound: session.roundNumber,
              durationRounds: conc.rounds,
              expiresAfterRound: session.roundNumber + conc.rounds - 1,
              effects: [effect('ranged'), effect('melee'), effect('check:suppression')],
            },
          ],
        },
      },
    };
    effects.push({
      property: 'Контузия',
      passed: false,
      state: `контужен (${conc.modifier})`,
      rounds: conc.rounds,
    });
  }
  return {
    effects,
    location: hit.location,
    total,
    penetration,
    armour: ob,
    finalDamage: damage.result.finalDamage ?? 0,
    notes,
    manual: manual.map((t) => (t.value === undefined ? t.name : `${t.name} (${t.value})`)),
    wound,
  };
}

/**
 * «Мастер Стаб-оружия» (ruling 126): stub weapons get «Проверенное (½ бНС)», rounded up; a
 * higher rating of the weapon stays.
 */
function withTalentTraits(
  traits: WeaponTraitReference[],
  w: ArsenalWeapon,
  c: CharacterDocument,
): WeaponTraitReference[] {
  if (w.sheet !== 'Стаб и РПУ' || !canonicalTalents(c.talents).includes('Мастер Стаб-оружия'))
    return traits;
  const value = Math.ceil(bonusOf(c, 'НС') / 2);
  const own = traits.find((t) => t.name === 'Проверенное');
  if (own && (own.value ?? 0) >= value) return traits;
  return [...traits.filter((t) => t.name !== 'Проверенное'), { name: 'Проверенное', value }];
}
/** «Двойной выстрел»: two ranged weapons, the first attack succeeded (ruling 127). */
function doubleShot(b: Battle, command: AttackCommand, first: { attack: unknown }) {
  const ranged = (id: WeaponId) => {
    const w = weaponOf(b, id)?.arsenal;
    return !!w && weaponKind(w) === 'ranged';
  };
  return (
    canonicalTalents(combatant(b, command.actor).character.talents).includes('Двойной выстрел') &&
    ranged(command.weapon) &&
    !!command.second &&
    ranged(command.second) &&
    (first.attack as { check?: { outcome?: string } } | null)?.check?.outcome === 'success'
  );
}
/**
 * Why the charge to `at` is impossible: the cell must be free and next to the target (≤ 1.5 m),
 * the straight path free of walls and closed doors, at most 3 × СКР (ruling 132).
 */
export function chargeProblem(
  b: Battle,
  actor: ActorId,
  target: ActorId,
  at: { x: number; y: number },
): string | null {
  const from = posOf(b, actor);
  const to = posOf(b, target);
  if (Math.hypot(at.x - to.x, at.y - to.y) > 1.5 + 1e-9)
    return 'Натиск заканчивается рядом с целью';
  const skr = getEngine(b).wounds.combat.actors[actor]?.movement ?? 0;
  const d = Math.hypot(at.x - from.x, at.y - from.y);
  if (d > skr * 3 + 1e-9) return `Натиск — не дальше 3 × СКР (${skr * 3} м)`;
  const place = placementProblemFor(b, actor, at);
  if (place) return place;
  const wall = sightLineBlocker(from, at, sceneGeometry(b));
  if (wall) return `Путь натиска перекрыт: ${wall.label}`;
  return null;
}
/** Why no charge to the target is possible now, in words for the player; null — possible. */
export function chargeUnavailable(b: Battle, actor: ActorId, target: ActorId): string | null {
  if (chargeDestination(b, actor, target)) return null;
  const from = posOf(b, actor);
  const to = posOf(b, target);
  const cells: { x: number; y: number }[] = [];
  for (const dx of [-1, 0, 1])
    for (const dy of [-1, 0, 1]) if (dx || dy) cells.push({ x: to.x + dx, y: to.y + dy });
  cells.sort(
    (a, c) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(c.x - from.x, c.y - from.y),
  );
  const reasons = [...new Set(cells.map((c) => chargeProblem(b, actor, target, c) ?? ''))];
  const skr = getEngine(b).wounds.combat.actors[actor]?.movement ?? 0;
  return `Натиск недоступен: ${reasons.filter(Boolean).slice(0, 2).join('; ')}. Натиск — по прямой без стен, до ${skr * 3} м (3 × СКР), в свободную клетку рядом с целью.`;
}
/** The nearest free cell next to the target for a charge, or null. */
export function chargeDestination(b: Battle, actor: ActorId, target: ActorId) {
  const from = posOf(b, actor);
  const to = posOf(b, target);
  const cells: { x: number; y: number }[] = [];
  for (const dx of [-1, 0, 1])
    for (const dy of [-1, 0, 1]) if (dx || dy) cells.push({ x: to.x + dx, y: to.y + dy });
  cells.sort(
    (a, c) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(c.x - from.x, c.y - from.y),
  );
  return cells.find((c) => !chargeProblem(b, actor, target, c)) ?? null;
}
/** «Знаток Стаб-/Болт-оружия» with a weapon of that kind (ruling 133). */
export function weaponExpert(b: Battle, actor: ActorId, weaponId: WeaponId) {
  const w = weaponOf(b, weaponId)?.arsenal;
  const t = canonicalTalents(combatant(b, actor).character.talents);
  return (
    !!w &&
    ((w.sheet === 'Стаб и РПУ' && t.includes('Знаток Стаб-оружия')) ||
      (w.sheet === 'Болт' && t.includes('Знаток Болт-оружия')))
  );
}
/**
 * «Первоклассный стрелок (вид)» available for the ranged weapon in hand: the key
 * `${actor}:${kind}` if unused this fight, otherwise null (ruling 134).
 */
export function firstClassKind(b: Battle, actor: ActorId, state = getEngine(b)) {
  const specs = canonicalTalents(combatant(b, actor).character.talents).flatMap((t) => {
    const m = /^первоклассный стрелок\s*\((.+)\)$/i.exec(t.trim());
    return m ? m[1]!.split(',').map((x) => x.trim().toLowerCase()) : [];
  });
  if (!specs.length) return null;
  for (const w of battleWeapons(b, actor)) {
    if (!w.arsenal || !weaponInHandState(state, w.id) || weaponKind(w.arsenal) !== 'ranged')
      continue;
    const kind = (weaponKindName(w.arsenal) ?? '').toLowerCase();
    const key = `${actor}:${kind}`;
    if (kind && specs.includes(kind) && !(state.firstClassUsed ?? []).includes(key)) return key;
  }
  return null;
}
/**
 * «Перегрев» (ruling 137): the shooter throws the weapon away for the Free Action, or the hand
 * holding it (a random one for a two-handed weapon) takes the weapon's damage with ББ 0 —
 * through the arm armour and бВН, with a consequence. The weapon cools down a round.
 */
function applyOverheat(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  w: ArsenalWeapon,
  rng: DiceSource,
  logs: unknown[],
) {
  state.overheated = {
    ...state.overheated,
    [command.weapon]: state.wounds.combat.session.roundNumber,
  };
  const name = actorName(b, command.actor);
  const drop =
    ask(command, {
      key: 'overheat',
      text: `${name}: «Перегрев» (${w.name})! Бросить оружие за СД или принять урон в руку? (решение 137)`,
      options: [
        { label: 'Бросить оружие (СД)', value: 1 },
        { label: 'Урон в руку', value: 0 },
      ],
    }) === 1;
  const combat = state.wounds.combat;
  if (drop) {
    const spent = resolveCombatAction(
      combat,
      {
        id: `${command.id}:overheat-drop`,
        type: 'free-action',
        actor: ref(command.actor),
        context: context(combat, command.actor),
      },
      noDice,
    ).state;
    const weapon = spent.weapons[command.weapon]!;
    state.wounds = {
      ...state.wounds,
      combat: {
        ...spent,
        weapons: {
          ...spent.weapons,
          [command.weapon]: { ...weapon, readied: false, dropped: true },
        },
      },
    };
    logs.push({ type: 'overheat', dropped: true });
    return { dropped: true };
  }
  const twoHanded = twoHandedWeapon(combat, command.weapon) || w.weaponClass === 'ОС';
  const left = twoHanded
    ? rollDie(2, rng).value === 1
    : ask(command, {
        key: 'overheat-hand',
        text: `${name}: в какой руке ${w.name}?`,
        options: [
          { label: 'Левая', value: 1 },
          { label: 'Правая', value: 0 },
        ],
      }) === 1;
  const location = left ? 'Left Arm' : 'Right Arm';
  const self: AttackCommand = { ...command, target: command.actor };
  const template = combat.weapons[command.weapon]!.template.profile;
  const src = { kind: 'weapon-property', id: 'Свойства оружия: Перегрев' };
  const input: DamageInput = {
    hitId: `${command.id}:overheat`,
    attackId: command.id,
    attacker: ref(command.actor),
    target: ref(command.actor),
    location,
    profile: template.damage,
    penetration: { source: src, value: 0 },
    transformations: [],
    tags: ['overheat'],
    context: context(combat, command.actor, command.actor),
    provenance: [{ source: src, reason: 'Перегрев: урон по профилю, ББ 0' }],
  };
  setPhase('damage');
  const roll = damageRoll(template.damage.expression, rng, input.context).result;
  const armour = zoneArmour(b, state, self, location);
  const vn = state.wounds.combat.actors[command.actor]!.characteristics.ВН!;
  const damage = resolveProtectionDamage(
    {
      input,
      state: protectionFor(state, input, armour.ob),
      endurance: { baseValue: vn.baseValue, baseSuper: vn.baseSuper },
      preRolled: roll,
    },
    {
      roll: () => {
        throw new Error('Unexpected damage reroll');
      },
    },
  );
  logs.push({ type: 'overheat', dice: roll.rolls }, ...damage.logs);
  if (damage.result.status !== 'RESOLVED')
    throw new ContextRequired(JSON.stringify(damage.result.status));
  state.protection = damage.state;
  setPhase('consequence');
  postDamage(state, damage.result, self, rng, logs);
  setPhase('attack');
  return {
    dropped: false,
    location,
    dice: roll.rolls.map((r) => r.value),
    finalDamage: damage.result.finalDamage ?? 0,
  };
}
/** Bare hands as a melee weapon (rulings 138–139): «Кулаки» 1к5−3 У, «Примитивное». */
export const isFists = (weaponId: WeaponId) => weaponId.endsWith(':hands');
const FISTS: ArsenalWeapon = {
  id: 'fists',
  name: 'Кулаки',
  sheet: 'ХТХ и примитив',
  group: null,
  weaponClass: 'ББ',
  classNote: null,
  range: { meters: 1, text: '1', formula: false },
  rof: null,
  damage: { count: 1, sides: 5, modifier: -3, type: 'У' },
  damageText: '1к5−3 У',
  penetration: 0,
  magazine: null,
  reload: null,
  properties: [],
  ammoDependent: false,
  mass: { kg: null, text: '' },
  rarity: null,
  modeModifiers: null,
  source: { sheet: 'Механика', row: 0 },
} as unknown as ArsenalWeapon;
/** The weapon of an attack: an Arsenal weapon of the battle or the attacker's bare hands. */
export function attackWeapon(b: Battle, weaponId: WeaponId): BattleWeapon | null {
  if (!isFists(weaponId)) return weaponOf(b, weaponId);
  const owner = weaponId.slice(0, -':hands'.length);
  if (!b.roster[owner]) return null;
  return {
    id: weaponId,
    owner,
    name: 'Кулаки',
    arsenal: FISTS,
    combat: [],
    powerModes: [],
    capacity: null,
    sling: false,
    count: 1,
    spares: null,
  };
}
/**
 * Bare hands for this blow (rulings 138–139): a free hand is needed; «Кулачный боец» — 1к10,
 * «Мастер кулачного боя» — not primitive.
 */
function prepareFists(b: Battle, state: EngineState, actor: ActorId) {
  const melee = state.wounds.combat.melee;
  const hands = melee?.weapons[`${actor}:hands`];
  const before = { hands, weaponId: melee?.actors[actor]?.weaponId };
  if (!melee || !hands) throw new Error('Нет рук для удара');
  if (freeHand(b, state, actor, `${actor}:hands`) === null)
    throw new Error('Для удара кулаком нужна свободная рука');
  const t = canonicalTalents(combatant(b, actor).character.talents);
  const fighter = t.includes('Кулачный боец');
  const src = { kind: 'canonical', id: fighter ? 'Таланты: Кулачный боец' : 'Механика: Кулаки' };
  const profile = {
    ...hands.template.profile,
    // The core keeps natural weapons out of ordinary blows; for this blow the hands count as a
    // weapon and go back to «natural» afterwards.
    family: 'arsenal',
    damage: {
      source: src,
      expression: fighter
        ? { count: 1, sides: 10, modifier: 0 }
        : { count: 1, sides: 5, modifier: -3 },
    },
  };
  state.wounds = {
    ...state.wounds,
    combat: {
      ...state.wounds.combat,
      melee: {
        ...melee,
        weapons: {
          ...melee.weapons,
          [hands.id]: {
            ...hands,
            held: true,
            readied: true,
            template: {
              ...hands.template,
              profile,
              traits: t.includes('Мастер кулачного боя') ? [] : [{ name: 'Примитивное' }],
            },
          },
        },
        actors: { ...melee.actors, [actor]: { ...melee.actors[actor]!, weaponId: hands.id } },
      },
    },
  };
  return before;
}
/** The hands go back to a natural weapon after the blow. */
function restoreFists(state: EngineState, actor: ActorId, before: ReturnType<typeof prepareFists>) {
  const melee = state.wounds.combat.melee;
  if (!melee || !before.hands) return;
  state.wounds = {
    ...state.wounds,
    combat: {
      ...state.wounds.combat,
      melee: {
        ...melee,
        weapons: { ...melee.weapons, [before.hands.id]: before.hands },
        actors: {
          ...melee.actors,
          [actor]: { ...melee.actors[actor]!, weaponId: before.weaponId ?? before.hands.id },
        },
      },
    },
  };
}
/**
 * Damage outside an ordinary hit (knockdown 5+, grapple «Нанести урон»): the expression into
 * `location`, through the zone armour («Примитивное» if primitive) and бВН, with a consequence.
 */
function directDamage(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  expression: { count: number; sides: number; modifier: number },
  location: CalledLocation,
  primitive: boolean,
  rng: DiceSource,
  logs: unknown[],
) {
  const combat = state.wounds.combat;
  const src = { kind: 'canonical', id: 'Бой: урон без оружия' };
  const input: DamageInput = {
    hitId: `${command.id}:direct`,
    attackId: command.id,
    attacker: ref(command.actor),
    target: ref(command.target),
    location,
    profile: { source: src, expression },
    penetration: { source: src, value: 0 },
    transformations: [],
    tags: primitive ? ['primitive'] : [],
    context: context(combat, command.actor, command.target),
    provenance: [{ source: src, reason: 'Урон приёма' }],
  };
  setPhase('damage');
  const roll = damageRoll(expression, rng, input.context).result;
  const armour = zoneArmour(b, state, command, location);
  const ob = armourAfterProperties(primitive ? [{ name: 'Примитивное' }] : [], {
    armour: armour.ob,
    penetration: 0,
    weaponClass: 'ББ',
  });
  const vn = state.wounds.combat.actors[command.target]!.characteristics.ВН!;
  const damage = resolveProtectionDamage(
    {
      input,
      state: protectionFor(state, input, ob),
      endurance: { baseValue: vn.baseValue, baseSuper: vn.baseSuper },
      preRolled: roll,
    },
    {
      roll: () => {
        throw new Error('Unexpected damage reroll');
      },
    },
  );
  logs.push({ type: 'direct-damage', dice: roll.rolls }, ...damage.logs);
  if (damage.result.status !== 'RESOLVED')
    throw new ContextRequired(JSON.stringify(damage.result.status));
  state.protection = damage.state;
  setPhase('consequence');
  postDamage(state, damage.result, command, rng, logs);
  setPhase('attack');
  return { dice: roll.rolls.map((r) => r.value), finalDamage: damage.result.finalDamage ?? 0 };
}
const COVER_ZONES: Record<CoverHeight, Zone[]> = {
  low: ['legs'],
  medium: ['legs', 'torso'],
  high: ['head', 'torso', 'arms', 'legs'],
};
/**
 * The target's cover against this attacker (ruling 142): an obstacle with cover ОБ right next to
 * the target that the line passes through (its height gives the covered zones), or a wall /
 * obstacle corner the line grazes (all zones, ОБ of the wall). The best cover counts; ОБ lost
 * to earlier hits is taken off.
 */
export function coverFor(b: Battle, attacker: ActorId, target: ActorId, state = getEngine(b)) {
  const from = posOf(b, attacker),
    to = posOf(b, target);
  const found: { id: string; label: string; ob: number; zones: Zone[] }[] = [];
  const left = (id: string, ob: number) => Math.max(0, ob - (state.coverLoss?.[id] ?? 0));
  for (const o of battleMap(b).obstacles) {
    if (!o.coverOb) continue;
    // Right next to the target: the target's cell touches the obstacle (also diagonally).
    const tx = Math.floor(to.x),
      ty = Math.floor(to.y);
    const near =
      tx >= o.col - 1 && tx <= o.col + o.width && ty >= o.row - 1 && ty <= o.row + o.height;
    if (!near || !segmentHitsRect(from, to, o)) continue;
    found.push({
      id: o.id,
      label: o.label || 'препятствие',
      ob: left(o.id, o.coverOb),
      zones: COVER_ZONES[o.coverHeight ?? 'low'],
    });
  }
  // Windows (ruling 153): a closed door that does not block vision; with cover ОБ it covers a
  // target right behind it when the shot passes through it.
  for (const d of b.map.doors) {
    if (!d.coverOb || (b.doors[d.id] ?? d.open) || d.blocksVision) continue;
    const mid = { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 };
    const half = Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) / 2;
    if (Math.hypot(to.x - mid.x, to.y - mid.y) > half + 1.5) continue;
    if (!segmentsCross(from, to, d.from, d.to)) continue;
    found.push({
      id: d.id,
      label: 'окно',
      ob: left(d.id, d.coverOb),
      zones: COVER_ZONES[d.coverHeight ?? 'medium'],
    });
  }
  // Workshop (ruling 196): the gun shield of a «Лафет» covers the one firing from it.
  for (const w of battleWeapons(b, target))
    for (const e of w.combat)
      if (e.kind === 'cover' && weaponInHandState(state, w.id))
        found.push({
          id: `gun-shield:${w.id}`,
          label: 'щиток лафета',
          ob: left(`gun-shield:${w.id}`, e.ob),
          zones: COVER_ZONES[e.height],
        });
  for (const c of sightLine(from, to, sceneGeometry(b)).corners) {
    const ob =
      c.kind === 'wall'
        ? (b.map.walls.find((w) => w.id === c.id)?.ob ?? 0)
        : c.kind === 'door'
          ? (b.map.walls.find((w) => w.id === b.map.doors.find((d) => d.id === c.id)?.wallId)?.ob ??
            0)
          : (battleMap(b).obstacles.find((o) => o.id === c.id)?.coverOb ?? 0);
    found.push({ id: c.id, label: c.label, ob: left(c.id, ob), zones: COVER_ZONES.high });
  }
  return found.sort((x, y) => y.ob - x.ob)[0] ?? null;
}
function segmentsCross(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
) {
  const o = (p: typeof a, q: typeof a, r: typeof a) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
function segmentHitsRect(
  from: { x: number; y: number },
  to: { x: number; y: number },
  r: { col: number; row: number; width: number; height: number },
) {
  // Liang–Barsky clipping of the segment against the rectangle (strict interior).
  let t0 = 0,
    t1 = 1;
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const checks: [number, number][] = [
    [-dx, from.x - r.col],
    [dx, r.col + r.width - from.x],
    [-dy, from.y - r.row],
    [dy, r.row + r.height - from.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 >= t1) return false;
  }
  return true;
}
export interface Trail {
  id: string;
  shooter: ActorId;
  weapon: WeaponId;
  info: Parameters<typeof resolveHit>[4];
  shape:
    | { kind: 'circle'; x: number; y: number; r: number }
    | { kind: 'sector'; x: number; y: number; heading: number; range: number };
  fromRound: number;
  untilRound: number;
}
/** Rounds a «След» lasts: Хк5 / Хк10 (+N) or a fixed Х (ruling 149); 0 — no trail. */
function trailRounds(traits: readonly WeaponTraitReference[], rng: DiceSource) {
  const t = traits.find((x) => x.name === 'След');
  if (!t) return 0;
  if (!t.dice) return t.value ?? 0;
  let n = t.value ?? 0;
  for (let i = 0; i < t.dice.count; i++) n += rollDie(t.dice.sides, rng).value;
  return n;
}
function addTrail(
  state: EngineState,
  command: AttackCommand,
  info: Parameters<typeof resolveHit>[4],
  shape: Trail['shape'],
  rng: DiceSource,
) {
  const rounds = trailRounds(info.traits, rng);
  if (rounds <= 0) return null;
  const round = state.wounds.combat.session.roundNumber;
  const trail: Trail = {
    id: `${command.id}:trail:${(state.trails ?? []).length}`,
    shooter: command.actor,
    weapon: command.weapon,
    info,
    shape,
    // The attack itself is the first turn's damage; the zone works from the next round.
    fromRound: round + 1,
    untilRound: round + rounds,
  };
  state.trails = [...(state.trails ?? []), trail];
  return { rounds };
}
const insideTrail = (t: Trail, p: { x: number; y: number }) => {
  const d = Math.hypot(p.x - t.shape.x, p.y - t.shape.y);
  if (t.shape.kind === 'circle') return d <= t.shape.r + 1e-9;
  // The shooter at the apex of the cone is not in it.
  if (d > t.shape.range + 1e-9 || d === 0) return false;
  let diff = Math.abs(Math.atan2(p.y - t.shape.y, p.x - t.shape.x) - t.shape.heading);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  return diff <= Math.PI / 8 + 1e-9;
};
/** «След» zones still burning, for the map. */
export function activeTrails(b: Battle) {
  const state = getEngine(b);
  const round = state.wounds.combat.session.roundNumber;
  return (state.trails ?? [])
    .filter((t) => round <= t.untilRound)
    .map((t) => ({ id: t.id, shape: t.shape, untilRound: t.untilRound }));
}
/** Active «След» zones containing the actor now. */
export function trailsAt(b: Battle, id: ActorId, state = getEngine(b)) {
  const round = state.wounds.combat.session.roundNumber;
  const p = posOf(b, id);
  return (state.trails ?? []).filter(
    (t) => round >= t.fromRound && round <= t.untilRound && insideTrail(t, p),
  );
}
/** «След»: half the profile damage, torso, through armour (ruling 149). */
function trailDamage(
  b: Battle,
  state: EngineState,
  id: ActorId,
  rng: DiceSource,
  logs: unknown[],
  list: readonly Trail[] = trailsAt(b, id, state),
) {
  for (const t of list) {
    if (state.wounds.actors[id]?.life.status === 'DEAD') return;
    const weapon = state.wounds.combat.weapons[t.weapon];
    if (!weapon) continue;
    const template = weapon.template.profile;
    const command: AttackCommand = {
      id: `${t.id}:${state.wounds.combat.session.turnsStarted}:${id}`,
      actor: t.shooter,
      target: id,
      weapon: t.weapon,
      targetActivity: 'REST',
    };
    setPhase('damage');
    const roll = damageRoll(
      damageExpression(b, t.weapon, template),
      rng,
      context(state.wounds.combat, t.shooter),
    ).result;
    const src = { kind: 'weapon-property', id: 'Свойства оружия: След' };
    const hit: DamageInput = {
      hitId: command.id,
      attackId: t.id,
      attacker: ref(t.shooter),
      target: ref(id),
      location: 'Torso',
      profile: template.damage,
      penetration: template.penetration,
      transformations: [],
      tags: ['trail'],
      context: context(state.wounds.combat, t.shooter, id),
      provenance: [{ source: src, reason: 'Зона следа' }],
    };
    // Profile damage only: the weapon's other properties act on the hit itself (ruling 149).
    const r = resolveHit(b, state, command, hit, { ...t.info, traits: [] }, rng, logs, roll, {
      halvings: 1,
      extraTraits: [],
      keepPenetration: true,
    });
    logs.push({ type: 'trail', actor: id, trail: t.id, finalDamage: r.finalDamage });
  }
}
/**
 * Throwing (ruling 154): an НС test, no range penalties up to the maximum 10 × бСЛ; one item
 * and 1 ОД. A hit lands on the point aimed at (a cell or a character), a miss scatters by the
 * scheme in metres. «Взрыв» / «Локальный взрыв» blast there, «Дымовое» leaves a cloud.
 */
function throwResolve(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  info: Parameters<typeof resolveHit>[4],
  ctx: ResolutionContext,
  rng: DiceSource,
  logs: unknown[],
) {
  const combat = state.wounds.combat;
  const weapon = combat.weapons[command.weapon]!;
  const container = weapon.loadedContainerId
    ? combat.containers[weapon.loadedContainerId]
    : undefined;
  if (!container || container.currentRounds < 1) throw new Error('Больше нечего бросать');
  const turn = combat.session.turn!;
  if (turn.od < 1) throw new Error('Нужен 1 ОД');
  if (turn.flags.some((f) => f.startsWith('attack:'))) throw new Error('Атака в этот ход уже была');
  const from = posOf(b, command.actor);
  const aim = command.at ?? posOf(b, command.target);
  const max = weapon.template.profile.optimalRange;
  const d = Math.hypot(aim.x - from.x, aim.y - from.y);
  if (d > max + 1e-9) throw new Error(`Не добросить: максимум ${max} м (10 × бСЛ)`);
  const c = combatant(b, command.actor).character;
  const check = resolveCheck(
    { baseValue: c.characteristics.НС.value, finalSuper: c.characteristics.НС.super, context: ctx },
    rng,
  ).result;
  state.wounds = {
    ...state.wounds,
    combat: {
      ...combat,
      session: {
        ...combat.session,
        turn: { ...turn, od: turn.od - 1, flags: [...turn.flags, `attack:${command.id}`] },
      },
      containers: {
        ...combat.containers,
        [container.id]: { ...container, currentRounds: container.currentRounds - 1 },
      },
    },
  };
  logs.push({ type: 'throw', check });
  const hit = check.outcome === 'success';
  const blastX = info.traits.find((t) => t.name === 'Взрыв')?.value;
  const localX = info.traits.find((t) => t.name === 'Локальный взрыв')?.value;
  const smokeX = info.traits.find((t) => t.name === 'Дымовое')?.value;
  let landed = hit ? { ...aim } : null;
  let blasts: unknown = null;
  if (blastX || localX) {
    const r = resolveBlasts(
      b,
      state,
      command,
      { ...info, degrees: check.totalDegrees },
      hit ? 1 : 0,
      blastX ? { radius: blastX, local: false } : { radius: localX!, local: true },
      rng,
      logs,
      aim,
    ) as { at: { x: number; y: number } }[];
    blasts = r;
    landed = r[0]?.at ?? null;
  } else if (!hit) landed = scatterPoint(b, from, aim, info.weaponClass, rng).at;
  // No blast: a hit on a character acts on it alone (Болас); on a cell — nothing to hit.
  let struck: unknown = null;
  if (!blastX && !localX && hit && !command.at && command.target !== command.actor) {
    const template = weapon.template.profile;
    const src = { kind: 'weapon', id: command.weapon };
    const roll = damageRoll(
      damageExpression(b, command.weapon, template),
      rng,
      context(state.wounds.combat, command.actor),
    ).result;
    struck = {
      actor: command.target,
      ...resolveHit(
        b,
        state,
        command,
        {
          hitId: `${command.id}:throw`,
          attackId: command.id,
          attacker: ref(command.actor),
          target: ref(command.target),
          // The part hit by the inverted НС roll («Частичное опутывание» needs it).
          location: resolveHitLocations(check.rawRoll, 1, rng)[0]!.location,
          profile: template.damage,
          penetration: template.penetration,
          transformations: [],
          tags: ['thrown'],
          context: context(state.wounds.combat, command.actor, command.target),
          provenance: [{ source: src, reason: 'Бросок' }],
        },
        { ...info, degrees: check.totalDegrees },
        rng,
        logs,
        roll,
      ),
    };
  }
  // «Тушит пламя» (ruling 163): burning and fire «След» zones within the blast are put out.
  let extinguished: unknown = null;
  const arsenal = weaponOf(b, command.weapon)?.arsenal;
  if (landed && blastX && arsenal?.properties.some((p) => /тушит пламя/i.test(p.raw))) {
    const at = landed;
    const burning = Object.keys(state.burning ?? {}).filter((id) => {
      const p = posOf(b, id);
      return Math.hypot(p.x - at.x, p.y - at.y) <= blastX + 1e-9;
    });
    const rest = { ...state.burning };
    for (const id of burning) delete rest[id];
    state.burning = rest;
    const touches = (t: Trail) => {
      if (t.shape.kind === 'circle')
        return Math.hypot(t.shape.x - at.x, t.shape.y - at.y) <= t.shape.r + blastX;
      const sh = t.shape;
      for (let d = 0; d <= sh.range; d += 0.5)
        for (const a of [-Math.PI / 8, 0, Math.PI / 8]) {
          const x = sh.x + d * Math.cos(sh.heading + a),
            y = sh.y + d * Math.sin(sh.heading + a);
          if (Math.hypot(x - at.x, y - at.y) <= blastX) return true;
        }
      return false;
    };
    const fires = (state.trails ?? []).filter(
      (t) => hasTrait(t.info.traits, 'Огненное') && touches(t),
    );
    state.trails = (state.trails ?? []).filter((t) => !fires.includes(t));
    extinguished = { burning, trails: fires.length };
  }
  const smoke = smokeX && landed ? addSmoke(state, command, landed, smokeX, rng) : null;
  return {
    check,
    hit,
    aim,
    landed,
    ...(blasts ? { blasts } : {}),
    ...(struck ? { struck } : {}),
    ...(extinguished ? { extinguished } : {}),
    ...(smoke ? { smoke } : {}),
  };
}
/** «Дымовое (Х)»: a cloud of radius Х for к10+10 rounds (ruling 146). */
function addSmoke(
  state: EngineState,
  command: AttackCommand,
  at: { x: number; y: number },
  radius: number,
  rng: DiceSource,
) {
  const rounds = rollDie(10, rng).value + 10;
  const round = state.wounds.combat.session.roundNumber;
  state.smokes = [
    ...(state.smokes ?? []),
    { id: `${command.id}:smoke`, x: at.x, y: at.y, r: radius, untilRound: round + rounds },
  ];
  return { at, radius, rounds };
}
/** A miss: the point scatters by the scheme (ruling 144). */
function scatterPoint(
  b: Battle,
  from: { x: number; y: number },
  aim: { x: number; y: number },
  weaponClass: string,
  rng: DiceSource,
) {
  const dir = rollDie(10, rng).value;
  const distance = rollDie(10, rng).value * (['ТО', 'СТ'].includes(weaponClass) ? 5 : 1);
  const len = Math.hypot(aim.x - from.x, aim.y - from.y) || 1;
  const fwd = { x: (aim.x - from.x) / len, y: (aim.y - from.y) / len };
  const left = { x: fwd.y, y: -fwd.x };
  const [f, l] = SCATTER[dir]!;
  const v = { x: fwd.x * f + left.x * l, y: fwd.y * f + left.y * l };
  const n = Math.hypot(v.x, v.y);
  return {
    at: {
      x: Math.min(b.map.cols, Math.max(0, aim.x + (v.x / n) * distance)),
      y: Math.min(b.map.rows, Math.max(0, aim.y + (v.y / n) * distance)),
    },
    dir,
    distance,
  };
}
/**
 * Rounds in each spare magazine of the weapon (ruling 156); null — spares are not tracked.
 */
export function sparesOf(b: Battle, state: EngineState, weaponId: string): number[] | null {
  if (state.spares?.[weaponId]) return state.spares[weaponId]!;
  const w = weaponOf(b, weaponId);
  if (!w || w.spares === null || !w.arsenal?.magazine) return null;
  return Array.from({ length: w.spares }, () => w.arsenal!.magazine!);
}
/** Spare magazines of a battle weapon for the UI. */
export const weaponSpares = (b: Battle, weaponId: string) => sparesOf(b, getEngine(b), weaponId);
/** «Неистовый натиск»: the reckless attack that opens the extra attack now, or null. */
export function furiousOpen(b: Battle, id: ActorId) {
  const state = getEngine(b);
  const open = state.furious?.[id];
  const session = state.wounds.combat.session;
  const entry = session.initiativeOrder.find((e) => e.actor.actorId === id);
  return open && open.turn === session.turnsStarted && entry?.reactions.remaining ? open : null;
}
/**
 * «ЭМИ» stage from the к10 (ruling 186): 1–2 nothing (0), 3–4 weak (1), 5–6 serious (2),
 * 7–8 dead zone (3), 9–10 long dead zone (4, acts as 3 and lasts a round longer).
 */
export const emiStage = (roll: number) =>
  roll <= 2 ? 0 : roll <= 4 ? 1 : roll <= 6 ? 2 : roll <= 8 ? 3 : 4;
export const emiStageName = [
  'незначительное',
  'слабый сбой',
  'серьёзный сбой',
  'мёртвая зона',
  'длительная мёртвая зона',
];
/** EMI fields still acting, with the stage of this round: one stage less every round. */
export function activeEmis(b: Battle, state = getEngine(b)) {
  const round = state.wounds.combat.session.roundNumber;
  return (state.emis ?? [])
    .map((f) => ({ ...f, stage: emiStage(f.roll) - (round - f.fromRound) }))
    .filter((f) => f.stage >= 1);
}
/** The strongest EMI effect at a point (several fields do not add up, the highest acts). */
export function emiLevelAt(
  b: Battle,
  state: EngineState,
  p: { x: number; y: number },
  side?: 'a' | 'b',
): number {
  return Math.min(
    3,
    Math.max(
      0,
      ...activeEmis(b, state)
        .filter((f) => Math.hypot(p.x - f.x, p.y - f.y) <= f.r + 1e-9)
        .filter((f) => !side || f.sparesSide !== side)
        .map((f) => f.stage),
    ),
  );
}
/** The EMI stage acting on a character (its position; fields sparing its side skipped). */
export function emiLevelFor(b: Battle, state: EngineState, actor: ActorId): number {
  if (!b.positions[actor]) return 0;
  return emiLevelAt(b, state, posOf(b, actor), b.roster[actor]?.side);
}
/**
 * A weapon EMI disturbs (ruling 186): ranged, not «Примитивное» and not mechanical — mechanical
 * are the firearms of the «Стаб и РПУ» sheet, bows and crossbows.
 */
export function emiSensitive(w: ArsenalWeapon, traits: readonly WeaponTraitReference[]) {
  if (hasTrait(traits, 'Примитивное') || isBow(w)) return false;
  if (w.sheet === 'Стаб и РПУ' || w.sheet === 'ХТХ и примитив' || w.sheet === 'Взрывчатка')
    return false;
  return weaponKind(w) === 'ranged';
}
/** «Машина (Х)» in the character's traits (its rating, or 0 without one); null — not a machine. */
export function machineTrait(b: Battle, actor: ActorId): number | null {
  const m = /машина\s*(?:\((\d+)\))?/i.exec(combatant(b, actor).character.traits ?? '');
  return m ? Number(m[1] ?? 0) : null;
}
/**
 * «ЭМИ» on a «Машина (Х)» (ruling 192): as «Шоковое (1)» — a ВН −10 test; a failure stuns for
 * the degrees of failure and adds as many degrees of fatigue.
 */
function machineEmi(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  field: NonNullable<EngineState['emis']>[number],
  rng: DiceSource,
  logs: unknown[],
) {
  for (const id of actorIds(b)) {
    if (!b.positions[id] || machineTrait(b, id) === null) continue;
    if (state.wounds.actors[id]?.life.status !== 'ALIVE') continue;
    if (field.sparesSide && b.roster[id]?.side === field.sparesSide) continue;
    const p = posOf(b, id);
    if (Math.hypot(p.x - field.x, p.y - field.y) > field.r + 1e-9) continue;
    const vn = combatant(b, id).character.characteristics.ВН;
    const gm = { kind: 'weapon-property', id: 'Свойства оружия: ЭМИ — Машина' };
    const check = resolveCheck(
      {
        baseValue: vn.value,
        finalSuper: vn.super,
        context: {
          ...context(state.wounds.combat, id, command.actor),
          modifiers: [
            {
              id: `${command.id}:emi-machine:${id}`,
              value: -10,
              source: gm,
              provenance: { source: gm, reason: 'ЭМИ по Машине: как Шоковое (1)' },
            },
          ],
        },
      },
      rng,
    ).result;
    logs.push({ type: 'emi-machine', actor: id, check });
    if (check.outcome === 'success') continue;
    const degrees = Math.max(1, check.failureDegrees ?? 1);
    const session = applyStunned(state.wounds.combat.session, {
      id: `${command.id}:emi-machine:${id}`,
      actor: ref(id),
      source: gm,
      provenance: { source: gm, reason: 'ЭМИ по Машине: провал теста ВН' },
      durationRounds: degrees,
    }).result;
    const runtime = state.wounds.combat.actors[id]!;
    state.wounds = {
      ...state.wounds,
      combat: {
        ...state.wounds.combat,
        session,
        actors: {
          ...state.wounds.combat.actors,
          [id]: { ...runtime, fatigue: runtime.fatigue + degrees },
        },
      },
    };
  }
}
/** A «Био-Резонатор» in someone's hands within 5 m of the character (ruling 197). */
export function bioResonance(b: Battle, state: EngineState, actor: ActorId): boolean {
  const p = posOf(b, actor);
  return battleWeapons(b).some((w) => {
    if (!w.combat.some((e) => e.kind === 'bio-resonator')) return false;
    if (!weaponInHandState(state, w.id) || !b.positions[w.owner]) return false;
    const q = posOf(b, w.owner);
    return Math.hypot(p.x - q.x, p.y - q.y) <= 5 + 1e-9;
  });
}
/** The character wears power armour (an Arsenal item of the «Силовая броня» sheet). */
export function powerArmoured(b: Battle, actor: ActorId): boolean {
  return combatant(b, actor).character.armourItems.some(
    (i) => !!i.ref && armourById(i.ref)?.sheet.trim() === 'Силовая броня',
  );
}
/** «ЭМИ» (ruling 191): a power armour wearer in a field moves with СКР − 3 (at least 0.5). */
export function emiMovement(b: Battle, state: EngineState, actor: ActorId, distance: number) {
  if (!b.positions[actor] || !powerArmoured(b, actor)) return distance;
  if (emiLevelFor(b, state, actor) < 1) return distance;
  const skr = state.wounds.combat.actors[actor]?.movement ?? 0;
  if (skr <= 0) return distance;
  return Number(((distance * Math.max(0.5, skr - 3)) / skr).toFixed(2));
}
/** Smoke clouds still hanging (ruling 146). */
export function activeSmokes(b: Battle, state = getEngine(b)) {
  const round = state.wounds.combat.session.roundNumber;
  return (state.smokes ?? []).filter((s) => round <= s.untilRound);
}
/** Whether the shot is in, from or through smoke (ruling 146): −20 once. */
function smokeOnLine(
  b: Battle,
  state: EngineState,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  return activeSmokes(b, state).some((s) => {
    const dx = to.x - from.x,
      dy = to.y - from.y;
    const len2 = dx * dx + dy * dy;
    const t = len2
      ? Math.max(0, Math.min(1, ((s.x - from.x) * dx + (s.y - from.y) * dy) / len2))
      : 0;
    return Math.hypot(from.x + dx * t - s.x, from.y + dy * t - s.y) <= s.r + 1e-9;
  });
}
/** Scatter scheme (ruling 144): d10 → direction in units of forward / left. */
const SCATTER: Record<number, [number, number]> = {
  1: [1, 1],
  2: [1, 0],
  3: [1, -1],
  4: [0, 1],
  5: [0, -1],
  6: [-1, 1],
  7: [-1, 1],
  8: [-1, 0],
  9: [-1, -1],
  10: [-1, -1],
};
/**
 * «Взрыв (Х)» / «Локальный взрыв (Х)» (rulings 143–144): one damage roll per blast; full damage
 * within Х m, every metre beyond Х halves damage and ББ («Локальный» — nothing beyond Х);
 * into the undersuit (sheet, otherwise the GM), consequences by the torso table; the epicentre
 * adds «Калечащее (3)», −1 per metre. Walls between the epicentre and a target shield it. A
 * missed «Взрыв» scatters 2к10 by the scheme (П/ОС — m, ТО/СТ — ×5 m).
 */
function resolveBlasts(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  info: Parameters<typeof resolveHit>[4],
  hitCount: number,
  blast: { radius: number; local: boolean },
  rng: DiceSource,
  logs: unknown[],
  /** Thrown: the point aimed at (a cell or a character). */
  aimAt?: { x: number; y: number },
  /**
   * Shots that missed (ruling 206): each scatters by the scheme on its own — first at the target,
   * then off by direction and distance. Default: one when nothing hit (a single shot).
   */
  misses = hitCount > 0 ? 0 : 1,
) {
  const from = posOf(b, command.actor),
    aim = aimAt ?? posOf(b, command.target);
  const points: { x: number; y: number; scatter?: { dir: number; distance: number } }[] = [];
  for (let i = 0; i < hitCount; i++) points.push({ ...aim });
  // «Локальный взрыв» does not scatter (its property): its misses land nowhere.
  if (!blast.local)
    for (let i = 0; i < misses; i++) {
      const s = scatterPoint(b, from, aim, info.weaponClass, rng);
      points.push({ ...s.at, scatter: { dir: s.dir, distance: s.distance } });
    }
  const combat = state.wounds.combat;
  const template = combat.weapons[command.weapon]!.template.profile;
  const out: unknown[] = [];
  for (const [k, at] of points.entries()) {
    setPhase('damage');
    const roll = damageRoll(
      damageExpression(b, command.weapon, template),
      rng,
      context(combat, command.actor),
    ).result;
    setPhase('attack');
    const targets: unknown[] = [];
    for (const id of actorIds(b)) {
      if (state.wounds.actors[id]?.life.status === 'DEAD') continue;
      const p = posOf(b, id);
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      const beyond = Math.max(0, Math.ceil(d - blast.radius - 1e-9));
      if (blast.local ? d > blast.radius + 1e-9 : beyond > 8) continue;
      if (d > 0 && sightLine(at, p, sceneGeometry(b)).blocker) continue;
      if (zoneDodge(b, state, command, id, 'blast', rng, logs)) {
        targets.push({ actor: id, avoided: true });
        continue;
      }
      const c = combatant(b, id).character;
      const ob =
        c.undersuit.torso ??
        ask(command, {
          key: `blast-ob:${id}`,
          text: `«Взрыв»: ${c.name} — сколько ОБ поддоспешника / сочленений? (решение 143)`,
          min: 0,
          max: 99,
        });
      const crippling = Math.max(0, 3 - Math.floor(d));
      const src = { kind: 'weapon-property', id: 'Свойства оружия: Взрыв' };
      const hit: DamageInput = {
        hitId: `${command.id}:blast:${k}:${id}`,
        attackId: command.id,
        attacker: ref(command.actor),
        target: ref(id),
        location: 'Torso',
        profile: template.damage,
        penetration: template.penetration,
        transformations: [],
        tags: ['blast'],
        context: context(state.wounds.combat, command.actor, id),
        provenance: [{ source: src, reason: 'Урон по области' }],
      };
      targets.push({
        actor: id,
        avoided: false,
        distance: Number(d.toFixed(1)),
        ...resolveHit(
          b,
          state,
          { ...command, target: id },
          hit,
          { ...info, distance: d },
          rng,
          logs,
          roll,
          {
            ob,
            halvings: blast.local ? 0 : beyond,
            extraTraits: crippling ? [{ name: 'Калечащее', value: crippling }] : [],
          },
        ),
      });
    }
    const trail = addTrail(
      state,
      command,
      info,
      { kind: 'circle', x: at.x, y: at.y, r: blast.radius },
      rng,
    );
    out.push({
      at,
      scatter: at.scatter ?? null,
      dice: roll.rolls.map((r) => r.value),
      targets,
      ...(trail ? { trail } : {}),
    });
  }
  return out;
}
/**
 * Leaving an area attack (rulings 143, 145): the GM says whether the target can leave the zone
 * or get behind solid cover within СКР; if so, an Уклонение +0 test (no skill — GM penalty).
 */
function zoneDodge(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  id: ActorId,
  kind: 'spray' | 'blast' | 'arc' | 'vent',
  rng: DiceSource,
  logs: unknown[],
) {
  const name = actorName(b, id);
  const label =
    kind === 'spray'
      ? '«Спрей»'
      : kind === 'arc'
        ? '«Дуга»'
        : kind === 'vent'
          ? 'Сброс хладагента'
          : '«Взрыв»';
  if (state.partial?.[id]?.zone === 'torso') return false; // no dodging (ruling 161)
  const canLeave =
    ask(command, {
      key: `${kind}:${id}`,
      text: `${label}: может ли ${name} уйти из зоны или за сплошное укрытие в пределах СКР? (тест Уклонения +0)`,
      options: [
        { label: 'Да — тест Уклонения', value: 1 },
        { label: 'Нет — попадание', value: 0 },
      ],
    }) === 1;
  if (!canLeave) return false;
  const c = combatant(b, id).character;
  const skill = c.skills.find((s) => s.name.toLowerCase() === 'уклонение');
  const bonus =
    skill?.bonus ??
    ask(command, {
      key: `${kind}-untrained:${id}`,
      text: `${name}: нет навыка «Уклонение». Какой штраф к тесту? (решение 49)`,
      min: -60,
      max: 0,
    });
  const src = { kind: 'gm', id: `Уклонение: ${label}` };
  const check = resolveCheck(
    {
      baseValue: suitStat(c, 'ЛВ').value,
      finalSuper: suitStat(c, 'ЛВ').super,
      context: {
        ...context(state.wounds.combat, id, command.actor),
        modifiers: [
          ...(bonus
            ? [
                {
                  id: `${command.id}:${kind}-dodge:${id}`,
                  value: bonus,
                  source: src,
                  provenance: { source: src, reason: skill ? 'навык' : 'штраф ведущего' },
                },
              ]
            : []),
          // «Био-Резонатор» (ruling 197): an organic within 5 m of one held — −10 to ЛВ.
          ...(machineTrait(b, id) === null && bioResonance(b, state, id)
            ? [
                {
                  id: `${command.id}:${kind}-bio:${id}`,
                  value: -10,
                  source: src,
                  provenance: { source: src, reason: 'Био-резонатор рядом' },
                },
              ]
            : []),
        ],
      },
    },
    rng,
  ).result;
  logs.push({ type: `${kind}-dodge`, actor: id, check });
  return check.outcome === 'success';
}
/**
 * «Спрей» (rulings 144–145): a 45° sector on the optimal range towards the chosen target hits
 * everyone in it not behind a wall. Who can leave the zone or get behind solid cover within
 * СКР (the GM says) makes an Уклонение +0 test; a success avoids. One damage roll, torso.
 * 1 ОД and one charge.
 */
function sprayResolve(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  info: Parameters<typeof resolveHit>[4],
  rng: DiceSource,
  logs: unknown[],
) {
  const combat = state.wounds.combat;
  const weapon = combat.weapons[command.weapon]!;
  const container = weapon.loadedContainerId
    ? combat.containers[weapon.loadedContainerId]
    : undefined;
  if (!container || container.currentRounds < 1) throw new Error('Нет зарядов');
  const turn = combat.session.turn!;
  if (turn.od < 1) throw new Error('Нужен 1 ОД');
  if (turn.flags.some((f) => f.startsWith('attack:'))) throw new Error('Атака в этот ход уже была');
  state.wounds = {
    ...state.wounds,
    combat: {
      ...combat,
      session: {
        ...combat.session,
        turn: { ...turn, od: turn.od - 1, flags: [...turn.flags, `attack:${command.id}`] },
      },
      containers: {
        ...combat.containers,
        [container.id]: { ...container, currentRounds: container.currentRounds - 1 },
      },
    },
  };
  const from = posOf(b, command.actor),
    aim = posOf(b, command.target);
  const heading = Math.atan2(aim.y - from.y, aim.x - from.x);
  const range = weapon.template.profile.optimalRange;
  const inside = actorIds(b).filter((id) => {
    if (id === command.actor || state.wounds.actors[id]?.life.status === 'DEAD') return false;
    const p = posOf(b, id);
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d > range + 1e-9 || d === 0) return false;
    let diff = Math.abs(Math.atan2(p.y - from.y, p.x - from.x) - heading);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    if (diff > Math.PI / 8 + 1e-9) return false;
    return !sightLine(from, p, sceneGeometry(b)).blocker;
  });
  setPhase('damage');
  const template = weapon.template.profile;
  const roll = damageRoll(
    damageExpression(b, command.weapon, template),
    rng,
    context(combat, command.actor),
  ).result;
  setPhase('attack');
  const targets: unknown[] = [];
  for (const id of inside) {
    const avoided = zoneDodge(b, state, command, id, 'spray', rng, logs);
    if (avoided) {
      targets.push({ actor: id, avoided: true });
      continue;
    }
    const src = { kind: 'weapon-property', id: 'Свойства оружия: Спрей' };
    const hit: DamageInput = {
      hitId: `${command.id}:spray:${id}`,
      attackId: command.id,
      attacker: ref(command.actor),
      target: ref(id),
      location: 'Torso',
      profile: template.damage,
      penetration: template.penetration,
      transformations: [],
      tags: ['spray'],
      context: context(state.wounds.combat, command.actor, id),
      provenance: [{ source: src, reason: 'Спрей: автоматическое попадание' }],
    };
    const p = posOf(b, id);
    targets.push({
      actor: id,
      avoided: false,
      ...resolveHit(
        b,
        state,
        { ...command, target: id },
        hit,
        { ...info, degrees: 0, distance: Math.hypot(p.x - from.x, p.y - from.y) },
        rng,
        logs,
        roll,
      ),
    });
  }
  // «След» (ruling 149): the cone keeps burning for its rounds.
  const trail = addTrail(
    state,
    command,
    info,
    { kind: 'sector', x: from.x, y: from.y, heading, range },
    rng,
  );
  return { dice: roll.rolls.map((r) => r.value), targets, ...(trail ? { trail } : {}) };
}
/** Called-attack penalties («Бой» A52), to cap the talents that reduce them. */
const CALLED_PENALTY: Record<CalledLocation, number> = {
  Eyes: -50,
  Head: -20,
  'Right Arm': -20,
  'Left Arm': -20,
  Torso: -10,
  'Right Leg': -15,
  'Left Leg': -15,
  'Armor Joints': -40,
};
/** Weapon family for the «Знаток / Мастер …-оружия» talents (Arsenal sheet, «Мельта»). */
function weaponFamily(w: ArsenalWeapon, traits: readonly WeaponTraitReference[]): WeaponFamily {
  if (hasTrait(traits, 'Мельта')) return 'melta';
  return w.sheet === 'Болт'
    ? 'bolt'
    : w.sheet === 'Лаз'
      ? 'las'
      : w.sheet === 'Плазма'
        ? 'plasma'
        : 'other';
}
/**
 * Why «Огненный натиск» to `at` is impossible (ruling 159): the talent, a ranged weapon with a
 * long burst, the target out of melee reach after a run (no free cell next to it within
 * 3 × СКР), the straight path free, at most 3 × СКР, the cell free.
 */
export function fireChargeProblem(
  b: Battle,
  actor: ActorId,
  target: ActorId,
  weapon: WeaponId,
  at: { x: number; y: number },
): string | null {
  if (!canonicalTalents(combatant(b, actor).character.talents).includes('Огненный натиск'))
    return 'Нужен талант «Огненный натиск»';
  const w = weaponOf(b, weapon)?.arsenal ?? null;
  if (!w || weaponProblem(w) || weaponKind(w) !== 'ranged' || !w.rof?.long)
    return 'Огненный натиск — стрелковым оружием с длинной очередью';
  if (chargeDestination(b, actor, target))
    return 'До цели можно добежать — это обычный натиск с ударом';
  const from = posOf(b, actor);
  const skr = getEngine(b).wounds.combat.actors[actor]?.movement ?? 0;
  if (Math.hypot(at.x - from.x, at.y - from.y) > skr * 3 + 1e-9)
    return `Натиск — не дальше 3 × СКР (${skr * 3} м)`;
  const place = placementProblemFor(b, actor, at);
  if (place) return place;
  const wall = sightLineBlocker(from, at, sceneGeometry(b));
  if (wall) return `Путь натиска перекрыт: ${wall.label}`;
  return null;
}
/** «Огненный натиск»: the farthest free cell toward the target within 3 × СКР, or null. */
export function fireChargeDestination(
  b: Battle,
  actor: ActorId,
  target: ActorId,
  weapon: WeaponId,
) {
  const from = posOf(b, actor),
    to = posOf(b, target);
  const skr = getEngine(b).wounds.combat.actors[actor]?.movement ?? 0;
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  for (let d = Math.floor(skr * 3); d >= 1; d--) {
    const at = {
      x: Math.floor(from.x + ((to.x - from.x) / len) * d) + 0.5,
      y: Math.floor(from.y + ((to.y - from.y) / len) * d) + 0.5,
    };
    if (!fireChargeProblem(b, actor, target, weapon, at)) return at;
  }
  return null;
}
/**
 * «Огненный натиск» (ruling 159): 2 ОД in all — the run, then a long burst from the new place
 * with НС+0 (no long-burst penalty). Other attacks go straight to `resolveAttack`.
 */
function resolve(
  state: EngineState,
  b: Battle,
  command: AttackCommand,
  rng: DiceSource,
  logs: unknown[],
) {
  const w = command.charge ? (attackWeapon(b, command.weapon)?.arsenal ?? null) : null;
  if (!command.charge || !w || weaponProblem(w) || weaponKind(w) !== 'ranged')
    return resolveAttack(state, b, command, rng, logs);
  const problem = fireChargeProblem(
    b,
    command.actor,
    command.target,
    command.weapon,
    command.charge,
  );
  if (problem) throw new Error(problem);
  const od = state.wounds.combat.session.turn?.od ?? 0;
  if (od < 2) throw new Error('Огненный натиск — 2 ОД');
  const old = b.positions[command.actor]!;
  b.positions[command.actor] = { ...command.charge };
  try {
    const result = resolveAttack(
      state,
      b,
      { ...command, mode: 'full-auto', fireCharge: true },
      rng,
      logs,
    );
    const session = state.wounds.combat.session;
    state.wounds = {
      ...state.wounds,
      combat: {
        ...state.wounds.combat,
        session: { ...session, turn: { ...session.turn!, od: Math.max(0, od - 2) } },
      },
    };
    return { ...result, fireCharge: true };
  } finally {
    b.positions[command.actor] = old;
  }
}
const blindMissReason = 'Слепота после травмы — автоматический промах (НС).';
// «Раны и лечение» B14, C42:C43. Only standard shooting spends resources on a forced miss.
// HEAD:6/7 persist on the actor, while HEAD:10 expires with the combat round.
function injuryBlind(b: Battle, state: EngineState, actor: ActorId) {
  if (!b.injuryBlindRule) return false;
  const { session } = state.wounds.combat;
  return (
    state.wounds.actors[actor]?.conditions.some((c) => c.type === 'Blind') ||
    session.conditions.some(
      (c) =>
        c.actor.actorId === actor &&
        c.type === 'Blind' &&
        remainingRounds(c, session.roundNumber) > 0,
    )
  );
}

function checkInjurySight(b: Battle, state: EngineState, actor: ActorId) {
  if (injuryBlind(b, state, actor))
    throw new Error(
      `${actorName(b, actor)} ослеплён: тесты НС проваливаются автоматически («Раны и лечение», Слепота)`,
    );
}

function resolveAttack(
  state: EngineState,
  b: Battle,
  command: AttackCommand,
  rng: DiceSource,
  logs: unknown[],
) {
  combatant(b, command.actor);
  combatant(b, command.target);
  if (command.actor === command.target && !command.at) throw new Error('Неверные участники атаки');
  // The overwatch shot fires exactly what was chosen when declaring (ruling 210 for
  // «Маг-ускорение»): the stored fire mode and power; nothing is substituted. Without a stored
  // power (no module, older replays) the shot goes as before.
  const watchPower = command.overwatch ? state.watch?.[command.actor]?.power : undefined;
  if (watchPower !== undefined) {
    const ov = state.wounds.combat.actors[command.actor]?.overwatch;
    if (ov) {
      if (command.weapon !== ov.weaponId)
        throw new Error('Выстрел из дозора — только оружием, выбранным для дозора');
      if (command.mode !== undefined && command.mode !== ov.mode)
        throw new Error(`В дозоре выбран режим огня «${FIRE_MODE_NAME[ov.mode]}»`);
      if (command.power !== undefined && command.power !== watchPower)
        throw new Error(`В дозоре выбран режим мощности «${watchPower}»`);
      command = { ...command, mode: ov.mode, power: watchPower };
    }
  }
  const selected = attackWeapon(b, command.weapon);
  // Bare hands (rulings 138–139): the hands become the melee weapon of this blow.
  const fistsRestore = isFists(command.weapon) ? prepareFists(b, state, command.actor) : null;
  if (!selected || selected.owner !== command.actor)
    throw new Error('Оружие не принадлежит атакующему');
  const problem = weaponProblem(selected.arsenal);
  if (problem) throw new Error(`${selected.name}: ${problem}`);
  // «ЭМИ» (ruling 189): in a serious failure a technological melee weapon fights as the
  // ordinary weapon of its type — its profile and properties for this blow.
  const plain =
    weaponKind(selected.arsenal!) === 'melee' &&
    b.positions[command.actor] &&
    emiLevelFor(b, state, command.actor) >= 2
      ? plainCounterpart(selected.arsenal!)
      : null;
  // Power modes (ruling 197): the mode's profile for this attack; the base one when none chosen
  // (an accelerator has no base — its first mode).
  // «Маг-ускорение» (author, 2026-12-04): «Выкл.» — the build without the module and no
  // charges; a mode needs its own source with charge. Without a choice: the first mode when the
  // source has a shot, else «Выкл.».
  const mag = plain ? undefined : selected.mag;
  if (command.power === MAG_OFF && !mag) throw new Error(`Нет режима мощности «${MAG_OFF}»`);
  const magLeft = mag ? magChargeLeft(state, command.weapon, mag) : 0;
  const magOff = !!mag && (command.power === MAG_OFF || (!command.power && magLeft < mag.cost));
  const modes = selected.powerModes;
  const powerMode = magOff
    ? undefined
    : command.power
      ? modes.find((m) => m.name === command.power)
      : (modes.find((m) => !m.ops.length) ?? modes[0]);
  if (command.power && !magOff && !powerMode)
    throw new Error(`Нет режима мощности «${command.power}»`);
  if (mag && !magOff) {
    const why = magProblem(mag, magLeft, 1);
    if (why) throw new Error(`${selected.name}: ${why}`);
  }
  const moded = magOff
    ? mag!.off
    : !plain && powerMode?.ops.length
      ? applyPowerMode(arsenal, selected.arsenal!, powerMode)
      : null;
  // «Бласт-модуль» (ruling 203): after its shot, while it stays in — worn.
  const worn = !plain && !!state.blastWorn?.[command.weapon];
  const powered = worn
    ? applyPowerMode(arsenal, moded ?? selected.arsenal!, {
        name: 'Износ бласт-модулем',
        ammo: 1,
        ops: [
          { op: 'remove', name: 'Надёжное' },
          { op: 'remove', name: 'Точное' },
          { op: 'add', raw: 'Ненадёжное' },
          { op: 'add', raw: 'Неточное' },
        ],
      })
    : moded;
  const arsenalWeapon = plain ?? powered ?? selected.arsenal!;
  const powerRestore = powered
    ? swapRangedTemplate(state, command.weapon, command.actor, powered)
    : null;
  if (powered)
    logs.push({
      type: 'power-mode',
      weapon: selected.name,
      mode: magOff ? MAG_OFF : powerMode!.name,
    });
  const plainRestore = plain
    ? swapMeleeTemplate(state, command.weapon, command.actor, plain)
    : null;
  if (plain) logs.push({ type: 'emi-plain', weapon: selected.name, as: plain.name });
  if (state.wounds.combat.session.phase === 'ready')
    throw new Error('Бой ещё не начат: нажмите «Начать бой»');
  setPhase('turn');
  begin(state, rng, logs, b);
  setPhase('attack');
  if (command.counter) {
    const opportunity = state.wounds.combat.melee?.counterattacks.find(
      (x) => x.id === command.counter,
    );
    if (
      !opportunity ||
      opportunity.spent ||
      opportunity.actor.actorId !== command.actor ||
      !counterIsFresh(state, opportunity.triggeringResolutionId)
    )
      throw new Error('Права на контратаку нет (контратака — сразу после парирования)');
    if (opportunity.target.actorId !== command.target)
      throw new Error('Контратака — только по тому, кто атаковал');
  } else if (command.palisade) {
    const w = state.pendingWatch;
    if (
      !w ||
      w.kind !== 'palisade' ||
      w.fired ||
      w.watcher !== command.actor ||
      w.actor !== command.target
    )
      throw new Error('Удар частоколом — только по врагу, который бежит на вас натиском');
    state.pendingWatch = { ...w, fired: true };
  } else if (command.overwatch) {
    const w = state.pendingWatch;
    if (!w || w.fired || w.watcher !== command.actor || w.actor !== command.target)
      throw new Error('Выстрел из дозора — только когда враг в секторе начинает действие');
    state.pendingWatch = { ...w, fired: true };
  } else if (state.wounds.combat.session.activeActor?.actorId !== command.actor)
    throw new Error('Сейчас ход другого персонажа');
  // «Неистовый натиск» (ruling 157): the extra attack spends the reaction, not ОД, and is not
  // the turn's attack; the core sees it as an ordinary reckless attack.
  let furiousTurn: NonNullable<CombatSession['turn']> | null = null;
  if (command.furious) {
    const talents = canonicalTalents(combatant(b, command.actor).character.talents);
    const entry = state.wounds.combat.session.initiativeOrder.find(
      (e) => e.actor.actorId === command.actor,
    );
    if (!talents.includes('Неистовый натиск')) throw new Error('Нужен талант «Неистовый натиск»');
    const open = state.furious?.[command.actor];
    if (open?.id !== command.furious || open.turn !== state.wounds.combat.session.turnsStarted)
      throw new Error('Доп. атака — только сразу после успешной безоглядной атаки (решение 157)');
    if (!entry?.reactions.remaining) throw new Error('Реакция уже потрачена');
    if (command.meleeBase !== 'reckless') throw new Error('Доп. атака — тоже безоглядная');
    const turn = state.wounds.combat.session.turn!;
    furiousTurn = turn;
    state.wounds = {
      ...state.wounds,
      combat: {
        ...state.wounds.combat,
        session: {
          ...state.wounds.combat.session,
          turn: {
            ...turn,
            od: Math.max(turn.od, 1),
            flags: turn.flags.filter((f) => !f.startsWith('attack:')),
          },
        },
      },
    };
  }
  if (state.wounds.actors[command.actor]!.life.status !== 'ALIVE')
    throw new ContextRequired('Действия в агонии и после смерти не разрешаются.');
  const from = posOf(b, command.actor)!;
  // «Ураганный натиск» (ruling 158): opposed СЛ against everyone on the way, in order. A loser is
  // knocked down; when the charger loses, the charge ends at that character and strikes it.
  const hurricane: { actor: ActorId; won: boolean; opposed: unknown }[] = [];
  if (
    command.charge &&
    !chargeProblem(b, command.actor, command.target, command.charge) &&
    canonicalTalents(combatant(b, command.actor).character.talents).includes('Ураганный натиск')
  ) {
    const end = command.charge;
    const dx = end.x - from.x,
      dy = end.y - from.y;
    const len2 = dx * dx + dy * dy || 1;
    const onWay = actorIds(b)
      .filter(
        (id) =>
          id !== command.actor &&
          id !== command.target &&
          state.wounds.actors[id]?.life.status === 'ALIVE',
      )
      .map((id) => {
        const p = posOf(b, id);
        const t = ((p.x - from.x) * dx + (p.y - from.y) * dy) / len2;
        const near = Math.hypot(from.x + t * dx - p.x, from.y + t * dy - p.y);
        return { id, t, near };
      })
      .filter((x) => x.t > 0 && x.t <= 1 && x.near <= 0.75)
      .sort((x, y) => x.t - y.t);
    for (const { id } of onWay) {
      const opposed = opposedMeleeCheck(
        state.wounds.combat,
        ref(command.actor),
        ref(id),
        'СЛ',
        context(state.wounds.combat, command.actor, id),
        context(state.wounds.combat, id, command.actor),
        rng,
      ).result;
      const won = opposed.winner?.actorId === command.actor;
      hurricane.push({ actor: id, won, opposed });
      if (won) {
        const runtime = state.wounds.combat.actors[id]!;
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            actors: { ...state.wounds.combat.actors, [id]: { ...runtime, posture: 'prone' } },
          },
        };
        continue;
      }
      const stop = chargeDestination(b, command.actor, id);
      if (!stop) throw new Error('Натиск остановлен, но рядом с целью нет места');
      command = { ...command, target: id, charge: stop };
      break;
    }
  }
  const p = command.charge ?? from,
    q = posOf(b, command.target)!,
    distance = Math.hypot(p.x - q.x, p.y - q.y);
  const chargeDistance = command.charge
    ? Math.hypot(command.charge.x - from.x, command.charge.y - from.y)
    : 0;
  if (command.charge) {
    const problem = command.fireCharge
      ? null
      : chargeProblem(b, command.actor, command.target, command.charge);
    if (problem) throw new Error(problem);
  }
  let ctx = context(state.wounds.combat, command.actor, command.target);
  if (command.modifier !== undefined) {
    if (!Number.isInteger(command.modifier)) throw new Error('Модификатор должен быть целым');
    ctx = {
      ...ctx,
      modifiers: [
        {
          id: `${command.id}:explicit-test-modifier`,
          value: command.modifier,
          source: { kind: 'gm', id: 'local modifier input' },
          provenance: {
            source: { kind: 'gm', id: 'local modifier input' },
            reason: 'Modifier set by the GM',
          },
        },
      ],
    };
  }
  const kind = weaponKind(arsenalWeapon);
  // «БС (Х)» of a bow: with бСЛ below Х the bow cannot be drawn (ruling 164).
  const needSl = arsenalWeapon.properties
    .map((p) => /^БС\s*\((\d+)\)$/.exec(p.raw.trim()))
    .find(Boolean);
  if (needSl && bonusOf(combatant(b, command.actor).character, 'СЛ') < Number(needSl[1]))
    throw new Error(
      `${arsenalWeapon.name}: нужен бСЛ ${needSl[1]} — с меньшим лук не натянуть (решение 164)`,
    );
  const baseTraits = isFists(command.weapon)
    ? (state.wounds.combat.melee?.weapons[command.weapon]?.template.traits ?? []).slice()
    : withTalentTraits(
        impliedTraits(weaponTraits(arsenalWeapon).traits),
        arsenalWeapon,
        combatant(b, command.actor).character,
      );
  // War hammer (ruling 166): the blunt side — the first ББ and «Оглушающее»; the spike — the
  // ББ in brackets and the optional «Калечащее (2)» instead.
  const spikeAlt = command.spike ? arsenalWeapon.penetrationAlt : undefined;
  if (command.spike && (spikeAlt === undefined || kind !== 'melee'))
    throw new Error('Удар клювом — только боевым молотом с двумя ББ (решение 166)');
  // «Опционально» (ruling 173, sheet «Свойства оружия»): one optional property, for the Free Action.
  const optionalTrait = command.optional
    ? weaponTraits(arsenalWeapon).optional.find((t) => t.name === command.optional)
    : undefined;
  if (command.optional && !optionalTrait)
    throw new Error(`У оружия нет опционального свойства «${command.optional}»`);
  if (optionalTrait) {
    const spent = resolveCombatAction(
      state.wounds.combat,
      {
        id: `${command.id}:optional`,
        type: 'free-action',
        actor: ref(command.actor),
        context: context(state.wounds.combat, command.actor),
      },
      noDice,
    ).state;
    state.wounds = { ...state.wounds, combat: spent };
  }
  const traits = [
    ...(spikeAlt !== undefined
      ? [
          ...baseTraits.filter((t) => t.name !== 'Оглушающее'),
          ...weaponTraits(arsenalWeapon).optional.filter((t) => t.name === 'Калечащее'),
        ]
      : baseTraits),
    ...(optionalTrait && !(spikeAlt !== undefined && optionalTrait.name === 'Калечащее')
      ? [optionalTrait]
      : []),
  ];
  // Bare hands against an armed target: −20 to НР; «Кулачный боец» counts as armed (ruling 138).
  if (
    isFists(command.weapon) &&
    !canonicalTalents(combatant(b, command.actor).character.talents).includes('Кулачный боец') &&
    battleWeapons(b, command.target).some((w) => weaponInHandState(state, w.id))
  ) {
    const src = { kind: 'author-ruling', id: 'Решение 138: без оружия против вооружённого' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:unarmed`,
          value: -20,
          source: src,
          provenance: { source: src, reason: 'Безоружный против вооружённого' },
        },
      ],
    };
  }
  if (command.counter && kind !== 'melee')
    throw new Error('Контратака — только оружием ближнего боя');
  // «Раны и лечение»: a blinded character fails НС automatically, НР without «Бой вслепую».
  const conditionsOf = (id: string) =>
    state.wounds.combat.session.conditions.filter(
      (c) =>
        c.actor.actorId === id && remainingRounds(c, state.wounds.combat.session.roundNumber) > 0,
    );
  const automaticMiss =
    kind === 'ranged' &&
    b.injuryBlindRule === 'ns-spend' &&
    !isThrown(arsenalWeapon) &&
    !hasTrait(traits, 'Спрей') &&
    injuryBlind(b, state, command.actor);
  if (kind === 'ranged' && !automaticMiss) checkInjurySight(b, state, command.actor);
  // «Раны и лечение» B11/B13. Round effects and timed wounds have different lifetimes.
  const vulnerableTarget =
    b.vulnerableTargetRule === 'b11-b13' &&
    !command.at &&
    !command.oneShotOf &&
    !command.weapon.endsWith(':os') &&
    [
      ...conditionsOf(command.target),
      ...(state.wounds.actors[command.target]?.conditions ?? []),
    ].some((c) => c.type === 'Helpless' || c.type === 'Unconscious');
  if (conditionsOf(command.actor).some((c) => c.type === 'Blinded')) {
    const blindFighter = canonicalTalents(combatant(b, command.actor).character.talents).includes(
      'Бой вслепую',
    );
    if (kind === 'ranged' || !blindFighter)
      throw new Error(
        `${actorName(b, command.actor)} ослеплён: тесты ${kind === 'ranged' ? 'НС' : 'НР'} проваливаются автоматически («Раны и лечение», Слепота)`,
      );
  }
  // «Проникающее»: a weapon stuck in the attacker's arm — −10 to actions with it (ruling 118).
  if (
    Object.values(state.impaled ?? {}).some(
      (x) => x.target === command.actor && x.location.endsWith(' Arm'),
    )
  ) {
    const src = { kind: 'weapon-property', id: 'Свойства оружия: Проникающее' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:impaled-arm`,
          value: -10,
          source: src,
          provenance: { source: src, reason: 'Оружие в ране руки' },
        },
      ],
    };
  }
  // «Раны и лечение»: attacks on a stunned target get +20.
  const targetStunned =
    conditionsOf(command.target).some((c) => c.type === 'Stunned') ||
    (b.stunnedTargetRule === 'include-wounds' &&
      state.wounds.actors[command.target]?.conditions.some((c) => c.type === 'Stunned'));
  if (targetStunned) {
    const src = { kind: 'canonical', id: 'Раны и лечение: Оглушён — атаки по цели +20' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:target-stunned`,
          value: 20,
          source: src,
          provenance: { source: src, reason: 'Цель оглушена' },
        },
      ],
    };
  }
  // «ЭМИ» (rulings 186, 191): a technological ranged weapon in a field — −10 / −20, a dead zone —
  // no shot; a power armour wearer's attacks — −20. One penalty: the strongest acts.
  {
    const level = emiLevelFor(b, state, command.actor);
    const tech = kind === 'ranged' && emiSensitive(arsenalWeapon, traits);
    if (tech && level >= 3)
      throw new Error('Мёртвая зона ЭМИ: технологическое оружие не работает (решение 186)');
    const weaponPenalty = tech && level >= 1 ? (level === 1 ? -10 : -20) : 0;
    const armourPenalty = level >= 1 && powerArmoured(b, command.actor) ? -20 : 0;
    const value = Math.min(weaponPenalty, armourPenalty);
    if (value < 0) {
      const src = { kind: 'weapon-property', id: 'Свойства оружия: ЭМИ' };
      ctx = {
        ...ctx,
        modifiers: [
          ...ctx.modifiers,
          {
            id: `${command.id}:emi`,
            value,
            source: src,
            provenance: {
              source: src,
              reason:
                armourPenalty <= weaponPenalty
                  ? 'ЭМИ: силовая броня'
                  : `ЭМИ: ${emiStageName[level]}`,
            },
          },
        ],
      };
    }
  }
  // Rulings 174–176: shooting at a target that runs, lies or is in close combat — −20 each.
  if (kind === 'ranged' && !command.at)
    for (const t of rangedTargetPenalties(b, state, command.actor, command.target)) {
      const src = { kind: 'author-ruling', id: `Решение ${t.ruling}: ${t.reason}` };
      ctx = {
        ...ctx,
        modifiers: [
          ...ctx.modifiers,
          {
            id: `${command.id}:${t.key}`,
            value: -20,
            // «Бой» C54: only the target's speed penalty qualifies here.
            ...(b.carefulAimRule && t.key === 'target-running'
              ? { tags: ['careful-aim:target-speed'] }
              : {}),
            source: src,
            provenance: { source: src, reason: t.reason },
          },
        ],
      };
    }
  // Ruling 84: without «Владение оружием» of this kind −30 (the GM decides unclear kinds).
  const weaponKindLabel = weaponKindName(arsenalWeapon);
  const attackerTalents = combatant(b, command.actor).character.talents;
  const attackerTalentsCanon = canonicalTalents(attackerTalents);
  // Talents on the attack test (ruling 122): called-attack penalty reductions, «Знаток
  // Болт-оружия».
  for (const t of talentAttackModifiers({
    talents: attackerTalentsCanon,
    kind,
    family: weaponFamily(arsenalWeapon, traits),
    calledPenalty: command.calledLocation ? CALLED_PENALTY[command.calledLocation] : 0,
  })) {
    const src = { kind: 'talent', id: `Таланты: ${t.talent}` };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:talent:${t.talent}`,
          value: t.value,
          source: src,
          provenance: { source: src, reason: t.talent },
        },
      ],
    };
  }
  const proficient = isFists(command.weapon)
    ? true
    : isExotic(arsenalWeapon)
      ? hasExoticProficiency(attackerTalents, arsenalWeapon)
      : weaponKindLabel
        ? hasProficiency(attackerTalents, weaponKindLabel)
        : ask(command, {
            key: `proficiency:${command.weapon}`,
            text: `${actorName(b, command.actor)}: владеет ли видом оружия «${selected.name}»? (решение 84: без владения −30)`,
            options: [
              { label: 'Владеет', value: 1 },
              { label: 'Не владеет (−30)', value: 0 },
            ],
          }) === 1;
  if (!proficient) {
    const gm = { kind: 'author-ruling', id: 'Решение 84: нет «Владения оружием»' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:no-proficiency`,
          // «Универсальный солдат»: −10 lower.
          value: unfamiliarWeaponPenalty(attackerTalentsCanon, PROFICIENCY_PENALTY),
          source: gm,
          provenance: {
            source: gm,
            reason: `Нет «Владения оружием (${weaponKindLabel ?? selected.name})»`,
          },
        },
      ],
    };
  }
  // Two weapons (rulings 105, 106): both attacks carry the two-weapon flag; a basic ranged
  // weapon is then fired with one hand (−20, «Бой»).
  const dual = Boolean(command.second || command.dualPrimary);
  // «Частичное опутывание» of an arm: one-handed weapons only, no two-weapon attacks (ruling 161).
  if (state.partial?.[command.actor]?.zone === 'arm') {
    if (dual) throw new Error('Рука опутана: бой двумя оружиями невозможен (решение 161)');
    if (!isFists(command.weapon) && twoHandedWeapon(state.wounds.combat, command.weapon))
      throw new Error('Рука опутана: двуручным оружием атаковать нельзя (решение 161)');
  }
  if (dual) {
    const owned = canonicalTalents(combatant(b, command.actor).character.talents);
    const core = kind === 'ranged' ? 'Парное оружие (Стрелковое)' : 'Парное оружие (Рукопашное)';
    const runtime = state.wounds.combat.actors[command.actor]!;
    if (!(runtime.talents ?? []).includes(core) && owned.includes('Парное оружие')) {
      const covers =
        ask(command, {
          key: `dual-talent:${kind}`,
          text: `${actorName(b, command.actor)}: «Парное оружие» без уточнения. Оно для ${kind === 'ranged' ? 'стрельбы (НС)' : 'ближнего боя (НР)'}? (решение 106)`,
          options: [
            { label: 'Да', value: 1 },
            { label: 'Нет', value: 0 },
          ],
        }) === 1;
      if (covers)
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            actors: {
              ...state.wounds.combat.actors,
              [command.actor]: { ...runtime, talents: [...(runtime.talents ?? []), core] },
            },
          },
        };
    }
  }
  // «Офицерское оружие»: no penalties for a pistol together with a melee weapon.
  const pair = command.second ?? command.dualWith;
  const pairArsenal = pair ? weaponOf(b, pair)?.arsenal : null;
  const officer =
    dual &&
    !!pairArsenal &&
    canonicalTalents(combatant(b, command.actor).character.talents).includes('Офицерское оружие') &&
    ((arsenalWeapon.weaponClass === 'П' && weaponKind(pairArsenal) === 'melee') ||
      (pairArsenal.weaponClass === 'П' && kind === 'melee'));
  const officerRestore = state.wounds.combat.actors[command.actor]!.talents;
  if (officer) {
    const runtime = state.wounds.combat.actors[command.actor]!;
    state.wounds = {
      ...state.wounds,
      combat: {
        ...state.wounds.combat,
        actors: {
          ...state.wounds.combat.actors,
          [command.actor]: {
            ...runtime,
            talents: [
              ...(runtime.talents ?? []),
              'Парное оружие (Стрелковое)',
              'Парное оружие (Рукопашное)',
            ],
          },
        },
      },
    };
  }
  const dualRequest: { dualWield?: { primaryId?: string }; oneHanded?: boolean } = dual
    ? {
        dualWield: command.dualPrimary ? { primaryId: command.dualPrimary } : {},
        ...(kind === 'ranged' && arsenalWeapon.weaponClass === 'ОС' ? { oneHanded: true } : {}),
      }
    : {};
  if (command.charge && kind !== 'melee' && !command.fireCharge)
    throw new Error('Натиск — только с оружием ближнего боя');
  // Workshop attachments and pattern in combat (ruling 194).
  const contact =
    (b.shootingMeleeRule === 'own-contact' || b.pistolMeleeRule === 'contact') &&
    kind === 'ranged' &&
    !command.at &&
    !command.oneShotOf &&
    !command.weapon.endsWith(':os') &&
    meleeContact(b, state, command.actor, command.target);
  const pistolMelee =
    contact && b.pistolMeleeRule === 'contact' && arsenalWeapon.weaponClass === 'П';
  const ownMelee = contact && b.shootingMeleeRule === 'own-contact';
  const effects = selected.combat;
  const akkatran = effects.some((e) => e.kind === 'engaged-half');
  // 17 December, 16:11–16:12 Ufa. Independent of «Бой» K64:L64 (third party).
  if (ownMelee) {
    const source = { kind: 'author-ruling', id: '17 декабря: стрельба в ХтХ' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:own-melee`,
          value: akkatran ? -10 : -20,
          source,
          provenance: { source, reason: akkatran ? 'Стрельба в ХтХ (Аккатран)' : 'Стрельба в ХтХ' },
        },
      ],
    };
  }
  let excludePointBlank = false;
  let workshopMods: { key: string; value: number; reason: string }[] = [];
  if (kind === 'ranged' && !command.at) {
    const range = arsenalWeapon.range.meters
      ? resolveRange(Math.max(0.5, distance), arsenalWeapon.range.meters)
      : null;
    excludePointBlank = ownMelee && range?.band === 'point-blank';
    const careful = state.wounds.combat.actors[command.actor]?.aim?.type === 'careful';
    const best = (when: string, sources = effects) =>
      Math.max(0, ...sources.flatMap((e) => (e.kind === 'bs' && e.when === when ? [e.value] : [])));
    const always = best('always', pistolMelee ? (selected.cartridgeCombat ?? []) : effects);
    if (pistolMelee && always)
      workshopMods.push({ key: 'mod-ammo', value: always, reason: 'Боеприпас: НС' });
    if (!pistolMelee && always)
      workshopMods.push({ key: 'mod-bs', value: always, reason: 'Прицел: НС' });
    const hands = best('two-hands');
    if (hands && !dualRequest.oneHanded && !dual)
      workshopMods.push({ key: 'mod-hands', value: hands, reason: 'Приклад/рукоять: обе руки' });
    const close = best('close');
    if (!pistolMelee && close && (range?.band === 'short' || range?.band === 'optimal'))
      workshopMods.push({ key: 'mod-close', value: close, reason: 'Прицел: короткая/оптимальная' });
    const ignoreRange = effects.find(
      (e) => e.kind === 'ignore-range' && (!e.fullAimOnly || careful),
    );
    if (!pistolMelee && ignoreRange && range && range.modifier < 0)
      workshopMods.push({
        key: 'mod-range',
        value: -range.modifier,
        reason: 'Прицел: без штрафа дальности',
      });
    const stock = effects.find((e) => e.kind === 'folding-stock');
    if (stock && state.folded?.[command.weapon])
      workshopMods.push({ key: 'mod-stock', value: stock.folded, reason: 'Приклад сложен' });
    // Only legacy replays halve the third-party penalty for Аккатран.
    if (!b.shootingMeleeRule && akkatran)
      ctx = {
        ...ctx,
        modifiers: ctx.modifiers.map((m) =>
          m.id === `${command.id}:target-engaged` ? { ...m, value: -10 } : m,
        ),
      };
    if (!pistolMelee && effects.some((e) => e.kind === 'ignore-engaged'))
      ctx = {
        ...ctx,
        modifiers: ctx.modifiers.filter((m) => m.id !== `${command.id}:target-engaged`),
      };
    if (!pistolMelee && effects.some((e) => e.kind === 'ignore-speed'))
      ctx = {
        ...ctx,
        modifiers: ctx.modifiers.filter((m) => m.id !== `${command.id}:target-running`),
      };
  }
  if (kind === 'melee')
    workshopMods.push({
      key: 'mod-ws',
      value: effects.reduce((sum, e) => sum + (e.kind === 'ws' ? e.value : 0), 0),
      reason: 'Мастерская: атака оружием',
    });
  // «Размер (Х)» of the weapon («Свойства оружия»): a character whose «Размер» differs by 1 —
  // −30; by 2 or more — cannot use it with bare hands.
  const weaponSize = traits.find((t) => t.name === 'Размер')?.value;
  if (weaponSize !== undefined) {
    const gap = Math.abs((combatant(b, command.actor).character.size ?? 0) - weaponSize);
    if (gap >= 2)
      throw new Error(`«Размер (${weaponSize})»: персонаж не может пользоваться этим оружием`);
    if (gap === 1)
      workshopMods.push({
        key: 'weapon-size',
        value: -30,
        reason: `Размер оружия (${weaponSize})`,
      });
  }
  workshopMods = workshopMods.filter((m) => m.value !== 0);
  if (workshopMods.length) {
    const src = { kind: 'author-ruling', id: 'Решение 194: мастерская оружия' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        ...workshopMods.map((m) => ({
          id: `${command.id}:${m.key}`,
          value: m.value,
          source: src,
          provenance: { source: src, reason: m.reason },
        })),
      ],
    };
  }
  const spareJam =
    effects.some((e) => e.kind === 'no-jam') ||
    (effects.some((e) => e.kind === 'first-jam-ignored') && !state.jamSpared?.[command.weapon]);
  // «Авто-стабилизация» of a power armour (ruling 207): heavy weapons fire as braced.
  const mounted =
    effects.some((e) => e.kind === 'braced') ||
    !!powerSuit(combatant(b, command.actor).character)?.autoStabilised;
  const streak = effects.find((e) => e.kind === 'rmp-streak');
  if (
    streak &&
    state.rmpStreak?.[command.weapon] !== undefined &&
    powerMode?.name !== 'Максимальный'
  )
    throw new Error('Оружие в максимальном режиме РМП: вернуть стандартный режим — тест НС+0');
  const vents = effects.find((e) => e.kind === 'vents');
  const ventReady = !!vents && (state.ventsUsed?.[command.weapon] ?? 0) < vents.charges;
  // «Огненный натиск»: the long burst is tested with НС+0 — the mode penalty is cancelled.
  if (command.fireCharge) {
    const template = state.wounds.combat.weapons[command.weapon]!.template.profile;
    const modePenalty =
      template.modeModifiers?.['full-auto'] ?? (template.classification === 'kinetic' ? -10 : 0);
    if (modePenalty) {
      const src = { kind: 'talent', id: 'Огненный натиск' };
      ctx = {
        ...ctx,
        modifiers: [
          ...ctx.modifiers,
          {
            id: `${command.id}:fire-charge`,
            value: -modePenalty,
            source: src,
            provenance: { source: src, reason: 'Огненный натиск: длинная очередь НС+0' },
          },
        ],
      };
    }
  }
  // Smoke (ruling 146): −20 to a shot in, from or through a cloud.
  if (
    kind === 'ranged' &&
    smokeOnLine(b, state, posOf(b, command.actor), command.at ?? posOf(b, command.target))
  ) {
    const src = { kind: 'canonical', id: 'Бой J63: туман, дым, смог' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:smoke`,
          value: -20,
          source: src,
          provenance: { source: src, reason: 'Дым' },
        },
      ],
    };
  }
  // «Ненависть (Х)»: +10 in melee against a target tagged with a hated faction (ruling 135).
  if (kind === 'melee') {
    const hated = attackerTalentsCanon.flatMap((t) => {
      const m = /^ненависть\s*\((.+)\)$/i.exec(t.trim());
      return m ? m[1]!.split(',').map((x) => x.trim().toLowerCase()) : [];
    });
    const plain = attackerTalentsCanon.some((t) => t.trim().toLowerCase() === 'ненависть');
    const tags = (combatant(b, command.target).character.factions ?? []).map((f) =>
      f.trim().toLowerCase(),
    );
    const hates =
      tags.some((f) => hated.includes(f)) ||
      (plain &&
        ask(command, {
          key: 'hatred',
          text: `${actorName(b, command.actor)}: «Ненависть» без уточнения. ${actorName(b, command.target)} — ненавистный враг? (решение 135)`,
          options: [
            { label: 'Да, +10', value: 1 },
            { label: 'Нет', value: 0 },
          ],
        }) === 1);
    if (hates) {
      const src = { kind: 'talent', id: 'Таланты: Ненависть' };
      ctx = {
        ...ctx,
        modifiers: [
          ...ctx.modifiers,
          {
            id: `${command.id}:talent:Ненависть`,
            value: 10,
            source: src,
            provenance: { source: src, reason: 'Ненавистный враг' },
          },
        ],
      };
    }
  }
  // «Яростный натиск»: the charge gives +30 instead of +20 (ruling 132).
  if (command.charge && attackerTalentsCanon.includes('Яростный натиск')) {
    const src = { kind: 'talent', id: 'Таланты: Яростный натиск' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:talent:Яростный натиск`,
          value: 10,
          source: src,
          provenance: { source: src, reason: 'Натиск +30 вместо +20' },
        },
      ],
    };
  }
  // «Безумный натиск»: against a smaller target an opposed СЛ test (free action); a win gives
  // the target −30 to parry and dodge this attack (ruling 132).
  let frenzyPenalty = 0;
  if (
    command.charge &&
    attackerTalentsCanon.includes('Безумный натиск') &&
    combatant(b, command.target).character.size < combatant(b, command.actor).character.size
  ) {
    const opposed = opposedMeleeCheck(
      state.wounds.combat,
      ref(command.actor),
      ref(command.target),
      'СЛ',
      context(state.wounds.combat, command.actor, command.target),
      context(state.wounds.combat, command.target, command.actor),
      rng,
    );
    logs.push(...opposed.logs);
    if (opposed.result.winner?.actorId === command.actor) frenzyPenalty = -30;
  }
  if (command.doubleShot) {
    const src = { kind: 'talent', id: 'Таланты: Двойной выстрел' };
    ctx = {
      ...ctx,
      modifiers: [
        ...ctx.modifiers,
        {
          id: `${command.id}:talent:Двойной выстрел`,
          value: 20,
          source: src,
          provenance: { source: src, reason: 'Первый выстрел попал' },
        },
      ],
    };
  }
  const family = weaponFamily(arsenalWeapon, traits);
  // «Шквал лазогня»: las bursts get +1 degree if the shooter has not moved this turn.
  const squall =
    kind === 'ranged' &&
    family === 'las' &&
    attackerTalentsCanon.includes('Шквал лазогня') &&
    !state.moves.some(
      (m) => m.actor === command.actor && m.turn === state.wounds.combat.session.turnsStarted,
    )
      ? 1
      : 0;
  // «Знаток Лаз-оружия»: the target's dodge −5 × degrees of the hit, at most −30.
  const lasExpert =
    kind === 'ranged' && family === 'las' && attackerTalentsCanon.includes('Знаток Лаз-оружия');
  let lasPenalty = 0;
  // «Био-Резонатор» (ruling 197): «Деструктор (1)» against organic targets (not «Машина»);
  // «Резонатор»: after an aim, «Деструктор (2)» and the target's ОБ ignored.
  if (kind === 'melee') {
    const organic = machineTrait(b, command.target) === null;
    const aimed = !!state.wounds.combat.actors[command.actor]?.aim;
    const resonance = selected.combat.some((e) => e.kind === 'resonator') && aimed;
    const bio = selected.combat.some((e) => e.kind === 'bio-resonator') && organic;
    const rating = resonance ? 2 : bio ? 1 : 0;
    if (rating) {
      const i = traits.findIndex((t) => t.name === 'Деструктор');
      if (i < 0) traits.push({ name: 'Деструктор', value: rating });
      else if ((traits[i]!.value ?? 0) < rating) traits[i] = { name: 'Деструктор', value: rating };
    }
    if (resonance) {
      state.armourIgnored = command.id;
      logs.push({ type: 'resonator', weapon: selected.name });
    }
  }
  const info = {
    kind,
    traits,
    weaponClass: arsenalWeapon.weaponClass,
    distance,
    // The template's range (talent «Знаток Мельта-оружия» lengthens it, ruling 124).
    optimalRange:
      state.wounds.combat.weapons[command.weapon]?.template.profile.optimalRange ??
      arsenalWeapon.range.meters!,
    family: weaponFamily(arsenalWeapon, traits),
  };
  const hits: DamageInput[] = [];
  let attack: unknown, degrees: number;
  let reaction: unknown = null;
  let suppression: unknown = null;
  let overheat: unknown = null;
  let knockdownDamage: unknown = null;
  let spray: unknown = null;
  let thrown: unknown = null;
  let launcherSmoke: unknown = null;
  let ventHits: unknown = null;
  let flechetteShots: unknown[] | null = null;
  let blasts: unknown = null;
  let stunned: unknown = null;
  // «Перегрев»: the weapon cools down — no shots this round and the next (ruling 137).
  const cooling = state.overheated?.[command.weapon];
  if (cooling !== undefined && state.wounds.combat.session.roundNumber <= cooling + 1)
    throw new Error(`${selected.name} остывает после перегрева (решение 137)`);
  // The target decides its reaction once it is hit: a trial run reads only the attack roll
  // (kept for the real run) to see whether anything hits; then the target is asked.
  let peeked: number | null = null;
  const peekSource: DiceSource = {
    roll(sides) {
      if (peeked === null) {
        peeked = rng.roll(sides);
        return peeked;
      }
      return 1;
    },
  };
  let peekUsed = false;
  const realSource: DiceSource = {
    roll(sides) {
      if (peeked !== null && !peekUsed) {
        peekUsed = true;
        return peeked;
      }
      return rng.roll(sides);
    },
  };
  const askDefense = (
    hit: boolean,
    canParry: boolean,
    key = 'reaction',
  ): 'DECLINE' | 'DODGE' | 'PARRY' => {
    if (command.counter || vulnerableTarget) return 'DECLINE';
    if (command.defense) return command.defense;
    const entry = state.wounds.combat.session.initiativeOrder.find(
      (e) => e.actor.actorId === command.target,
    );
    if (!hit || !entry?.reactions.remaining) return 'DECLINE';
    if (state.wounds.actors[command.target]?.life.status !== 'ALIVE') return 'DECLINE';
    const answer = ask(command, {
      key,
      text: `${actorName(b, command.target)}: по вам попали (${actorName(b, command.actor)}). Ваша реакция?`,
      options: [
        { label: 'Без реакции', value: 0 },
        // «Частичное опутывание» of the torso: no dodging (ruling 161).
        ...(state.partial?.[command.target]?.zone === 'torso'
          ? []
          : [{ label: 'Уклонение', value: 1 }]),
        ...(canParry ? [{ label: 'Парирование', value: 2 }] : []),
      ],
    });
    return answer === 2 ? 'PARRY' : answer === 1 ? 'DODGE' : 'DECLINE';
  };
  const targetParries = () => {
    const melee = state.wounds.combat.melee;
    const wid = melee?.actors[command.target]?.weaponId;
    const w = wid ? melee?.weapons[wid] : undefined;
    return !!w && w.held && w.template.profile.family !== 'natural';
  };
  if (isThrown(arsenalWeapon)) {
    thrown = throwResolve(b, state, command, { ...info, degrees: 0 }, ctx, rng, logs);
  } else if (kind === 'ranged' && hasTrait(traits, 'Спрей')) {
    spray = sprayResolve(b, state, command, { ...info, degrees: 0 }, rng, logs);
  } else if (kind === 'ranged') {
    const mode = command.mode ?? 'single';
    // Ruling 78: a mode fires exactly the weapon's rate (short burst 3 — three shots).
    const rate = fireModes(arsenalWeapon).find((m) => m.mode === mode);
    if (!rate) throw new Error(`${selected.name}: нет режима «${mode}»`);
    const shots = command.calledLocation ? 1 : rate.maxShots;
    // «Маг-ускорение»: every round of the attack needs its charges (author).
    if (mag && !magOff) {
      const why = magProblem(mag, magLeft, shots);
      if (why) throw new Error(`${selected.name}: ${why}`);
    }
    const runRanged = (defense: 'DECLINE' | 'DODGE' | 'PARRY', src: DiceSource) =>
      resolveWoundAwareAction(state.wounds, 'НС', ctx, (combat, context) => {
        const request: Parameters<typeof resolveRangedAttack>[1] = {
          id: command.id,
          type: command.calledLocation ? 'called-attack' : 'ranged-attack',
          ...(vulnerableTarget ? { vulnerableTarget: true } : {}),
          ...(automaticMiss ? { automaticMiss: true } : {}),
          ...(command.calledLocation ? { calledLocation: command.calledLocation } : {}),
          actor: ref(command.actor),
          target: ref(command.target),
          weaponId: command.weapon,
          mode: command.calledLocation ? 'single' : mode,
          ...(powerMode && powerMode.ammo !== 1 ? { ammoPerShot: powerMode.ammo } : {}),
          shotsRequested: shots,
          ...dualRequest,
          // «Модуль одного выстрела» (F53, решение 215): the turn's Free Action with the blow.
          ...(command.oneShotOf ? { oneShotModule: { primaryId: command.oneShotOf } } : {}),
          ...(squall ? { bonusDegrees: squall } : {}),
          // «Знаток Плазменного оружия»: overheat only on 99+ (ruling 137).
          ...(family === 'plasma' && attackerTalentsCanon.includes('Знаток Плазменного оружия')
            ? { overheatFrom: 99 }
            : {}),
          distance,
          ...(spareJam ? { ignoreMalfunction: true } : {}),
          ...(ventReady ? { ignoreOverheat: true } : {}),
          ...(mounted ? { mounted: true } : {}),
          dodgeable: true,
          ...(defense === 'DODGE'
            ? {
                dodge: {
                  id: `${command.id}:dodge`,
                  context: reactionContext(b, state, command, 'Уклонение', [
                    ...(lasPenalty
                      ? [
                          {
                            id: `${command.id}:las-expert`,
                            value: lasPenalty,
                            reason: 'Знаток Лаз-оружия',
                          },
                        ]
                      : []),
                    ...unseenDodge(b, command, selected),
                  ]),
                },
              }
            : {}),
          ...(pistolMelee && arsenalWeapon.properties.some((p) => /^картечь?$/iu.test(p.name))
            ? { meleeBuckshot: true as const }
            : {}),
          context:
            command.oneShotOf || pistolMelee
              ? c32Context(context, pistolMelee)
              : excludePointBlank
                ? excludeRange(context, 'Решение 17 декабря: в ХтХ нет +30 за стрельбу в упор')
                : context,
        };
        // ADR 0007: the attack preview stops here, at the attack's own check, before any roll.
        attackProbe?.('НС', () => prepareRangedAttack(combat, request), automaticMiss);
        return resolveRangedAttack(
          combat,
          request,
          src,
          command.overwatch && state.pendingWatch
            ? {
                actionId: `${state.pendingWatch.actionId}:watch`,
                actor: { actorId: command.target },
                tags: [],
                sectorIds: [combat.actors[command.actor]!.overwatch!.sector.id],
              }
            : undefined,
        );
      });
    const trialRun =
      command.defense && !(lasExpert && command.defense === 'DODGE')
        ? null
        : runRanged('DECLINE', peekSource).resolution.result;
    const trial = command.defense ? null : (trialRun?.hitsGenerated ?? 0) > 0;
    if (lasExpert && trialRun?.check.outcome === 'success')
      lasPenalty = -Math.min(30, 5 * trialRun.check.totalDegrees);
    const defense = askDefense(trial ?? false, false);
    const resolved = runRanged(defense, trialRun ? realSource : rng);
    state.wounds = resolved.state;
    logs.push(resolved.projectionLog, ...resolved.resolution.logs);
    const result = resolved.resolution.result;
    if (result.malfunctionIgnored) state.jamSpared = { ...state.jamSpared, [command.weapon]: true };
    if (mag && !magOff && result.shotsFired > 0) {
      const left = magLeft - result.shotsFired * mag.cost;
      state.magCharge = { ...state.magCharge, [command.weapon]: left };
      logs.push({
        type: 'mag-charge',
        weapon: selected.name,
        spent: result.shotsFired * mag.cost,
        left,
      });
    }
    if (result.overheatIgnored)
      ventHits = ventCone(b, state, command, { ...info, degrees: 0 }, rng, logs);
    // Ammunition effects (ruling 203).
    if (selected.combat.some((e) => e.kind === 'blast-wear') && result.shotsFired > 0)
      state.blastWorn = { ...state.blastWorn, [command.weapon]: true };
    const explosion = selected.combat.find((e) => e.kind === 'weapon-explosion');
    if (
      !automaticMiss &&
      explosion?.kind === 'weapon-explosion' &&
      result.check.rawRoll >= explosion.from
    ) {
      logs.push({ type: 'weapon-explosion', weapon: selected.name });
      const inWeapon = resolveBlasts(
        b,
        state,
        command,
        { ...info, degrees: 0 },
        1,
        { radius: explosion.radius, local: false },
        rng,
        logs,
        posOf(b, command.actor),
      );
      blasts = [...((blasts as unknown[] | null) ?? []), ...inWeapon];
    }
    const annihilation = selected.combat.find((e) => e.kind === 'annihilation');
    if (!automaticMiss && annihilation?.kind === 'annihilation') {
      // Ruling 206: a hit — at the target; a miss scatters by the scheme first.
      const center =
        result.hitsGenerated > 0
          ? posOf(b, command.target)
          : scatterPoint(
              b,
              posOf(b, command.actor),
              posOf(b, command.target),
              info.weaponClass,
              rng,
            ).at;
      ventHits = annihilate(
        b,
        state,
        command,
        annihilation,
        center,
        { ...info, degrees: 0 },
        rng,
        logs,
      );
    }
    // Плазма Астартес (ruling 201): the maximal mode counts shots in a row; at the limit the
    // weapon overheats — jams, throws heat in a 45° cone 3 m long (½ damage), cools a turn.
    if (streak && streak.kind === 'rmp-streak' && powerMode?.name === 'Максимальный') {
      const count = (state.rmpStreak?.[command.weapon] ?? 0) + result.shotsFired;
      if (count >= streak.limit) {
        const rest = { ...state.rmpStreak };
        delete rest[command.weapon];
        state.rmpStreak = rest;
        const w = state.wounds.combat.weapons[command.weapon]!;
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            weapons: { ...state.wounds.combat.weapons, [command.weapon]: { ...w, jammed: true } },
          },
        };
        state.overheated = {
          ...state.overheated,
          [command.weapon]: state.wounds.combat.session.roundNumber,
        };
        logs.push({ type: 'rmp-overheat', weapon: selected.name, shots: count });
        ventHits = ventCone(b, state, command, { ...info, degrees: 0 }, rng, logs, {
          halfAngle: Math.PI / 8,
          reach: 3,
          charge: false,
        });
      } else state.rmpStreak = { ...state.rmpStreak, [command.weapon]: count };
    }
    attack = result;
    degrees = result.check.totalDegrees;
    const blastX = traits.find((t) => t.name === 'Взрыв')?.value;
    const localX = traits.find((t) => t.name === 'Локальный взрыв')?.value;
    // F53 (решение 215, вариант 2): the blow already took the target out (dead) — the module
    // still fires (СД, round, own НС test) but deals no damage: no hits, no blasts.
    const moduleAtDead =
      !!command.oneShotOf && state.wounds.actors[command.target]?.life.status === 'DEAD';
    if (moduleAtDead) logs.push({ type: 'one-shot-target-down', target: command.target });
    else if (!automaticMiss && (blastX || localX) && !result.overheated)
      // «Взрыв» / «Локальный взрыв» (rulings 143–144): hits become blasts around the target;
      // a missed «Взрыв» scatters by the scheme.
      blasts = resolveBlasts(
        b,
        state,
        command,
        { ...info, degrees: result.check.totalDegrees },
        result.hitsGenerated - (result.dodge?.cancelledHits ?? 0),
        blastX ? { radius: blastX, local: false } : { radius: localX!, local: true },
        rng,
        logs,
        undefined,
        // Ruling 206: every shot of a burst that missed scatters on its own.
        Math.max(0, result.shotsFired - result.hitsGenerated),
      );
    else hits.push(...result.hits.map((h) => damageInputFromHit(h)));
    // A smoke grenade from a launcher (ruling 167): the cloud where it lands (hit — at the
    // target, miss — scattered by the scheme).
    const smokeX = traits.find((t) => t.name === 'Дымовое')?.value;
    if (!automaticMiss && smokeX && !result.overheated) {
      const landed =
        (blasts as { at: { x: number; y: number } }[] | null)?.[0]?.at ??
        (result.hitsGenerated > 0
          ? posOf(b, command.target)
          : scatterPoint(
              b,
              posOf(b, command.actor),
              posOf(b, command.target),
              arsenalWeapon.weaponClass,
              rng,
            ).at);
      launcherSmoke = addSmoke(state, command, landed, smokeX, rng);
    }
    if (result.dodge) reaction = result.dodge;
    // Калибракс (ruling 200): «вместо перегрева — промахивается» — a miss, no harm, no cooling.
    if (result.overheated && selected.combat.some((e) => e.kind === 'overheat-miss'))
      logs.push({ type: 'overheat-miss', weapon: selected.name });
    else if (result.overheated) {
      overheat = applyOverheat(b, state, command, arsenalWeapon, rng, logs);
    } else
      suppression = applySuppression(
        b,
        state,
        command,
        arsenalWeapon.weaponClass,
        result,
        rng,
        logs,
      );
  } else if (command.technique === 'knockdown') {
    // «Сбить с ног»: opposed Athletics instead of an НР attack (core «Бой»).
    const r = resolveKnockdown(
      state.wounds.combat,
      {
        id: command.id,
        type: 'melee-attack',
        actor: ref(command.actor),
        origin: 'NORMAL',
        base: 'simple',
        technique: 'knockdown',
        weaponId: command.weapon,
        targets: [{ actor: ref(command.target), distance }],
        context: ctx,
      },
      context(state.wounds.combat, command.target, command.actor),
      rng,
    );
    state.wounds = { ...state.wounds, combat: r.state };
    logs.push(...r.logs);
    attack = r.result.opposed;
    degrees = r.result.opposed.attackerCheck.totalDegrees;
    for (const intent of r.result.intents)
      if (intent.type === 'PrimitiveDamageIntent' && intent.damage)
        knockdownDamage = directDamage(
          b,
          state,
          { ...command, id: `${command.id}:knockdown` },
          intent.damage.expression,
          intent.location ?? 'Torso',
          true,
          rng,
          logs,
        );
  } else {
    const runMelee = (defense: 'DECLINE' | 'DODGE' | 'PARRY', src: DiceSource) => {
      const meleeAvoidance =
        defense === 'DODGE'
          ? {
              id: `${command.id}:dodge`,
              type: 'dodge' as const,
              pool: 'normal' as const,
              context: reactionContext(
                b,
                state,
                command,
                'Уклонение',
                frenzyPenalty
                  ? [
                      {
                        id: `${command.id}:frenzy`,
                        value: frenzyPenalty,
                        reason: 'Безумный натиск',
                      },
                    ]
                  : [],
              ),
            }
          : defense === 'PARRY'
            ? parryRequest(
                b,
                state,
                command,
                traits,
                frenzyPenalty
                  ? [
                      {
                        id: `${command.id}:frenzy`,
                        value: frenzyPenalty,
                        reason: 'Безумный натиск',
                      },
                    ]
                  : [],
              )
            : null;
      return resolveWoundAwareAction(state.wounds, 'НР', ctx, (combat, context) => {
        const request: Parameters<typeof resolveMeleeAttack>[1] = {
          id: command.id,
          type: 'melee-attack',
          actor: ref(command.actor),
          ...(command.counter
            ? { origin: 'COUNTERATTACK' as const, opportunityId: command.counter }
            : command.palisade && state.pendingWatch?.command
              ? {
                  origin: 'PALISADE_TRIGGER' as const,
                  trigger: {
                    id: `${state.pendingWatch.actionId}:palisade`,
                    type: 'palisade' as const,
                    attacker: ref(command.target),
                    target: ref(state.pendingWatch.command.target),
                    allyInBaseContact: state.pendingWatch.command.target !== command.actor,
                    incomingReach: weaponReach(b, state.pendingWatch.command.weapon),
                  },
                }
              : { origin: 'NORMAL' as const }),
          base: command.calledLocation
            ? 'called'
            : command.counter || command.palisade
              ? 'free'
              : command.charge
                ? 'charge'
                : (command.meleeBase ?? 'simple'),
          ...(command.charge ? { movementDistance: chargeDistance } : {}),
          ...(command.calledLocation ? { calledLocation: command.calledLocation } : {}),
          technique: command.technique ?? 'normal',
          weaponId: command.weapon,
          ...(dualRequest.dualWield ? { dualWield: dualRequest.dualWield } : {}),
          targets: [
            {
              actor: ref(command.target),
              distance,
              ...(vulnerableTarget ? { vulnerableTarget: true } : {}),
              ...(meleeAvoidance ? { avoidance: meleeAvoidance } : {}),
            },
          ],
          context,
        };
        attackProbe?.('НР', () => {
          const entry = prepareMeleeAttack(combat, request).prepared[0]!;
          return {
            characteristic: entry.characteristic,
            context: entry.context,
            ...(entry.target.vulnerableTarget
              ? { automaticSuccessDegrees: entry.characteristic.result.finalBonus }
              : {}),
          };
        });
        return resolveMeleeAttack(combat, request, src);
      });
    };
    const trial =
      command.defense || command.counter
        ? null
        : !!runMelee('DECLINE', peekSource).resolution.result.targets[0]?.hit;
    const defense = askDefense(trial ?? false, targetParries());
    let finalDefense = defense;
    let resolved = runMelee(defense, command.defense ? rng : realSource);
    // Rerolls of a failed melee attack (ruling 128): «Мастер клинков» once a round,
    // «Мастер Цепного оружия» with a «Цепное» weapon when the roll is 70+.
    const first = resolved.resolution.result.targets[0]!;
    const rerollBy =
      first.check.outcome === 'success' || command.counter
        ? null
        : hasTrait(traits, 'Цепное') &&
            first.check.rawRoll >= 70 &&
            attackerTalentsCanon.includes('Мастер Цепного оружия')
          ? 'Мастер Цепного оружия'
          : attackerTalentsCanon.includes('Мастер клинков') &&
              state.rerolls?.[`${command.actor}:Мастер клинков`] !==
                state.wounds.combat.session.roundNumber
            ? 'Мастер клинков'
            : null;
    if (rerollBy) {
      if (rerollBy === 'Мастер клинков')
        state.rerolls = {
          ...state.rerolls,
          [`${command.actor}:Мастер клинков`]: state.wounds.combat.session.roundNumber,
        };
      logs.push({ type: 'talent-reroll', talent: rerollBy, failed: first.check });
      // A new attack roll; the target decides its reaction again if the reroll hits.
      let again: number | null = null;
      const peek2: DiceSource = {
        roll(sides) {
          if (again === null) {
            again = rng.roll(sides);
            return again;
          }
          return 1;
        },
      };
      const hit2 = !!runMelee('DECLINE', peek2).resolution.result.targets[0]?.hit;
      const defense2 = askDefense(hit2, targetParries(), 'reaction:reroll');
      finalDefense = defense2;
      let reused = false;
      resolved = runMelee(defense2, {
        roll(sides) {
          if (!reused) {
            reused = true;
            return again!;
          }
          return rng.roll(sides);
        },
      });
    }
    state.wounds = resolved.state;
    logs.push(resolved.projectionLog, ...resolved.resolution.logs);
    const target = resolved.resolution.result.targets[0]!;
    // «Зубья-флешеты» (ruling 197): fired with the blow, or with the target's parry.
    if (command.flechettes) {
      if (!flechettesLeft(b, state, command.weapon))
        throw new Error('Зубья-флешеты: запас на бой исчерпан (2 раза)');
      flechetteShots = [flechetteHit(b, state, command, command.actor, command.target, rng, logs)];
    }
    const parryWeapon = state.wounds.combat.melee?.actors[command.target]?.weaponId;
    if (
      finalDefense === 'PARRY' &&
      parryWeapon &&
      flechettesLeft(b, state, parryWeapon) &&
      ask(command, {
        key: 'flechettes-parry',
        text: `${actorName(b, command.target)}: выпустить зубья-флешеты при парировании? (осталось ${flechettesLeft(b, state, parryWeapon)})`,
        options: [
          { label: 'Да', value: 1 },
          { label: 'Нет', value: 0 },
        ],
      }) === 1
    )
      flechetteShots = [
        ...(flechetteShots ?? []),
        flechetteHit(
          b,
          state,
          { ...command, weapon: parryWeapon },
          command.target,
          command.actor,
          rng,
          logs,
        ),
      ];
    // «Неистовый натиск» (ruling 157): a successful reckless attack opens one extra attack;
    // the extra attack returns the turn's ОД and spends the reaction.
    if (furiousTurn) {
      const session = state.wounds.combat.session;
      state.wounds = {
        ...state.wounds,
        combat: {
          ...state.wounds.combat,
          session: {
            ...session,
            turn: {
              ...session.turn!,
              od: furiousTurn.od,
              flags: [...new Set([...furiousTurn.flags, ...session.turn!.flags])],
              reactions: {
                ...session.turn!.reactions,
                remaining: session.turn!.reactions.remaining - 1,
              },
            },
            initiativeOrder: session.initiativeOrder.map((e) =>
              e.actor.actorId === command.actor
                ? { ...e, reactions: { ...e.reactions, remaining: e.reactions.remaining - 1 } }
                : e,
            ),
          },
        },
      };
    }
    const rest = { ...state.furious };
    delete rest[command.actor];
    state.furious =
      command.meleeBase === 'reckless' &&
      !command.furious &&
      !command.counter &&
      target.hit &&
      canonicalTalents(combatant(b, command.actor).character.talents).includes('Неистовый натиск')
        ? {
            ...rest,
            [command.actor]: {
              id: command.id,
              turn: state.wounds.combat.session.turnsStarted,
              ...(command.modifier !== undefined ? { modifier: command.modifier } : {}),
            },
          }
        : rest;
    attack = target.check;
    degrees = target.check.totalDegrees;
    if (target.hit) {
      const first = damageInputFromHit(target.hit as MeleeHitRecord);
      const count = target.hitCount ?? 1;
      // Several hits (swift / lightning attack): locations as for a burst (ruling 130).
      const locations = count > 1 ? resolveHitLocations(target.hit.rawAttackRoll, count, rng) : [];
      hits.push(first);
      for (let k = 1; k < count; k++)
        hits.push({ ...first, hitId: `${first.hitId}:${k + 1}`, location: locations[k]!.location });
    }
    if (target.avoidance) reaction = target.avoidance;
    // «Оглушение»: no damage; stunned for ½ of the weapon's damage roll, up (ruling 140).
    for (const intent of target.intents)
      if (intent.type === 'StunDurationIntent' && intent.damage) {
        setPhase('damage');
        const e = intent.damage.expression;
        const rolled = Array.from({ length: e.count }, () => rollDie(e.sides, rng).value);
        const rounds = Math.max(1, Math.ceil((rolled.reduce((a, v) => a + v, 0) + e.modifier) / 2));
        setPhase('attack');
        const src = { kind: 'canonical', id: 'Бой: техника «Оглушение»' };
        state.wounds = {
          ...state.wounds,
          combat: {
            ...state.wounds.combat,
            session: applyStunned(state.wounds.combat.session, {
              id: `${command.id}:stun`,
              actor: ref(command.target),
              source: src,
              provenance: { source: src, reason: 'Техника «Оглушение»' },
              durationRounds: rounds,
            }).result,
          },
        };
        stunned = { dice: rolled, rounds };
      }
  }
  if (officer) {
    const runtime = state.wounds.combat.actors[command.actor]!;
    state.wounds = {
      ...state.wounds,
      combat: {
        ...state.wounds.combat,
        actors: {
          ...state.wounds.combat.actors,
          [command.actor]: { ...runtime, talents: officerRestore ?? [] },
        },
      },
    };
  }
  if (fistsRestore) restoreFists(state, command.actor, fistsRestore);
  if (plainRestore) swapBack(state, command.weapon, plainRestore);
  if (powerRestore) swapRangedBack(state, command.weapon, powerRestore);
  if (state.armourIgnored === command.id) delete state.armourIgnored;
  const damage = hits.map((hit) =>
    resolveHit(
      b,
      state,
      command,
      spikeAlt !== undefined
        ? { ...hit, penetration: { ...hit.penetration, value: spikeAlt } }
        : hit,
      { ...info, degrees },
      rng,
      logs,
    ),
  );
  return {
    status: 'RESOLVED',
    attack,
    ...(automaticMiss ? { automaticMiss: blindMissReason } : {}),
    hits: damage,
    reaction: reaction ?? 'declined',
    ...(suppression ? { suppression } : {}),
    ...(overheat ? { overheat } : {}),
    ...(knockdownDamage ? { knockdownDamage } : {}),
    ...(spray ? { spray } : {}),
    ...(thrown ? { thrown } : {}),
    ...(blasts ? { blasts } : {}),
    ...(launcherSmoke ? { smoke: launcherSmoke } : {}),
    ...(ventHits ? { vent: ventHits } : {}),
    ...(flechetteShots ? { flechettes: flechetteShots } : {}),
    ...(stunned ? { stunned } : {}),
    ...(hurricane.length
      ? { hurricane: { path: hurricane, target: command.target, at: command.charge! } }
      : {}),
    ...(command.technique === 'grapple' &&
    state.wounds.combat.melee?.grapples.some(
      (g) => g.controller.actorId === command.actor && g.victim.actorId === command.target,
    )
      ? { grappled: true }
      : {}),
  };
}

/**
 * An attack whose straight line from centre to centre crosses a wall, a closed door or a
 * vision-blocking obstacle is impossible (ruling 142); a line grazing a wall corner is cover.
 */
const RUNNING_TARGET_MODES: readonly MoveMode[] = ['full-move', 'run', 'sprint'];
/**
 * Ranged attack penalties for the target's situation (author rulings 174–176), −20 each and
 * they add up: it ran (full move, charge, run or sprint in its latest own turn — until its
 * next turn starts), it lies, it stands right next to any other living participant (not the
 * shooter); another living participant stands on the line of fire (ruling 184).
 */
export function rangedTargetPenalties(
  b: Battle,
  state: EngineState,
  shooter: ActorId,
  target: ActorId,
): { key: string; reason: string; ruling: number }[] {
  const out: { key: string; reason: string; ruling: number }[] = [];
  const lastTurn = state.turnStarts?.[target];
  if (
    lastTurn !== undefined &&
    state.moves.some(
      (m) => m.actor === target && m.turn === lastTurn && RUNNING_TARGET_MODES.includes(m.mode),
    )
  )
    out.push({ key: 'target-running', reason: 'Цель бежит', ruling: 175 });
  if (state.wounds.combat.actors[target]?.posture === 'prone')
    out.push({ key: 'target-prone', reason: 'Цель лежит', ruling: 174 });
  const box = (id: ActorId) => {
    const p = b.positions[id]!,
      f = fpOf(b, id);
    return {
      l: p.x - f.width / 2,
      r: p.x + f.width / 2,
      t: p.y - f.height / 2,
      d: p.y + f.height / 2,
    };
  };
  const tb = b.positions[target] ? box(target) : null;
  const engaged =
    tb &&
    actorIds(b).some((id) => {
      if (id === target || id === shooter || !b.positions[id]) return false;
      if (state.wounds.actors[id]?.life.status === 'DEAD') return false;
      const o = box(id);
      const gapX = Math.max(o.l - tb.r, tb.l - o.r);
      const gapY = Math.max(o.t - tb.d, tb.t - o.d);
      return gapX <= 1e-6 && gapY <= 1e-6;
    });
  if (engaged)
    out.push({ key: 'target-engaged', reason: 'Цель в ближнем бою с другими', ruling: 176 });
  // Ruling 184: another living participant on the line of fire — −20, no risk to hit them.
  const from = b.positions[shooter],
    to = b.positions[target];
  if (from && to) {
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(len / 0.05));
    const inBox = (o: ReturnType<typeof box>, x: number, y: number) =>
      x > o.l + 0.05 && x < o.r - 0.05 && y > o.t + 0.05 && y < o.d - 0.05;
    const blocked = actorIds(b).some((id) => {
      if (id === target || id === shooter || !b.positions[id]) return false;
      if (state.wounds.actors[id]?.life.status === 'DEAD') return false;
      const o = box(id);
      for (let k = 1; k < steps; k++) {
        const x = from.x + ((to.x - from.x) * k) / steps,
          y = from.y + ((to.y - from.y) * k) / steps;
        if (inBox(o, x, y)) return true;
      }
      return false;
    });
    if (blocked)
      out.push({ key: 'line-of-fire', reason: 'На линии огня другой участник', ruling: 184 });
    // Ruling 185: a shot through an open doorway at more than 45° to it — −20.
    const cross = (
      a: { x: number; y: number },
      c: { x: number; y: number },
      p: { x: number; y: number },
      q: { x: number; y: number },
    ) => {
      const d1x = c.x - a.x,
        d1y = c.y - a.y,
        d2x = q.x - p.x,
        d2y = q.y - p.y;
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-9) return false;
      const t = ((p.x - a.x) * d2y - (p.y - a.y) * d2x) / den;
      const u = ((p.x - a.x) * d1y - (p.y - a.y) * d1x) / den;
      return t > 0 && t < 1 && u >= 0 && u <= 1;
    };
    const slanted = b.map.doors.some((d) => {
      if (!(b.doors[d.id] ?? d.open) || !cross(from, to, d.from, d.to)) return false;
      const horizontal = d.from.y === d.to.y;
      const along = horizontal ? Math.abs(to.y - from.y) : Math.abs(to.x - from.x);
      const angle = (Math.acos(Math.min(1, along / Math.max(len, 1e-9))) * 180) / Math.PI;
      return angle > 45 + 1e-9;
    });
    if (slanted)
      out.push({ key: 'door-angle', reason: 'Сквозь открытую дверь под углом', ruling: 185 });
  }
  return out;
}

/** Active overwatch sectors for the map: watcher, its position and heading (ruling 178). */
export function watchSectors(b: Battle) {
  const state = getEngine(b);
  return actorIds(b).flatMap((id) => {
    const ov = state.wounds.combat.actors[id]?.overwatch;
    if (!ov || !b.positions[id]) return [];
    const p = posOf(b, id);
    return [{ actor: id, x: p.x, y: p.y, heading: ov.sector.headingDegrees }];
  });
}
/** Puts the ordinary weapon's melee profile on the weapon for one blow (ruling 189). */
function swapMeleeTemplate(
  state: EngineState,
  weaponId: WeaponId,
  actor: ActorId,
  plain: ArsenalWeapon,
): MeleeWeaponInstance['template'] | null {
  const melee = state.wounds.combat.melee;
  const w = melee?.weapons[weaponId];
  if (!melee || !w) return null;
  const template = meleeInstance(weaponId, actor, plain).template;
  state.wounds = {
    ...state.wounds,
    combat: {
      ...state.wounds.combat,
      melee: { ...melee, weapons: { ...melee.weapons, [weaponId]: { ...w, template } } },
    },
  };
  return w.template;
}
/** Charge left in a «Маг-ускорение» source (author, 2026-12-04); 0 — none connected. */
function magChargeLeft(
  state: EngineState,
  weaponId: WeaponId,
  mag: NonNullable<BattleWeapon['mag']>,
) {
  return mag.source ? (state.magCharge?.[weaponId] ?? mag.source.capacity) : 0;
}
/** Why the accelerator cannot fire `shots` rounds in a mode; null — it can. */
function magProblem(mag: NonNullable<BattleWeapon['mag']>, left: number, shots: number) {
  if (!mag.source)
    return `к «${MAG}» не подключён источник питания — режимы недоступны, выберите «${MAG_OFF}»`;
  const can = Math.floor(left / mag.cost);
  if (can >= shots) return null;
  return can === 0
    ? `источник «${mag.source.name}» разряжен (${left} зар., нужно ${mag.cost} на выстрел) — выберите «${MAG_OFF}»`
    : `заряда «${mag.source.name}» хватит на ${can} выстр. (${left} зар., ${mag.cost} на выстрел), а нужно ${shots} — выберите «${MAG_OFF}» или меньше выстрелов`;
}
/** The state of a «Маг-ускорение» for the attack form; null — the weapon has none. */
export function magStatus(b: Battle, weaponId: WeaponId) {
  const w = attackWeapon(b, weaponId);
  if (!w?.mag) return null;
  const left = magChargeLeft(getEngine(b), weaponId, w.mag);
  return {
    source: w.mag.source,
    cost: w.mag.cost,
    left,
    shots: Math.floor(left / w.mag.cost),
    problem: (shots: number) => magProblem(w.mag!, left, shots),
  };
}
/** The weapon's profile in a power mode (ruling 197); the base one when the mode is not set. */
export function poweredWeapon(b: Battle, weaponId: WeaponId, power?: string): ArsenalWeapon | null {
  const w = attackWeapon(b, weaponId);
  if (!w?.arsenal) return null;
  // «Маг-ускорение»: «Выкл.» (or no shot left without a choice) — the build without it.
  if (w.mag) {
    const left = magChargeLeft(getEngine(b), weaponId, w.mag);
    if (power === MAG_OFF || (!power && left < w.mag.cost)) return w.mag.off;
  }
  const mode = power
    ? w.powerModes.find((m) => m.name === power)
    : (w.powerModes.find((m) => !m.ops.length) ?? w.powerModes[0]);
  return mode?.ops.length ? applyPowerMode(arsenal, w.arsenal, mode) : w.arsenal;
}
/** Puts a power mode's ranged profile on the weapon for one attack (ruling 197). */
function swapRangedTemplate(
  state: EngineState,
  weaponId: WeaponId,
  actor: ActorId,
  powered: ArsenalWeapon,
) {
  const w = state.wounds.combat.weapons[weaponId];
  if (!w) return null;
  const template = rangedTemplate(weaponId, actor, powered);
  state.wounds = {
    ...state.wounds,
    combat: {
      ...state.wounds.combat,
      weapons: { ...state.wounds.combat.weapons, [weaponId]: { ...w, template } },
    },
  };
  return w.template;
}
function swapRangedBack(
  state: EngineState,
  weaponId: WeaponId,
  template: WeaponInstance['template'],
) {
  const w = state.wounds.combat.weapons[weaponId];
  if (!w) return;
  state.wounds = {
    ...state.wounds,
    combat: {
      ...state.wounds.combat,
      weapons: { ...state.wounds.combat.weapons, [weaponId]: { ...w, template } },
    },
  };
}
/** «Зубья-флешеты» left on the weapon this fight (ruling 197); 0 — none or spent. */
export function flechettesLeft(b: Battle, state: EngineState, weapon: WeaponId): number {
  const e = attackWeapon(b, weapon)?.combat.find((x) => x.kind === 'flechettes');
  return e ? Math.max(0, e.uses - (state.flechettesUsed?.[weapon] ?? 0)) : 0;
}
/** One volley of «Зубья-флешеты»: 2к10 Р ББ 2 «Бритвенно острое», cannot be avoided. */
function flechetteHit(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  from: ActorId,
  to: ActorId,
  rng: DiceSource,
  logs: unknown[],
) {
  state.flechettesUsed = {
    ...state.flechettesUsed,
    [command.weapon]: (state.flechettesUsed?.[command.weapon] ?? 0) + 1,
  };
  const src = { kind: 'attachment', id: 'Дополнения к оружию: Зубья-флешеты' };
  const location = firstHitLocation(Math.min(99, rollDie(100, rng).value));
  const p = posOf(b, from),
    q = posOf(b, to);
  logs.push({ type: 'flechettes', from, to });
  return {
    from,
    to,
    ...resolveHit(
      b,
      state,
      { ...command, id: `${command.id}:flechettes:${to}`, actor: from, target: to },
      {
        hitId: `${command.id}:flechettes:${to}`,
        attackId: command.id,
        attacker: ref(from),
        target: ref(to),
        location,
        profile: { source: src, expression: { count: 2, sides: 10, modifier: 0 } },
        penetration: { source: src, value: 2 },
        transformations: [],
        tags: ['flechettes'],
        context: context(state.wounds.combat, from, to),
        provenance: [{ source: src, reason: 'Зубья-флешеты: без избегания' }],
      },
      {
        kind: 'melee',
        degrees: 0,
        traits: [{ name: 'Бритвенно острое' }],
        weaponClass: 'ББ',
        distance: Math.hypot(p.x - q.x, p.y - q.y),
        optimalRange: 1,
        family: 'other',
      },
      rng,
      logs,
    ),
  };
}
/** The personal force field of a character (ruling 204), when it works now. */
function activeField(b: Battle, state: EngineState, actor: ActorId) {
  const id = b.roster[actor]?.character.forceField;
  const f = id ? arsenal.fields.find((x) => x.id === id) : undefined;
  if (!f) return null;
  const down = state.fieldDown?.[actor];
  if (down !== undefined && state.wounds.combat.session.roundNumber <= down) return null;
  return f.name.trim();
}
/** Other working refractor fields of the same pattern within 5 m (ruling 205). */
function sameFieldPatternNear(b: Battle, state: EngineState, actor: ActorId, pattern: string) {
  if (!b.positions[actor]) return 0;
  const p = posOf(b, actor);
  return actorIds(b).filter((id) => {
    if (id === actor || !b.positions[id]) return false;
    if (state.wounds.actors[id]?.life.status === 'DEAD') return false;
    if (activeField(b, state, id) !== 'Рефрактерное поле') return false;
    if (b.roster[id]?.character.forceFieldPattern !== pattern) return false;
    const q = posOf(b, id);
    return Math.hypot(p.x - q.x, p.y - q.y) <= 5 + 1e-9;
  }).length;
}
function fieldOff(state: EngineState, actor: ActorId, rng: DiceSource) {
  const rounds = rollDie(10, rng).value;
  state.fieldDown = {
    ...state.fieldDown,
    [actor]: state.wounds.combat.session.roundNumber + rounds,
  };
  return rounds;
}
/**
 * Force fields against one hit (ruling 204), before the armour:
 * «Рефрактерное» — damage −(3к10+5); two 1s — the hit ignores it; two 10s — overheat 1к10 rounds.
 * «Силовое поле (персонаж)» — for all within 5 m of the bearer: −(3к10+40); two 1s — half;
 * two 10s — overheat 1к10 rounds. «Ионный щит (личное)» — from the front: ОБ 20 that ББ does not
 * cut; damage over 40 overloads it for 1к10 rounds. «Укрепляющее поле Скватов» — ББ −3 (its +3 ОБ
 * is in the armour). «Конверсионное» (1–50) and «Поле переноса» (1–70) cancel the whole attack.
 */
function forceFieldHit(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  hit: DamageInput,
  total: number,
  rng: DiceSource,
  logs: unknown[],
) {
  const target = hit.target.actorId;
  const notes: string[] = [];
  let penetrationMinus = 0;
  const own = activeField(b, state, target);
  // «СП» of a power armour (ruling 207): «СП (3к10+5)» as a refractor, «СП (35/1)» — −35.
  const suit = powerSuit(combatant(b, target).character);
  const downNow =
    state.fieldDown?.[target] !== undefined &&
    state.wounds.combat.session.roundNumber <= state.fieldDown[target]!;
  if (suit?.field && !own && !downNow) {
    const dice = Array.from(
      { length: suit.field.dice },
      () => rollDie(suit.field!.sides, rng).value,
    );
    const ones = dice.filter((d) => d === 1).length >= 2;
    const tens = dice.filter((d) => d === suit.field!.sides).length >= 2;
    if (ones) notes.push('Поле доспеха: дубль единиц — не сработало');
    else {
      const cut = dice.reduce((a, d) => a + d, 0) + suit.field.plus;
      total = Math.max(0, total - cut);
      notes.push(`Поле доспеха: урон −${cut}`);
      if (tens) notes.push(`Поле доспеха перегрелось на ${fieldOff(state, target, rng)} р.`);
    }
  }
  // «СП (Х/Y)» (ruling 207): −Х; damage above Х overloads the field — gone for Y rounds.
  if (suit?.flatField && !own && !downNow) {
    const over = total > suit.flatField.value;
    total = Math.max(0, total - suit.flatField.value);
    notes.push(`Поле доспеха: урон −${suit.flatField.value}`);
    if (over) {
      state.fieldDown = {
        ...state.fieldDown,
        [target]: state.wounds.combat.session.roundNumber + suit.flatField.overload,
      };
      notes.push(`Поле доспеха перегружено на ${suit.flatField.overload} р.`);
    }
  }
  // Whole-attack fields: one roll per attack and target.
  const key = `${hit.attackId}:${target}`;
  if (own === 'Конверсионное поле' || own === 'Поле переноса') {
    let done = state.fieldAttack?.[key];
    if (!done) {
      const roll = rollDie(100, rng).value;
      const cancelled = roll <= (own === 'Конверсионное поле' ? 50 : 70);
      done = { cancelled };
      state.fieldAttack = { ...state.fieldAttack, [key]: done };
      logs.push({ type: 'force-field', field: own, actor: target, roll, cancelled });
      if (own === 'Конверсионное поле' && roll <= 5) {
        const rounds = ask(command, {
          key: `conversion-overload:${target}`,
          text: `${actorName(b, target)}: перегрузка конверсионного поля (1–5). На сколько раундов? (решает ведущий)`,
          min: 0,
          max: 10,
        });
        state.fieldDown = {
          ...state.fieldDown,
          [target]: state.wounds.combat.session.roundNumber + rounds,
        };
      }
      if (cancelled && own === 'Поле переноса') displace(b, target, rng, logs);
    }
    if (done.cancelled) {
      if (own === 'Конверсионное поле' && total >= 12)
        notes.push('Конверсионное поле: вспышка в атакующего — «Ослепляющее (2)» (решает ведущий)');
      return { total: 0, penetrationMinus, notes: [...notes, `${own}: попадание отменено`] };
    }
  }
  if (own === 'Укрепляющее поле Скватов') {
    penetrationMinus = 3;
    notes.push('Укрепляющее поле Скватов: ББ −3');
  }
  if (own === 'Рефрактерное поле') {
    // Patterns (ruling 205): «Латы скитариев» — 1к10+2; Механикус / Латы — +5 for every
    // generator of the same pattern within 5 m (max +20); Ультима — +1 for every one.
    const pattern = b.roster[target]?.character.forceFieldPattern;
    const dice = (pattern === 'Латы скитариев' ? [1] : [1, 2, 3]).map(() => rollDie(10, rng).value);
    const ones = dice.filter((d) => d === 1).length >= 2;
    const tens = dice.filter((d) => d === 10).length >= 2;
    const nines = pattern === 'Механикус' && dice.filter((d) => d === 9).length >= 2;
    const near = pattern ? sameFieldPatternNear(b, state, target, pattern) : 0;
    const synergy =
      pattern === 'Механикус' || pattern === 'Латы скитариев'
        ? Math.min(20, 5 * near)
        : pattern === 'Ультима'
          ? near
          : 0;
    if (ones) notes.push(`Рефрактерное поле: ${dice.join('+')} — дубль единиц, поле не сработало`);
    else {
      const cut =
        dice.reduce((a, d) => a + d, 0) + (pattern === 'Латы скитариев' ? 2 : 5) + synergy;
      total = Math.max(0, total - cut);
      notes.push(
        `Рефрактерное поле${pattern ? ` (${pattern})` : ''}: урон −${cut}${synergy ? `, из них синергия +${synergy}` : ''}`,
      );
      if (tens || nines)
        notes.push(`Рефрактерное поле перегрелось на ${fieldOff(state, target, rng)} р.`);
    }
  }
  if (own === 'Ионный щит (личное)') {
    const front =
      ask(command, {
        key: `ion-front:${target}`,
        text: `${actorName(b, target)}: атака приходит спереди (ионный щит прикрывает переднюю полусферу)?`,
        options: [
          { label: 'Спереди', value: 1 },
          { label: 'Сбоку или сзади', value: 0 },
        ],
      }) === 1;
    if (front) {
      const over = total > 40;
      total = Math.max(0, total - 20);
      notes.push('Ионный щит: −20 (ББ не действует)');
      if (over) notes.push(`Ионный щит перегружен на ${fieldOff(state, target, rng)} р.`);
    }
  }
  // «Силовое поле (персонаж)» of anyone within 5 m (the bearer too); the strongest one acts.
  const tp = b.positions[target] ? posOf(b, target) : null;
  const bearer = tp
    ? actorIds(b).find((id) => {
        if (activeField(b, state, id) !== 'Силовое поле (персонаж)' || !b.positions[id])
          return false;
        const p = posOf(b, id);
        return Math.hypot(p.x - tp.x, p.y - tp.y) <= 5 + 1e-9;
      })
    : undefined;
  if (bearer) {
    const dice = [1, 2, 3].map(() => rollDie(10, rng).value);
    const cutFull = dice.reduce((a, d) => a + d, 0) + 40;
    const ones = dice.filter((d) => d === 1).length >= 2;
    const tens = dice.filter((d) => d === 10).length >= 2;
    const cut = ones ? Math.floor(cutFull / 2) : cutFull;
    total = Math.max(0, total - cut);
    notes.push(
      `Силовое поле (${actorName(b, bearer)}): урон −${cut}${ones ? ' (дубль единиц — половина)' : ''}`,
    );
    if (tens) notes.push(`Силовое поле перегрелось на ${fieldOff(state, bearer, rng)} р.`);
  }
  if (!notes.length && !penetrationMinus) return null;
  return { total, penetrationMinus, notes };
}
/**
 * «Поле переноса» (ruling 204): the bearer jumps 3к10 m in a random direction onto free ground;
 * a double on the distance dice — vanishes for 1к5 rounds with as many corruption points (the GM
 * keeps them; the token stays). The −1 ОД and −10 to mental actions after the jump are noted.
 */
function displace(b: Battle, actor: ActorId, rng: DiceSource, logs: unknown[]) {
  const dice = [1, 2, 3].map(() => rollDie(10, rng).value);
  const distance = dice.reduce((a, d) => a + d, 0);
  const double = new Set(dice).size < dice.length;
  if (double) {
    const rounds = rollDie(5, rng).value;
    logs.push({ type: 'displace-vanish', actor, rounds, corruption: rounds });
    return;
  }
  const angle = (rollDie(10, rng).value / 10) * 2 * Math.PI;
  const p = posOf(b, actor);
  const aim = {
    x: Math.min(b.map.cols - 0.5, Math.max(0.5, p.x + Math.cos(angle) * distance)),
    y: Math.min(b.map.rows - 0.5, Math.max(0.5, p.y + Math.sin(angle) * distance)),
  };
  const spot = freeSpot(b, fpOf(b, actor), aim);
  if (spot) b.positions[actor] = spot;
  const machine = machineTrait(b, actor) !== null;
  logs.push({ type: 'displace', actor, distance, to: spot ?? p, dazed: !machine });
}
/**
 * «А-болт» (ruling 203): at the target everyone within `kill` m is destroyed, everyone further
 * within `reach` m takes `damage` (into the torso); protecting fields are not counted yet.
 */
function annihilate(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  e: { kill: number; reach: number; damage: { count: number; sides: number; modifier: number } },
  at: { x: number; y: number },
  info: Parameters<typeof resolveHit>[4],
  rng: DiceSource,
  logs: unknown[],
) {
  const src = { kind: 'ammunition', id: 'Болт: А-болт' };
  const out: unknown[] = [];
  for (const id of actorIds(b)) {
    if (state.wounds.actors[id]?.life.status === 'DEAD') continue;
    const p = posOf(b, id);
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d <= e.kill + 1e-9) {
      state.wounds = planDeath(
        state.wounds,
        ref(id),
        0,
        { source: src, reason: 'А-болт: уничтожен' },
        'TORSO',
      ).state;
      out.push({ actor: id, destroyed: true });
    } else if (d <= e.reach + 1e-9)
      out.push({
        actor: id,
        destroyed: false,
        ...resolveHit(
          b,
          state,
          { ...command, id: `${command.id}:a-bolt:${id}`, target: id },
          {
            hitId: `${command.id}:a-bolt:${id}`,
            attackId: command.id,
            attacker: ref(command.actor),
            target: ref(id),
            location: 'Torso',
            profile: { source: src, expression: e.damage },
            penetration: { source: src, value: 0 },
            transformations: [],
            tags: ['a-bolt'],
            context: context(state.wounds.combat, command.actor, id),
            provenance: [{ source: src, reason: 'А-болт: 51–250 м' }],
          },
          { ...info, distance: d },
          rng,
          logs,
        ),
      });
  }
  logs.push({ type: 'a-bolt', at });
  return out;
}
/**
 * «Аварийные клапаны» (ruling 197): the overheat is vented — one charge; the coolant goes out
 * along the barrel, a 30° cone 5 m long: everyone inside takes ½ of the weapon's damage (one
 * roll), a hit location each; dodge allowed.
 */
function ventCone(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  info: Parameters<typeof resolveHit>[4],
  rng: DiceSource,
  logs: unknown[],
  /** The cone: half-angle (rad) and length (m); `charge` — spends a vent charge. */
  cone: { halfAngle: number; reach: number; charge: boolean } = {
    halfAngle: Math.PI / 12,
    reach: 5,
    charge: true,
  },
) {
  if (cone.charge)
    state.ventsUsed = {
      ...state.ventsUsed,
      [command.weapon]: (state.ventsUsed?.[command.weapon] ?? 0) + 1,
    };
  const from = posOf(b, command.actor),
    at = posOf(b, command.target);
  const heading = Math.atan2(at.y - from.y, at.x - from.x);
  const inside = actorIds(b).filter((id) => {
    if (id === command.actor || state.wounds.actors[id]?.life.status === 'DEAD') return false;
    const p = posOf(b, id);
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d === 0 || d > cone.reach + 1e-9) return false;
    let diff = Math.abs(Math.atan2(p.y - from.y, p.x - from.x) - heading);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    return diff <= cone.halfAngle + 1e-9 && !sightLine(from, p, sceneGeometry(b)).blocker;
  });
  const template = state.wounds.combat.weapons[command.weapon]!.template.profile;
  setPhase('damage');
  const roll = damageRoll(
    damageExpression(b, command.weapon, template),
    rng,
    context(state.wounds.combat, command.actor),
  ).result;
  setPhase('attack');
  const src = { kind: 'attachment', id: 'Дополнения к оружию: Аварийные клапаны' };
  const out: unknown[] = [];
  for (const id of inside) {
    const ventCommand = { ...command, id: `${command.id}:vent:${id}`, target: id };
    if (zoneDodge(b, state, ventCommand, id, 'vent', rng, logs)) {
      out.push({ actor: id, avoided: true });
      continue;
    }
    const location = firstHitLocation(Math.min(99, rollDie(100, rng).value));
    const p = posOf(b, id);
    out.push({
      actor: id,
      avoided: false,
      ...resolveHit(
        b,
        state,
        ventCommand,
        {
          hitId: `${command.id}:vent:${id}`,
          attackId: command.id,
          attacker: ref(command.actor),
          target: ref(id),
          location,
          profile: template.damage,
          penetration: template.penetration,
          transformations: [],
          tags: ['vent'],
          context: context(state.wounds.combat, command.actor, id),
          provenance: [{ source: src, reason: 'Сброс хладагента: ½ урона' }],
        },
        { ...info, distance: Math.hypot(p.x - from.x, p.y - from.y) },
        rng,
        logs,
        roll,
        { halvings: 1, keepPenetration: true, extraTraits: [] },
      ),
    });
  }
  logs.push({ type: 'vent', targets: inside });
  return out;
}
function swapBack(
  state: EngineState,
  weaponId: WeaponId,
  template: MeleeWeaponInstance['template'],
) {
  const melee = state.wounds.combat.melee;
  const w = melee?.weapons[weaponId];
  if (!melee || !w) return;
  state.wounds = {
    ...state.wounds,
    combat: {
      ...state.wounds.combat,
      melee: { ...melee, weapons: { ...melee.weapons, [weaponId]: { ...w, template } } },
    },
  };
}
/** «Свободная ладонь» (ruling 181): the weapon is worn on the wrist and takes no hand. */
export function freePalm(b: Battle, weapon: WeaponId): boolean {
  return !!weaponOf(b, weapon)?.arsenal?.properties.some((p) => p.raw === 'Свободная ладонь');
}
/** Marks the actor's weapons as in hand (ranged readied, melee held and readied). */
function setHeld(combat: CombatActionState, ids: readonly WeaponId[]): CombatActionState {
  if (!ids.length) return combat;
  const weapons = { ...combat.weapons };
  for (const id of ids) if (weapons[id]) weapons[id] = { ...weapons[id]!, readied: true };
  const melee = combat.melee;
  if (!melee) return { ...combat, weapons };
  const mw = { ...melee.weapons };
  for (const id of ids)
    if (mw[id]) mw[id] = { ...mw[id]!, held: true, readied: true, dropped: false };
  return { ...combat, weapons, melee: { ...melee, weapons: mw } };
}
/** Melee reach of a weapon in metres (fists — 1 m). */
function weaponReach(b: Battle, weapon: WeaponId): number {
  if (isFists(weapon)) return 1;
  return weaponOf(b, weapon)?.arsenal?.range.meters ?? 1;
}
/**
 * «Частокол» (Core palisade trigger): who may strike the charger first — in the palisade stance,
 * not spent this turn, with a spear, glaive or bayonet in hand that reaches farther than the
 * charger's weapon and reaches its run's end; charged themselves or an ally right next to the
 * charged one.
 */
export function palisadeHolders(
  b: Battle,
  state: EngineState,
  command: AttackCommand,
  exclude: readonly ActorId[] = [],
): ActorId[] {
  const melee = state.wounds.combat.melee;
  if (!melee || !command.charge) return [];
  const targetSide = b.roster[command.target]?.side;
  const end = command.charge;
  const incoming = weaponReach(b, command.weapon);
  return actorIds(b).filter((h) => {
    if (h === command.actor || exclude.includes(h)) return false;
    if (b.roster[h]?.side !== targetSide || state.wounds.actors[h]?.life.status !== 'ALIVE')
      return false;
    const a = melee.actors[h];
    if (!a || a.stance !== 'palisade' || a.palisadeSpent) return false;
    const w = melee.weapons[a.weaponId];
    if (!w || !weaponInHandState(state, w.id)) return false;
    if (!['glaive', 'spear', 'bayonet'].includes(w.template.profile.family)) return false;
    const reach = weaponReach(b, w.id);
    if (reach <= incoming) return false;
    if (h !== command.target) {
      const p = posOf(b, h),
        t = posOf(b, command.target);
      if (Math.max(Math.abs(p.x - t.x), Math.abs(p.y - t.y)) > 1 + 1e-6) return false;
    }
    const p = posOf(b, h);
    return Math.hypot(p.x - end.x, p.y - end.y) <= reach + 1e-6;
  });
}
/** The current melee weapon of an actor (its stance and grip belong to it). */
export function meleeStanceWeapon(b: Battle, id: ActorId): WeaponId {
  return getEngine(b).wounds.combat.melee?.actors[id]?.weaponId ?? `${id}:hands`;
}
/** The stored overwatch of a watcher: weapon, mode, sector (Core state). */
export function getEngineOverwatch(b: Battle, id: ActorId) {
  return getEngine(b).wounds.combat.actors[id]?.overwatch ?? null;
}
/** The overwatch shot owed now, if any (rulings 177–178). */
export function pendingWatch(b: Battle) {
  return getEngine(b).pendingWatch ?? null;
}
export type WatchTrigger = 'move' | 'attack';
const FIRE_MODE_NAME: Record<FireMode, string> = {
  single: 'одиночный',
  'short-burst': 'короткая очередь',
  'full-auto': 'длинная очередь',
};
export const watchTriggerLabel: Record<WatchTrigger, string> = {
  move: 'Враг двигается в секторе',
  attack: 'Враг атакует из сектора',
};
/** The 90° overwatch sector of a watcher (ruling 178: no range limit; walls close it). */
export function inWatchSector(
  b: Battle,
  state: EngineState,
  watcher: ActorId,
  p: { x: number; y: number },
): boolean {
  const ov = state.wounds.combat.actors[watcher]?.overwatch;
  if (!ov) return false;
  const from = posOf(b, watcher);
  if (Math.hypot(p.x - from.x, p.y - from.y) < 1e-6) return false;
  const angle = (Math.atan2(p.y - from.y, p.x - from.x) * 180) / Math.PI;
  const diff = Math.abs(((angle - ov.sector.headingDegrees + 540) % 360) - 180);
  if (diff > ov.sector.widthDegrees / 2 + 1e-9) return false;
  return !sightLine(from, p, sceneGeometry(b)).blocker;
}
/**
 * Watchers whose overwatch fires on `actor` doing `trigger` along `path` (rulings 177–178):
 * an enemy (other side) with an active overwatch on this trigger and a reaction left; the
 * earliest point of the path inside the sector, in path order.
 */
export function watchersFor(
  b: Battle,
  state: EngineState,
  actor: ActorId,
  trigger: WatchTrigger,
  path: { x: number; y: number }[],
  exclude: readonly ActorId[] = [],
): { watcher: ActorId; at: { x: number; y: number }; index: number; along: number }[] {
  const side = b.roster[actor]?.side;
  const hits: { watcher: ActorId; at: { x: number; y: number }; index: number; along: number }[] =
    [];
  for (const w of actorIds(b)) {
    if (w === actor || exclude.includes(w) || b.roster[w]?.side === side) continue;
    if (!state.wounds.combat.actors[w]?.overwatch) continue;
    if (!(state.watch?.[w]?.triggers ?? []).includes(trigger)) continue;
    if (state.wounds.actors[w]?.life.status !== 'ALIVE') continue;
    const entry = state.wounds.combat.session.initiativeOrder.find((e) => e.actor.actorId === w);
    if (!entry || entry.reactions.remaining < 1) continue;
    let along = 0;
    let found: { at: { x: number; y: number }; index: number; along: number } | null = null;
    if (inWatchSector(b, state, w, path[0]!)) found = { at: path[0]!, index: 0, along: 0 };
    for (let i = 1; !found && i < path.length; i++) {
      const a = path[i - 1]!,
        c = path[i]!;
      const len = Math.hypot(c.x - a.x, c.y - a.y);
      const steps = Math.max(1, Math.ceil(len / 0.05));
      for (let k = 1; k <= steps; k++) {
        const p = { x: a.x + ((c.x - a.x) * k) / steps, y: a.y + ((c.y - a.y) * k) / steps };
        if (inWatchSector(b, state, w, p)) {
          // The token stops on the cell of the entry point (ruling 7: tokens end on cells).
          found = {
            at: snapCenter(p, fpOf(b, actor), b.map),
            index: i,
            along: along + (len * k) / steps,
          };
          break;
        }
      }
      along += len;
    }
    if (found) hits.push({ watcher: w, ...found });
  }
  return hits.sort((x, y) => x.along - y.along);
}
/**
 * «Дозор» («Бой» A63; rulings 177–178): 1 ОД, ends the own turn; a 90° sector by heading
 * (degrees, map axes), the weapon in hand and its fire mode, triggers chosen by the player.
 * The UI passes the turn right after (`nextTurn`).
 */
export function declareOverwatch(
  b: Battle,
  command: {
    id: string;
    actor: ActorId;
    weapon: WeaponId;
    mode: FireMode;
    heading: number;
    triggers: WatchTrigger[];
    /**
     * «Маг-ускорение» (ruling 210): its mode or «Выкл.», chosen by the player for the shot.
     * Only for a weapon with the module; omitted — the overwatch as before (older replays).
     */
    power?: string;
  },
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    if (!command.triggers.length) throw new Error('Выберите, на что срабатывает дозор');
    const w = weaponOf(b, command.weapon)?.arsenal ?? null;
    if (!w || weaponProblem(w) || weaponKind(w) !== 'ranged' || isThrown(w))
      throw new Error('Дозор — только стрелковым оружием');
    if (!weaponInHandState(state, command.weapon)) throw new Error('Оружие не в руках');
    const plan = watchPlanFor(b, state, command.weapon, command.mode, command.power);
    if (plan.problem) throw new Error(plan.problem);
    const rate = plan.rate ?? fireModes(w).find((m) => m.mode === command.mode);
    if (!rate) throw new Error(`Нет режима «${command.mode}»`);
    const heading = ((command.heading % 360) + 360) % 360;
    const activated = activateOverwatch(state.wounds.combat, {
      id: command.id,
      type: 'overwatch',
      actor: ref(command.actor),
      sector: { id: `${command.id}:sector`, widthDegrees: 90, headingDegrees: heading },
      trigger: { id: `${command.id}:trigger`, requiresTags: [] },
      selectedAttackType: 'ranged-attack',
      weaponId: command.weapon,
      mode: command.mode,
      shotsRequested: rate.maxShots,
      context: context(state.wounds.combat, command.actor),
    });
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: activated.state };
    next.watch = {
      ...next.watch,
      [command.actor]: {
        triggers: [...command.triggers],
        ...(command.power !== undefined ? { power: command.power } : {}),
      },
    };
    next.committed.push(command.id);
    next.turnEnded = true;
    sync(b, next);
    append(b, 'overwatch', {
      command,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      coreLogs: activated.logs,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'overwatch-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/**
 * The «Маг-ускорение» part of an overwatch (ruling 210): the profile of the chosen power, its
 * fire mode and shots (ruling 78: exactly the rate) and why it cannot fire now. Charges are only
 * checked here, never spent: they go at the shot itself. `rate` null — no module, as before.
 */
function watchPlanFor(
  b: Battle,
  state: EngineState,
  weaponId: WeaponId,
  mode: FireMode,
  power: string | undefined,
): { rate: { mode: FireMode; maxShots: number } | null; problem: string | null } {
  const w = weaponOf(b, weaponId);
  if (power === undefined || !w) return { rate: null, problem: null };
  if (!w.mag) return { rate: null, problem: `Нет режима мощности «${power}»` };
  const off = power === MAG_OFF;
  const mode_ = off ? null : w.powerModes.find((m) => m.name === power);
  if (!off && !mode_) return { rate: null, problem: `Нет режима мощности «${power}»` };
  const profile = off ? w.mag.off : applyPowerMode(arsenal, w.arsenal!, mode_!);
  const rate = fireModes(profile).find((m) => m.mode === mode) ?? null;
  if (!rate)
    return {
      rate: null,
      problem: `«${power}»: нет режима огня «${FIRE_MODE_NAME[mode]}»`,
    };
  if (off) return { rate, problem: null };
  const why = magProblem(w.mag, magChargeLeft(state, weaponId, w.mag), rate.maxShots);
  return { rate, problem: why ? `${w.name}: ${why}` : null };
}
/** The overwatch choice of a watcher for the banner: power, fire mode, shots, why not now. */
export function watchChoice(b: Battle, watcher: ActorId) {
  const state = getEngine(b);
  const ov = state.wounds.combat.actors[watcher]?.overwatch;
  if (!ov) return null;
  const power = state.watch?.[watcher]?.power;
  const plan = watchPlanFor(b, state, ov.weaponId, ov.mode, power);
  return {
    weapon: ov.weaponId,
    mode: ov.mode,
    modeName: FIRE_MODE_NAME[ov.mode],
    shots: plan.rate?.maxShots ?? ov.shotsRequested,
    power: power ?? null,
    problem: plan.problem,
  };
}
/** Can the overwatch be declared with this choice (the form's hint; nothing changes)? */
export function watchProblem(
  b: Battle,
  weaponId: WeaponId,
  mode: FireMode,
  power: string | undefined,
) {
  return watchPlanFor(b, getEngine(b), weaponId, mode, power).problem;
}
/** The watcher passes the shot (rulings 177–178): the enemy's action goes on. */
export function skipOverwatch(b: Battle, command: { watcher: ActorId }) {
  const state = getEngine(b);
  const w = state.pendingWatch;
  if (!w || w.fired || w.watcher !== command.watcher) throw new Error('Дозор не ждёт выстрела');
  const next = structuredClone(state);
  next.pendingWatch = { ...w, fired: true };
  engines.set(b, next);
  append(b, 'watch-skip', { watcher: command.watcher, actor: w.actor, kind: w.kind });
  return { status: 'RESOLVED' as const };
}
// Charge once on the terminal branch, using the current actor after any intervening shot.
function finishWatchedSprint(state: EngineState, source: DiceSource) {
  const w = state.pendingWatch;
  if (!w?.sprintFatigue) return;
  const combat = state.wounds.combat;
  const actor = combat.actors[w.actor]!;
  const updated = {
    ...combat,
    actors: { ...combat.actors, [w.actor]: { ...actor, fatigue: actor.fatigue + w.sprintFatigue } },
  };
  state.wounds = checkSprintFatigue(
    { ...state.wounds, combat: updated },
    ref(w.actor),
    w.sprintFatigue,
    source,
    context(updated, w.actor),
    w.actionId,
  );
}

/**
 * After the overwatch shot the mover goes on from the entry point to the destination if it can
 * (alive, not stunned, not unconscious, still on its feet); another watcher may fire on the
 * rest of the path. `stop` ends the move at the entry point.
 */
export function continueAfterWatch(
  b: Battle,
  command: { actor: ActorId; stop?: boolean },
  source: DiceSource = noDice,
) {
  const state = getEngine(b);
  const w = state.pendingWatch;
  if (!w || w.kind !== 'move' || !w.fired || w.actor !== command.actor)
    throw new Error('Продолжать нечего');
  const next = structuredClone(state);
  const finish = () => {
    const rolls: DiceRoll[] = [];
    finishWatchedSprint(next, {
      roll(sides) {
        const value = source.roll(sides);
        rolls.push({ sides, value });
        return value;
      },
    });
    delete next.pendingWatch;
    engines.set(b, next);
    return w.sprintFatigue ? { fatigueAdded: w.sprintFatigue, rolls } : {};
  };
  const why = incapacity(b, command.actor);
  const prone = state.wounds.combat.actors[command.actor]?.posture === 'prone';
  const alive = state.wounds.actors[command.actor]?.life.status === 'ALIVE';
  if (command.stop || why || prone || !alive || !w.to) {
    const fatigue = finish();
    append(b, 'watch-continue', {
      ...fatigue,
      actor: command.actor,
      stopped: true,
      requested: !!command.stop,
      at: w.at,
    });
    return { status: 'STOPPED' as const };
  }
  const path = [w.at!, ...(w.rest ?? [w.to])];
  const more = watchersFor(b, state, command.actor, 'move', path, w.done)[0];
  if (more) {
    b.positions[command.actor] = more.at;
    next.pendingWatch = {
      ...w,
      watcher: more.watcher,
      at: more.at,
      rest: path.slice(more.index),
      fired: false,
      done: [...w.done, more.watcher],
    };
    engines.set(b, next);
    append(b, 'watch-continue', {
      actor: command.actor,
      stopped: false,
      requested: false,
      at: more.at,
    });
    append(b, 'watch-trigger', { watcher: more.watcher, kind: 'move', actor: command.actor });
    return { status: 'WATCHED' as const, watcher: more.watcher };
  }
  const fatigue = finish();
  b.positions[command.actor] = { ...w.to };
  append(b, 'watch-continue', {
    ...fatigue,
    actor: command.actor,
    stopped: false,
    requested: false,
    at: w.to,
  });
  return { status: 'RESOLVED' as const };
}

export function attackLineProblem(
  b: Battle,
  attacker: ActorId,
  target: ActorId,
  weapon?: WeaponId,
): string | null {
  // «Навесное» (ruling 171): the shot goes over walls and cover.
  const w = weapon ? weaponOf(b, weapon)?.arsenal : null;
  if (w && w.properties.some((p) => p.property === 'Навесное')) return null;
  // Ruling 142: a line that only grazes a wall corner is allowed — the wall is cover.
  const blocker = sightLine(posOf(b, attacker), posOf(b, target), sceneGeometry(b)).blocker;
  return blocker
    ? `Линию атаки перекрывает ${blocker.label} — атаковать сквозь неё нельзя (решение 142; угол стены — укрытие).`
    : null;
}
/** Why the actor cannot act this turn (unconscious, stunned), or null. */
export function incapacity(b: Battle, id: ActorId): string | null {
  const state = getEngine(b);
  const life = state.wounds.actors[id]?.life.status;
  // Ruling 172: after stabilization the character is unconscious; agony — no actions (ruling 83).
  if (life === 'STABILIZED')
    return `${actorName(b, id)} стабилизирован и без сознания — действовать не может.`;
  if (life === 'AGONY') return `${actorName(b, id)} в агонии — действовать не может.`;
  const types = new Set(
    state.wounds.combat.session.conditions.filter((c) => c.actor.actorId === id).map((c) => c.type),
  );
  const why = [
    ...(types.has('Unconscious') ? ['без сознания'] : []),
    ...(types.has('Stunned') ? ['оглушён'] : []),
  ];
  return why.length ? `${actorName(b, id)} ${why.join(' и ')} — действовать не может.` : null;
}
/** Local command envelope is atomic; individual accepted resolvers remain unchanged.
 * A pending command retains its full RNG prefix and stable ID for exact continuation. */
export function attack(b: Battle, command: AttackCommand, source: DiceSource, resume = false) {
  const current = getEngine(b);
  if (
    resume &&
    (!current.pending ||
      !(
        [
          'id',
          'actor',
          'target',
          'weapon',
          'mode',
          'shots',
          'calledLocation',
          'targetActivity',
          'modifier',
          'defense',
          'counter',
          'overwatch',
          'palisade',
          'second',
          'meleeBase',
          'technique',
          'at',
          'oneShot',
        ] as const
      ).every((key) => current.pending!.command[key] === command[key]))
  )
    throw new Error('Pending command differs');
  if (current.pendingTurn) throw new Error('Сначала продолжите pending начала хода');
  if (current.committed.includes(command.id)) throw new Error('Команда уже исполнена');
  if (current.pending && !resume) throw new Error('Сначала продолжите сохранённую pending-команду');
  if (!resume) {
    const line = command.at
      ? null
      : attackLineProblem(b, command.actor, command.target, command.weapon);
    if (line) {
      append(b, 'rejected', {
        command,
        rolls: [],
        reason: line,
        committed: false,
        authorDecisionRequired: true,
      });
      throw new RuleDecisionRequired(line);
    }
  }
  // Overwatch on «the enemy attacks from the sector» (ruling 177): the watcher shoots first.
  if (!resume && !command.overwatch && !command.palisade && !command.counter) {
    const pw = current.pendingWatch;
    if (pw && !pw.fired) throw new Error('Сначала дозорный стреляет или пропускает выстрел');
    const done = pw && pw.kind !== 'move' && pw.actionId === command.id ? pw.done : [];
    // A charger waiting at the end of its run goes back to the start before the charge.
    if (pw?.kind === 'palisade' && pw.actionId === command.id && pw.from)
      b.positions[command.actor] = { ...pw.from };
    const watcher = watchersFor(
      b,
      current,
      command.actor,
      'attack',
      [posOf(b, command.actor)],
      done,
    )[0];
    const holder =
      !watcher && command.charge && !command.fireCharge
        ? palisadeHolders(b, current, command, done)[0]
        : undefined;
    if (holder) {
      const next = structuredClone(current);
      const from = posOf(b, command.actor);
      next.pendingWatch = {
        kind: 'palisade',
        watcher: holder,
        actor: command.actor,
        actionId: command.id,
        command,
        from: { ...from },
        at: { ...command.charge! },
        fired: false,
        done: [...done, holder],
      };
      b.positions[command.actor] = { ...command.charge! };
      engines.set(b, next);
      append(b, 'watch-trigger', { command, watcher: holder, kind: 'palisade' });
      return { status: 'WATCHED' as const, watcher: holder };
    }
    if (watcher) {
      const next = structuredClone(current);
      next.pendingWatch = {
        kind: 'attack',
        watcher: watcher.watcher,
        actor: command.actor,
        actionId: command.id,
        command,
        fired: false,
        done: [...done, watcher.watcher],
      };
      engines.set(b, next);
      append(b, 'watch-trigger', { command, watcher: watcher.watcher, kind: 'attack' });
      return { status: 'WATCHED' as const, watcher: watcher.watcher };
    }
    // The watch for this attack is over: the attack goes on (the state object is the current one).
    if (pw && pw.kind !== 'move' && pw.actionId === command.id) delete current.pendingWatch;
  }
  const prefix = resume ? (current.pending?.prefix ?? []) : [],
    used: DiceRoll[] = [];
  let cursor = 0;
  const purposes: string[] = [];
  let attackTests = 0;
  /** F53: the next d100 of the attack step is the module's own НС test. */
  let moduleTest = false;
  setPhase('attack');
  const rng: DiceSource = {
    roll(sides) {
      const prior = prefix[cursor++];
      if (prior && prior.sides !== sides) throw new Error('Pending dice prefix mismatch');
      const value = prior?.value ?? source.roll(sides);
      used.push({ sides, value });
      // In the attack step the first d100 is the attack test, a later one the target's reaction.
      const moduleRoll = moduleTest && rollPhase === 'attack' && sides === 100;
      if (moduleRoll) moduleTest = false;
      purposes.push(
        moduleRoll
          ? 'тест попадания модуля одного выстрела (НС)'
          : rollPhase === 'attack' && sides === 100 && attackTests++ > 0
            ? 'тест реакции цели (уклонение/парирование)'
            : rollPurpose(rollPhase, sides),
      );
      return value;
    },
  };
  const next = structuredClone(current);
  delete next.pending;
  const logs: unknown[] = [];
  try {
    if (command.second) {
      if (command.second === command.weapon) throw new Error('Выберите второе оружие');
      if (!weaponInHandState(next, command.weapon) || !weaponInHandState(next, command.second))
        throw new Error('Оба оружия должны быть в руках (решение 105)');
    }
    if (command.oneShot) oneShotGate(b, next, command);
    const first = resolve(next, b, command, rng, logs);
    // «Натиск»: the token ends next to the target; the move counts for this turn.
    if (command.charge) {
      // «Ураганный натиск» stopped on the way: the token ends next to that character.
      const end =
        (first as { hurricane?: { at: { x: number; y: number } } }).hurricane?.at ?? command.charge;
      b.positions[command.actor] = { x: end.x, y: end.y };
      next.moves.push({
        turn: next.wounds.combat.session.turnsStarted,
        actor: command.actor,
        mode: 'full-move',
      });
    }
    let result: typeof first & {
      second?: ReturnType<typeof resolve>;
      oneShot?: ReturnType<typeof resolve> & { targetDown?: true };
    } = first;
    if (command.second) {
      // The same target; questions of the second attack have their own keys.
      askScope = 'second:';
      try {
        result = {
          ...first,
          second: resolve(
            next,
            b,
            {
              ...command,
              id: `${command.id}:2`,
              weapon: command.second,
              dualPrimary: command.id,
              dualWith: command.weapon,
              ...(doubleShot(b, command, first) ? { doubleShot: true } : {}),
            },
            rng,
            logs,
          ),
        };
      } finally {
        askScope = '';
      }
    }
    // «Модуль одного выстрела» (F53, решение 215): after the blow, hit or miss, the built-in
    // pistol fires for the turn's Free Action — its own НС test; the target reacts as usual.
    if (command.oneShot) {
      askScope = 'os:';
      setPhase('attack');
      moduleTest = true;
      try {
        // Решение 215, вариант 2: a target the blow took out is still fired at, without damage.
        const targetDown = next.wounds.actors[command.target]?.life.status === 'DEAD';
        const shot = resolve(next, b, oneShotCommand(command), rng, logs);
        result = { ...result, oneShot: targetDown ? { ...shot, targetDown: true } : shot };
      } finally {
        askScope = '';
      }
    }
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'attack', {
      command,
      rolls: used,
      rollPurposes: purposes,
      weaponName: attackWeapon(b, command.weapon)?.name ?? command.weapon,
      maxHp: maxWounds(b, command.target),
      result,
      coreLogs: logs,
      committed: true,
      hp: b.hp,
      ammo: b.ammo,
    });
    return { status: 'RESOLVED' as const, result };
  } catch (error) {
    if (
      !(error instanceof ContextRequired) &&
      !(error instanceof Error && error.message.startsWith('Expected injected'))
    ) {
      append(b, 'rejected', {
        command,
        rolls: used,
        ...engineReason(error),
        committed: false,
      });
      throw error;
    }
    const reason = String(error instanceof Error ? error.message : error);
    current.pending = {
      command: structuredClone(command),
      prefix: used,
      reason,
      ...(error instanceof QuestionRequired ? { question: error.question } : {}),
    };
    engines.set(b, current);
    append(b, 'CONTEXT_REQUIRED', {
      command,
      rolls: used,
      rollPurposes: purposes,
      reason,
      coreLogs: logs,
      committed: false,
    });
    return { status: 'CONTEXT_REQUIRED' as const, reason };
  }
}
// C32 concerns this pair only. Posture and the availability of a spare reaction don't decide it.
function meleeContact(b: Battle, state: EngineState, shooter: ActorId, target: ActorId) {
  const a = b.positions[shooter],
    t = b.positions[target];
  if (!a || !t || shooter === target) return false;
  const f = fpOf(b, shooter),
    g = fpOf(b, target);
  if (
    Math.abs(a.x - t.x) > (f.width + g.width) / 2 + 1e-6 ||
    Math.abs(a.y - t.y) > (f.height + g.height) / 2 + 1e-6
  )
    return false;
  const { session } = state.wounds.combat;
  return [shooter, target].every((id) => {
    const actor = state.wounds.actors[id];
    if (actor?.life.status !== 'ALIVE') return false;
    const active = session.conditions.filter(
      (c) => c.actor.actorId === id && remainingRounds(c, session.roundNumber) > 0,
    );
    // Timed wounds live outside the round tracker. Check actual stun restrictions.
    return ![...actor.conditions, ...active].some(
      (c) =>
        c.type === 'Unconscious' ||
        c.type === 'Helpless' ||
        c.type === 'Dead' ||
        (c.type === 'Stunned' &&
          c.effects.some(
            ({ definition: d }) =>
              d.operation === 'restrict' &&
              d.target.kind === 'permission' &&
              d.target.permission === 'reaction',
          )),
    );
  });
}

/**
 * Rule C32 («Бой»): «Стреляя из пистолета в ближнем бою, персонаж не получает ни бонусов, ни
 * штрафов за дистанцию и прицельные приспособления» — for the module shot (решение 215) the
 * range modifier (point-blank +30 included) is left out; the module pistol has no sights.
 */
function c32Context<T extends { overrides: readonly unknown[] }>(context: T, ordinary: boolean): T {
  return excludeRange(
    context,
    ordinary
      ? '«Бой» C32: пистолет в ближнем бою — без поправок дистанции и прицелов'
      : '«Бой» C32: пистолет в ближнем бою — без поправок дистанции (решение 215)',
  );
}

function excludeRange<T extends { overrides: readonly unknown[] }>(context: T, reason: string): T {
  return {
    ...context,
    overrides: [
      ...context.overrides,
      {
        subject: 'modifier',
        id: 'ranged:range',
        operation: 'EXCLUDE',
        origin: 'canonical',
        reason,
      },
    ],
  };
}
/** The built-in pistol of a weapon with «Модуль одного выстрела» (F53). */
export const oneShotOf = (b: Battle, weaponId: WeaponId) =>
  weaponOf(b, `${weaponId}:os`)?.mountedOn === weaponId ? weaponOf(b, `${weaponId}:os`) : null;
/** Rounds in the module (0 or 1); null — the weapon has no module. */
export function oneShotLoaded(b: Battle, weaponId: WeaponId): number | null {
  if (!oneShotOf(b, weaponId)) return null;
  const c = getEngine(b).wounds.combat;
  const w = c.weapons[`${weaponId}:os`];
  const box = w?.loadedContainerId ? c.containers[w.loadedContainerId] : undefined;
  return box ? box.currentRounds : 0;
}
/**
 * Why the module cannot fire with this blow (F53, решение 215), checked before any roll: no
 * module, not the attacker's own turn (the Free Action belongs to it), the Free Action already
 * spent, the module empty. The two-weapon attack is not decided — refused, not guessed.
 */
function oneShotGate(b: Battle, state: EngineState, command: AttackCommand) {
  const name = 'Модуль одного выстрела';
  if (command.oneShotOf) throw new Error(`${name}: выстрел модуля не активирует модуль`);
  if (!oneShotOf(b, command.weapon)) throw new Error(`${name}: у этого оружия его нет`);
  if (command.counter || command.overwatch || command.palisade)
    throw new Error(`${name}: активация за СД — только атакой в свой ход`);
  if (command.second)
    throw new Error(`${name}: с атакой двумя оружиями не решено автором — не применяется`);
  const combat = state.wounds.combat;
  if (combat.session.activeActor?.actorId !== command.actor)
    throw new Error(`${name}: активация за СД — только в свой ход`);
  if (combat.session.turn?.flags.some((f) => f.startsWith('free-action:')))
    throw new Error(`${name}: СД в этом ходу уже потрачено`);
  const w = combat.weapons[`${command.weapon}:os`];
  const box = w?.loadedContainerId ? combat.containers[w.loadedContainerId] : undefined;
  if (!box || box.currentRounds <= 0) throw new Error(`${name}: не заряжен (перезарядка 2 ОД)`);
}
/** The module shot that goes with `command` (F53): single shot, same target, own questions. */
const oneShotCommand = (command: AttackCommand): AttackCommand => ({
  id: `${command.id}:os`,
  actor: command.actor,
  target: command.target,
  weapon: `${command.weapon}:os`,
  mode: 'single',
  targetActivity: command.targetActivity,
  ...(command.answers ? { answers: command.answers } : {}),
  oneShotOf: command.id,
});
/** Attack preview (ADR 0007): the target number of the attack test before any roll. */
export type AttackPreview =
  | {
      status: 'ready';
      automaticSuccessDegrees?: number;
      automaticMiss?: string;
      characteristic: 'НС' | 'НР';
      baseValue: number;
      finalSuper: number;
      modifiers: { id: string; label: string; value: number; included: boolean }[];
      rawModifierSum: number;
      finalModifier: number;
      target: number;
    }
  | { status: 'unavailable'; reason: string; diagnostic?: string };
type PreparedCheck = {
  automaticSuccessDegrees?: number;
  characteristic: { result: { finalValue: number; finalSuper: number } };
  context: Parameters<typeof checkTarget>[0]['context'];
};
/** Set only while `previewAttack` runs: called at the attack's own check, before its roll. */
let attackProbe:
  | ((characteristic: 'НС' | 'НР', prepare: () => PreparedCheck, automaticMiss?: boolean) => void)
  | null = null;
class AttackPreviewStop extends Error {
  constructor(readonly preview: AttackPreview) {
    super('attack preview');
  }
}
class PreviewNeedsRoll extends Error {}
/**
 * The attack test's target for `command` as the real attack would compute it: the same client
 * resolution runs on a throwaway copy of the battle, and at the core call of the attack it stops
 * with the core's own preparation (`prepareRangedAttack` / `prepareMeleeAttack`) and `checkTarget`.
 * No dice are rolled (any roll before the attack test stops the preview with a reason), and the
 * battle, its engine state, log, resources and ammunition stay untouched.
 */
export function previewAttack(b: Battle, command: AttackCommand): AttackPreview {
  const no = (reason: string): AttackPreview => ({ status: 'unavailable', reason });
  const current = getEngine(b);
  if (current.pendingTurn) return no('Сначала продолжите начало хода');
  if (current.pending) return no('Сначала завершите прошлую команду (ответ ведущего)');
  const line = command.at
    ? null
    : attackLineProblem(b, command.actor, command.target, command.weapon);
  if (line) return no(line);
  const copy = structuredClone(b);
  const next = structuredClone(current);
  delete next.pending;
  engines.set(copy, next);
  const saved = { askScope, rollPhase };
  const probeDice: DiceSource = {
    roll() {
      throw new PreviewNeedsRoll();
    },
  };
  attackProbe = (characteristic, prepare, automaticMiss) => {
    const prepared = prepare();
    const t = checkTarget({
      baseValue: prepared.characteristic.result.finalValue,
      finalSuper: prepared.characteristic.result.finalSuper,
      context: prepared.context,
    });
    throw new AttackPreviewStop({
      status: 'ready',
      ...(automaticMiss ? { automaticMiss: blindMissReason } : {}),
      ...(prepared.automaticSuccessDegrees !== undefined
        ? { automaticSuccessDegrees: prepared.automaticSuccessDegrees }
        : {}),
      characteristic,
      baseValue: prepared.characteristic.result.finalValue,
      finalSuper: prepared.characteristic.result.finalSuper,
      modifiers: t.modifiers.map((m) => ({
        id: m.id,
        label: modifierLabel(m.id, m.provenance?.reason),
        value: m.value,
        included: m.included,
      })),
      rawModifierSum: t.rawModifierSum,
      finalModifier: t.finalModifier,
      target: t.target,
    });
  };
  try {
    setPhase('attack');
    resolve(next, copy, command, probeDice, []);
    return no('Расчёт не дошёл до проверки атаки');
  } catch (error) {
    if (error instanceof AttackPreviewStop) return error.preview;
    if (error instanceof PreviewNeedsRoll)
      return no('Порог зависит от броска, который делается до проверки атаки');
    if (error instanceof QuestionRequired)
      return no(`Нужен ответ ведущего: ${error.question.text}`);
    const { text, diagnostic } = describeEngineError(error);
    return diagnostic ? { status: 'unavailable', reason: text, diagnostic } : no(text);
  } finally {
    attackProbe = null;
    askScope = saved.askScope;
    rollPhase = saved.rollPhase;
    engines.delete(copy);
  }
}
/** A counterattack follows the parried attack at once: only before any other command. */
const counterIsFresh = (state: EngineState, trigger: string) => {
  const last = state.committed.at(-1);
  return last !== undefined && (trigger === last || trigger.startsWith(`${last}:`));
};
/**
 * Unspent counterattacks after a parry (core «Бой»: 3 degrees, talent «Контратака»: 1) with the
 * defender's melee weapon.
 */
export function counterattacks(b: Battle) {
  const state = getEngine(b);
  const melee = state.wounds.combat.melee;
  if (!melee) return [];
  return melee.counterattacks
    .filter((x) => !x.spent && counterIsFresh(state, x.triggeringResolutionId))
    .map((x) => ({
      id: x.id,
      actor: x.actor.actorId,
      target: x.target.actorId,
      weapon: ((w) => (w && !w.endsWith(':hands') ? w : null))(
        melee.actors[x.actor.actorId]?.weaponId,
      ),
    }));
}
/** Continues the saved attack; `answers` carry the GM's answers to the question asked. */
export function resumeAttack(b: Battle, source: DiceSource, answers: Record<string, number> = {}) {
  const p = getEngine(b).pending;
  if (!p) throw new Error('Нет pending-команды');
  return attack(b, { ...p.command, answers: { ...p.command.answers, ...answers } }, source, true);
}
export function nextTurn(b: Battle, source: DiceSource) {
  const current = getEngine(b);
  if (current.pendingTurn?.kind === 'start') return startCombat(b, source);
  if (current.pending) throw new Error('Pending-команда не завершена');
  const prefix = current.pendingTurn?.prefix ?? [],
    used: DiceRoll[] = [];
  let cursor = 0;
  const tape: DiceSource = {
    roll(sides) {
      const prior = prefix[cursor++];
      if (prior && prior.sides !== sides) throw new Error('Turn prefix mismatch');
      const value = prior?.value ?? source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  const state = structuredClone(current),
    logs: unknown[] = [];
  delete state.pendingTurn;
  // A watch still waiting ends with the turn: the mover stays at the entry point; a charger
  // waiting for «Частокол» goes back to where it started (its charge never happened).
  if (state.pendingWatch?.kind === 'palisade' && state.pendingWatch.from)
    b.positions[state.pendingWatch.actor] = { ...state.pendingWatch.from };
  try {
    finishWatchedSprint(state, tape);
    delete state.pendingWatch;
    if (state.turnEnded) delete state.turnEnded;
    else {
      begin(state, tape, logs, b);
      const finished = finishActionTurn(state.wounds.combat);
      state.wounds = { ...state.wounds, combat: finished.state };
      logs.push(...finished.logs);
    }
    if (state.wounds.combat.session.phase === 'round-ended') {
      const ended = resolveWoundRoundEnd(state.wounds);
      state.wounds = ended.state;
      logs.push(ended.log);
      const started = beginActionRound(state.wounds.combat);
      state.wounds = { ...state.wounds, combat: started.state };
      logs.push(...started.logs);
    }
    begin(state, tape, logs, b);
    sync(b, state);
    append(b, 'next-turn', { coreLogs: logs, rolls: used, active: b.active });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    if (
      !(error instanceof ContextRequired) &&
      !(error instanceof Error && error.message.startsWith('Expected injected'))
    )
      throw error;
    const reason = String(error instanceof Error ? error.message : error);
    current.pendingTurn = { prefix: used, reason };
    engines.set(b, current);
    append(b, 'TURN_CONTEXT_REQUIRED', { rolls: used, reason, coreLogs: logs, committed: false });
    return { status: 'CONTEXT_REQUIRED' as const, reason };
  }
}
/**
 * Adds a character from the library to the battle before the fight, on the first free cells
 * near `at` (or anywhere on the map). The same character may be added several times (NPC
 * squads); each copy gets its own id.
 */
export function addCombatant(
  b: Battle,
  character: CharacterDocument,
  side: Side,
  at?: { x: number; y: number },
): ActorId {
  if (combatStarted(b)) throw new Error('Участников добавляют до начала боя');
  const problems = characterProblems(character);
  const suit = suitProblem(character);
  if (suit) problems.push(suit);
  if (problems.length) throw new Error(`Персонаж не готов: ${problems.join('; ')}`);
  let id = character.id;
  for (let n = 2; b.roster[id]; n++) id = `${character.id}-${n}`;
  // Same name already in the fight (a copy or another file of the same character): number it.
  const names = new Set(Object.values(b.roster).map((c) => c.character.name));
  let name = character.name;
  for (let n = 2; names.has(name); n++) name = `${character.name} ${n}`;
  const footprint = footprintForSize(character.size);
  const spot = freeSpot(b, footprint, at);
  if (!spot) throw new Error('На карте нет свободного места для токена');
  b.roster[id] = { id, character: { ...structuredClone(character), name }, side };
  b.positions[id] = spot;
  b.footprints[id] = footprint;
  b.hp[id] = character.wounds;
  character.weapons.forEach((w, i) => {
    const arsenal = w.ref ? weaponById(w.ref) : undefined;
    b.ammo[`${id}:${i}`] =
      arsenal?.weaponClass === 'Метательное' ? (w.count ?? 1) : (arsenal?.magazine ?? null);
  });
  engines.delete(b);
  append(b, 'roster-add', { actor: id, name, side, at: spot, character });
  return id;
}
/** First free placement for a footprint, nearest to `near` (the map centre by default). */
function freeSpot(b: Battle, f: Footprint, near?: { x: number; y: number }) {
  const target = near ?? { x: b.map.cols / 2, y: b.map.rows / 2 };
  let best: { x: number; y: number } | null = null,
    bestD = Infinity;
  for (let row = 0; row + f.height <= b.map.rows; row++)
    for (let col = 0; col + f.width <= b.map.cols; col++) {
      const c = { x: col + f.width / 2, y: row + f.height / 2 };
      const d = Math.hypot(c.x - target.x, c.y - target.y);
      if (d >= bestD) continue;
      const others = new Set<string>();
      for (const id of actorIds(b))
        for (const cell of cellsOf(posOf(b, id), fpOf(b, id))) others.add(cellKey(cell));
      if (placementProblem(c, f, others, b.map) ?? footprintGeometryProblem(c, f, sceneGeometry(b)))
        continue;
      best = c;
      bestD = d;
    }
  return best;
}
export function removeCombatant(b: Battle, id: ActorId) {
  if (combatStarted(b)) throw new Error('Участников убирают до начала боя');
  combatant(b, id);
  delete b.roster[id];
  delete b.positions[id];
  delete b.footprints[id];
  delete b.hp[id];
  for (const k of Object.keys(b.ammo)) if (k.startsWith(`${id}:`)) delete b.ammo[k];
  if (b.active === id) b.active = actorIds(b)[0] ?? '';
  engines.delete(b);
  append(b, 'roster-remove', { actor: id });
}
/**
 * Switches the participant's СКР option (ruling 3: chosen by the player, switched by the GM or
 * the player at any time, e.g. from 5 to 4). The engine uses the new СКР from now on.
 */
export function setMovementOption(b: Battle, id: ActorId, option: number) {
  const c = combatant(b, id);
  const options = c.character.movement.options;
  if (!Number.isInteger(option) || option < 0 || option >= options.length)
    throw new Error('Нет такого варианта СКР');
  const before = options[c.character.movement.current]!;
  b.roster[id] = {
    ...c,
    character: { ...c.character, movement: { ...c.character.movement, current: option } },
  };
  const state = engines.get(b);
  if (state) {
    const runtime = state.wounds.combat.actors[id]!;
    const combat = {
      ...state.wounds.combat,
      actors: {
        ...state.wounds.combat.actors,
        [id]: { ...runtime, movement: options[option]!.skr },
      },
    };
    engines.set(b, { ...state, wounds: { ...state.wounds, combat } });
  }
  append(b, 'skr', { actor: id, option, from: before, to: options[option] });
}
export function setSide(b: Battle, id: ActorId, side: Side) {
  const c = combatant(b, id);
  b.roster[id] = { ...c, side };
  append(b, 'roster-side', { actor: id, side });
}
export function cancelUnstarted(b: Battle) {
  const state = getEngine(b);
  if (!state.pending || state.pending.prefix.length)
    throw new Error(
      'Броски уже сохранены: отмена для переброса запрещена. Продолжите операцию или сбросьте весь тест.',
    );
  delete state.pending;
  append(b, 'cancel-unstarted', { reason: 'No dice or runtime mutations were committed' });
}

// ---------------------------------------------------------------------------
// Tactical scene commands (client v0.3).
// Movement is resolved by the accepted Core `resolveCombatAction`: it validates the turn,
// OD, Reaction and effects, spends resources and returns the permitted distance. The client
// only measures the straight-line distance between continuous map coordinates (metres).

export type MoveMode = 'free-move' | 'half-move' | 'full-move' | 'run' | 'sprint';
export const moveModes: readonly { mode: MoveMode; label: string; cost: string }[] = [
  { mode: 'free-move', label: 'Свободное движение', cost: 'СД' },
  { mode: 'half-move', label: 'Полудвижение (шагом)', cost: '1 ОД' },
  { mode: 'full-move', label: 'Полное движение (быстрым шагом)', cost: '2 ОД' },
  { mode: 'run', label: 'Бег (без оглядки)', cost: '2 ОД + Р' },
  { mode: 'sprint', label: 'Спринт', cost: '2 ОД + Р' },
];
export interface MoveCommand {
  id: string;
  actor: ActorId;
  mode: MoveMode;
  to: { x: number; y: number };
  /** Clicked route points in order, the last one equal to `to` (author ruling 8). */
  route?: { x: number; y: number }[];
  /** Scene revision the move was previewed on; a stale preview is refused, never re-routed. */
  sceneRevision?: number;
}
export interface MoveOption {
  mode: MoveMode;
  label: string;
  cost: string;
  available: boolean;
  /** Distance returned by the accepted Core for this action; null when unavailable. */
  maxDistance: number | null;
  reason?: string;
  blockedBy?: 'author' | 'engine' | 'state';
}
/** An action stops because an author ruling is missing; nothing is committed. */
export class RuleDecisionRequired extends Error {
  override readonly name = 'RuleDecisionRequired';
}
const noDice: DiceSource = {
  roll() {
    throw new Error('Movement actions never consume dice');
  },
};
const coreErrorPattern =
  /^(Insufficient|Unavailable|Action |Reaction |Empty or repeated|Free Action|Run and Sprint|Second attack|Unbraced|Weapon is|Jammed|Target outside)/;
/** Russian text of an engine error; the core original goes to `diagnostic` (see errors.ts). */
export function explainEngineError(error: unknown): string {
  return describeEngineError(error).text;
}
function authorBoundary(state: EngineState, actorId: ActorId, mode: MoveMode): string | null {
  if ((mode === 'run' || mode === 'sprint') && rulings.runSprintDistances !== 'mechanics')
    return 'Ждёт подтверждения автора: Бег — СКР×6, Спринт — СКР×12 (так считает Core). Требуется явное подтверждение перед включением.';
  const turn = state.wounds.combat.session.turnsStarted;
  if (
    mode === 'free-move' &&
    rulings.freeMovesPerTurn === null &&
    state.moves.some((m) => m.turn === turn && m.actor === actorId && m.mode === 'free-move')
  )
    return 'Ждёт решения автора: допускается ли второе Свободное движение за ход («2 ОД + СД»).';
  return null;
}
function movementGate(state: EngineState, actorId: ActorId) {
  if (state.pending || state.pendingTurn)
    throw new Error('Сначала завершите сохранённую pending-операцию');
  if (state.pendingFall) throw new Error('Сначала укажите на карте, где упал персонаж');
  if (state.pendingLoose) throw new Error('Сначала укажите на карте, куда упало выбитое оружие');
  if (state.pendingPush) throw new Error('Сначала укажите на карте, куда толкнуть');
  if (state.pendingWatch)
    throw new Error(
      state.pendingWatch.fired
        ? 'Сначала продолжите движение или атаку после дозора'
        : 'Сначала дозорный стреляет или пропускает выстрел',
    );
  const session = state.wounds.combat.session;
  if (session.phase === 'ready') throw new Error('Бой ещё не начат: нажмите «Начать бой»');
  if (session.phase !== 'turn-active' || session.activeActor?.actorId !== actorId)
    throw new Error('Сейчас ход другого персонажа');
  if (state.wounds.actors[actorId]!.life.status !== 'ALIVE')
    throw new ContextRequired('Действия в Agony/Death не разрешаются этим прототипом.');
}
function resolveMove(
  state: EngineState,
  id: string,
  actorId: ActorId,
  mode: MoveMode,
  deferSprintFatigue = false,
) {
  const combat = state.wounds.combat;
  const resolved = resolveCombatAction(
    combat,
    {
      id,
      type: mode,
      actor: ref(actorId),
      context: context(combat, actorId),
      ...(deferSprintFatigue ? { deferSprintFatigue } : {}),
    },
    noDice,
  );
  const result = resolved.result;
  if (!('distance' in result)) throw new Error('Core returned no movement result');
  return { ...resolved, result };
}
/** Every movement mode with the Core-derived distance or the exact reason it is unavailable. */
export function movementOptions(b: Battle, actorId: ActorId): MoveOption[] {
  const state = getEngine(b);
  return moveModes.map((m) => {
    try {
      movementGate(state, actorId);
      const blocked = authorBoundary(state, actorId, m.mode);
      if (blocked)
        return { ...m, available: false, maxDistance: null, reason: blocked, blockedBy: 'author' };
      const preview = resolveMove(state, `preview:${m.mode}`, actorId, m.mode);
      return {
        ...m,
        available: true,
        maxDistance: emiMovement(b, state, actorId, preview.result.distance),
      };
    } catch (error) {
      return {
        ...m,
        available: false,
        maxDistance: null,
        ...engineReason(error),
        blockedBy:
          error instanceof Error && coreErrorPattern.test(error.message) ? 'engine' : 'state',
      };
    }
  });
}
/** Atomic movement action: either the Core resolution and the token move both commit, or nothing. */
const RUNNING_MODES: readonly MoveMode[] = ['run', 'sprint'];
/**
 * Atomic movement action along a straight line or a clicked route: either the Core resolution
 * and the token move both commit, or nothing. Difficult terrain costs double (ruling 11); when
 * running, each difficult stretch needs an ЛВ test with its modifier («Общая механика» A41,
 * rulings 11 and 43). A failed test ends the move: OD are spent, and the GM places the fallen
 * character (ruling 42) with `placeFallen`.
 */
export function moveActor(b: Battle, command: MoveCommand, source: DiceSource = noDice) {
  const state = getEngine(b);
  const used: DiceRoll[] = [];
  const tape: DiceSource = {
    roll(sides) {
      const value = source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  try {
    combatant(b, command.actor);
    const mode = moveModes.find((m) => m.mode === command.mode);
    if (!mode) throw new Error('Неизвестный режим движения');
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    const { x, y } = command.to;
    const points = command.route?.length ? command.route : [command.to];
    const last = points.at(-1)!;
    if (last.x !== x || last.y !== y)
      throw new Error('Последняя точка маршрута не совпадает с точкой назначения');
    movementGate(state, command.actor);
    if (command.sceneRevision !== undefined && command.sceneRevision !== b.sceneRevision)
      throw new Error('Сцена изменилась после предпросмотра: выберите точку назначения заново');
    const authorBlock = authorBoundary(state, command.actor, command.mode);
    if (authorBlock) throw new RuleDecisionRequired(authorBlock);
    const from = posOf(b, command.actor);
    if (points.length === 1 && x === from.x && y === from.y)
      throw new Error('Точка назначения совпадает с текущей позицией');
    const plan = planRoute(b, command.actor, points);
    if (plan.problem?.kind === 'position')
      throw new Error(`Точка назначения недопустима: ${plan.problem.reason}`);
    const planned = resolveMove(state, command.id, command.actor, command.mode);
    const maxDistance = emiMovement(b, state, command.actor, planned.result.distance);
    // Too far is a plain refusal: no rule question arises for a point out of reach.
    if (plan.cost > maxDistance + 1e-9)
      throw new Error(
        `${points.length > 1 ? 'Маршрут' : 'Дистанция'} ${plan.cost.toFixed(2)} м` +
          (plan.difficult > 0
            ? ` (трудная местность ${plan.difficult.toFixed(2)} м считается вдвое)`
            : '') +
          ` больше допустимой ${maxDistance} м («${mode.label}»)`,
      );
    if (plan.problem) throw new Error(plan.problem.reason);
    const terrainTests: { zone: string; label: string; modifier: number; check: unknown }[] = [];
    let fell: (typeof plan.zones)[number] | undefined;
    if (RUNNING_MODES.includes(command.mode))
      for (const zone of plan.zones) {
        const combat = state.wounds.combat;
        const checked = resolveWoundCheck(
          state.wounds,
          'ЛВ',
          context(combat, command.actor),
          tape,
          {
            id: `terrain:${zone.id}`,
            value: zone.modifier,
            provenance: {
              source: { kind: 'canonical-sheet', id: 'Механика к100 / Общая механика A41–A55' },
              reason: `Трудный ландшафт «${zone.label}» при беге: тест ЛВ ${zone.modifier >= 0 ? '+' : ''}${zone.modifier}`,
            },
          },
        );
        terrainTests.push({
          zone: zone.id,
          label: zone.label,
          modifier: zone.modifier,
          check: checked.result,
        });
        if (checked.result.outcome !== 'success') {
          fell = zone;
          break;
        }
      }
    // Overwatch on movement (rulings 177–178): the mover stops at the sector entry point.
    const watched = fell
      ? null
      : (watchersFor(b, state, command.actor, 'move', [from, ...points])[0] ?? null);
    // A fall is terminal. A sector entry only pauses the sprint. Commit the same OD and reaction.
    const deferred =
      watched && b.sprintFatigueRule === 'completion' && command.mode === 'sprint'
        ? planned.result.fatigueAdded
        : 0;
    const resolved = deferred
      ? resolveMove(state, command.id, command.actor, command.mode, true)
      : planned;
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: resolved.state };
    if (b.sprintFatigueRule && command.mode === 'sprint' && resolved.result.fatigueAdded > 0)
      next.wounds = checkSprintFatigue(
        next.wounds,
        ref(command.actor),
        resolved.result.fatigueAdded,
        tape,
        context(resolved.state, command.actor),
        command.id,
      );
    next.committed.push(command.id);
    next.moves.push({
      turn: state.wounds.combat.session.turnsStarted,
      actor: command.actor,
      mode: command.mode,
    });
    if (fell) next.pendingFall = { actor: command.actor, commandId: command.id, zone: fell.id };
    else if (watched) {
      b.positions[command.actor] = watched.at;
      next.pendingWatch = {
        kind: 'move',
        ...(deferred ? { sprintFatigue: deferred } : {}),
        watcher: watched.watcher,
        actor: command.actor,
        actionId: command.id,
        at: watched.at,
        to: { x, y },
        rest: [from, ...points].slice(Math.max(1, watched.index)),
        fired: false,
        done: [watched.watcher],
      };
    } else b.positions[command.actor] = { x, y };
    // «След» (ruling 149): entering a burning zone hurts at once.
    const trailLogs: unknown[] = [];
    // Passing through a burning zone hurts as well as ending in it (ruling 152).
    if (!fell) {
      const round = next.wounds.combat.session.roundNumber;
      const path = watched
        ? [from, ...points.slice(0, Math.max(0, watched.index - 1)), watched.at]
        : [from, ...points];
      const crossed = (next.trails ?? []).filter((t) => {
        if (round < t.fromRound || round > t.untilRound || insideTrail(t, from)) return false;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1]!,
            c = path[i]!;
          const steps = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / 0.25));
          for (let k = 1; k <= steps; k++)
            if (
              insideTrail(t, {
                x: a.x + ((c.x - a.x) * k) / steps,
                y: a.y + ((c.y - a.y) * k) / steps,
              })
            )
              return true;
        }
        return false;
      });
      if (crossed.length) trailDamage(b, next, command.actor, tape, trailLogs, crossed);
    }
    sync(b, next);
    append(b, 'move', {
      ...(trailLogs.length
        ? { trail: trailLogs.filter((l) => (l as { type?: string }).type === 'trail') }
        : {}),
      command,
      from,
      to: fell ? null : watched ? watched.at : { x, y },
      ...(watched ? { watched: { watcher: watched.watcher, at: watched.at } } : {}),
      route: points,
      cells: fell ? [] : cellsOf(watched ? watched.at : { x, y }, fpOf(b, command.actor)),
      distance: plan.meters,
      difficult: plan.difficult,
      cost: plan.cost,
      maxDistance,
      terrainTests,
      rolls: used,
      fell: fell ? { zone: fell.id, label: fell.label } : null,
      odBefore: resolved.execution.odBefore,
      odAfter: resolved.execution.odAfter,
      fatigueAdded: resolved.result.fatigueAdded,
      coreLogs: resolved.logs,
      committed: true,
    });
    return fell
      ? { status: 'FELL' as const, distance: plan.meters, maxDistance, zone: fell.label }
      : { status: 'RESOLVED' as const, distance: plan.meters, maxDistance };
  } catch (error) {
    append(b, 'move-rejected', {
      command,
      ...engineReason(error),
      authorDecisionRequired: error instanceof RuleDecisionRequired,
      committed: false,
    });
    throw error;
  }
}
/**
 * The GM places a character who fell on difficult terrain (author ruling 42): any valid free
 * position; the character ends up lying (prone).
 */
export function placeFallen(b: Battle, actor: ActorId, at: { x: number; y: number }) {
  const state = getEngine(b);
  if (state.pendingFall?.actor !== actor) throw new Error('Этот персонаж не падал');
  const problem = placementProblemFor(b, actor, at);
  if (problem) throw new Error(problem);
  const next = structuredClone(state);
  const runtime = next.wounds.combat.actors[actor]!;
  next.wounds = {
    ...next.wounds,
    combat: {
      ...next.wounds.combat,
      actors: { ...next.wounds.combat.actors, [actor]: { ...runtime, posture: 'prone' } },
    },
  };
  const fall = next.pendingFall!;
  delete next.pendingFall;
  const before = posOf(b, actor);
  b.positions[actor] = { x: at.x, y: at.y };
  sync(b, next);
  append(b, 'fall-placed', {
    actor,
    commandId: fall.commandId,
    zone: fall.zone,
    before,
    after: posOf(b, actor),
    posture: 'prone',
  });
}
/** Starts the first turn of the manually ordered combat through the accepted turn hooks. */
export function startCombat(b: Battle, source: DiceSource) {
  const current = getEngine(b);
  if (current.pending) throw new Error('Pending-команда не завершена');
  const resuming = current.pendingTurn?.kind === 'start';
  if (current.pendingTurn && !resuming) throw new Error('Сначала продолжите pending начала хода');
  if (!resuming && (current.wounds.combat.session.phase !== 'ready' || current.committed.length))
    throw new Error('Бой уже начат');
  const prefix = current.pendingTurn?.prefix ?? [],
    used: DiceRoll[] = [];
  let cursor = 0;
  const tape: DiceSource = {
    roll(sides) {
      const prior = prefix[cursor++];
      if (prior && prior.sides !== sides) throw new Error('Turn prefix mismatch');
      const value = prior?.value ?? source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  const state = structuredClone(current),
    logs: unknown[] = [];
  delete state.pendingTurn;
  try {
    // Initiative: 1к10 + бЛВ, equal results re-rolled (ruling 20).
    if (state.wounds.combat.session.phase === 'ready') {
      const session = participants(b, tape);
      state.wounds = { ...state.wounds, combat: { ...state.wounds.combat, session } };
      logs.push({ type: 'initiative', order: session.initiativeOrder });
    }
    begin(state, tape, logs, b);
    sync(b, state);
    append(b, 'combat-start', { coreLogs: logs, rolls: used, active: b.active });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    if (
      !(error instanceof ContextRequired) &&
      !(error instanceof Error && error.message.startsWith('Expected injected'))
    )
      throw error;
    const reason = String(error instanceof Error ? error.message : error);
    current.pendingTurn = { prefix: used, reason, kind: 'start' };
    engines.set(b, current);
    append(b, 'TURN_CONTEXT_REQUIRED', {
      kind: 'start',
      rolls: used,
      reason,
      coreLogs: logs,
      committed: false,
    });
    return { status: 'CONTEXT_REQUIRED' as const, reason };
  }
}
export function combatStarted(b: Battle) {
  const state = getEngine(b);
  return (
    state.wounds.combat.session.phase !== 'ready' ||
    state.committed.length > 0 ||
    !!state.pending ||
    !!state.pendingTurn
  );
}
/** Free GM placement is a setup tool only; during combat tokens move through movement actions. */
export function placeActor(b: Battle, id: ActorId, x: number, y: number) {
  if (combatStarted(b))
    throw new Error(
      'Свободная расстановка доступна только до начала боя. В бою используйте действия движения.',
    );
  move(b, id, x, y);
}
export function turnInfo(b: Battle) {
  const state = getEngine(b);
  const session = state.wounds.combat.session;
  return {
    phase: session.phase,
    round: session.roundNumber,
    started: combatStarted(b),
    active: (session.activeActor?.actorId ?? b.active) as ActorId,
    turnActive: session.phase === 'turn-active',
    od: session.turn?.od ?? null,
    attacked: session.turn?.flags.some((f) => f.startsWith('attack:')) ?? false,
    order: session.initiativeOrder.map((e) => e.actor.actorId as ActorId),
    reactions: Object.fromEntries(
      session.initiativeOrder.map((e) => [e.actor.actorId, e.reactions.remaining]),
    ) as Record<ActorId, number>,
    initiative: Object.fromEntries(
      session.initiativeOrder.map((e) => [e.actor.actorId, e.initiative]),
    ) as Record<ActorId, number>,
    pending: state.pending
      ? {
          reason: state.pending.reason,
          savedDice: state.pending.prefix.length,
          question: state.pending.question ?? null,
        }
      : null,
    pendingTurn: state.pendingTurn
      ? { reason: state.pendingTurn.reason, kind: state.pendingTurn.kind ?? 'next' }
      : null,
  };
}
export function actorStatus(b: Battle, id: ActorId) {
  const state = getEngine(b);
  const wounds = state.wounds.actors[id]!;
  const runtime = state.wounds.combat.actors[id]!;
  return {
    wounds: b.hp[id] ?? 0,
    maxWounds: maxWounds(b, id),
    blood: wounds.blood,
    life: wounds.life.status,
    injuries: wounds.injuries.map((i) => ({
      id: i.id,
      title: i.title,
      location: i.location,
      severity: i.severity,
      finalDamage: i.finalDamage,
    })),
    bleeding: wounds.bleeding
      .filter((x) => x.active)
      .map((x) => ({ id: x.id, severity: x.severity, location: x.location })),
    conditions: [
      ...wounds.conditions.map((c) => c.type),
      ...state.wounds.combat.session.conditions
        .filter((c) => c.actor.actorId === id)
        .map((c) => c.type),
      ...(state.burning?.[id] ? ['Burning'] : []),
      ...(state.crippling?.[id] ? ['Crippled'] : []),
      ...(state.toxic?.[id] ? ['Poisoned'] : []),
      ...(state.rad?.[id] ? ['Irradiated'] : []),
    ],
    fatigue: runtime.fatigue,
    posture: runtime.posture,
    movement: runtime.movement,
    armorLoss: Object.fromEntries(
      Object.entries(state.armorLoss).filter(([key]) => key.startsWith(`${id}:`)),
    ),
  };
}
export type WeaponSupport = { level: 'supported' | 'partial' | 'blocked'; note: string };
/** Whether the combat engine can use a participant's weapon, and why not. */
export function weaponSupport(b: Battle, id: WeaponId): WeaponSupport {
  if (isFists(id))
    return {
      level: 'supported',
      note: 'Кулаки 1к5−3 + бСЛ, «Примитивное»; против вооружённого −20 (решения 138–139)',
    };
  const w = weaponOf(b, id);
  const problem = w ? weaponProblem(w.arsenal) : 'Нет такого оружия';
  if (problem) return { level: 'blocked', note: problem };
  const unread = weaponTraits(w!.arsenal!).unread;
  const manual = weaponTraits(w!.arsenal!).traits.filter((t) => MANUAL_PROPERTIES.has(t.name));
  const notes = [
    ...(unread.length ? [`Не прочитано: ${unread.join(', ')}`] : []),
    ...(manual.length ? [`Применяет ведущий: ${manual.map((t) => t.name).join(', ')}`] : []),
  ];
  return notes.length
    ? { level: 'partial', note: notes.join('. ') }
    : { level: 'supported', note: 'Свойства оружия учитываются автоматически.' };
}

export type TurnActionType =
  | 'quick-aim'
  | 'careful-aim'
  | 'wait'
  | 'reload'
  | 'clear-malfunction'
  | 'break-free'
  | 'clean-armour'
  | 'drop-armour'
  | 'stabilize'
  | 'free-partial';
export interface TurnActionCommand {
  id: string;
  actor: ActorId;
  type: TurnActionType;
  /** Weapon for reload and clearing a jam. */
  weapon?: WeaponId;
  /** «Вырваться»: the characteristic of the test (СЛ or ЛВ, «Опутывающее»). */
  characteristic?: 'СЛ' | 'ЛВ';
  /** «Очистить / сбросить броню»: the corroded zone. */
  zone?: Zone;
  /** «Первоклассный стрелок»: the aim as the Free Action, once a fight (ruling 134). */
  free?: boolean;
  /** «Стабилизировать»: the ally in agony next to the actor (ruling 160). */
  target?: ActorId;
  /** «Стабилизировать»: the GM confirms the actor has a medical kit. */
  medKit?: boolean;
  /** «Стабилизировать»: GM modifier (without «Медика» the GM sets the penalty). */
  modifier?: number;
}
const turnActionName: Record<TurnActionType, string> = {
  'quick-aim': 'Быстрое прицеливание',
  'careful-aim': 'Тщательное прицеливание',
  wait: 'Выжидание',
  reload: 'Перезарядка',
  'clear-malfunction': 'Исправление осечки',
  'break-free': 'Вырваться из пут',
  'clean-armour': 'Очистить броню',
  'drop-armour': 'Сбросить броню',
  stabilize: 'Стабилизировать',
  'free-partial': 'Освободиться от опутывания',
};
/** Characters in agony next to the actor that it may stabilize (ruling 160). */
export function stabilizeTargets(b: Battle, actor: ActorId): ActorId[] {
  const state = getEngine(b);
  const from = posOf(b, actor);
  return actorIds(b).filter((id) => {
    if (id === actor || state.wounds.actors[id]?.life.status !== 'AGONY') return false;
    const p = posOf(b, id);
    return Math.hypot(p.x - from.x, p.y - from.y) <= 1.5 + 1e-9;
  });
}
/** «Медика» of the character: the skill bonus, or null without the skill. */
export function medicaBonus(b: Battle, actor: ActorId): number | null {
  const skill = combatant(b, actor).character.skills.find((x) => /^медика/i.test(x.name.trim()));
  return skill ? skill.bonus : null;
}
/** Corroded armour zones of the actor (rulings 115–117). */
export function corrodedZones(b: Battle, actorId: ActorId): Zone[] {
  return Object.values(getEngine(b).corrosion ?? {})
    .filter((c) => c.actor === actorId)
    .map((c) => c.zone);
}
/** The entanglement («Опутывающее») holding the actor, if any. */
export function entanglement(b: Battle, actorId: ActorId) {
  const c = getEngine(b).wounds.combat.session.conditions.find(
    (x) => x.actor.actorId === actorId && x.type === 'Helpless' && 'breakFree' in x,
  );
  return c ? { id: c.id, modifier: (c as unknown as { breakFree: number }).breakFree } : null;
}
/**
 * Actions of the turn through the accepted Core: aiming (1 / 2 ОД, +10 / +20 to the next
 * shot), waiting (1 ОД), reloading (ОД of the weapon, may go on next turn) and clearing a jam
 * (2 ОД, НС test). Spare magazines are not counted yet: a reload takes a full one.
 */
export function turnAction(b: Battle, command: TurnActionCommand, source: DiceSource = noDice) {
  const state = getEngine(b);
  const used: DiceRoll[] = [];
  const tape: DiceSource = {
    roll(sides) {
      const value = source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const combat = state.wounds.combat;
    const base = {
      id: command.id,
      actor: ref(command.actor),
      context: context(combat, command.actor),
    };
    let next: CombatActionState;
    let detail: Record<string, unknown> = {};
    let pendingSpares: { weapon: string; list: number[] } | null = null;
    let woundActors: EngineState['wounds']['actors'] | null = null;
    if (command.type === 'free-partial') {
      // Ruling 161: 1 ОД, СЛ+0; success frees the body part (СКР comes back).
      const held = state.partial?.[command.actor];
      if (!held) throw new Error('Персонаж не опутан частично');
      const turn = combat.session.turn!;
      if (turn.od < 1) throw new Error('Нужен 1 ОД (решение 161)');
      const sl = suitStat(combatant(b, command.actor).character, 'СЛ');
      const check = resolveCheck(
        { baseValue: sl.value, finalSuper: sl.super, context: base.context },
        tape,
      ).result;
      const freed = check.outcome === 'success';
      const runtime = combat.actors[command.actor]!;
      next = {
        ...combat,
        session: { ...combat.session, turn: { ...turn, od: turn.od - 1 } },
        actors:
          freed && held.skr !== undefined
            ? { ...combat.actors, [command.actor]: { ...runtime, movement: held.skr } }
            : combat.actors,
      };
      detail = { freed, check };
    } else if (command.type === 'stabilize') {
      // Ruling 160 (with 83): an ally next to the dying, the whole turn (2 ОД), «Медика» −30 with
      // a medical kit; success stops the agony.
      const target = command.target;
      if (!target || !stabilizeTargets(b, command.actor).includes(target))
        throw new Error('Стабилизировать можно персонажа в агонии в соседней клетке');
      const turn = combat.session.turn!;
      if (turn.od < 2) throw new Error('Нужно 2 ОД — весь ход (решение 160)');
      if (!command.medKit) throw new Error('Без медицинского набора стабилизировать нельзя');
      const bonus = medicaBonus(b, command.actor);
      if (bonus === null && command.modifier === undefined)
        throw new Error('Навыка «Медика» нет — ведущий задаёт штраф');
      if (command.modifier !== undefined && !Number.isInteger(command.modifier))
        throw new Error('Модификатор должен быть целым');
      const ИН = combatant(b, command.actor).character.characteristics.ИН;
      const gm = { kind: 'gm', id: 'Модификатор ведущего' };
      const r = resolveStabilization(
        state.wounds,
        {
          id: command.id,
          actor: ref(command.actor),
          target: ref(target),
          medKit: { kind: 'gm', id: 'Медицинский набор' },
          medica: {
            baseValue: ИН.value + (bonus ?? 0),
            finalSuper: ИН.super,
            provenance: { source: gm, reason: 'Медика (ИН)' },
          },
          context: {
            ...base.context,
            modifiers: command.modifier
              ? [
                  {
                    id: `${command.id}:gm`,
                    value: command.modifier,
                    source: gm,
                    provenance: { source: gm, reason: 'Модификатор ведущего' },
                  },
                ]
              : [],
          },
        },
        tape,
      );
      woundActors = r.state.actors;
      next = {
        ...r.state.combat,
        session: { ...r.state.combat.session, turn: { ...turn, od: 0 } },
      };
      detail = {
        target,
        stabilized: r.result.durationHours !== null,
        check: r.result.check,
        hours: r.result.durationHours,
      };
    } else if (command.type === 'reload' || command.type === 'clear-malfunction') {
      const weapon = command.weapon ? combat.weapons[command.weapon] : undefined;
      if (!weapon || weapon.owner.actorId !== command.actor)
        throw new Error('Выберите стрелковое оружие этого персонажа');
      if (command.type === 'clear-malfunction') {
        checkInjurySight(b, state, command.actor);
        const r = clearMalfunction(
          combat,
          {
            ...base,
            type: 'clear-malfunction',
            weaponId: weapon.id,
            ...(weaponExpert(b, command.actor, weapon.id) ? { oneRound: true } : {}),
          },
          tape,
        );
        next = r.state;
        detail = { cleared: r.result.outcome === 'success', check: r.result };
      } else {
        const loaded = weapon.loadedContainerId
          ? combat.containers[weapon.loadedContainerId]
          : undefined;
        if (!loaded) throw new Error('У оружия нет магазина');
        const spareId = weapon.reloadProgress?.containerId ?? `${weapon.id}:mag:${command.id}`;
        // Ruling 156: the fullest spare goes in, the removed magazine keeps its rounds;
        // untracked spares — a fresh full magazine.
        let rounds = loaded.capacity;
        if (!combat.containers[spareId]) {
          const spares = sparesOf(b, state, weapon.id);
          if (spares) {
            const best = spares.reduce((m, x, i) => (x > spares[m]! ? i : m), 0);
            if (!spares.length || spares[best]! <= 0)
              throw new Error('Нет запасных магазинов с патронами (решение 156)');
            rounds = spares[best]!;
            const rest = spares.filter((_, i) => i !== best);
            pendingSpares = {
              weapon: weapon.id,
              list: loaded.currentRounds > 0 ? [...rest, loaded.currentRounds] : rest,
            };
          }
        }
        const spare = combat.containers[spareId] ?? {
          ...loaded,
          id: spareId,
          currentRounds: rounds,
        };
        const withSpare = { ...combat, containers: { ...combat.containers, [spareId]: spare } };
        const r = coreReloadWeapon(withSpare, {
          ...base,
          type: 'reload',
          weaponId: weapon.id,
          containerId: spareId,
          ...(weaponExpert(b, command.actor, weapon.id) || isBow(weaponOf(b, weapon.id)?.arsenal)
            ? { asFreeAction: true }
            : {}),
        });
        next = r.state;
        detail = { ...r.result };
      }
      detail.weaponName = weaponOf(b, command.weapon!)?.name ?? command.weapon;
    } else if (command.type === 'clean-armour' || command.type === 'drop-armour') {
      // Ruling 116: cleaning — 2 ОД, dropping the armour element — 1 ОД; corrosion stops.
      const zone = command.zone;
      const key = `${command.actor}:${zone}`;
      if (!zone || !state.corrosion?.[key]) throw new Error('Эта броня не разъедается');
      const cost = command.type === 'clean-armour' ? 2 : 1;
      const turn = combat.session.turn!;
      if (turn.od < cost) throw new Error(`Нужно ${cost} ОД (решение 116)`);
      next = { ...combat, session: { ...combat.session, turn: { ...turn, od: turn.od - cost } } };
      detail = { zone: zoneName[zone], cost };
    } else if (command.type === 'break-free') {
      // Ruling 86: 2 ОД (the whole turn), СЛ or ЛВ test with −10 × Х; success frees the actor.
      const held = entanglement(b, command.actor);
      if (!held) throw new Error('Персонаж не опутан');
      const turn = combat.session.turn!;
      if (turn.od < 2) throw new Error('Нужно 2 ОД — весь ход (решение 86)');
      const ch = combatant(b, command.actor).character.characteristics;
      const key = command.characteristic ?? (ch.ЛВ.value > ch.СЛ.value ? 'ЛВ' : 'СЛ');
      const gm = { kind: 'weapon-property', id: 'Свойства оружия: Опутывающее' };
      const check = resolveCheck(
        {
          baseValue: ch[key].value,
          finalSuper: ch[key].super,
          context: {
            ...base.context,
            modifiers: held.modifier
              ? [
                  {
                    id: `${command.id}:break-free`,
                    value: held.modifier,
                    source: gm,
                    provenance: { source: gm, reason: 'Вырваться: −10 × Х' },
                  },
                ]
              : [],
          },
        },
        tape,
      ).result;
      const freed = check.outcome === 'success';
      next = {
        ...combat,
        session: {
          ...combat.session,
          turn: { ...turn, od: 0 },
          conditions: freed
            ? combat.session.conditions.filter((c) => c.id !== held.id)
            : combat.session.conditions,
        },
      };
      detail = { freed, check, characteristic: key, modifier: held.modifier };
    } else if (command.free && (command.type === 'quick-aim' || command.type === 'careful-aim')) {
      const kind = firstClassKind(b, command.actor, state);
      if (!kind)
        throw new Error('«Первоклассный стрелок» уже использован или не подходит к оружию');
      next = resolveCombatAction(
        combat,
        { ...base, type: command.type, freeAim: true } as Parameters<typeof resolveCombatAction>[1],
        noDice,
      ).state;
      detail = { free: true, kind };
    } else {
      next = resolveCombatAction(combat, { ...base, type: command.type }, noDice).state;
    }
    const after = structuredClone(state);
    after.wounds = { ...after.wounds, combat: next };
    after.committed.push(command.id);
    if (pendingSpares)
      after.spares = { ...after.spares, [pendingSpares.weapon]: pendingSpares.list };
    if (woundActors) after.wounds = { ...after.wounds, actors: woundActors };
    if (command.type === 'free-partial' && detail.freed) {
      const rest = { ...after.partial };
      delete rest[command.actor];
      after.partial = rest;
    }
    if (detail.free) after.firstClassUsed = [...(after.firstClassUsed ?? []), String(detail.kind)];
    if ((command.type === 'clean-armour' || command.type === 'drop-armour') && command.zone) {
      const key = `${command.actor}:${command.zone}`;
      const rest = { ...after.corrosion };
      delete rest[key];
      after.corrosion = rest;
      // The dropped element no longer protects: the zone ОБ is 0 till the end of the fight.
      if (command.type === 'drop-armour')
        after.armorLoss[key] = combatant(b, command.actor).character.armour[command.zone];
    }
    sync(b, after);
    append(b, 'turn-action', {
      command,
      name: turnActionName[command.type],
      rolls: used,
      ...detail,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'turn-action-rejected', {
      command,
      name: turnActionName[command.type],
      ...engineReason(error),
      committed: false,
    });
    throw error;
  }
}

const weaponInHandState = (state: EngineState, weaponId: WeaponId): boolean => {
  const combat = state.wounds.combat;
  // An underbarrel launcher is in hand with its weapon (ruling 197).
  // The built-in pistol of «Модуль одного выстрела» likewise (F53).
  if (weaponId.endsWith(':ub') || weaponId.endsWith(':os'))
    return weaponInHandState(state, weaponId.slice(0, -3));
  return combat.weapons[weaponId]?.readied ?? combat.melee?.weapons[weaponId]?.held ?? false;
};
/** The other usable weapon in the owner's hands besides `weaponId` (two weapons, ruling 105). */
export function otherWeaponInHand(b: Battle, actorId: ActorId, weaponId: WeaponId) {
  const state = getEngine(b);
  return (
    battleWeapons(b, actorId).find(
      (w) =>
        w.id !== weaponId &&
        // An underbarrel launcher and its weapon are one weapon in the hands (ruling 197).
        !w.mountedOn &&
        w.mountedOn !== weaponId &&
        `${w.id}:ub` !== weaponId &&
        `${w.id}:os` !== weaponId &&
        w.arsenal &&
        !weaponProblem(w.arsenal) &&
        weaponInHandState(state, w.id),
    )?.id ?? null
  );
}
/** Whether the weapon can be one of two weapons in hand (not two-handed, ruling 105). */
export function oneHandedWeapon(b: Battle, weaponId: WeaponId) {
  const combat = getEngine(b).wounds.combat;
  return (
    Boolean(combat.weapons[weaponId] ?? combat.melee?.weapons[weaponId]) &&
    !twoHandedWeapon(combat, weaponId)
  );
}
/**
 * «Разоружение» (rulings 107, 108): talent, 1 ОД, opposed НР+0 against НР+0. A win knocks the
 * weapon out of the hand: it flies 1к10 m — the GM places it (random direction) or, with 3+
 * degrees, the attacker chooses the direction. With 5+ degrees and a free hand the attacker may
 * take it — not supported yet, the journal tells the GM.
 */
export function disarm(
  b: Battle,
  command: { id: string; actor: ActorId; target: ActorId; weapon: WeaponId },
  source: DiceSource = noDice,
) {
  const state = getEngine(b);
  const used: DiceRoll[] = [];
  const tape: DiceSource = {
    roll(sides) {
      const value = source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  try {
    combatant(b, command.actor);
    combatant(b, command.target);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const reach = meleeReach(b, command.actor);
    const p = posOf(b, command.actor),
      q = posOf(b, command.target);
    if (Math.hypot(p.x - q.x, p.y - q.y) > reach + 1e-9)
      throw new Error(`Цель вне досягаемости ближнего боя (${reach} м)`);
    const combat = state.wounds.combat;
    const r = resolveMeleeOpposedAction(
      combat,
      {
        id: command.id,
        type: 'disarm',
        actor: ref(command.actor),
        target: ref(command.target),
        weaponId: command.weapon,
        context: context(combat, command.actor, command.target),
        opponentContext: context(combat, command.target, command.actor),
      },
      tape,
    );
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: r.state };
    next.committed.push(command.id);
    const degrees = r.result.opposed.winnerDegrees ?? 0;
    let distance = 0;
    if (r.result.disarmed) {
      distance = rollDie(10, tape).value;
      next.pendingLoose = {
        weapon: command.weapon,
        from: q,
        maxDistance: distance,
        chooser: degrees >= 3 ? 'attacker' : 'gm',
        commandId: command.id,
        ...(degrees >= 5 && freeHand(b, next, command.actor, command.weapon) !== null
          ? { taker: command.actor }
          : {}),
      };
    }
    sync(b, next);
    append(b, 'disarm', {
      command,
      rolls: used,
      won: Boolean(r.result.disarmed),
      degrees,
      distance,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      opposed: r.result.opposed,
      committed: true,
    });
    return { status: 'RESOLVED' as const, disarmed: Boolean(r.result.disarmed), distance, degrees };
  } catch (error) {
    append(b, 'disarm-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/** Reach of the actor's melee weapon in hand (bare hands — 1 m). */
function meleeReach(b: Battle, actorId: ActorId) {
  const melee = getEngine(b).wounds.combat.melee;
  const weaponId = melee?.actors[actorId]?.weaponId;
  const w = weaponId ? melee?.weapons[weaponId] : undefined;
  return w?.held ? w.template.profile.reach : 1;
}
/** The knocked-out weapon lands at `at`, within its 1к10 m of the target (ruling 108). */
export function placeLoose(b: Battle, at: { x: number; y: number }) {
  const state = getEngine(b);
  const loose = state.pendingLoose;
  if (!loose) throw new Error('Выбитого оружия, ждущего места, нет');
  const d = Math.hypot(at.x - loose.from.x, at.y - loose.from.y);
  if (d > loose.maxDistance + 0.75)
    throw new Error(`Оружие отлетает не дальше ${loose.maxDistance} м`);
  const next = structuredClone(state);
  delete next.pendingLoose;
  b.loose = { ...b.loose, [loose.weapon]: { x: at.x, y: at.y } };
  sync(b, next);
  append(b, 'weapon-landed', {
    weapon: loose.weapon,
    weaponName: weaponOf(b, loose.weapon)?.name ?? loose.weapon,
    at,
    commandId: loose.commandId,
  });
}
export const pendingLoose = (b: Battle) => getEngine(b).pendingLoose ?? null;
/**
 * A free hand for the weapon: '' — both hands free; a weapon ID — the one-handed weapon that
 * stays in the other hand; null — no free hand.
 */
function freeHand(b: Battle, state: EngineState, actor: ActorId, weapon: WeaponId) {
  const held = battleWeapons(b, actor).filter((w) => weaponInHandState(state, w.id));
  if (held.length === 0) return '';
  const combat = state.wounds.combat;
  if (
    held.length === 1 &&
    !twoHandedWeapon(combat, held[0]!.id) &&
    !twoHandedWeapon(combat, weapon)
  )
    return held[0]!.id;
  return null;
}
/** «Разоружение» with 5+ degrees: the attacker takes the knocked-out weapon (ruling 114). */
export function takeDisarmed(b: Battle) {
  const state = getEngine(b);
  const loose = state.pendingLoose;
  if (!loose?.taker)
    throw new Error('Забрать выбитое оружие нельзя (нужно 5+ ст. и свободная рука)');
  const keep = freeHand(b, state, loose.taker, loose.weapon);
  if (keep === null) throw new Error('Нет свободной руки');
  const next = structuredClone(state);
  delete next.pendingLoose;
  next.wounds = {
    ...next.wounds,
    combat: transferWeapon(next.wounds.combat, loose.weapon, loose.taker, keep || undefined),
  };
  b.taken = { ...b.taken, [loose.weapon]: loose.taker };
  sync(b, next);
  append(b, 'weapon-taken', {
    weapon: loose.weapon,
    weaponName: weaponOf(b, loose.weapon)?.name ?? loose.weapon,
    actor: loose.taker,
    commandId: loose.commandId,
  });
}
/** «Разоружение» is available: the talent and weapons in the target's hands (ruling 107). */
export function disarmOptions(b: Battle, actor: ActorId, target: ActorId) {
  if (!target || !canonicalTalents(combatant(b, actor).character.talents).includes('Разоружение'))
    return [];
  const state = getEngine(b);
  return battleWeapons(b, target)
    .filter((w) => weaponInHandState(state, w.id))
    .map((w) => ({ id: w.id, name: w.name }));
}
/** Melee attack kinds the actor's talents allow (ruling 130). */
export function meleeAttackKinds(b: Battle, actor: ActorId) {
  const t = canonicalTalents(combatant(b, actor).character.talents);
  return [
    ...(t.includes('Стремительная атака') ? (['swift'] as const) : []),
    ...(t.includes('Молниеносная атака') ? (['lightning'] as const) : []),
  ];
}
/** Loose weapons for the map. */
export const looseWeapons = (b: Battle) =>
  Object.entries(b.loose ?? {}).map(([id, at]) => ({
    id,
    name: weaponOf(b, id)?.name ?? id,
    ...at,
  }));
/** A loose weapon can be picked up from the token's own or a neighbouring cell. */
export const LOOSE_REACH = 1.5;
const locationLabel = (loc: string) =>
  loc === 'Torso'
    ? 'торс'
    : loc.endsWith(' Arm')
      ? 'рука'
      : loc.endsWith(' Leg')
        ? 'нога'
        : loc === 'Head'
          ? 'голова'
          : loc;
/** Weapons stuck in wounds that the actor can reach (own wound or a neighbour's, ≤ 1.5 m). */
export function impalements(b: Battle, actor: ActorId) {
  const p = posOf(b, actor);
  return Object.entries(getEngine(b).impaled ?? {})
    .filter(([, x]) => {
      const q = posOf(b, x.target);
      return Math.hypot(p.x - q.x, p.y - q.y) <= LOOSE_REACH;
    })
    .map(([weapon, x]) => ({
      weapon,
      target: x.target,
      name: weaponOf(b, weapon)?.name ?? weapon,
      location: locationLabel(x.location),
    }));
}
/**
 * «Проникающее»: pull the weapon out of the wound (rulings 119, 120) — 1 ОД, anyone next to the
 * wounded; к5 + бСЛ of the one pulling minus ½ бВН (down) of the wounded, without armour and
 * without consequences. The weapon ends in the puller's hand (free hand), otherwise on the floor.
 */
export function extractWeapon(
  b: Battle,
  command: { id: string; actor: ActorId; weapon: WeaponId },
  source: DiceSource = noDice,
) {
  const state = getEngine(b);
  const used: DiceRoll[] = [];
  const tape: DiceSource = {
    roll(sides) {
      const value = source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const stuck = state.impaled?.[command.weapon];
    if (!stuck) throw new Error('Это оружие не в ране');
    if (!impalements(b, command.actor).some((x) => x.weapon === command.weapon))
      throw new Error('Раненый слишком далеко — подойдите вплотную');
    const turn = state.wounds.combat.session.turn!;
    if (turn.od < 1) throw new Error('Нужен 1 ОД (решение 119)');
    const next = structuredClone(state);
    const die = rollDie(5, tape).value;
    const sl = bonusOf(combatant(b, command.actor).character, 'СЛ');
    const half = Math.floor(bonusVN(next, stuck.target) / 2);
    const wounds = Math.max(0, die + sl - half);
    const logs: unknown[] = [];
    plainWounds(next, stuck.target, wounds, logs);
    const rest = { ...next.impaled };
    delete rest[command.weapon];
    next.impaled = rest;
    let combat = next.wounds.combat;
    combat = { ...combat, session: { ...combat.session, turn: { ...turn, od: turn.od - 1 } } };
    if (stuck.skr) {
      const runtime = combat.actors[stuck.target]!;
      combat = {
        ...combat,
        actors: {
          ...combat.actors,
          [stuck.target]: { ...runtime, movement: runtime.movement + (stuck.skrLoss ?? 1) },
        },
      };
    }
    const keep = freeHand(b, next, command.actor, command.weapon);
    const owner = weaponOf(b, command.weapon)!.owner;
    if (keep !== null) {
      combat = transferWeapon(combat, command.weapon, command.actor, keep || undefined);
      if (owner !== command.actor) b.taken = { ...b.taken, [command.weapon]: command.actor };
    } else b.loose = { ...b.loose, [command.weapon]: { ...posOf(b, stuck.target) } };
    next.wounds = { ...next.wounds, combat };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'extract', {
      command,
      rolls: used,
      target: stuck.target,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      wounds,
      die,
      sl,
      half,
      inHand: keep !== null,
      committed: true,
    });
    return { status: 'RESOLVED' as const, wounds };
  } catch (error) {
    append(b, 'extract-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/** The grapple the actor takes part in, with the actor's role. */
export function grappleOf(b: Battle, actor: ActorId) {
  const g = getEngine(b).wounds.combat.melee?.grapples.find(
    (x) => x.controller.actorId === actor || x.victim.actorId === actor,
  );
  if (!g) return null;
  return {
    id: g.id,
    role: g.controller.actorId === actor ? ('controller' as const) : ('victim' as const),
    opponent: g.controller.actorId === actor ? g.victim.actorId : g.controller.actorId,
  };
}
export type GrappleActionType =
  | 'grapple-continue'
  | 'grapple-damage'
  | 'grapple-throw'
  | 'grapple-push'
  | 'grapple-stand'
  | 'grapple-release'
  | 'grapple-escape'
  | 'grapple-slip'
  | 'grapple-reverse';
export const grappleActionName: Record<GrappleActionType, string> = {
  'grapple-continue': 'Удерживать (1 ОД)',
  'grapple-damage': 'Нанести урон (2 ОД)',
  'grapple-throw': 'Бросить на землю (2 ОД)',
  'grapple-push': 'Толкнуть (2 ОД)',
  'grapple-stand': 'Поднять обоих (2 ОД)',
  'grapple-release': 'Отпустить (СД)',
  'grapple-escape': 'Вырваться (1 ОД)',
  'grapple-slip': 'Выскользнуть (1 ОД)',
  'grapple-reverse': 'Перехватить (2 ОД)',
};
/** An action inside a grapple (core «Бой»): costs and opposed tests come from the core. */
export function grappleAction(
  b: Battle,
  command: { id: string; actor: ActorId; type: GrappleActionType },
  source: DiceSource = noDice,
) {
  const state = getEngine(b);
  const used: DiceRoll[] = [];
  const tape: DiceSource = {
    roll(sides) {
      const value = source.roll(sides);
      used.push({ sides, value });
      return value;
    },
  };
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const g = grappleOf(b, command.actor);
    if (!g) throw new Error('Персонаж не в захвате');
    const combat = state.wounds.combat;
    const followup =
      state.grappleFollowup?.actor === command.actor ? state.grappleFollowup.id : undefined;
    const r = resolveGrappleAction(
      combat,
      {
        id: command.id,
        type: command.type,
        actor: ref(command.actor),
        relationId: g.id,
        context: context(combat, command.actor, g.opponent),
        opponentContext: context(combat, g.opponent, command.actor),
        ...(followup ? { followupId: followup } : {}),
      } as Parameters<typeof resolveGrappleAction>[1],
      tape,
    );
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: r.state };
    delete next.grappleFollowup;
    if (r.result.followupId)
      next.grappleFollowup = { actor: command.actor, id: r.result.followupId };
    const logs: unknown[] = [...r.logs];
    let damage: unknown = null;
    for (const intent of r.result.intents)
      if (intent.type === 'PrimitiveDamageIntent' && intent.damage)
        damage = directDamage(
          b,
          next,
          {
            id: `${command.id}:damage`,
            actor: command.actor,
            target: g.opponent,
            weapon: `${command.actor}:hands`,
            targetActivity: 'REST',
          },
          intent.damage.expression,
          intent.location ?? 'Torso',
          true,
          tape,
          logs,
        );
    if (command.type === 'grapple-push' && r.result.distance > 0)
      next.pendingPush = {
        controller: command.actor,
        victim: g.opponent,
        maxDistance: r.result.distance,
        commandId: command.id,
      };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'grapple', {
      command,
      rolls: used,
      name: grappleActionName[command.type],
      opposed: r.result.opposed,
      released: r.result.relation === null,
      damage,
      distance: r.result.distance,
      committed: true,
    });
    return { status: 'RESOLVED' as const, result: r.result, damage };
  } catch (error) {
    append(b, 'grapple-rejected', {
      command,
      name: grappleActionName[command.type],
      ...engineReason(error),
      committed: false,
    });
    throw error;
  }
}
/** «Толкнуть» (ruling 141): the controller goes to `at`, the victim moves by the same offset. */
export function placePush(b: Battle, at: { x: number; y: number }) {
  const state = getEngine(b);
  const push = state.pendingPush;
  if (!push) throw new Error('Толчка, ждущего места, нет');
  const from = posOf(b, push.controller);
  const dx = at.x - from.x,
    dy = at.y - from.y;
  if (Math.hypot(dx, dy) > push.maxDistance + 0.75)
    throw new Error(`Толчок — не дальше ${push.maxDistance} м`);
  const victimFrom = posOf(b, push.victim);
  const victimAt = { x: victimFrom.x + dx, y: victimFrom.y + dy };
  const saved = { ...b.positions };
  b.positions[push.controller] = { x: -1000, y: -1000 };
  b.positions[push.victim] = { x: -2000, y: -2000 };
  const problem =
    placementProblemFor(b, push.controller, at) ?? placementProblemFor(b, push.victim, victimAt);
  b.positions = saved;
  if (problem) throw new Error(problem);
  const next = structuredClone(state);
  delete next.pendingPush;
  b.positions[push.controller] = { ...at };
  b.positions[push.victim] = victimAt;
  sync(b, next);
  append(b, 'push-placed', { at, victimAt, commandId: push.commandId });
}
export const pendingPush = (b: Battle) => getEngine(b).pendingPush ?? null;
/** Whether the weapon is in the owner's hands now (ruling 81). */
export function weaponInHand(b: Battle, weaponId: WeaponId): boolean {
  const combat = getEngine(b).wounds.combat;
  const ranged = combat.weapons[weaponId];
  if (ranged) return ranged.readied;
  return !!combat.melee?.weapons[weaponId]?.held;
}
export const weaponDropped = (b: Battle, weaponId: WeaponId) => {
  const c = getEngine(b).wounds.combat;
  return !!(c.weapons[weaponId]?.dropped ?? c.melee?.weapons[weaponId]?.dropped);
};
export const weaponHanging = (b: Battle, weaponId: WeaponId) => {
  const c = getEngine(b).wounds.combat;
  return !!(c.weapons[weaponId]?.hanging ?? c.melee?.weapons[weaponId]?.hanging);
};
/** Picking up or taking from a sling: СД, or 1 ОД once it is spent (ruling 82). */
export const pickUpCost = (b: Battle) =>
  getEngine(b).wounds.combat.session.turn?.flags.some((f) => f.startsWith('free-action:'))
    ? '1 ОД'
    : 'СД';
const slingOf = (b: Battle, weaponId: WeaponId) => {
  const [owner, index] = weaponId.split(':');
  return !!b.roster[owner!]?.character.weapons[Number(index)]?.sling;
};
/** Pick a weapon up from the floor or take it from the sling (ruling 82). */
export function pickUpWeapon(b: Battle, command: { id: string; actor: ActorId; weapon: WeaponId }) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const hanging = weaponHanging(b, command.weapon);
    if (b.barricades?.[command.weapon])
      throw new Error('Щит стоит баррикадой — его снимают отдельным действием (решение 193)');
    if (state.impaled?.[command.weapon])
      throw new Error('Оружие застряло в ране — его нужно извлечь (решение 119)');
    // Ruling 108: a knocked-out weapon is picked up only next to where it lies.
    const lying = b.loose?.[command.weapon];
    if (lying) {
      const p = posOf(b, command.actor);
      if (Math.hypot(p.x - lying.x, p.y - lying.y) > LOOSE_REACH)
        throw new Error('Оружие лежит дальше — сначала подойдите к нему (решение 108)');
    }
    const r = corePickUpWeapon(state.wounds.combat, {
      id: command.id,
      type: 'pick-up-weapon',
      actor: ref(command.actor),
      weaponId: command.weapon,
      context: context(state.wounds.combat, command.actor),
    });
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: r.state };
    next.committed.push(command.id);
    if (lying) {
      const rest = { ...b.loose };
      delete rest[command.weapon];
      b.loose = rest;
    }
    sync(b, next);
    append(b, 'pick-up-weapon', {
      command,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      from: hanging ? 'sling' : 'floor',
      cost: r.result.free ? 'СД' : '1 ОД',
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'pick-up-weapon-rejected', {
      command,
      ...engineReason(error),
      committed: false,
    });
    throw error;
  }
}
const hasTalentNamed = (b: Battle, actorId: ActorId, talent: string) =>
  canonicalTalents(b.roster[actorId]?.character.talents ?? []).includes(talent);
/** Cost of taking a weapon in hand: 1 ОД, or СД with «Быстрое выхватывание» (ruling 81). */
export const readyCost = (b: Battle, actorId: ActorId) =>
  hasTalentNamed(b, actorId, QUICK_DRAW_TALENT) ? 'СД' : '1 ОД';
/** Reload cost with «Быстрая перезарядка» (−1 ОД, 1 ОД → СД). */
export function reloadCost(b: Battle, actorId: ActorId, weaponId: WeaponId): string {
  const base = getEngine(b).wounds.combat.weapons[weaponId]?.template.profile.reload.odCost ?? 1;
  // A bow: the arrow goes on for the Free Action (ruling 164).
  if (weaponExpert(b, actorId, weaponId) || isBow(weaponOf(b, weaponId)?.arsenal)) return 'СД';
  const n = hasTalentNamed(b, actorId, RAPID_RELOAD_TALENT) ? base - 1 : base;
  return n <= 0 ? 'СД' : `${n} ОД`;
}
/**
 * Take a weapon in hand (ruling 81). Before the fight it is free (setting up); in the fight it
 * costs 1 ОД, or the Free Action with «Быстрое выхватывание».
 */
export function takeWeapon(
  b: Battle,
  command: { id: string; actor: ActorId; weapon: WeaponId; keep?: WeaponId },
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    const chosen = weaponOf(b, command.weapon);
    const unusable = chosen ? weaponProblem(chosen.arsenal) : 'Нет такого оружия';
    if (unusable)
      throw new Error(`${chosen?.name ?? 'Оружие'}: в бою пока не используется — ${unusable}`);
    let combat: CombatActionState;
    let cost = 'до боя';
    if (command.keep && !weaponInHandState(state, command.keep))
      throw new Error('Первое оружие уже не в руках');
    if (
      command.keep &&
      (twoHandedWeapon(state.wounds.combat, command.keep) ||
        twoHandedWeapon(state.wounds.combat, command.weapon))
    )
      throw new Error('Двуручное оружие нельзя держать вторым (решение 105)');
    const heldBefore = battleWeapons(b, command.actor)
      .map((w) => w.id)
      .filter((id) => weaponInHandState(state, id));
    if (!combatStarted(b))
      combat = putInHand(state.wounds.combat, command.actor, command.weapon, command.keep);
    else {
      movementGate(state, command.actor);
      const r = coreReadyWeapon(state.wounds.combat, {
        id: command.id,
        type: 'ready-weapon',
        actor: ref(command.actor),
        weaponId: command.weapon,
        ...(command.keep ? { keep: command.keep } : {}),
        context: context(state.wounds.combat, command.actor),
      });
      combat = r.state;
      cost = r.result.free ? 'СД' : '1 ОД';
    }
    // «Свободная ладонь» (ruling 181): a wrist weapon takes no hand — taking it keeps what was in
    // hand, and taking another weapon keeps the wrist weapon on.
    combat = setHeld(
      combat,
      freePalm(b, command.weapon) ? heldBefore : heldBefore.filter((id) => freePalm(b, id)),
    );
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat };
    // Setting up before the fight does not start it (combatStarted looks at committed ids).
    if (cost !== 'до боя') next.committed.push(command.id);
    sync(b, next);
    append(b, 'take-weapon', {
      command,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      cost,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'take-weapon-rejected', {
      command,
      ...engineReason(error),
      committed: false,
    });
    throw error;
  }
}
/** Drop the weapon in hand on the floor — the turn's Free Action (ruling 81). */
export function dropWeapon(b: Battle, command: { id: string; actor: ActorId; weapon: WeaponId }) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const sling = slingOf(b, command.weapon);
    const r = coreDropWeapon(state.wounds.combat, {
      id: command.id,
      type: 'drop-weapon',
      actor: ref(command.actor),
      weaponId: command.weapon,
      ...(sling ? { sling: true } : {}),
      context: context(state.wounds.combat, command.actor),
    });
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: r.state };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'drop-weapon', {
      command,
      sling,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'drop-weapon-rejected', {
      command,
      ...engineReason(error),
      committed: false,
    });
    throw error;
  }
}
/**
 * A shield that can be set up as a barricade (ruling 180/193): «Крепление» and «Зацепы» among
 * its properties and a readable «Оборонительное». Its cover ОБ is the best zone ОБ of the shield.
 */
export function barricadeShield(b: Battle, weapon: WeaponId): { ob: number } | null {
  const w = weaponOf(b, weapon)?.arsenal;
  if (!w) return null;
  const raw = w.properties.map((p) => p.raw.trim().toLowerCase());
  if (!raw.some((r) => r.startsWith('крепление')) || !raw.some((r) => r.startsWith('зацепы')))
    return null;
  const t = weaponTraits(w).traits.find((x) => x.name === 'Оборонительное');
  const z = t?.text ? shieldZones(t.text) : null;
  return z ? { ob: Math.max(z.head, z.arms, z.torso, z.legs) } : null;
}
/** The cell (by its top-left corner) touches the character's footprint, also diagonally. */
function cellNextTo(b: Battle, actor: ActorId, col: number, row: number) {
  const p = posOf(b, actor),
    f = fpOf(b, actor);
  const c0 = Math.round(p.x - f.width / 2),
    r0 = Math.round(p.y - f.height / 2);
  const inside = col >= c0 && col < c0 + f.width && row >= r0 && row < r0 + f.height;
  return !inside && col >= c0 - 1 && col <= c0 + f.width && row >= r0 - 1 && row <= r0 + f.height;
}
/**
 * «Установить щит» (ruling 193): for the Free Action the shield in hand stands in a cell next to
 * the owner as cover with its own ОБ (lost to hits like any cover) and blocks passage; shooting
 * from behind it is allowed. The cover height is the GM's call.
 */
export function deployShield(
  b: Battle,
  command: {
    id: string;
    actor: ActorId;
    weapon: WeaponId;
    col: number;
    row: number;
    height: CoverHeight;
  },
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    if (!combatStarted(b)) throw new Error('Щит ставят баррикадой в бою');
    const shield = barricadeShield(b, command.weapon);
    if (!shield)
      throw new Error('Баррикадой ставится щит с «Креплением» и «Зацепами» (решение 180)');
    if (!weaponInHandState(state, command.weapon)) throw new Error('Щит должен быть в руках');
    if (!cellNextTo(b, command.actor, command.col, command.row))
      throw new Error('Щит ставится в соседнюю клетку');
    const { col, row } = command;
    if (col < 0 || row < 0 || col >= b.map.cols || row >= b.map.rows)
      throw new Error('Клетка за краем карты');
    if (occupiedCells(b).has(`${col},${row}`)) throw new Error('Клетка занята');
    const cell = { x: col + 0.5, y: row + 0.5 };
    const blocked = footprintGeometryProblem(cell, { width: 1, height: 1 }, sceneGeometry(b));
    if (blocked) throw new Error(`Сюда щит не встанет: ${blocked}`);
    movementGate(state, command.actor);
    const r = coreDropWeapon(state.wounds.combat, {
      id: command.id,
      type: 'drop-weapon',
      actor: ref(command.actor),
      weaponId: command.weapon,
      context: context(state.wounds.combat, command.actor),
    });
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: r.state };
    next.committed.push(command.id);
    // Cover lost by an earlier stand of this shield does not carry over.
    if (next.coverLoss) delete next.coverLoss[barricadeObstacleId(command.weapon)];
    sync(b, next);
    const label = weaponOf(b, command.weapon)?.name ?? 'Щит';
    const entry: Barricade = {
      actor: command.actor,
      col,
      row,
      ob: shield.ob,
      height: command.height,
      label,
    };
    b.barricades = { ...b.barricades, [command.weapon]: entry };
    b.sceneRevision += 1;
    append(b, 'deploy-shield', { command, weaponName: label, ob: shield.ob, committed: true });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'deploy-shield-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/**
 * Take a barricade shield down (ruling 193), for the Free Action from a cell next to it: «взять»
 * — the owner takes it back in hand; «повалить» — anyone knocks it over, it lies in its cell.
 */
export function removeBarricade(
  b: Battle,
  command: { id: string; actor: ActorId; weapon: WeaponId; mode: 'take' | 'topple' },
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    const bar = b.barricades?.[command.weapon];
    if (!bar) throw new Error('Этот щит не стоит баррикадой');
    if (!cellNextTo(b, command.actor, bar.col, bar.row))
      throw new Error('Нужно стоять рядом со щитом');
    if (command.mode === 'take' && bar.actor !== command.actor)
      throw new Error('Взять щит в руки может его владелец; остальные могут его повалить');
    movementGate(state, command.actor);
    const combat = state.wounds.combat;
    const r =
      command.mode === 'take'
        ? corePickUpWeapon(combat, {
            id: command.id,
            type: 'pick-up-weapon',
            actor: ref(command.actor),
            weaponId: command.weapon,
            context: context(combat, command.actor),
          })
        : resolveCombatAction(
            combat,
            {
              id: command.id,
              type: 'free-action',
              actor: ref(command.actor),
              context: context(combat, command.actor),
            },
            noDice,
          );
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: r.state };
    next.committed.push(command.id);
    sync(b, next);
    const rest = { ...b.barricades };
    delete rest[command.weapon];
    b.barricades = rest;
    if (command.mode === 'topple')
      b.loose = { ...b.loose, [command.weapon]: { x: bar.col + 0.5, y: bar.row + 0.5 } };
    b.sceneRevision += 1;
    append(b, 'remove-barricade', { command, weaponName: bar.label, committed: true });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'remove-barricade-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/** «Складной приклад» (ruling 197): the stock is folded or unfolded for the Free Action. */
export function toggleStock(b: Battle, command: { id: string; actor: ActorId; weapon: WeaponId }) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    const w = weaponOf(b, command.weapon);
    if (!w?.combat.some((e) => e.kind === 'folding-stock'))
      throw new Error('У этого оружия нет складного приклада');
    const folded = !state.folded?.[command.weapon];
    const next = structuredClone(state);
    if (combatStarted(b)) {
      movementGate(state, command.actor);
      const combat = state.wounds.combat;
      const r = resolveCombatAction(
        combat,
        {
          id: command.id,
          type: 'free-action',
          actor: ref(command.actor),
          context: context(combat, command.actor),
        },
        noDice,
      );
      next.wounds = { ...next.wounds, combat: r.state };
      next.committed.push(command.id);
    }
    const rest = { ...next.folded };
    if (folded) rest[command.weapon] = true;
    else delete rest[command.weapon];
    next.folded = rest;
    sync(b, next);
    append(b, 'toggle-stock', { command, folded, weaponName: w.name, committed: true });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'toggle-stock-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/**
 * Плазма Астартес (ruling 201): back to the standard mode from the maximal one — an НС +0 test
 * for the Free Action; success — the weapon cools a turn in the standard mode.
 */
export function plasmaStandard(
  b: Battle,
  command: { id: string; actor: ActorId; weapon: WeaponId },
  source: DiceSource,
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    if (state.rmpStreak?.[command.weapon] === undefined)
      throw new Error('Оружие не в максимальном режиме РМП');
    movementGate(state, command.actor);
    const combat = state.wounds.combat;
    const free = resolveCombatAction(
      combat,
      {
        id: command.id,
        type: 'free-action',
        actor: ref(command.actor),
        context: context(combat, command.actor),
      },
      noDice,
    );
    checkInjurySight(b, state, command.actor);
    const ns = combatant(b, command.actor).character.characteristics.НС;
    const check = resolveCheck(
      { baseValue: ns.value, finalSuper: ns.super, context: context(combat, command.actor) },
      source,
    ).result;
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: free.state };
    next.committed.push(command.id);
    if (check.outcome === 'success') {
      const rest = { ...next.rmpStreak };
      delete rest[command.weapon];
      next.rmpStreak = rest;
      next.overheated = {
        ...next.overheated,
        [command.weapon]: next.wounds.combat.session.roundNumber,
      };
    }
    sync(b, next);
    append(b, 'plasma-standard', {
      command,
      check,
      rolls: [check.rawRoll],
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      committed: true,
    });
    return { status: 'RESOLVED' as const, success: check.outcome === 'success' };
  } catch (error) {
    append(b, 'plasma-standard-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}
/** Shots fired in a row in the maximal plasma mode (ruling 201); null — not in it. */
export const rmpStreak = (b: Battle, weapon: WeaponId) => getEngine(b).rmpStreak?.[weapon] ?? null;
/** Whether the weapon's stock is folded now. */
export const stockFolded = (b: Battle, weapon: WeaponId) => !!getEngine(b).folded?.[weapon];
/** Magazine, jam and reload progress of a ranged weapon now. */
export function weaponState(b: Battle, weaponId: WeaponId) {
  const combat = getEngine(b).wounds.combat;
  const w = combat.weapons[weaponId];
  const c = w?.loadedContainerId ? combat.containers[w.loadedContainerId] : undefined;
  return {
    rounds: c?.currentRounds ?? 0,
    jammed: !!w?.jammed,
    reloading: w?.reloadProgress
      ? `${w.reloadProgress.odSpent} из ${w.template.profile.reload.odCost} ОД`
      : null,
  };
}
/** Talent «Бугрящиеся бицепсы»: heavy weapons fire from the hands without penalties. */
export const heavyFromHands = (b: Battle, actorId: ActorId) =>
  canonicalTalents(b.roster[actorId]?.character.talents ?? []).includes(HEAVY_FROM_HANDS_TALENT);
/** Whether a participant's ranged weapon stands on a support now («Бой» A55). */
export function weaponBraced(b: Battle, weaponId: WeaponId): boolean {
  return !!getEngine(b).wounds.combat.weapons[weaponId]?.braced;
}
/**
 * «Установить на опору» (1 ОД, «Бой» A55): a heavy weapon on a support may fire bursts and
 * loses the −30 for firing unbraced. Any movement of the owner takes it off (ruling 41).
 */
export function braceWeapon(b: Battle, command: { id: string; actor: ActorId; weapon: WeaponId }) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const resolved = coreBraceWeapon(state.wounds.combat, {
      id: command.id,
      type: 'brace-weapon',
      actor: ref(command.actor),
      weaponId: command.weapon,
      context: context(state.wounds.combat, command.actor),
    });
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: resolved.state };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'brace', {
      command,
      weaponName: weaponOf(b, command.weapon)?.name ?? command.weapon,
      odBefore: resolved.execution.odBefore,
      odAfter: resolved.execution.odAfter,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'brace-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}

export type MeleeStanceName = 'standard' | 'defensive' | 'palisade';
export const stanceLabel: Record<MeleeStanceName, string> = {
  standard: 'Обычная',
  defensive: 'Защитная',
  palisade: 'Частокол',
};
export const gripLabel: Record<MeleeGrip, string> = {
  'one-handed': 'Одной рукой',
  'two-handed': 'Двумя руками',
  close: 'Ближний хват',
  fist: 'Кулак (обух)',
  mordhau: 'Мордхау',
};
/** Current melee stance, grip and the grips of a melee weapon (ruling 177, Core limits). */
export function meleeStance(b: Battle, actor: ActorId, weapon?: WeaponId) {
  const melee = getEngine(b).wounds.combat.melee;
  const a = melee?.actors[actor];
  const w = weapon ? melee?.weapons[weapon] : undefined;
  return {
    stance: (a?.stance ?? 'standard') as MeleeStanceName,
    grip: a?.grip ?? 'one-handed',
    grips: (w?.template.profile.validGrips ?? []) as MeleeGrip[],
    family: w?.template.profile.family ?? null,
  };
}
/**
 * «Сменить стойку или хват» — the turn's Free Action (СД, ruling 21) through the Core
 * `changeMeleeStanceGrip`; the grip belongs to the melee weapon given (it becomes current).
 */
export function changeStanceGrip(
  b: Battle,
  command: {
    id: string;
    actor: ActorId;
    weapon: WeaponId;
    stance?: MeleeStanceName;
    grip?: MeleeGrip;
  },
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const melee = state.wounds.combat.melee;
    if (!melee?.weapons[command.weapon]) throw new Error('Это не оружие ближнего боя');
    if (!weaponInHandState(state, command.weapon)) throw new Error('Это оружие не в руках');
    const before = melee.actors[command.actor]!;
    const combat: CombatActionState = {
      ...state.wounds.combat,
      melee: {
        ...melee,
        actors: { ...melee.actors, [command.actor]: { ...before, weaponId: command.weapon } },
      },
    };
    const resolved = changeMeleeStanceGrip(combat, {
      id: command.id,
      type: 'change-stance-grip',
      actor: ref(command.actor),
      ...(command.stance ? { stance: command.stance } : {}),
      ...(command.grip ? { grip: command.grip } : {}),
      context: context(combat, command.actor),
    });
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: resolved.state };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'stance', {
      command,
      from: { stance: before.stance, grip: before.grip },
      to: resolved.result,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'stance-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}

/**
 * «Лечь» / «Присесть» — the turn's Free Action (СД, ruling 21; Core «prone» / «kneel»).
 */
export function changePosture(
  b: Battle,
  command: { id: string; actor: ActorId; to: 'prone' | 'kneeling' },
) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const runtime = state.wounds.combat.actors[command.actor]!;
    if (runtime.posture === command.to)
      throw new Error(command.to === 'prone' ? 'Персонаж уже лежит' : 'Персонаж уже на колене');
    const combat = state.wounds.combat;
    const resolved = resolveCombatAction(
      combat,
      {
        id: command.id,
        type: command.to === 'prone' ? 'prone' : 'kneel',
        actor: ref(command.actor),
        context: context(combat, command.actor),
      },
      noDice,
    );
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: resolved.state };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'posture', {
      command,
      from: runtime.posture,
      to: resolved.state.actors[command.actor]!.posture,
      odBefore: resolved.execution.odBefore,
      odAfter: resolved.execution.odAfter,
      coreLogs: resolved.logs,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'posture-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}

/** «Встать» (1 ОД) through the accepted Core; available only when the actor is not standing. */
export function standUp(b: Battle, command: { id: string; actor: ActorId }) {
  const state = getEngine(b);
  try {
    combatant(b, command.actor);
    if (state.committed.includes(command.id)) throw new Error('Команда уже исполнена');
    movementGate(state, command.actor);
    const runtime = state.wounds.combat.actors[command.actor]!;
    if (runtime.posture === 'standing') throw new Error('Персонаж уже стоит');
    const combat = state.wounds.combat;
    const resolved = resolveCombatAction(
      combat,
      {
        id: command.id,
        type: 'stand',
        actor: ref(command.actor),
        context: context(combat, command.actor),
      },
      noDice,
    );
    const next = structuredClone(state);
    next.wounds = { ...next.wounds, combat: resolved.state };
    next.committed.push(command.id);
    sync(b, next);
    append(b, 'posture', {
      command,
      from: runtime.posture,
      to: resolved.state.actors[command.actor]!.posture,
      odBefore: resolved.execution.odBefore,
      odAfter: resolved.execution.odAfter,
      coreLogs: resolved.logs,
      committed: true,
    });
    return { status: 'RESOLVED' as const };
  } catch (error) {
    append(b, 'posture-rejected', { command, ...engineReason(error), committed: false });
    throw error;
  }
}

/**
 * Changes a token's occupied area before combat. The top-left cell stays where it is; the
 * new footprint must fit on the map without overlapping other tokens.
 */
export function setFootprint(b: Battle, id: ActorId, footprint: Footprint) {
  if (combatStarted(b)) throw new Error('Площадь токена меняется только до начала боя.');
  combatant(b, id);
  validateFootprint(footprint);
  const old = fpOf(b, id);
  const center = posOf(b, id);
  const anchor = { col: center.x - old.width / 2, row: center.y - old.height / 2 };
  const next = { x: anchor.col + footprint.width / 2, y: anchor.row + footprint.height / 2 };
  const problem = placementProblemFor(b, id, next, footprint);
  if (problem) throw new Error(problem);
  b.footprints[id] = { width: footprint.width, height: footprint.height };
  b.positions[id] = next;
  append(b, 'footprint', {
    actor: id,
    footprint: fpOf(b, id),
    center: next,
    cells: cellsOf(next, footprint),
  });
}

/** A map draft was refused; the scene is unchanged. Lists every map and token problem. */
export class MapApplyRejected extends Error {
  override readonly name = 'MapApplyRejected';
  constructor(
    readonly mapProblems: string[],
    readonly tokenProblems: { actor: ActorId; problem: string }[],
    nameOf: (id: ActorId) => string = (id) => id,
  ) {
    super(
      [...mapProblems, ...tokenProblems.map((t) => `${nameOf(t.actor)}: ${t.problem}`)].join(' '),
    );
  }
}
/**
 * Applies a map draft as one command, before combat only. The map and any token
 * re-placements from the draft are validated together; nothing is applied on failure, and
 * no token is moved or clipped implicitly.
 */
export type BackgroundSummary = { mime: string; widthPx: number; heightPx: number };
export function applyMap(
  b: Battle,
  draft: { map: MapDocument; positions: Record<ActorId, { x: number; y: number }> },
  /** Replay only: the snapshot had a background whose bytes the replay does not carry. */
  options: { omittedBackground?: BackgroundSummary | null } = {},
) {
  if (combatStarted(b))
    throw new Error('Карту можно менять только на этапе расстановки, до начала боя.');
  const map = structuredClone(draft.map);
  const positions = structuredClone(draft.positions);
  const problems = mapProblems(map);
  const conflicts = problems.some((p) => /Ширина|Высота/.test(p))
    ? []
    : tokenConflicts(map, positions, b.footprints);
  if (problems.length || conflicts.length)
    throw new MapApplyRejected(problems, conflicts, (id) => actorName(b, id));
  const repositioned = actorIds(b)
    .filter((id) => positions[id]!.x !== posOf(b, id).x || positions[id]!.y !== posOf(b, id).y)
    .map((id) => ({
      actor: id,
      from: posOf(b, id),
      to: positions[id]!,
      cells: cellsOf(positions[id]!, fpOf(b, id)),
    }));
  b.map = map;
  delete b.barricades;
  b.mapRevision += 1;
  b.doors = initialDoorStates(map);
  b.locks = {};
  b.sceneRevision += 1;
  for (const r of repositioned) b.positions[r.actor] = r.to;
  append(b, 'map-applied', {
    // Geometry snapshot ID for replays (layers stored once); background bytes are visual
    // and left out.
    snapshot: storeSnapshot(b.snapshots, map),
    backgroundOmitted: map.background !== null || !!options.omittedBackground,
    positions,
    id: map.id,
    name: map.name,
    cols: map.cols,
    rows: map.rows,
    floorCells: Object.keys(map.floor).length,
    decorations: map.decorations.length,
    background: map.background
      ? {
          mime: map.background.mime,
          widthPx: map.background.widthPx,
          heightPx: map.background.heightPx,
        }
      : (options.omittedBackground ?? null),
    revision: b.mapRevision,
    repositioned,
  });
  return { status: 'RESOLVED' as const, revision: b.mapRevision };
}

/**
 * Opens or closes a door during setup only (changing doors in combat waits for the author,
 * TZ question 3). Closing is refused while a token's footprint spans the doorway.
 */
export const doorLocked = (b: Battle, doorId: string) =>
  b.locks[doorId] ?? b.map.doors.find((d) => d.id === doorId)?.locked ?? false;
/**
 * Open or close a door. `by` — a character in combat spends the turn's Free Action, from any
 * distance (author rulings 10 and 44); a locked door does not open this way. Without `by` the
 * GM changes the door at any moment at no cost (ruling 10).
 */
export function setDoorOpen(b: Battle, doorId: string, open: boolean, by?: ActorId) {
  const door = b.map.doors.find((d) => d.id === doorId);
  if (!door) throw new Error('Такой двери нет на карте');
  const current = b.doors[doorId] ?? door.open;
  if (current === open) throw new Error(open ? 'Дверь уже открыта' : 'Дверь уже закрыта');
  let freeAction: ReturnType<typeof resolveCombatAction> | null = null;
  if (by) {
    if (!combatStarted(b)) throw new Error('До начала боя двери переключает ведущий');
    const state = getEngine(b);
    movementGate(state, by);
    if (open && doorLocked(b, doorId))
      throw new Error('Дверь заперта: её отпирает ведущий или взлом');
    const combat = state.wounds.combat;
    freeAction = resolveCombatAction(
      combat,
      {
        id: `door:${doorId}:${b.log.length + 1}`,
        type: 'free-action',
        actor: ref(by),
        context: context(combat, by),
      },
      noDice,
    );
  }
  if (!open) {
    const g = buildGeometry(b.map, { ...b.doors, [doorId]: false });
    for (const id of actorIds(b)) {
      const problem = footprintGeometryProblem(posOf(b, id), fpOf(b, id), g);
      if (problem)
        throw new Error(`Нельзя закрыть дверь: ${actorName(b, id)} стоит в проёме (${problem})`);
    }
  }
  if (freeAction) {
    const next = structuredClone(getEngine(b));
    next.wounds = { ...next.wounds, combat: freeAction.state };
    sync(b, next);
  }
  b.doors = { ...b.doors, [doorId]: open };
  b.sceneRevision += 1;
  const line = segmentLine(door.from, door.to);
  append(b, 'door', {
    doorId,
    open,
    by: by ?? null,
    freeAction: Boolean(freeAction),
    inCombat: combatStarted(b),
    from: door.from,
    to: door.to,
    edges: line ? line.to - line.from : 0,
  });
  return { status: 'RESOLVED' as const };
}
/** The GM locks or unlocks a door at any moment (ruling 17: the GM sets the lock). */
export function setDoorLocked(b: Battle, doorId: string, locked: boolean) {
  const door = b.map.doors.find((d) => d.id === doorId);
  if (!door) throw new Error('Такой двери нет на карте');
  if (doorLocked(b, doorId) === locked)
    throw new Error(locked ? 'Дверь уже заперта' : 'Дверь уже не заперта');
  if (locked && (b.doors[doorId] ?? door.open))
    throw new Error('Открытую дверь нельзя запереть: сначала закройте её');
  b.locks = { ...b.locks, [doorId]: locked };
  append(b, 'door-lock', { doorId, locked });
  return { status: 'RESOLVED' as const };
}
