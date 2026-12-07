import { useState } from 'react';
import { AttackReadout, Lamp, Nixie } from './kit/Kit';
import type { BleedingActivity } from '@kadat/contracts';
import type { CalledLocation, FireMode, MeleeGrip } from '@kadat/contracts';
import {
  weaponSupport,
  attackLineProblem,
  weaponState,
  weaponSpares,
  stabilizeTargets,
  partialOf,
  medicaBonus,
  fireChargeDestination,
  chargeUnavailable,
  weaponInHand,
  weaponDropped,
  weaponHanging,
  barricadeShield,
  stockFolded,
  poweredWeapon,
  magStatus,
  watchProblem,
  flechettesLeft,
  oneShotLoaded,
  getEngine,
  rmpStreak,
  pickUpCost,
  readyCost,
  reloadCost,
  entanglement,
  corrodedZones,
  impalements,
  firstClassKind,
  grappleOf,
  grappleActionName,
  type GrappleActionType,
  otherWeaponInHand,
  oneHandedWeapon,
  disarmOptions,
  attackWeapon,
  isFists,
  chargeDestination,
  meleeAttackKinds,
  type TurnActionType,
  type Zone,
  type MoveMode,
  type MoveOption,
  type turnInfo as TurnInfoFn,
  type AttackPreview,
  meleeStance,
  stanceLabel,
  gripLabel,
  type MeleeStanceName,
  watchTriggerLabel,
  type WatchTrigger,
} from '../game/engine';
import { describeEntry, type JournalTone } from '../game/journal';
import {
  actorIds,
  actorName,
  battleWeapons,
  posOf,
  type ActorId,
  type Battle,
  type WeaponId,
} from '../game/model';
import { fireModes, isThrown, throwRange, weaponKind, weaponProblem } from '../game/combatants';
import { weaponTraits } from '../game/arsenal';
import type { CoverHeight } from '../game/map';
import { MAG, MAG_OFF } from '../../../../packages/canonical-data/src/mag-power';

const DIRECTIONS = [
  { label: 'С', dx: 0, dy: -1 },
  { label: 'СВ', dx: 1, dy: -1 },
  { label: 'В', dx: 1, dy: 0 },
  { label: 'ЮВ', dx: 1, dy: 1 },
  { label: 'Ю', dx: 0, dy: 1 },
  { label: 'ЮЗ', dx: -1, dy: 1 },
  { label: 'З', dx: -1, dy: 0 },
  { label: 'СЗ', dx: -1, dy: -1 },
] as const;
/** Top-left cell and size of a token's footprint. */
function footCells(battle: Battle, actor: ActorId) {
  const p = battle.positions[actor] ?? { x: 0, y: 0 };
  const f = battle.footprints[actor] ?? { width: 1, height: 1 };
  return { c0: Math.round(p.x - f.width / 2), r0: Math.round(p.y - f.height / 2), ...f };
}
function barricadeNear(battle: Battle, actor: ActorId, col: number, row: number) {
  const { c0, r0, width, height } = footCells(battle, actor);
  return col >= c0 - 1 && col <= c0 + width && row >= r0 - 1 && row <= r0 + height;
}
/** «Поставить щит баррикадой» (ruling 193): a side of the token and the cover height. */
function ShieldDeploy(props: {
  battle: Battle;
  actor: ActorId;
  weapon: WeaponId;
  name: string;
  canAct: boolean;
  onDeploy: (weapon: WeaponId, col: number, row: number, height: CoverHeight) => void;
}) {
  const [dir, setDir] = useState(2);
  const [height, setHeight] = useState<CoverHeight | ''>('');
  const { c0, r0, width, height: h } = footCells(props.battle, props.actor);
  const d = DIRECTIONS[dir]!;
  const col = d.dx < 0 ? c0 - 1 : d.dx > 0 ? c0 + width : c0;
  const row = d.dy < 0 ? r0 - 1 : d.dy > 0 ? r0 + h : r0;
  return (
    <div className="weapon-actions">
      <div>
        <strong>{props.name}</strong>
        <span className="muted small">
          {' '}
          · баррикадой: ОБ {barricadeShield(props.battle, props.weapon)?.ob}
        </span>
      </div>
      <div className="row">
        <select
          aria-label="Сторона щита"
          value={dir}
          onChange={(e) => setDir(Number(e.target.value))}
        >
          {DIRECTIONS.map((x, i) => (
            <option key={x.label} value={i}>
              {x.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Высота укрытия"
          title="Высоту укрытия определяет ведущий"
          value={height}
          onChange={(e) => setHeight(e.target.value as CoverHeight | '')}
        >
          <option value="">высота (ГМ)</option>
          <option value="low">низкое</option>
          <option value="medium">среднее</option>
          <option value="high">высокое</option>
        </select>
        <button
          type="button"
          disabled={!props.canAct || !height}
          onClick={() => height && props.onDeploy(props.weapon, col, row, height)}
        >
          Поставить баррикадой <span className="muted small">СД</span>
        </button>
      </div>
    </div>
  );
}

type TurnInfo = ReturnType<typeof TurnInfoFn>;

export type DiceMode = 'random' | 'fixed' | 'seed';
export interface DiceSettings {
  mode: DiceMode;
  fixed: string;
  seed: number;
}

export function TurnBar(props: {
  battle: Battle;
  info: TurnInfo;
  onStart: () => void;
  onNextTurn: () => void;
  startBlocked?: string | null;
}) {
  const { info } = props;
  const name = (id: ActorId) => actorName(props.battle, id);
  const odMax = 2;
  return (
    <section className="panel turn-bar" aria-label="Ход и раунд">
      <div className="turn-head">
        {info.started && <Nixie value={String(info.round).padStart(2, '0')} label="Раунд" />}
        <div className="turn-title">
          <span className="eyebrow">{info.started ? `Раунд ${info.round}` : 'Подготовка'}</span>
          <h2>{info.started ? `Ход: ${name(info.active)}` : 'Расстановка участников'}</h2>
        </div>
        {info.turnActive && info.od !== null && (
          <div className="od" aria-label={`Очки действий: ${info.od} из ${odMax}`}>
            {Array.from({ length: Math.max(odMax, info.od) }, (_, i) => (
              <Lamp key={i} className="pip" on={i < info.od!} color="amber" label={`ОД ${i + 1}`} />
            ))}
            <span className="od-label">ОД</span>
          </div>
        )}
      </div>
      <ol className="initiative">
        {info.order.map((id) => (
          <li key={id} className={info.started && id === info.active ? 'current' : ''}>
            <span>
              {name(id)}
              {info.started && <span className="muted small"> · иниц. {info.initiative[id]}</span>}
            </span>
            <span className="muted small reaction">
              <Lamp on={!!info.reactions[id]} color="green" label="Реакция" />
              Реакция: {info.reactions[id] ? 'доступна' : 'потрачена'}
            </span>
          </li>
        ))}
      </ol>
      {!info.started ? (
        <div className="stack">
          <p className="muted small">
            При начале боя бросается инициатива: 1к10 + бЛВ, равные перебрасываются.
          </p>
          <button
            type="button"
            className="primary"
            onClick={props.onStart}
            disabled={!!props.startBlocked}
          >
            Начать бой
          </button>
          {props.startBlocked && <p className="muted small">{props.startBlocked}</p>}
        </div>
      ) : (
        <button
          type="button"
          className="kit-confirm"
          onClick={props.onNextTurn}
          disabled={!!info.pending || (!info.turnActive && !info.pendingTurn)}
        >
          {info.pendingTurn ? 'Продолжить начало хода' : 'Передать ход'}
        </button>
      )}
    </section>
  );
}

export function PendingBanner(props: {
  info: TurnInfo;
  onResume: () => void;
  onAnswer: (key: string, value: number) => void;
  onCancel: () => void;
}) {
  const { pending, pendingTurn } = props.info;
  const [value, setValue] = useState('');
  if (!pending && !pendingTurn) return null;
  const q = pending?.question;
  if (q)
    return (
      <section className="panel pending question" role="alertdialog" aria-label="Вопрос ведущему">
        <span className="eyebrow">Вопрос ведущему</span>
        <p>{q.text}</p>
        {q.options ? (
          <div className="row">
            {q.options.map((o) => (
              <button key={o.value} type="button" onClick={() => props.onAnswer(q.key, o.value)}>
                {o.label}
              </button>
            ))}
          </div>
        ) : (
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (value.trim() !== '' && Number.isInteger(Number(value)))
                props.onAnswer(q.key, Number(value));
            }}
          >
            <input
              type="number"
              step={1}
              min={q.min}
              max={q.max}
              value={value}
              aria-label="Ответ"
              onChange={(e) => setValue(e.target.value)}
            />
            <button type="submit" className="primary">
              Ответить
            </button>
          </form>
        )}
        <p className="muted small">
          Уже брошенные кубики сохранены: после ответа действие продолжится с ними.
        </p>
      </section>
    );
  return (
    <section className="panel pending" role="alert">
      <span className="eyebrow">Действие остановлено</span>
      <p>{pending?.reason ?? pendingTurn?.reason}</p>
      {pending && (
        <p className="muted small detail">
          Сохранено кубиков: {pending.savedDice}. При продолжении бросаются только недостающие.
        </p>
      )}
      <div className="row">
        <button type="button" onClick={props.onResume}>
          Продолжить с кубиками
        </button>
        {pending && (
          <button type="button" onClick={props.onCancel} disabled={pending.savedDice > 0}>
            Отменить неначатую
          </button>
        )}
      </div>
    </section>
  );
}

export function MovePanel(props: {
  options: MoveOption[];
  selectedMode: MoveMode | null;
  onSelectMode: (mode: MoveMode | null) => void;
  onMoveTo: (x: number, y: number) => void;
  position: { x: number; y: number };
  canAct: boolean;
  posture: 'standing' | 'kneeling' | 'prone';
  onStand: () => void;
  /** «Лечь» / «Присесть» for the turn's Free Action (ruling 21). */
  onPosture: (to: 'prone' | 'kneeling') => void;
  footprint: { width: number; height: number };
  mapSize: { cols: number; rows: number };
  /** Route by clicked points (author ruling 8). */
  route: { x: number; y: number }[] | null;
  routePlan: { meters: number; difficult: number; cost: number; reason: string | null } | null;
  onRouteMode: (on: boolean) => void;
  onRouteUndo: () => void;
  onRouteGo: () => void;
}) {
  const [x, setX] = useState('');
  const [y, setY] = useState('');
  const chosen = props.options.find((o) => o.mode === props.selectedMode && o.available);
  // One shared refusal (e.g. a stopped action) is shown once instead of under every mode.
  const reasons = new Set(props.options.map((o) => (o.available ? null : (o.reason ?? null))));
  const common = reasons.size === 1 ? [...reasons][0] : null;
  return (
    <div className="stack">
      {common && <p className="muted small">{common}</p>}
      <p className="muted small detail">
        Дистанцию и расход ОД определяет движок KADAT (лист «Бой»). Карта лишь измеряет прямое
        расстояние в метрах.
      </p>
      <ul className="move-modes">
        {props.options.map((o) => (
          <li key={o.mode}>
            <button
              type="button"
              className={`mode ${props.selectedMode === o.mode ? 'chosen' : ''}`}
              disabled={!o.available}
              aria-pressed={props.selectedMode === o.mode}
              onClick={() => props.onSelectMode(props.selectedMode === o.mode ? null : o.mode)}
            >
              <span className="mode-name">{o.label}</span>
              <span className="mode-cost">{o.cost}</span>
              <span className="mode-range">
                {o.maxDistance !== null ? `${o.maxDistance} м` : '—'}
              </span>
            </button>
            {!o.available && o.reason && !common && (
              <p className={`reason ${o.blockedBy === 'author' ? 'note-author' : 'muted small'}`}>
                {o.reason}
              </p>
            )}
          </li>
        ))}
      </ul>
      {chosen && (
        <div className="route-box" data-testid="route-box">
          <label className="check">
            <input
              type="checkbox"
              checked={props.route !== null}
              onChange={(e) => props.onRouteMode(e.target.checked)}
            />
            Маршрут по точкам: щёлкайте по карте, затем «Идти»
          </label>
          {props.route !== null && (
            <>
              <p className="small" data-testid="route-summary">
                {props.route.length === 0
                  ? 'Точек нет: щёлкните первую точку на карте.'
                  : `Точек: ${props.route.length} · путь ${props.routePlan!.meters.toFixed(2)} м` +
                    (props.routePlan!.difficult > 0
                      ? ` · трудная местность ${props.routePlan!.difficult.toFixed(2)} м (вдвое)`
                      : '') +
                    ` · стоит ${props.routePlan!.cost.toFixed(2)} из ${chosen.maxDistance} м`}
              </p>
              {props.routePlan?.reason && (
                <p className="reason note-warning small">{props.routePlan.reason}</p>
              )}
              <div className="row">
                <button
                  type="button"
                  className="primary"
                  disabled={
                    !props.canAct || !props.route.length || props.routePlan?.reason !== null
                  }
                  onClick={props.onRouteGo}
                >
                  Идти
                </button>
                <button type="button" disabled={!props.route.length} onClick={props.onRouteUndo}>
                  Убрать точку
                </button>
              </div>
            </>
          )}
        </div>
      )}
      <div className="row posture-row">
        {props.posture !== 'standing' && (
          <button type="button" onClick={props.onStand} disabled={!props.canAct}>
            Встать (1 ОД) — персонаж {props.posture === 'prone' ? 'лежит' : 'на колене'}
          </button>
        )}
        {props.posture !== 'prone' && (
          <button type="button" onClick={() => props.onPosture('prone')} disabled={!props.canAct}>
            Лечь (СД)
          </button>
        )}
        {props.posture === 'standing' && (
          <button
            type="button"
            onClick={() => props.onPosture('kneeling')}
            disabled={!props.canAct}
          >
            Присесть на колено (СД)
          </button>
        )}
      </div>
      {chosen && (
        <form
          className="coords-form detail"
          onSubmit={(e) => {
            e.preventDefault();
            // The typed cell is the top-left cell of the token's area.
            props.onMoveTo(
              Number(x) + props.footprint.width / 2,
              Number(y) + props.footprint.height / 2,
            );
          }}
        >
          <span className="muted small">
            Или клетка назначения — левая верхняя клетка токена (сейчас{' '}
            {props.position.x - props.footprint.width / 2},{' '}
            {props.position.y - props.footprint.height / 2}):
          </span>
          <label>
            Столбец
            <input
              type="number"
              step={1}
              min={0}
              max={props.mapSize.cols - props.footprint.width}
              required
              value={x}
              onChange={(e) => setX(e.target.value)}
            />
          </label>
          <label>
            Строка
            <input
              type="number"
              step={1}
              min={0}
              max={props.mapSize.rows - props.footprint.height}
              required
              value={y}
              onChange={(e) => setY(e.target.value)}
            />
          </label>
          <button type="submit" disabled={!props.canAct}>
            Переместить
          </button>
        </form>
      )}
    </div>
  );
}

export interface AttackForm {
  target: ActorId;
  weapon: WeaponId;
  mode: FireMode;
  shots: number;
  /** «Зубья-флешеты» fired with this blow (ruling 197). */
  flechettes?: boolean | undefined;
  /** «Модуль одного выстрела» fired for the Free Action with this blow (F53, решение 215). */
  oneShot?: boolean | undefined;
  /** Power mode of the weapon (ruling 197); absent or empty — the base one. */
  power?: string | undefined;
  /** «Избирательная атака» (2 ОД): chosen location, or none for an ordinary attack. */
  called: CalledLocation | '';
  modifier: number;
  activity: BleedingActivity;
  /** Reaction of the target chosen by its player or the GM. */
  defense: 'DECLINE' | 'DODGE' | 'PARRY';
  /** Attack with both weapons in hand (ruling 105). */
  dual?: boolean;
  /** «Стремительная» / «Молниеносная атака» (ruling 130). */
  meleeBase?: 'swift' | 'lightning' | 'cautious' | 'reckless' | '';
  /** Melee technique: grapple, stun, knockdown (core «Бой»). */
  technique?: 'grapple' | 'stun' | 'knockdown' | '';
  /** War hammer: strike with the spike (ruling 166). */
  spike?: boolean;
  /** «Опционально»: the optional property activated for the Free Action (ruling 173). */
  optional?: string;
}

export function AttackPanel(props: {
  attacker: ActorId;
  /** ADR 0007: the attack test's target before the roll. */
  preview?: AttackPreview | null;
  form: AttackForm;
  onChange: (form: AttackForm) => void;
  onAttack: () => void;
  canAct: boolean;
  attackedThisTurn: boolean;
  battle: Battle;
  /** The selected weapon stands on a support («Бой» A55). */
  braced: (weaponId: string) => boolean;
  /** Weapon in hand (ruling 81) and the cost of taking another. */
  inHand: (weaponId: string) => boolean;
  readyCost: string;
  onTake: (weaponId: string, keep?: string) => void;
  /** Talent «Бугрящиеся бицепсы»: heavy weapons from the hands without penalties. */
  fromHands: boolean;
  onBrace: (weaponId: string) => void;
  /** «Разоружение» of the target's weapon in hand (1 ОД). */
  onDisarm?: (weaponId: string) => void;
  /** «Натиск» to the cell next to the target (2 ОД). */
  onCharge?: (at: { x: number; y: number }) => void;
  /** «Неистовый натиск»: the extra reckless attack for the reaction (ruling 157). */
  onFurious?: (() => void) | undefined;
  /** Thrown weapon: pick the cell on the map (ruling 154). */
  onThrowPick?: () => void;
  throwPicking?: boolean;
  /** «Дозор» (rulings 177–178): triggers chosen; the heading is tapped on the map next. */
  onWatch?: (triggers: WatchTrigger[], choice?: WatchChoice) => void;
  watchPicking?: boolean;
  /** «Сменить стойку или хват» for the Free Action (ruling 21, Core limits; ruling 177). */
  onStanceGrip?: (change: { stance?: MeleeStanceName; grip?: MeleeGrip }) => void;
}) {
  const { form, attacker } = props;
  const own = [
    ...battleWeapons(props.battle, attacker),
    attackWeapon(props.battle, `${attacker}:hands`)!,
  ];
  const weapon = own.find((w) => w.id === form.weapon) ?? own[0];
  // «Маг-ускорение» (author, 2026-12-04): its source and charge left.
  const weaponMag = weapon?.mag ? magStatus(props.battle, weapon.id) : null;
  const support = weapon
    ? weaponSupport(props.battle, weapon.id)
    : { level: 'blocked' as const, note: 'У персонажа нет оружия' };
  const modes =
    weapon?.arsenal && !weaponProblem(weapon.arsenal) && weaponKind(weapon.arsenal) === 'ranged'
      ? fireModes(poweredWeapon(props.battle, weapon.id, form.power) ?? weapon.arsenal)
      : [];
  // «Бой» A55: a heavy weapon without a support fires single shots only (−30).
  const heavy = weapon?.arsenal?.weaponClass === 'ТО';
  const onSupport = !!weapon && (props.fromHands || props.braced(weapon.id));
  const usable = heavy && !onSupport ? modes.filter((m) => m.mode === 'single') : modes;
  const mode = usable.find((m) => m.mode === form.mode) ?? usable[0];
  const from = posOf(props.battle, attacker);
  const distance = (id: ActorId) => {
    const to = posOf(props.battle, id);
    return Number(Math.hypot(from.x - to.x, from.y - to.y).toFixed(2));
  };
  const set = (patch: Partial<AttackForm>) => props.onChange({ ...form, ...patch });
  const other = weapon ? otherWeaponInHand(props.battle, attacker, weapon.id) : null;
  const handHeld = own.find((w) => w.id !== weapon?.id && props.inHand(w.id));
  const canSecond =
    !!weapon &&
    !!handHeld &&
    oneHandedWeapon(props.battle, weapon.id) &&
    oneHandedWeapon(props.battle, handHeld.id);
  const lineProblem = form.target
    ? attackLineProblem(props.battle, attacker, form.target, weapon?.id)
    : null;
  const modeName: Record<FireMode, string> = {
    single: 'Одиночный',
    'short-burst': 'Короткая очередь',
    'full-auto': 'Длинная очередь',
  };
  return (
    <div className="stack attack-form">
      <AttackReadout preview={props.preview} />
      <label>
        Цель
        <select value={form.target} onChange={(e) => set({ target: e.target.value })}>
          {actorIds(props.battle)
            .filter((id) => id !== attacker)
            .map((id) => (
              <option key={id} value={id}>
                {actorName(props.battle, id)} — {distance(id)} м
              </option>
            ))}
        </select>
      </label>
      <label>
        Оружие
        <select
          value={weapon?.id ?? ''}
          onChange={(e) =>
            set({ weapon: e.target.value, mode: 'single', shots: 1, power: undefined })
          }
        >
          {own.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>
      {weapon && flechettesLeft(props.battle, getEngine(props.battle), weapon.id) > 0 && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={!!form.flechettes}
            onChange={(e) => set({ flechettes: e.target.checked || undefined })}
          />
          Зубья-флешеты (осталось {flechettesLeft(props.battle, getEngine(props.battle), weapon.id)}
          )
        </label>
      )}
      {weapon &&
        (() => {
          // «Модуль одного выстрела» (F53, решение 215): for the Free Action with this blow.
          const loaded = oneShotLoaded(props.battle, weapon.id);
          if (loaded === null) return null;
          const spent = pickUpCost(props.battle) !== 'СД';
          const why = !loaded ? 'пуст — перезарядка 2 ОД' : spent ? 'СД уже потрачено' : null;
          return (
            <label className="check-row" data-testid="one-shot">
              <input
                type="checkbox"
                checked={!!form.oneShot && !why}
                disabled={!!why}
                onChange={(e) => set({ oneShot: e.target.checked || undefined })}
              />
              Модуль одного выстрела за СД — отдельный тест НС
              {why ? ` (${why})` : ' (заряжен)'}
            </label>
          );
        })()}
      {weapon && weapon.mag && (
        <p className="small muted" data-testid="mag-status">
          {weaponMag?.source
            ? `Питание «${MAG}»: ${weaponMag.source.name} — ${weaponMag.left} из ${weaponMag.source.capacity} зар., ${weaponMag.shots} выстр. (${weaponMag.cost} за выстрел, в очереди — за патрон).`
            : `К «${MAG}» не подключён источник питания: режимы недоступны, только «${MAG_OFF}».`}
        </p>
      )}
      {weapon && weapon.powerModes.length > 0 && (
        <label>
          Режим мощности
          <select
            aria-label="Режим мощности"
            value={
              form.power ??
              (weapon.mag
                ? weaponMag && weaponMag.shots > 0
                  ? weapon.powerModes[0]!.name
                  : MAG_OFF
                : '')
            }
            onChange={(e) => set({ power: e.target.value || undefined, mode: 'single', shots: 1 })}
          >
            {weapon.mag && (
              <option value={MAG_OFF}>{MAG_OFF} (модуль без эффектов и расхода)</option>
            )}
            {weapon.powerModes.map((p, i) => (
              <option key={p.name} value={p.ops.length || i > 0 ? p.name : ''}>
                {p.name}
                {p.ammo !== 1 ? ` (расход ×${p.ammo < 1 ? '1/3' : p.ammo})` : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {modes.length > 0 && mode && (
        <div className="row">
          <label>
            Режим
            <select
              value={mode.mode}
              onChange={(e) => {
                const m = modes.find((x) => x.mode === e.target.value)!;
                set({ mode: m.mode, shots: m.maxShots });
              }}
            >
              {modes.map((m) => (
                <option key={m.mode} value={m.mode} disabled={!usable.includes(m)}>
                  {modeName[m.mode]} ({m.maxShots}){usable.includes(m) ? '' : ' — нужна опора'}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small">Выстрелов: {mode.maxShots} (темп оружия, решение 78)</p>
        </div>
      )}
      {weapon && support.level !== 'blocked' && !isFists(weapon.id) && !props.inHand(weapon.id) && (
        <div className="stack">
          <p className="weapon-note badge-partial">Это оружие не в руках.</p>
          <button
            type="button"
            disabled={!props.canAct && props.readyCost !== 'до боя'}
            onClick={() => props.onTake(weapon.id)}
          >
            Взять в руки ({props.readyCost})
          </button>
          {canSecond && (
            <button
              type="button"
              disabled={!props.canAct && props.readyCost !== 'до боя'}
              onClick={() => props.onTake(weapon.id, handHeld!.id)}
            >
              Взять во вторую руку, оставив {handHeld!.name} ({props.readyCost})
            </button>
          )}
        </div>
      )}
      {weapon?.arsenal &&
        weaponKind(weapon.arsenal) === 'melee' &&
        props.onStanceGrip &&
        props.inHand(weapon.id) &&
        (() => {
          const st = meleeStance(props.battle, attacker, weapon.id);
          const grip = st.grips.includes(st.grip) ? st.grip : st.grips[0];
          const palisadeOk = ['glaive', 'spear', 'bayonet'].includes(st.family ?? '');
          return (
            <>
              <label>
                Стойка (СД)
                <select
                  value={st.stance}
                  disabled={!props.canAct}
                  onChange={(e) =>
                    props.onStanceGrip!({ stance: e.target.value as MeleeStanceName })
                  }
                >
                  <option value="standard">{stanceLabel.standard}</option>
                  <option value="defensive">
                    {stanceLabel.defensive}: +1 реакция ближнего боя, по вам −20; атака — только со
                    щитом (2 ОД)
                  </option>
                  {palisadeOk && <option value="palisade">{stanceLabel.palisade}</option>}
                </select>
              </label>
              <label>
                Хват (СД)
                <select
                  value={grip}
                  disabled={!props.canAct}
                  onChange={(e) => props.onStanceGrip!({ grip: e.target.value as MeleeGrip })}
                >
                  {st.grips.map((g) => (
                    <option key={g} value={g}>
                      {gripLabel[g]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          );
        })()}
      {weapon?.arsenal && weaponKind(weapon.arsenal) === 'melee' && (
        <label>
          Тип атаки
          <select
            value={form.meleeBase ?? ''}
            onChange={(e) =>
              set({ meleeBase: e.target.value as NonNullable<AttackForm['meleeBase']> })
            }
          >
            <option value="">Стандартная (1 ОД, +10)</option>
            <option value="cautious">Осторожная (1 ОД, −10; +10 к уклонению и парированию)</option>
            <option value="reckless">Безоглядная (1 ОД, +30; нельзя уклоняться)</option>
            {meleeAttackKinds(props.battle, attacker).map((k) => (
              <option key={k} value={k}>
                {k === 'swift'
                  ? 'Стремительная (1 ОД, +1 попадание за 2 ст.)'
                  : 'Молниеносная (1 ОД, −10, +1 попадание за ст., до бНР)'}
              </option>
            ))}
          </select>
        </label>
      )}
      {weapon?.arsenal && weaponKind(weapon.arsenal) === 'melee' && (
        <label>
          Приём
          <select
            value={form.technique ?? ''}
            onChange={(e) =>
              set({ technique: e.target.value as NonNullable<AttackForm['technique']> })
            }
          >
            <option value="">Удар</option>
            <option value="grapple">Захват (парирование −30)</option>
            <option value="stun">Оглушение (−20, без урона)</option>
            <option value="knockdown">Сбить с ног (встречная Атлетика)</option>
          </select>
        </label>
      )}
      {props.onCharge &&
        weapon?.arsenal &&
        weaponKind(weapon.arsenal) === 'melee' &&
        form.target &&
        distance(form.target) > 1.5 &&
        (() => {
          const at = chargeDestination(props.battle, attacker, form.target);
          const why = at ? null : chargeUnavailable(props.battle, attacker, form.target);
          return (
            <>
              <button
                type="button"
                disabled={!props.canAct || !at}
                onClick={() => at && props.onCharge!(at)}
              >
                Натиск: подбежать и ударить (2 ОД, +20)
                {at ? '' : ' — недоступен'}
              </button>
              {why && <p className="muted small">{why}</p>}
            </>
          );
        })()}
      {props.onCharge &&
        weapon?.arsenal &&
        weaponKind(weapon.arsenal) === 'ranged' &&
        form.target &&
        (() => {
          const at = fireChargeDestination(props.battle, attacker, form.target, weapon.id);
          return at ? (
            <button type="button" disabled={!props.canAct} onClick={() => props.onCharge!(at)}>
              Огненный натиск: бег и длинная очередь НС+0 (2 ОД)
            </button>
          ) : null;
        })()}
      {props.onDisarm &&
        disarmOptions(props.battle, attacker, form.target).map((w) => (
          <button
            key={w.id}
            type="button"
            disabled={!props.canAct}
            onClick={() => props.onDisarm!(w.id)}
          >
            Разоружить: выбить {w.name} (1 ОД, встречный НР)
          </button>
        ))}
      {weapon && other && props.inHand(weapon.id) && (
        <label className="row">
          <input
            type="checkbox"
            checked={!!form.dual}
            onChange={(e) => set({ dual: e.target.checked })}
          />
          Атаковать обоими: вторая атака — {own.find((w) => w.id === other)?.name}. Без «Парного
          оружия» каждая −30, с «Амбидекстрией» −20 (решение 105).
        </label>
      )}
      {heavy && weapon && (
        <div className="stack">
          <p className="muted small">
            {props.fromHands
              ? 'Талант «Бугрящиеся бицепсы»: стреляет из тяжёлого оружия с рук без штрафов.'
              : onSupport
                ? 'Оружие на опоре: доступны очереди. Любое движение снимает опору (решение 41).'
                : 'Тяжёлое оружие без опоры: только одиночный выстрел, −30 («Бой» A55).'}
          </p>
          {!onSupport && (
            <button type="button" onClick={() => props.onBrace(weapon.id)} disabled={!props.canAct}>
              Установить на опору (1 ОД)
            </button>
          )}
        </div>
      )}
      {support.level !== 'supported' && (
        <p className={`weapon-note badge-${support.level}`}>{support.note}</p>
      )}
      <div className="row detail">
        <label>
          Модификатор ведущего
          <input
            type="number"
            step={1}
            value={form.modifier}
            onChange={(e) => set({ modifier: Number(e.target.value) })}
          />
        </label>
        <label>
          Активность цели при кровотечении
          <select
            value={form.activity}
            onChange={(e) => set({ activity: e.target.value as BleedingActivity })}
          >
            <option value="REST">покой</option>
            <option value="PHYSICAL_ACTION">физическое действие</option>
            <option value="HOLDING_WOUND">зажимает рану</option>
          </select>
        </label>
      </div>
      <label>
        Атака
        <select
          aria-label="Вид атаки"
          value={form.called}
          onChange={(e) => set({ called: e.target.value as AttackForm['called'] })}
        >
          <option value="">Обычная (1 ОД)</option>
          <optgroup label="Избирательная атака (2 ОД, одиночный)">
            <option value="Head">Голова −20</option>
            <option value="Torso">Торс −10</option>
            <option value="Right Arm">Правая рука −20</option>
            <option value="Left Arm">Левая рука −20</option>
            <option value="Right Leg">Правая нога −15</option>
            <option value="Left Leg">Левая нога −15</option>
            <option value="Eyes">Глаза −50</option>
            <option value="Armor Joints">Сочленения −40</option>
          </optgroup>
        </select>
      </label>
      <p className="muted small">
        Реакцию выбирает цель, когда по ней попали: уклонение или парирование спросят у неё.
      </p>
      {props.attackedThisTurn && (
        <p className="muted small">В этом ходу атака уже была: движок разрешает одну атаку.</p>
      )}
      {lineProblem && <p className="weapon-note badge-blocked">{lineProblem}</p>}
      {weapon?.arsenal &&
        (() => {
          const opts = weaponTraits(weapon.arsenal).optional.filter(
            (t) => !(weapon.arsenal!.penetrationAlt !== undefined && t.name === 'Калечащее'),
          );
          if (!opts.length) return null;
          return (
            <label>
              Опциональное свойство (СД)
              <select
                value={form.optional ?? ''}
                onChange={(e) => {
                  const rest = { ...form };
                  delete rest.optional;
                  props.onChange(e.target.value ? { ...rest, optional: e.target.value } : rest);
                }}
              >
                <option value="">— не включать —</option>
                {opts.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                    {t.value !== undefined ? ` (${t.value})` : ''}
                  </option>
                ))}
              </select>
            </label>
          );
        })()}
      {weapon?.arsenal?.penetrationAlt !== undefined && (
        <label>
          Сторона молота
          <select
            value={form.spike ? 'spike' : 'blunt'}
            onChange={(e) => set({ spike: e.target.value === 'spike' })}
          >
            <option value="blunt">Обух — ББ {weapon.arsenal.penetration}, Оглушающее</option>
            <option value="spike">Клюв — ББ {weapon.arsenal.penetrationAlt}, Калечащее (2)</option>
          </select>
        </label>
      )}
      {props.onFurious && (
        <button type="button" onClick={props.onFurious} disabled={!props.canAct}>
          Доп. безоглядная атака — Неистовый натиск (реакция)
        </button>
      )}
      {weapon && isThrown(weapon.arsenal) && props.onThrowPick && (
        <div className="weapon-note">
          <p className="small">
            Бросок: до {throwRange(props.battle, weapon.id) ?? 0} м, осталось{' '}
            {weaponState(props.battle, weapon.id).rounds} шт. Тест НС; промах — разлёт по схеме.
          </p>
          <button
            type="button"
            onClick={props.onThrowPick}
            disabled={
              !props.canAct ||
              props.attackedThisTurn ||
              weaponState(props.battle, weapon.id).rounds < 1 ||
              !props.inHand(weapon.id)
            }
          >
            {props.throwPicking ? 'Выберите клетку на карте…' : 'Бросить в клетку'}
          </button>
        </div>
      )}
      {props.onWatch &&
        weapon?.arsenal &&
        modes.length > 0 &&
        !isThrown(weapon.arsenal) &&
        props.inHand(weapon.id) && (
          <WatchBox
            key={weapon.id}
            canAct={props.canAct && !props.attackedThisTurn}
            picking={!!props.watchPicking}
            onWatch={props.onWatch}
            {...(weapon.mag
              ? {
                  mag: {
                    powers: [MAG_OFF, ...weapon.powerModes.map((p) => p.name)],
                    // The same rules as the attack: the power's profile; heavy without a
                    // support — single only («Бой» A55).
                    modesFor: (power: string) => {
                      const all = fireModes(
                        poweredWeapon(props.battle, weapon.id, power) ?? weapon.arsenal!,
                      );
                      return heavy && !onSupport ? all.filter((m) => m.mode === 'single') : all;
                    },
                    problem: (power: string, m: FireMode) =>
                      watchProblem(props.battle, weapon.id, m, power),
                    names: modeName,
                  },
                }
              : {})}
          />
        )}
      <button
        type="button"
        className="primary kit-attack-go"
        onClick={props.onAttack}
        disabled={
          !props.canAct ||
          props.attackedThisTurn ||
          support.level === 'blocked' ||
          !form.target ||
          (!!weapon && !props.inHand(weapon.id)) ||
          lineProblem !== null
        }
      >
        Атаковать
      </button>
    </div>
  );
}

/** The «Маг-ускорение» choice for an overwatch (ruling 210): power and fire mode. */
export interface WatchChoice {
  power: string;
  mode: FireMode;
}
/** «Дозор»: triggers, then the heading on the map; 1 ОД, the turn ends (rulings 177–178). */
function WatchBox(props: {
  canAct: boolean;
  picking: boolean;
  onWatch: (triggers: WatchTrigger[], choice?: WatchChoice) => void;
  /** A weapon with «Маг-ускорение»: the player picks the power and the shots explicitly. */
  mag?: {
    powers: string[];
    modesFor: (power: string) => { mode: FireMode; maxShots: number }[];
    problem: (power: string, mode: FireMode) => string | null;
    names: Record<FireMode, string>;
  };
}) {
  const [triggers, setTriggers] = useState<WatchTrigger[]>(['move']);
  const [power, setPower] = useState('');
  const [fire, setFire] = useState<FireMode | ''>('');
  const magModes = props.mag && power ? props.mag.modesFor(power) : [];
  const fireMode = magModes.find((m) => m.mode === fire);
  const magProblem =
    props.mag && power && fireMode ? props.mag.problem(power, fireMode.mode) : null;
  const magReady = !props.mag || (!!power && !!fireMode && !magProblem);
  const toggle = (t: WatchTrigger) =>
    setTriggers((v) => (v.includes(t) ? v.filter((x) => x !== t) : [...v, t]));
  return (
    <details className="watch-box">
      <summary>Дозор (1 ОД, ход заканчивается)</summary>
      <p className="muted small">
        Сектор 90° в выбранную сторону, до края карты; стены закрывают. Одна атака этим оружием и
        режимом — реакцией, до действия врага. Дозор держится до вашего следующего хода.
      </p>
      {(['move', 'attack'] as const).map((t) => (
        <label key={t} className="check">
          <input type="checkbox" checked={triggers.includes(t)} onChange={() => toggle(t)} />
          {watchTriggerLabel[t]}
        </label>
      ))}
      {props.mag && (
        <>
          <label>
            Маг-ускорение в дозоре
            <select
              data-testid="watch-power"
              value={power}
              onChange={(e) => {
                setPower(e.target.value);
                setFire('');
              }}
            >
              <option value="">— выберите режим —</option>
              {props.mag.powers.map((p) => (
                <option key={p} value={p}>
                  {p === MAG_OFF ? `${MAG_OFF} (без эффектов и расхода)` : p}
                </option>
              ))}
            </select>
          </label>
          <label>
            Выстрелы в дозоре
            <select
              data-testid="watch-fire"
              value={fireMode ? fireMode.mode : ''}
              disabled={!power}
              onChange={(e) => setFire(e.target.value as FireMode)}
            >
              <option value="">— выберите —</option>
              {magModes.map((m) => (
                <option key={m.mode} value={m.mode}>
                  {props.mag!.names[m.mode]} — {m.maxShots} выстр.
                </option>
              ))}
            </select>
          </label>
          {magProblem && (
            <p className="reason note-warning small" data-testid="watch-problem">
              {magProblem}
            </p>
          )}
          {power && fireMode && !magProblem && (
            <p className="muted small" data-testid="watch-plan">
              {power === MAG_OFF
                ? 'Модуль выключен: заряды источника не тратятся.'
                : 'Заряды источника спишутся только при выстреле, после новой проверки.'}
            </p>
          )}
        </>
      )}
      <button
        type="button"
        disabled={!props.canAct || triggers.length === 0 || (!props.picking && !magReady)}
        onClick={() =>
          props.onWatch(
            triggers,
            props.mag && fireMode ? { power, mode: fireMode.mode } : undefined,
          )
        }
      >
        {props.picking ? 'Отменить выбор направления' : 'Указать направление на карте'}
      </button>
      {props.picking && <p className="muted small">Щёлкните по карте в центр сектора.</p>}
    </details>
  );
}

/** «Стабилизировать» (ruling 160): the GM confirms the kit and, without «Медика», the penalty. */
function Stabilize(props: {
  name: string;
  medica: number | null;
  disabled: boolean;
  onGo: (medKit: boolean, modifier?: number) => void;
}) {
  const [kit, setKit] = useState(false);
  const [mod, setMod] = useState(0);
  return (
    <div className="weapon-note badge-partial">
      <p>
        {props.name} в агонии рядом. Стабилизировать — весь ход (2 ОД), тест Медики −30
        {props.medica === null ? ' (навыка «Медика» нет — штраф задаёт ведущий)' : ''}.
      </p>
      <div className="row">
        <label className="check small">
          <input type="checkbox" checked={kit} onChange={(e) => setKit(e.target.checked)} />
          есть медицинский набор
        </label>
        <label className="small">
          {props.medica === null ? 'штраф ведущего' : 'модификатор ведущего'}{' '}
          <input
            type="number"
            step={10}
            value={mod}
            style={{ width: '5em' }}
            onChange={(e) => setMod(Math.round(Number(e.target.value) || 0))}
          />
        </label>
        <button
          type="button"
          disabled={props.disabled || !kit}
          onClick={() => props.onGo(kit, props.medica === null || mod ? mod : undefined)}
        >
          Стабилизировать
        </button>
      </div>
    </div>
  );
}

/**
 * Actions of the turn besides moving and attacking: aiming, waiting, reloading and clearing a
 * jam (Core costs: «Бой» A53–A59).
 */
export function ActionsPanel(props: {
  battle: Battle;
  actor: ActorId;
  canAct: boolean;
  od: number | null;
  onAction: (
    type: TurnActionType,
    weapon?: WeaponId,
    characteristic?: 'СЛ' | 'ЛВ',
    zone?: Zone,
  ) => void;
  onTake: (weapon: WeaponId) => void;
  onDrop: (weapon: WeaponId) => void;
  onPickUp: (weapon: WeaponId) => void;
  /** Ruling 193: set a shield up as a barricade in a cell next to the actor. */
  onDeployShield?: (weapon: WeaponId, col: number, row: number, height: CoverHeight) => void;
  onRemoveBarricade?: (weapon: WeaponId, mode: 'take' | 'topple') => void;
  /** Плазма Астартес (ruling 201): back to the standard mode — an НС +0 test. */
  onPlasmaStandard?: (weapon: WeaponId) => void;
  /** «Складной приклад» (ruling 197): fold or unfold for the Free Action. */
  onToggleStock?: (weapon: WeaponId) => void;
  onExtract?: (weapon: WeaponId) => void;
  /** «Первоклассный стрелок»: an aim as the Free Action, once a fight. */
  onFreeAim?: (type: 'quick-aim' | 'careful-aim') => void;
  onGrapple?: (type: GrappleActionType) => void;
  /** «Стабилизировать» an ally in agony next to the actor (ruling 160). */
  onStabilize?: (target: ActorId, medKit: boolean, modifier?: number) => void;
}) {
  // Underbarrel launchers go in and out of the hands with their weapon (ruling 197).
  const all = battleWeapons(props.battle, props.actor).filter(
    (w) => w.arsenal && !weaponProblem(w.arsenal) && !w.mountedOn,
  );
  const ranged = battleWeapons(props.battle, props.actor).filter(
    (w) => w.arsenal && !weaponProblem(w.arsenal) && weaponKind(w.arsenal) === 'ranged',
  );
  const od = props.od ?? 0;
  const state = (id: WeaponId) => weaponState(props.battle, id);
  const held = entanglement(props.battle, props.actor);
  const corroded = corrodedZones(props.battle, props.actor);
  const stuck = impalements(props.battle, props.actor);
  const firstClass = firstClassKind(props.battle, props.actor);
  const grapple = grappleOf(props.battle, props.actor);
  const zoneLabel = { head: 'голова', torso: 'торс', arms: 'руки', legs: 'ноги' } as const;
  return (
    <div className="stack">
      {grapple && props.onGrapple && (
        <div className="weapon-note badge-partial">
          <p>
            {grapple.role === 'controller' ? 'Вы держите' : 'Вас держит'}{' '}
            {actorName(props.battle, grapple.opponent)} (захват). Другие действия недоступны.
          </p>
          <div className="action-grid">
            {(grapple.role === 'controller'
              ? ([
                  'grapple-continue',
                  'grapple-damage',
                  'grapple-throw',
                  'grapple-push',
                  'grapple-stand',
                  'grapple-release',
                ] as const)
              : (['grapple-escape', 'grapple-slip', 'grapple-reverse'] as const)
            ).map((t) => (
              <button
                key={t}
                type="button"
                disabled={!props.canAct}
                onClick={() => props.onGrapple!(t)}
              >
                {grappleActionName[t]}
              </button>
            ))}
          </div>
        </div>
      )}
      {(() => {
        const held = partialOf(props.battle, props.actor);
        if (!held) return null;
        const what = {
          arm: 'рука опутана — только одноручное оружие, без боя двумя оружиями',
          torso: 'торс опутан — СКР / 2, уклоняться нельзя',
          head: 'голова опутана — удушение по решению ведущего',
        }[held.zone];
        return (
          <div className="weapon-note badge-blocked">
            <p>Частичное опутывание: {what}.</p>
            <button
              type="button"
              disabled={!props.canAct || od < 1}
              onClick={() => props.onAction('free-partial')}
            >
              Освободиться (1 ОД, тест СЛ)
            </button>
          </div>
        );
      })()}
      {props.onStabilize &&
        stabilizeTargets(props.battle, props.actor).map((t) => (
          <Stabilize
            key={t}
            name={actorName(props.battle, t)}
            medica={medicaBonus(props.battle, props.actor)}
            disabled={!props.canAct || od < 2}
            onGo={(medKit, modifier) => props.onStabilize!(t, medKit, modifier)}
          />
        ))}
      {firstClass && props.onFreeAim && (
        <div className="row">
          {(['quick-aim', 'careful-aim'] as const).map((t) => (
            <button
              key={t}
              type="button"
              disabled={!props.canAct}
              onClick={() => props.onFreeAim!(t)}
            >
              {t === 'quick-aim' ? 'Быстрое' : 'Тщательное'} прицеливание за СД (Первоклассный
              стрелок, раз за бой)
            </button>
          ))}
        </div>
      )}
      {stuck.map((x) => (
        <button
          key={x.weapon}
          type="button"
          disabled={!props.canAct || od < 1 || !props.onExtract}
          onClick={() => props.onExtract?.(x.weapon)}
        >
          Извлечь {x.name} из раны ({actorName(props.battle, x.target)}, {x.location}) — 1 ОД
        </button>
      ))}
      {corroded.map((z) => (
        <div key={z} className="weapon-note badge-blocked">
          <p>Броня ({zoneLabel[z]}) разъедается «Коррозийным» каждый ход.</p>
          <div className="row">
            <button
              type="button"
              disabled={!props.canAct || od < 2}
              onClick={() => props.onAction('clean-armour', undefined, undefined, z)}
            >
              Очистить (2 ОД)
            </button>
            <button
              type="button"
              disabled={!props.canAct || od < 1}
              onClick={() => props.onAction('drop-armour', undefined, undefined, z)}
            >
              Сбросить броню (1 ОД)
            </button>
          </div>
        </div>
      ))}
      {held && (
        <div className="weapon-note badge-blocked">
          <p>
            Опутан: другие действия недоступны. Вырваться — весь ход (2 ОД), тест СЛ или ЛВ
            {held.modifier ? ` ${held.modifier}` : ''} (решение 86).
          </p>
          <div className="row">
            {(['СЛ', 'ЛВ'] as const).map((k) => (
              <button
                key={k}
                type="button"
                disabled={!props.canAct || od < 2}
                onClick={() => props.onAction('break-free', undefined, k)}
              >
                Вырваться ({k})
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="action-grid">
        <button
          type="button"
          disabled={!props.canAct || od < 1}
          onClick={() => props.onAction('quick-aim')}
        >
          Быстрое прицеливание <span className="muted small">1 ОД · +10</span>
        </button>
        <button
          type="button"
          disabled={!props.canAct || od < 2}
          onClick={() => props.onAction('careful-aim')}
        >
          Тщательное прицеливание <span className="muted small">2 ОД · +20</span>
        </button>
        <button
          type="button"
          disabled={!props.canAct || od < 1}
          onClick={() => props.onAction('wait')}
        >
          Выжидание <span className="muted small">1 ОД</span>
        </button>
      </div>
      {all.length > 0 && <h3>В руках</h3>}
      {all.map((w) => {
        const held = weaponInHand(props.battle, w.id);
        return (
          <div key={`hand-${w.id}`} className="weapon-actions">
            <div>
              <strong>{w.name}</strong>
              <span className="muted small">
                {' '}
                ·{' '}
                {held
                  ? 'в руках'
                  : props.battle.barricades?.[w.id]
                    ? 'стоит баррикадой'
                    : weaponDropped(props.battle, w.id)
                      ? 'на полу'
                      : weaponHanging(props.battle, w.id)
                        ? 'висит на ремне'
                        : 'убрано'}
              </span>
            </div>
            <div className="row">
              {props.battle.barricades?.[w.id] ? (
                <button
                  type="button"
                  disabled={!props.canAct}
                  onClick={() => props.onRemoveBarricade?.(w.id, 'take')}
                >
                  Снять щит в руки <span className="muted small">{pickUpCost(props.battle)}</span>
                </button>
              ) : held ? (
                <button type="button" disabled={!props.canAct} onClick={() => props.onDrop(w.id)}>
                  {w.sling ? 'Отпустить на ремень' : 'Бросить на пол'}{' '}
                  <span className="muted small">СД</span>
                </button>
              ) : weaponDropped(props.battle, w.id) || weaponHanging(props.battle, w.id) ? (
                <button type="button" disabled={!props.canAct} onClick={() => props.onPickUp(w.id)}>
                  {weaponHanging(props.battle, w.id) ? 'Взять с ремня' : 'Поднять'}{' '}
                  <span className="muted small">{pickUpCost(props.battle)}</span>
                </button>
              ) : (
                <button type="button" disabled={!props.canAct} onClick={() => props.onTake(w.id)}>
                  Взять в руки{' '}
                  <span className="muted small">{readyCost(props.battle, props.actor)}</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
      {props.onDeployShield &&
        all
          .filter((w) => weaponInHand(props.battle, w.id) && barricadeShield(props.battle, w.id))
          .map((w) => (
            <ShieldDeploy
              key={`shield-${w.id}`}
              battle={props.battle}
              actor={props.actor}
              weapon={w.id}
              name={w.name}
              canAct={props.canAct}
              onDeploy={props.onDeployShield!}
            />
          ))}
      {props.onPlasmaStandard &&
        battleWeapons(props.battle, props.actor)
          .filter((w) => rmpStreak(props.battle, w.id) !== null)
          .map((w) => (
            <div key={`rmp-${w.id}`} className="weapon-actions">
              <div>
                <strong>{w.name}</strong>
                <span className="muted small">
                  {' '}
                  · максимальный режим РМП: {rmpStreak(props.battle, w.id)} из 10 выстрелов
                </span>
              </div>
              <div className="row">
                <button
                  type="button"
                  disabled={!props.canAct}
                  onClick={() => props.onPlasmaStandard!(w.id)}
                >
                  Вернуть стандартный режим (тест НС+0) <span className="muted small">СД</span>
                </button>
              </div>
            </div>
          ))}
      {props.onToggleStock &&
        all
          .filter(
            (w) =>
              weaponInHand(props.battle, w.id) && w.combat.some((e) => e.kind === 'folding-stock'),
          )
          .map((w) => (
            <div key={`stock-${w.id}`} className="weapon-actions">
              <div>
                <strong>{w.name}</strong>
                <span className="muted small">
                  {' '}
                  · приклад {stockFolded(props.battle, w.id) ? 'сложен (НС −5)' : 'разложен'}
                </span>
              </div>
              <div className="row">
                <button
                  type="button"
                  disabled={!props.canAct}
                  onClick={() => props.onToggleStock!(w.id)}
                >
                  {stockFolded(props.battle, w.id) ? 'Разложить приклад' : 'Сложить приклад'}{' '}
                  <span className="muted small">СД</span>
                </button>
              </div>
            </div>
          ))}
      {props.onRemoveBarricade &&
        Object.entries(props.battle.barricades ?? {})
          .filter(([, x]) => barricadeNear(props.battle, props.actor, x.col, x.row))
          .map(([id, x]) => (
            <div key={`bar-${id}`} className="weapon-actions">
              <div>
                <strong>{x.label}</strong>
                <span className="muted small"> · баррикада рядом, ОБ {x.ob}</span>
              </div>
              <div className="row">
                <button
                  type="button"
                  disabled={!props.canAct}
                  onClick={() => props.onRemoveBarricade!(id, 'topple')}
                >
                  Повалить <span className="muted small">СД</span>
                </button>
              </div>
            </div>
          ))}
      {ranged.length > 0 && <h3>Перезарядка</h3>}
      {ranged.map((w) => {
        const st = state(w.id);
        if (isThrown(w.arsenal))
          return (
            <div key={w.id} className="weapon-actions">
              <strong>{w.name}</strong>
              <span className="muted small"> · осталось {st.rounds} шт.</span>
            </div>
          );
        return (
          <div key={w.id} className="weapon-actions">
            <div>
              <strong>{w.name}</strong>
              <span className="muted small">
                {' '}
                · магазин {st.rounds} / {w.capacity}
                {(() => {
                  const sp = weaponSpares(props.battle, w.id);
                  return sp
                    ? ` · запасных ${sp.filter((x) => x > 0).length}${sp.some((x) => x > 0 && x < (w.capacity ?? 0)) ? ` (${sp.join(', ')})` : ''}`
                    : '';
                })()}
                {st.jammed ? ' · заклинило' : ''}
                {st.reloading ? ` · перезарядка ${st.reloading}` : ''}
              </span>
            </div>
            <div className="row">
              <button
                type="button"
                disabled={
                  !props.canAct ||
                  od < 1 ||
                  st.rounds === w.capacity ||
                  (!st.reloading && (weaponSpares(props.battle, w.id) ?? [1]).every((x) => x <= 0))
                }
                onClick={() => props.onAction('reload', w.id)}
              >
                Перезарядить{' '}
                <span className="muted small">{reloadCost(props.battle, props.actor, w.id)}</span>
              </button>
              {st.jammed && (
                <button
                  type="button"
                  disabled={!props.canAct || od < 2}
                  onClick={() => props.onAction('clear-malfunction', w.id)}
                >
                  Исправить осечку <span className="muted small">2 ОД · тест НС</span>
                </button>
              )}
            </div>
          </div>
        );
      })}
      <p className="muted small">
        Прицеливание даёт бонус следующему выстрелу этого хода. Запасные магазины считаются, если их
        число задано в редакторе; иначе перезарядка ставит полный.
      </p>
    </div>
  );
}

export function DicePanel(props: { dice: DiceSettings; onChange: (d: DiceSettings) => void }) {
  const { dice } = props;
  return (
    <details className="panel dice">
      <summary>
        Кубики:{' '}
        {dice.mode === 'random'
          ? 'случайные'
          : dice.mode === 'fixed'
            ? 'заданная последовательность'
            : `seed ${dice.seed}`}
      </summary>
      <label>
        Источник бросков
        <select
          value={dice.mode}
          onChange={(e) => props.onChange({ ...dice, mode: e.target.value as DiceMode })}
        >
          <option value="random">Случайные (криптографический генератор браузера)</option>
          <option value="fixed">Заданная последовательность (ввод ведущего)</option>
          <option value="seed">Воспроизводимый seed на команду</option>
        </select>
      </label>
      {dice.mode === 'fixed' && (
        <label>
          Броски «грани:результат» по порядку
          <textarea
            value={dice.fixed}
            onChange={(e) => props.onChange({ ...dice, fixed: e.target.value })}
          />
        </label>
      )}
      {dice.mode === 'seed' && (
        <label>
          Seed
          <input
            type="number"
            min={1}
            value={dice.seed}
            onChange={(e) => props.onChange({ ...dice, seed: Number(e.target.value) })}
          />
        </label>
      )}
      <p className="muted small">
        Все фактические броски записываются в журнал и replay; повторный бой воспроизводится точно.
      </p>
    </details>
  );
}

const toneLabel: Record<JournalTone, string> = {
  info: 'событие',
  success: 'выполнено',
  warning: 'отклонено',
  author: 'нужно решение',
  error: 'ошибка',
};

export function CombatLog({ battle }: { battle: Battle }) {
  const lines = [...battle.log].reverse();
  return (
    <section className="panel log" aria-label="Журнал боя">
      <h2>Журнал</h2>
      <ol>
        {lines.map((entry) => {
          const line = describeEntry(entry, (id) => actorName(battle, id));
          return (
            <li key={entry.id} className={`log-line tone-${line.tone}`}>
              <div className="log-head">
                <span className="log-id">#{line.id}</span>
                <strong>{line.title}</strong>
                <span className="log-tone">{toneLabel[line.tone]}</span>
              </div>
              {line.summary && <p>{line.summary}</p>}
              {line.dice && (
                <p className="dice-line detail">Броски: {line.diceDetailed || line.dice}</p>
              )}
              {typeof (entry.detail as { diagnostic?: unknown }).diagnostic === 'string' && (
                <p className="dice-line detail">
                  Ядро: {(entry.detail as { diagnostic: string }).diagnostic}
                </p>
              )}
              <details className="detail">
                <summary>Данные движка</summary>
                <pre>{JSON.stringify(entry.detail, null, 2)}</pre>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Doors of the scene: a character opens or closes one for the Free Action from any distance
 * (rulings 10, 44); the GM changes doors and locks at any moment, at no cost. */
export function DoorsPanel(props: {
  doors: { id: string; label: string; open: boolean; locked: boolean }[];
  combat: boolean;
  activeName: string;
  canAct: boolean;
  onCharacter: (id: string, open: boolean) => void;
  onGm: (id: string, open: boolean) => void;
  onLock: (id: string, locked: boolean) => void;
}) {
  if (!props.doors.length) return null;
  return (
    <details className="panel doors" data-testid="doors-panel">
      <summary>Двери: {props.doors.length}</summary>
      <ul className="door-list">
        {props.doors.map((d) => (
          <li key={d.id} data-door-row={d.id}>
            <div>
              <strong>{d.label}</strong>{' '}
              <span className="muted small">
                {d.open ? 'открыта' : 'закрыта'}
                {d.locked ? ', заперта' : ''}
              </span>
            </div>
            <div className="row">
              {props.combat && (
                <button
                  type="button"
                  disabled={!props.canAct || (!d.open && d.locked)}
                  title="Свободное действие персонажа, с любого места"
                  onClick={() => props.onCharacter(d.id, !d.open)}
                >
                  {props.activeName}: {d.open ? 'закрыть' : 'открыть'} (СД)
                </button>
              )}
              <button type="button" onClick={() => props.onGm(d.id, !d.open)}>
                Ведущий: {d.open ? 'закрыть' : 'открыть'}
              </button>
              <button
                type="button"
                disabled={d.open && !d.locked}
                onClick={() => props.onLock(d.id, !d.locked)}
              >
                {d.locked ? 'Отпереть' : 'Запереть'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
