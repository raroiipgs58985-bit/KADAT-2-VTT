import { useEffect, useMemo, useState } from 'react';
import { fixedDice, randomDice, seededDice } from './game/dice';
import {
  actorStatus,
  attack,
  previewAttack,
  type AttackCommand,
  type AttackPreview,
  cancelUnstarted,
  moveActor,
  getEngine,
  placeFallen,
  setDoorLocked,
  doorLocked,
  movementOptions,
  nextTurn,
  placeActor,
  resumeAttack,
  takeWeapon,
  dropWeapon,
  pickUpWeapon,
  poweredWeapon,
  oneShotLoaded,
  deployShield,
  removeBarricade,
  toggleStock,
  plasmaStandard,
  weaponInHand,
  readyCost,
  combatStarted,
  turnAction,
  braceWeapon,
  weaponBraced,
  heavyFromHands,
  addCombatant,
  removeCombatant,
  setMovementOption,
  setSide,
  setDoorOpen,
  setFootprint,
  standUp,
  changePosture,
  changeStanceGrip,
  declareOverwatch,
  skipOverwatch,
  continueAfterWatch,
  watchSectors,
  activeEmis,
  pendingWatch,
  getEngineOverwatch,
  watchChoice,
  meleeStanceWeapon,
  type WatchTrigger,
  startCombat,
  turnInfo,
  counterattacks,
  otherWeaponInHand,
  disarm,
  placeLoose,
  pendingLoose,
  takeDisarmed,
  extractWeapon,
  looseWeapons,
  activeTrails,
  activeSmokes,
  incapacity,
  furiousOpen,
  grappleAction,
  placePush,
  pendingPush,
  type MoveMode,
} from './game/engine';
import type { JournalTone } from './game/journal';
import {
  actorIds,
  actorName,
  battleWeapons,
  createBattle,
  fpOf,
  planRoute,
  posOf,
  weaponOf,
  type ActorId,
  type Battle,
  battleMap,
} from './game/model';
import { RosterPanel } from './ui/RosterPanel';
import { modeFor, throwRange } from './game/combatants';
import { weaponTraits } from './game/arsenal';
import type { FloorColorId } from './game/map';
import type { Point } from './game/grid';
import {
  MAP_FILE_EXTENSION,
  MAP_FILE_MAX_BYTES,
  parseMapFile,
  serializeMapFile,
} from './game/map-file';
import { readRasterFile, useBackgroundUrl, verifyEmbeddedRaster } from './ui/raster-io';
import {
  addDecoration,
  addDoor,
  addObstacle,
  addWall,
  addZone,
  hostWall,
  moveWallEnd,
  removeDoor,
  removeObstacle,
  removeWall,
  removeZone,
  tryChange,
  updateDoor,
  updateObstacle,
  updateWallOb,
  updateZone,
  applyDraft,
  calibrateBackground,
  commit,
  fitBackground,
  loadDocument,
  removeDecoration,
  setBackground,
  updateBackground,
  updateDecoration,
  draftDiffers,
  draftProblems,
  eraseOutside,
  keepDraftPosition,
  newEmpty,
  paint,
  placeToken,
  redo,
  rename,
  resize,
  resolveDraftPositions,
  startEditing,
  takeScenePosition,
  undo,
  type EditorDraft,
  type EditorHistory,
} from './game/map-editor';
import { parseReplayText, REPLAY_MAX_BYTES, serializeReplay } from './game/replay';
import { EditorPanel, toolList } from './ui/EditorPanel';
import { ActorCard, FighterHud } from './ui/ActorCard';
import { Lamp, Nixie } from './ui/kit/Kit';
import {
  DoorsPanel,
  ActionsPanel,
  AttackPanel,
  CombatLog,
  DicePanel,
  MovePanel,
  PendingBanner,
  TurnBar,
  type AttackForm,
  type DiceSettings,
  type WatchChoice,
} from './ui/Panels';
import { MAG_OFF } from '../../../packages/canonical-data/src/mag-power';
import { commandFeedback } from './ui/feedback';
import { combatStore, useCombat } from './ui/store';
import { CharacterEditor } from './ui/CharacterEditor';
import { saveTextFile } from './ui/download';
import { demoOutpost, stage3Stand } from './game/scenarios';
import {
  TacticalMap,
  type EditorTool,
  type MoveIntent,
  type SceneMode,
  type SelectedObject,
} from './ui/TacticalMap';

const commandId = (kind: string) => `${kind}-${crypto.randomUUID().slice(0, 8)}`;
/** The attack command of the form: the same object for «Атаковать» and the preview (ADR 0007). */
function attackCommandFrom(
  battle: Battle,
  actor: ActorId,
  form: AttackForm,
  id: string,
): AttackCommand {
  return {
    id,
    actor,
    target: form.target,
    weapon: form.weapon,
    ...(() => {
      const m = modeFor(poweredWeapon(battle, form.weapon, form.power), form.mode);
      return m ? { mode: m } : {};
    })(),
    ...(form.flechettes ? { flechettes: true } : {}),
    ...(form.oneShot && oneShotLoaded(battle, form.weapon) ? { oneShot: true } : {}),
    ...(form.power &&
    (weaponOf(battle, form.weapon)?.powerModes.some((p) => p.name === form.power) ||
      (form.power === MAG_OFF && weaponOf(battle, form.weapon)?.mag))
      ? { power: form.power }
      : {}),
    ...(form.called ? { calledLocation: form.called } : {}),
    targetActivity: form.activity,
    modifier: form.modifier,
    ...(form.technique && !form.called ? { technique: form.technique } : {}),
    ...(form.meleeBase && !form.called ? { meleeBase: form.meleeBase } : {}),
    ...(() => {
      const a = weaponOf(battle, form.weapon)?.arsenal;
      return form.optional && a && weaponTraits(a).optional.some((t) => t.name === form.optional)
        ? { optional: form.optional }
        : {};
    })(),
    ...(form.spike && weaponOf(battle, form.weapon)?.arsenal?.penetrationAlt !== undefined
      ? { spike: true }
      : {}),
    ...(() => {
      const other = form.dual ? otherWeaponInHand(battle, actor, form.weapon) : null;
      return other ? { second: other } : {};
    })(),
  };
}
const defaultAttack = (b: Battle, attacker: ActorId): AttackForm => ({
  target:
    actorIds(b).find((id) => id !== attacker && b.roster[id]?.side !== b.roster[attacker]?.side) ??
    actorIds(b).find((id) => id !== attacker) ??
    '',
  // The weapon in hand (ruling 81), otherwise the first one.
  weapon:
    battleWeapons(b, attacker).find((w) => weaponInHand(b, w.id))?.id ??
    battleWeapons(b, attacker)[0]?.id ??
    // No weapons: bare hands — what the attack panel already shows as the first option.
    `${attacker}:hands`,
  mode: 'single',
  shots: 1,
  called: '',
  modifier: 0,
  activity: 'REST',
  defense: 'DECLINE',
});

/** Simple view: the first sentence only; the full text stays in the journal. */
function shortText(text: string): string {
  const cut = text.search(/[.!?](\s|$)/);
  return cut > 0 && cut < text.length - 1
    ? `${text.slice(0, cut + 1)} Подробнее — в журнале.`
    : text;
}

export function App() {
  const { battle, version } = useCombat();
  const info = useMemo(() => turnInfo(battle), [battle, version]);
  const [selected, setSelected] = useState<ActorId>(info.active);
  const [tab, setTab] = useState<'move' | 'attack' | 'actions'>('move');
  // Phone shell («Планшет», ≤ 760 px): the map stays on top; one section at a time slides out
  // under it (the map shrinks but stays visible and usable); the menu drops from the top bar.
  type Section = 'move' | 'attack' | 'actions' | 'turn' | 'log' | 'editor';
  const [section, setSection] = useState<Section | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleSection = (s: Section) => {
    if (s === 'move' || s === 'attack' || s === 'actions') setTab(s);
    setSection((v) => (v === s ? null : s));
  };
  // Desktop docks («Планшет»): side panels fold into rails; remembered in the browser.
  const [docks, setDocks] = useState<{ left: boolean; right: boolean }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kadat.ui.docks') ?? 'null') as {
        left?: unknown;
        right?: unknown;
      } | null;
      return { left: saved?.left !== false, right: saved?.right !== false };
    } catch {
      return { left: true, right: true };
    }
  });
  const toggleDock = (side: 'left' | 'right') =>
    setDocks((d) => {
      const next = { ...d, [side]: !d[side] };
      try {
        localStorage.setItem('kadat.ui.docks', JSON.stringify(next));
      } catch {
        // Storage may be unavailable (private mode); folding still works for this session.
      }
      return next;
    });
  const [moveMode, setMoveModeRaw] = useState<MoveMode | null>(null);
  /** Clicked route points (author ruling 8); null — a click moves at once. */
  const [route, setRoute] = useState<Point[] | null>(null);
  /** Main view: the battle scene or the character editor (rulings 47–51). */
  const [view, setView] = useState<'scene' | 'characters'>('scene');
  const setMoveMode = (m: MoveMode | null) => {
    setMoveModeRaw(m);
    setRoute(null);
  };
  const [form, setForm] = useState<AttackForm>(() => defaultAttack(battle, info.active));
  /** Choosing the cell for a throw on the map (ruling 154). */
  const [throwPick, setThrowPick] = useState(false);
  // «Дозор»: triggers chosen, waiting for the heading tapped on the map (rulings 177–178).
  const [watchPick, setWatchPick] = useState<{
    triggers: WatchTrigger[];
    choice?: WatchChoice | undefined;
  } | null>(null);
  const [dice, setDice] = useState<DiceSettings>({
    mode: 'random',
    fixed: '100:45,10:2,100:20',
    seed: 12345,
  });
  /** `full` — show the whole text (messages that are not mirrored in the journal). */
  const [toast, setToast] = useState<{ text: string; tone: JournalTone; full?: boolean } | null>(
    null,
  );
  // Phone: short notices fold away by themselves so they never sit on the map (errors stay).
  useEffect(() => {
    if (!toast || toast.tone === 'error') return;
    if (typeof matchMedia === 'undefined' || !matchMedia('(max-width: 760px)').matches) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  const [setupMode, setSetupMode] = useState<'editor' | 'placement'>('placement');
  const [history, setHistory] = useState<EditorHistory | null>(null);
  const [tool, setTool] = useState<EditorTool>('brush');
  const [colour, setColour] = useState<FloorColorId>('grey');
  const [selectedObject, setSelectedObject] = useState<SelectedObject | null>(null);
  const selectedDecorationId = selectedObject?.kind === 'decoration' ? selectedObject.id : null;
  const setSelectedDecorationId = (id: string | null) =>
    setSelectedObject(id ? { kind: 'decoration', id } : null);
  const [newObstacle, setNewObstacle] = useState({
    label: '',
    blocksMovement: true,
    blocksVision: true,
  });
  const [newDecorationLabel, setNewDecorationLabel] = useState('');
  const [calibrationPoints, setCalibrationPoints] = useState<Point[]>([]);
  const mode: SceneMode = info.started ? 'combat' : setupMode;
  const editing = mode === 'editor' && history !== null;
  const draft: EditorDraft | null = editing ? history.present : null;
  const problems = useMemo(
    () => (draft ? draftProblems(draft, battle) : { map: [], tokens: [], stale: [] }),
    [draft, battle, version],
  );
  const dirty = draft ? draftDiffers(draft, battle) : false;
  const shownMap = draft ? draft.map : battleMap(battle);
  const backgroundUrl = useBackgroundUrl(shownMap.background);
  const selectedDecoration =
    draft?.map.decorations.find((x) => x.id === selectedDecorationId) ?? null;
  /** Environment edit that is refused with reasons when it would break the map. */
  const editMap = (
    change: Parameters<typeof tryChange>[1],
    done?: string,
    refused = 'Не добавлено',
  ) => {
    if (!history) return;
    const result = tryChange(history.present, change);
    if (!result.draft) {
      setToast({ text: `${refused}: ${result.problems.join(' ')}`, tone: 'warning' });
      return;
    }
    setHistory(commit(history, result.draft));
    if (done) setToast({ text: done, tone: 'success' });
  };
  const rectOf = (a: { col: number; row: number }, c: { col: number; row: number }) => ({
    col: Math.min(a.col, c.col),
    row: Math.min(a.row, c.row),
    width: Math.abs(a.col - c.col) + 1,
    height: Math.abs(a.row - c.row) + 1,
  });
  const [details, setDetails] = useState(() => {
    try {
      return localStorage.getItem('kadat.details') === '1';
    } catch {
      return false;
    }
  });
  const toggleDetails = () =>
    setDetails((d) => {
      try {
        localStorage.setItem('kadat.details', d ? '0' : '1');
      } catch {
        // Storage unavailable: the choice lasts for this page only.
      }
      return !d;
    });
  const fail = (error: unknown) =>
    setToast({ text: error instanceof Error ? error.message : String(error), tone: 'error' });
  const loadBackground = async (file: File) => {
    try {
      const raster = await readRasterFile(file);
      edit((d) => setBackground(d, fitBackground(d.map, raster)));
      // Points marked on the previous image no longer describe the new one.
      setCalibrationPoints([]);
      setToast({
        text: `Подложка загружена: ${raster.mime}, ${raster.widthPx} × ${raster.heightPx} пикс. Ширина подогнана под карту; уточните масштаб калибровкой.`,
        tone: 'success',
      });
    } catch (error) {
      fail(error);
    }
  };
  const calibrate = (meters: number) => {
    const bg = draft?.map.background;
    if (!bg || calibrationPoints.length < 2) return;
    try {
      const next = calibrateBackground(bg, calibrationPoints[0]!, calibrationPoints[1]!, meters);
      edit((d) => setBackground(d, next));
      setCalibrationPoints([]);
      setToast({
        text: `Калибровка применена: ${Number(next.metersPerPixel.toPrecision(6))} м на пиксель.`,
        tone: 'success',
      });
    } catch (error) {
      fail(error);
    }
  };
  const saveMapFile = () => {
    if (!draft) return;
    try {
      const text = serializeMapFile(draft.map);
      const name = `${draft.map.name.trim().replace(/[\\/:*?"<>|]+/g, '_') || 'map'}${MAP_FILE_EXTENSION}`;
      saveTextFile(name, text);
      setToast({ text: `Карта сохранена в файл ${name}.`, tone: 'success' });
    } catch (error) {
      fail(error);
    }
  };
  const openMapFile = async (file: File) => {
    try {
      if (file.size > MAP_FILE_MAX_BYTES)
        throw new Error(`Файл карты больше ${MAP_FILE_MAX_BYTES / 1024 / 1024} МиБ`);
      const map = parseMapFile(await file.text());
      if (map.background) await verifyEmbeddedRaster(map.background);
      edit((d) => loadDocument(d, map));
      setSelectedDecorationId(null);
      setCalibrationPoints([]);
      setToast({
        text: `Файл карты «${map.name}» открыт как черновик (${map.cols} × ${map.rows}). Проверьте расстановку и нажмите «Применить карту».`,
        tone: 'success',
      });
    } catch (error) {
      setToast({
        text: `Файл карты не открыт: ${error instanceof Error ? error.message : String(error)}. Текущая карта не изменена.`,
        tone: 'error',
      });
    }
  };
  const edit = (change: (d: EditorDraft) => EditorDraft) =>
    setHistory((h) => (h ? commit(h, change(h.present)) : h));
  const enterEditor = () => {
    setSetupMode('editor');
    setHistory((h) => h ?? startEditing(battle));
    setMoveMode(null);
  };

  // Combat start closes the editor: the map cannot change during combat.
  useEffect(() => {
    if (info.started) setHistory(null);
  }, [info.started]);

  // Editor shortcuts; never captured while typing in a field.
  useEffect(() => {
    if (mode !== 'editor') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'я')) {
        e.preventDefault();
        setHistory((h) => (h ? (e.shiftKey ? redo(h) : undo(h)) : h));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (key === 'y' || key === 'н')) {
        e.preventDefault();
        setHistory((h) => (h ? redo(h) : h));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const found = toolList.find(
        (x) => x.key.toLowerCase() === e.code.replace('Key', '').toLowerCase(),
      );
      if (found) setTool(found.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  // Combat start and every new turn select the active participant and reset per-turn choices.
  useEffect(() => {
    setSelected(info.active);
    setForm(defaultAttack(combatStore.getSnapshot().battle, info.active));
    setMoveMode(null);
  }, [info.active, info.round, info.started]);

  const options = useMemo(() => movementOptions(battle, selected), [battle, version, selected]);
  const wounds = useMemo(
    () =>
      Object.fromEntries(
        actorIds(battle).map((id) => {
          const s = actorStatus(battle, id);
          return [id, { current: s.wounds, max: s.maxWounds }];
        }),
      ) as Record<ActorId, { current: number; max: number }>,
    [battle, version],
  );
  const busy = !!info.pending || !!info.pendingTurn;
  const canAct = info.turnActive && !busy && selected === info.active;
  // ADR 0007: the attack test's target before the roll, recomputed with every form change.
  const attackPreview = useMemo<AttackPreview | null>(
    () =>
      mode === 'combat' && info.started && tab === 'attack' && form.target && form.weapon
        ? previewAttack(battle, attackCommandFrom(battle, info.active, form, 'preview'))
        : null,
    [battle, version, mode, info.started, info.active, tab, form],
  );
  const chosen = options.find((o) => o.mode === moveMode && o.available);
  // The scene revision this render previews; a move sends it so a stale preview is refused.
  const previewRevision = battle.sceneRevision;
  const moveIntent: MoveIntent | null =
    canAct && tab === 'move' && chosen && chosen.maxDistance !== null
      ? {
          actor: selected,
          modeLabel: chosen.label,
          maxDistance: chosen.maxDistance,
          sceneRevision: previewRevision,
          route,
        }
      : null;
  const routePlan = moveIntent && route && route.length ? planRoute(battle, selected, route) : null;
  const fallActor = getEngine(battle).pendingFall?.actor ?? null;

  const source = () =>
    dice.mode === 'fixed'
      ? fixedDice(dice.fixed)
      : dice.mode === 'seed'
        ? seededDice(dice.seed)
        : randomDice();
  const run = (command: Parameters<typeof combatStore.run>[0]) => {
    const before = combatStore.getSnapshot().battle.log.length;
    try {
      combatStore.run(command);
      setToast(
        commandFeedback(before, combatStore.getSnapshot().battle.log, undefined, (id) =>
          actorName(combatStore.getSnapshot().battle, id),
        ),
      );
    } catch (error) {
      setToast(
        commandFeedback(before, combatStore.getSnapshot().battle.log, error, (id) =>
          actorName(combatStore.getSnapshot().battle, id),
        ),
      );
    }
  };
  const onMove = (
    id: ActorId,
    x: number,
    y: number,
    revision: number = previewRevision,
    points?: Point[],
  ) => {
    if (!moveMode) {
      setToast({ text: 'Сначала выберите режим движения.', tone: 'warning' });
      return;
    }
    run((b) =>
      moveActor(
        b,
        {
          id: commandId('move'),
          actor: id,
          mode: moveMode,
          to: { x, y },
          ...(points ? { route: points } : {}),
          sceneRevision: revision,
        },
        // Running across difficult terrain rolls ЛВ tests (rulings 11, 43).
        source(),
      ),
    );
    setMoveMode(null);
  };
  const replaceBattle = (next: ReturnType<typeof createBattle>, text: string) => {
    combatStore.replace(next);
    setHistory(null);
    setSetupMode('placement');
    setToast({ text, tone: 'info' });
  };
  const applyEditorDraft = () => {
    if (!draft) return;
    const before = battle.mapRevision;
    run((b) => applyDraft(b, draft));
    if (combatStore.getSnapshot().battle.mapRevision !== before)
      setHistory(startEditing(combatStore.getSnapshot().battle));
  };

  // Scene mode tabs: above the map on the phone, inside the map toolbar in the desktop shell.
  const modeSwitch = (
    <div
      className={`mode-switch${info.started ? ' in-combat' : ''}`}
      role="tablist"
      aria-label="Режим сцены"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'editor'}
        className={mode === 'editor' ? 'chosen' : ''}
        disabled={info.started}
        title={info.started ? 'Во время боя карту менять нельзя' : undefined}
        onClick={enterEditor}
      >
        Редактор карты{dirty ? ' •' : ''}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'placement'}
        className={mode === 'placement' ? 'chosen' : ''}
        disabled={info.started}
        onClick={() => setSetupMode('placement')}
      >
        Расстановка
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'combat'}
        className={mode === 'combat' ? 'chosen' : ''}
        disabled={!info.started}
        title={info.started ? undefined : 'Бой начинается кнопкой «Начать бой» в расстановке'}
      >
        Бой
      </button>
      <span className="muted small map-name detail">
        {battle.map.name} · {battle.map.cols} × {battle.map.rows} · ревизия {battle.mapRevision}
      </span>
    </div>
  );

  return (
    <div className={`app view-${view}${details ? ' show-details' : ''}`}>
      <header className={`app-header${menuOpen ? ' menu-open' : ''}`}>
        <div className="mobile-keys">
          {info.started && <Nixie value={String(info.round).padStart(2, '0')} label="Раунд" />}
          <button
            type="button"
            aria-pressed={menuOpen}
            className={menuOpen ? 'chosen' : ''}
            onClick={() => setMenuOpen((v) => !v)}
          >
            Меню
          </button>
        </div>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            K
          </span>
          <div>
            <h1>
              KADAT 2 <span className="brand-tag">боевая сцена</span>
            </h1>
            <span className="brand-sub" title={battle.map.name}>
              {battle.map.name}
            </span>
          </div>
        </div>
        <nav className="header-actions" aria-label="Сессия">
          <button
            type="button"
            aria-pressed={view === 'characters'}
            className={view === 'characters' ? 'chosen' : ''}
            onClick={() => setView((v) => (v === 'characters' ? 'scene' : 'characters'))}
          >
            Персонажи
          </button>
          <details className="menu">
            <summary>Сценарии</summary>
            <div
              className="menu-body"
              onClick={(e) => {
                // Close the menu once a scenario is picked.
                if ((e.target as HTMLElement).closest('button'))
                  e.currentTarget.closest('details')?.removeAttribute('open');
              }}
            >
              <button
                type="button"
                onClick={() =>
                  replaceBattle(
                    demoOutpost(),
                    'Демо-аванпост загружен: казарма, пост с окном, склад, мастерская, двор с укрытиями. ОБ укрытий — демо-значения.',
                  )
                }
              >
                Демо: аванпост
              </button>
              <button
                type="button"
                onClick={() =>
                  replaceBattle(
                    stage3Stand(),
                    'Стенд этапа 3 загружен: комната с закрытой дверью, ящики, грязь. Проверяйте по файлу ПРОВЕРКА-ЭТАПА.md.',
                  )
                }
              >
                Стенд этапа 3: комната с дверью
              </button>
            </div>
          </details>
          <button
            type="button"
            onClick={() =>
              replaceBattle(
                createBattle(),
                'Новый бой: Келус и Пак из профилей. До начала боя участников можно добавить из библиотеки или убрать.',
              )
            }
          >
            Новый бой
          </button>
          <button
            type="button"
            className="btn-ghost"
            title="Сохранить запись боя в файл (replay)"
            onClick={() => {
              let text: string;
              try {
                text = serializeReplay(battle);
              } catch (error) {
                fail(error);
                return;
              }
              saveTextFile('kadat-combat-replay.json', text);
            }}
          >
            Скачать replay
          </button>
          <label className="file-button btn-ghost" title="Открыть запись боя из файла">
            Открыть replay
            <input
              type="file"
              accept="application/json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  if (file.size > REPLAY_MAX_BYTES)
                    throw new Error(`Replay больше предела ${REPLAY_MAX_BYTES / 1024 / 1024} МиБ`);
                  replaceBattle(
                    parseReplayText(await file.text()),
                    'Replay воспроизведён из сохранённых бросков.',
                  );
                } catch (error) {
                  setToast({
                    text: `Replay не загружен: ${error instanceof Error ? error.message : String(error)}. Текущий бой не изменён.`,
                    tone: 'error',
                  });
                }
              }}
            />
          </label>
          <span className="divider" aria-hidden="true" />
          <button
            type="button"
            aria-pressed={details}
            className={details ? 'btn-ghost chosen' : 'btn-ghost'}
            title="Вид ГМа: все броски с пояснениями, характеристики, данные движка. Вид игрока: только итог — попадание и урон"
            onClick={() => toggleDetails()}
          >
            {details ? 'Вид: ГМ' : 'Вид: игрок'}
          </button>
        </nav>
      </header>

      {toast && (
        <div className={`toast tone-${toast.tone}`} role="status">
          <span>{details || toast.full ? toast.text : shortText(toast.text)}</span>
          <button type="button" aria-label="Закрыть" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}

      {view === 'characters' ? (
        <CharacterEditor
          onClose={() => setView('scene')}
          notify={(text, tone) => setToast({ text, tone, full: true })}
          combatActive={info.started}
        />
      ) : (
        <main
          className={`layout${docks.left ? '' : ' left-closed'}${docks.right ? '' : ' right-closed'}${section ? ` section-open section-${section}` : ''}`}
        >
          <aside className="column left" id="dock-left">
            <button
              type="button"
              className="dock-toggle"
              aria-expanded={docks.left}
              aria-controls="dock-left"
              title={docks.left ? 'Свернуть панель хода и бойца' : 'Развернуть панель хода и бойца'}
              onClick={() => toggleDock('left')}
            >
              <span aria-hidden="true">{docks.left ? '◂' : '▸'}</span>
              <span className="dock-label">{docks.left ? 'Свернуть' : 'Ход и боец'}</span>
            </button>
            <TurnBar
              battle={battle}
              info={info}
              startBlocked={
                mode === 'editor' ? 'Перейдите в режим «Расстановка», чтобы начать бой.' : null
              }
              onStart={() => run((b) => startCombat(b, source()))}
              onNextTurn={() => run((b) => nextTurn(b, source()))}
            />
            <PendingBanner
              info={info}
              onResume={() =>
                run((b) => (info.pending ? resumeAttack(b, source()) : nextTurn(b, source())))
              }
              onAnswer={(key, value) => run((b) => resumeAttack(b, source(), { [key]: value }))}
              onCancel={() => run((b) => cancelUnstarted(b))}
            />
            {!info.pending &&
              counterattacks(battle)
                .filter((c) => c.weapon)
                .map((c) => (
                  <div key={c.id} className="panel pending-banner">
                    <p>
                      {actorName(battle, c.actor)} парировал и может контратаковать{' '}
                      {actorName(battle, c.target)}: свободный удар вне очереди, без уклонения и
                      парирования.
                    </p>
                    <button
                      type="button"
                      className="primary"
                      onClick={() =>
                        run((b) =>
                          attack(
                            b,
                            {
                              id: commandId('counter'),
                              actor: c.actor,
                              target: c.target,
                              weapon: c.weapon!,
                              targetActivity: form.activity,
                              counter: c.id,
                            },
                            source(),
                          ),
                        )
                      }
                    >
                      Контратаковать
                    </button>
                  </div>
                ))}
            {(() => {
              const w = pendingWatch(battle);
              if (!w) return null;
              const watcher = actorName(battle, w.watcher);
              const who = actorName(battle, w.actor);
              return (
                <div className="panel pending-banner watch-banner">
                  {!w.fired && w.kind === 'palisade' ? (
                    <>
                      <p>
                        <strong>Частокол:</strong> {who} бежит натиском — {watcher} может ударить
                        длинным оружием первым (свободный удар).
                      </p>
                      <div className="row">
                        <button
                          type="button"
                          className="primary"
                          onClick={() =>
                            run((b) =>
                              attack(
                                b,
                                {
                                  id: commandId('palisade'),
                                  actor: w.watcher,
                                  target: w.actor,
                                  weapon: meleeStanceWeapon(battle, w.watcher),
                                  palisade: true,
                                  targetActivity: 'PHYSICAL_ACTION',
                                },
                                source(),
                              ),
                            )
                          }
                        >
                          Удар частоколом
                        </button>
                        <button
                          type="button"
                          onClick={() => run((b) => skipOverwatch(b, { watcher: w.watcher }))}
                        >
                          Не бить
                        </button>
                      </div>
                    </>
                  ) : !w.fired ? (
                    <>
                      <p>
                        <strong>Дозор:</strong> {watcher} может выстрелить по {who}{' '}
                        {w.kind === 'move'
                          ? '— враг вошёл в сектор и остановлен в точке входа.'
                          : '— враг в секторе начинает атаку, дозорный стреляет первым.'}{' '}
                        Выстрел тратит реакцию.
                      </p>
                      {(() => {
                        // «Маг-ускорение» (ruling 210): the choice made when declaring.
                        const c = watchChoice(battle, w.watcher);
                        if (!c?.power) return null;
                        return (
                          <p className="small" data-testid="watch-choice">
                            Выбрано в дозоре: «{c.power}», {c.modeName} — {c.shots} выстр.
                            {c.problem ? (
                              <>
                                {' '}
                                <strong className="note-warning">
                                  Выстрел невозможен: {c.problem}
                                </strong>
                              </>
                            ) : null}
                          </p>
                        );
                      })()}
                      <div className="row">
                        <button
                          type="button"
                          className="primary"
                          onClick={() => {
                            const ov = getEngineOverwatch(battle, w.watcher);
                            if (!ov) return;
                            run((b) =>
                              attack(
                                b,
                                {
                                  id: commandId('watch-shot'),
                                  actor: w.watcher,
                                  target: w.actor,
                                  weapon: ov.weaponId,
                                  mode: ov.mode,
                                  overwatch: true,
                                  targetActivity: w.kind === 'move' ? 'PHYSICAL_ACTION' : 'REST',
                                },
                                source(),
                              ),
                            );
                          }}
                        >
                          Выстрел из дозора
                        </button>
                        <button
                          type="button"
                          onClick={() => run((b) => skipOverwatch(b, { watcher: w.watcher }))}
                        >
                          Не стрелять
                        </button>
                      </div>
                    </>
                  ) : w.kind === 'move' ? (
                    <>
                      <p>
                        {who}: выстрел из дозора сделан. Продолжить движение к цели или остановиться
                        здесь?
                      </p>
                      <div className="row">
                        <button
                          type="button"
                          className="primary"
                          onClick={() =>
                            run((b) =>
                              continueAfterWatch(
                                b,
                                { actor: w.actor },
                                { roll: (sides) => source().roll(sides) },
                              ),
                            )
                          }
                        >
                          Продолжить движение
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            run((b) =>
                              continueAfterWatch(
                                b,
                                { actor: w.actor, stop: true },
                                { roll: (sides) => source().roll(sides) },
                              ),
                            )
                          }
                        >
                          Остановиться здесь
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>
                        {who}: {w.kind === 'palisade' ? 'частокол' : 'дозор'} отработал —{' '}
                        {w.kind === 'palisade' ? 'натиск продолжается' : 'атака продолжается'}.
                      </p>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => run((b) => attack(b, w.command!, source()))}
                      >
                        {w.kind === 'palisade' ? 'Продолжить натиск' : 'Продолжить атаку'}
                      </button>
                    </>
                  )}
                </div>
              );
            })()}
            {!info.started && (
              <RosterPanel
                battle={battle}
                onAdd={(character, side) => run((b) => addCombatant(b, character, side))}
                onRemove={(id) => run((b) => removeCombatant(b, id))}
                onSide={(id, side) => run((b) => setSide(b, id, side))}
              />
            )}
            <div className="panel">
              <div className="actor-tabs" role="tablist" aria-label="Персонажи">
                {actorIds(battle).map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={selected === id}
                    className={selected === id ? 'chosen' : ''}
                    onClick={() => setSelected(id)}
                  >
                    {actorName(battle, id)}
                  </button>
                ))}
              </div>
              <ActorCard
                battle={battle}
                id={selected}
                setup={mode === 'placement'}
                onFootprint={(f) => run((b) => setFootprint(b, selected, f))}
                onSkr={(option) => run((b) => setMovementOption(b, selected, option))}
              />
            </div>
          </aside>

          <section className="column center">
            {modeSwitch}
            {mode !== 'editor' && actorIds(battle).includes(selected) && (
              <FighterHud battle={battle} id={selected} onOpen={() => toggleSection('turn')} />
            )}
            <TacticalMap
              toolbarEnd={modeSwitch}
              battle={battle}
              version={version}
              mode={mode}
              map={shownMap}
              positions={draft ? resolveDraftPositions(draft, battle).positions : battle.positions}
              conflicts={
                new Set([
                  ...problems.tokens.map((t) => t.actor),
                  ...problems.stale.map((t) => t.actor),
                ])
              }
              selected={selected}
              activeActor={info.active}
              turnActive={info.turnActive && !busy}
              moveIntent={mode === 'combat' ? moveIntent : null}
              attackLine={
                mode === 'combat' && canAct && tab === 'attack'
                  ? { from: info.active, to: form.target }
                  : null
              }
              wounds={wounds}
              tool={tool}
              floorColour={colour}
              onSelect={setSelected}
              onMove={onMove}
              onRoutePoint={(p) => setRoute((r) => [...(r ?? []), p])}
              fallActor={mode === 'combat' ? fallActor : null}
              onPlaceFall={(id, p) => run((b) => placeFallen(b, id, p))}
              loose={looseWeapons(battle)}
              trails={activeTrails(battle)}
              smokes={activeSmokes(battle)}
              emis={mode === 'combat' ? activeEmis(battle) : []}
              watchSectors={mode === 'combat' ? watchSectors(battle) : []}
              placingLoose={
                mode !== 'combat'
                  ? null
                  : watchPick
                    ? {
                        from: posOf(battle, info.active),
                        max: Math.hypot(battle.map.cols, battle.map.rows),
                      }
                    : throwPick
                      ? {
                          from: posOf(battle, info.active),
                          max: throwRange(battle, form.weapon) ?? 0,
                        }
                      : pendingLoose(battle)
                        ? {
                            from: pendingLoose(battle)!.from,
                            max: pendingLoose(battle)!.maxDistance,
                          }
                        : pendingPush(battle)
                          ? {
                              from: posOf(battle, pendingPush(battle)!.controller),
                              max: pendingPush(battle)!.maxDistance,
                            }
                          : null
              }
              onPlaceLoose={(p) => {
                if (watchPick) {
                  const { triggers, choice } = watchPick;
                  setWatchPick(null);
                  const from = posOf(battle, info.active);
                  const heading = (Math.atan2(p.y - from.y, p.x - from.x) * 180) / Math.PI;
                  run((b) => {
                    declareOverwatch(b, {
                      id: commandId('watch'),
                      actor: info.active,
                      weapon: form.weapon,
                      // «Маг-ускорение» (ruling 210): the power and shots picked for the watch.
                      mode: choice?.mode ?? form.mode,
                      ...(choice ? { power: choice.power } : {}),
                      heading,
                      triggers,
                    });
                    return nextTurn(b, source());
                  });
                  return;
                }
                if (throwPick) {
                  setThrowPick(false);
                  run((b) =>
                    attack(
                      b,
                      {
                        id: commandId('throw'),
                        actor: info.active,
                        target: info.active,
                        weapon: form.weapon,
                        targetActivity: form.activity,
                        modifier: form.modifier,
                        at: p,
                      },
                      source(),
                    ),
                  );
                  return;
                }
                run((b) =>
                  pendingPush(b) && !pendingLoose(b) ? placePush(b, p) : placeLoose(b, p),
                );
              }}
              onPlace={(id, x, y) => run((b) => placeActor(b, id, x, y))}
              onDraftPlace={(id, x, y) =>
                edit((d) => placeToken(d, id, { x, y }, posOf(battle, id)))
              }
              onPaint={(cells, c) => edit((d) => paint(d, cells, c))}
              backgroundUrl={backgroundUrl}
              selectedObject={editing ? selectedObject : null}
              onSelectObject={setSelectedObject}
              onAddRect={(kind, a, c) => {
                if (kind === 'decoration')
                  edit((d) =>
                    addDecoration(d, {
                      id: commandId('dec'),
                      ...rectOf(a, c),
                      color: colour,
                      label: newDecorationLabel.trim(),
                    }),
                  );
                else if (kind === 'obstacle')
                  editMap((m) =>
                    addObstacle(m, {
                      id: commandId('obs'),
                      ...rectOf(a, c),
                      label: newObstacle.label.trim(),
                      blocksMovement: newObstacle.blocksMovement,
                      blocksVision: newObstacle.blocksVision,
                      notes: '',
                    }),
                  );
                else
                  editMap((m) =>
                    addZone(m, {
                      id: commandId('zone'),
                      ...rectOf(a, c),
                      label: 'Трудный ландшафт',
                      modifier: 0,
                    }),
                  );
              }}
              onAddWall={(points) =>
                editMap(
                  (m) => addWall(m, { id: commandId('wall'), points }),
                  `Стена добавлена: ${points.length - 1} отр.`,
                )
              }
              onAddDoor={(from, to) => {
                const host = draft && hostWall(draft.map, from, to);
                if (!host) {
                  setToast({
                    text: 'Дверь не добавлена: проём должен лежать на одном прямом участке существующей стены.',
                    tone: 'warning',
                  });
                  return;
                }
                editMap(
                  (m) =>
                    addDoor(m, {
                      id: commandId('door'),
                      wallId: host.id,
                      from,
                      to,
                      open: false,
                      blocksMovement: true,
                      blocksVision: true,
                      locked: false,
                      lockModifier: 0,
                      lockOd: 0,
                    }),
                  'Дверь добавлена (закрыта; флаги — в панели).',
                );
              }}
              onToggleDoor={(id) =>
                run((b) =>
                  setDoorOpen(b, id, !(b.doors[id] ?? b.map.doors.find((d) => d.id === id)!.open)),
                )
              }
              doorStates={draft ? {} : battle.doors}
              onMoveWallEnd={(id, end, to) =>
                editMap(
                  (m) => moveWallEnd(m, id, end, to),
                  `Конец стены перенесён в (${to.x}; ${to.y}).`,
                  'Конец стены не перенесён',
                )
              }
              onMoveBackground={(dx, dy) =>
                edit((d) =>
                  d.map.background
                    ? updateBackground(d, {
                        x: d.map.background.x + dx,
                        y: d.map.background.y + dy,
                      })
                    : d,
                )
              }
              calibrationPoints={calibrationPoints}
              onCalibrationPoint={(pt) =>
                setCalibrationPoints((pts) => (pts.length >= 2 ? [pt] : [...pts, pt]))
              }
            />
          </section>

          <aside className="column right" id="dock-right">
            <button
              type="button"
              className="dock-toggle"
              aria-expanded={docks.right}
              aria-controls="dock-right"
              title={
                docks.right
                  ? 'Свернуть панель действий и журнала'
                  : 'Развернуть панель действий и журнала'
              }
              onClick={() => toggleDock('right')}
            >
              <span aria-hidden="true">{docks.right ? '▸' : '◂'}</span>
              <span className="dock-label">{docks.right ? 'Свернуть' : 'Действия и журнал'}</span>
            </button>
            {editing && history ? (
              <EditorPanel
                nameOf={(id) => actorName(battle, id)}
                history={history}
                appliedName={battle.map.name}
                problems={problems}
                dirty={dirty}
                tool={tool}
                colour={colour}
                onTool={setTool}
                onColour={setColour}
                onRename={(name) => edit((d) => rename(d, name))}
                onResize={(cols, rows) => edit((d) => resize(d, cols, rows))}
                onNewEmpty={(name, cols, rows) => {
                  edit((d) => newEmpty(d, commandId('map'), name, cols, rows));
                  setCalibrationPoints([]);
                  setSelectedDecorationId(null);
                }}
                onEraseOutside={() => edit(eraseOutside)}
                onKeepDraft={(id) => edit((d) => keepDraftPosition(d, id, posOf(battle, id)))}
                onTakeScene={(id) => edit((d) => takeScenePosition(d, id, posOf(battle, id)))}
                background={history.present.map.background}
                onLoadBackground={loadBackground}
                onUpdateBackground={(patch) => edit((d) => updateBackground(d, patch))}
                onRemoveBackground={() => {
                  edit((d) => setBackground(d, null));
                  setCalibrationPoints([]);
                }}
                calibrationPoints={calibrationPoints.length}
                onCalibrate={calibrate}
                onResetCalibration={() => setCalibrationPoints([])}
                selectedDecoration={selectedDecoration}
                selectedObject={selectedObject}
                map={history.present.map}
                newObstacle={newObstacle}
                onNewObstacle={setNewObstacle}
                onUpdateDoor={(id, patch) => editMap((m) => updateDoor(m, id, patch))}
                onUpdateObstacle={(id, patch) => editMap((m) => updateObstacle(m, id, patch))}
                onUpdateWallOb={(id, ob) => editMap((m) => updateWallOb(m, id, ob))}
                onUpdateZone={(id, patch) => editMap((m) => updateZone(m, id, patch))}
                onDeleteObject={(o) => {
                  if (o.kind === 'wall') editMap((m) => removeWall(m, o.id));
                  else if (o.kind === 'door') editMap((m) => removeDoor(m, o.id));
                  else if (o.kind === 'obstacle') editMap((m) => removeObstacle(m, o.id));
                  else if (o.kind === 'zone') editMap((m) => removeZone(m, o.id));
                  setSelectedObject(null);
                }}
                newDecorationLabel={newDecorationLabel}
                onNewDecorationLabel={setNewDecorationLabel}
                onUpdateDecoration={(patch) =>
                  selectedDecorationId &&
                  edit((d) => updateDecoration(d, selectedDecorationId, patch))
                }
                onRemoveDecoration={() => {
                  if (!selectedDecorationId) return;
                  edit((d) => removeDecoration(d, selectedDecorationId));
                  setSelectedDecorationId(null);
                }}
                onSaveFile={saveMapFile}
                onOpenFile={openMapFile}
                onUndo={() => setHistory((h) => (h ? undo(h) : h))}
                onRedo={() => setHistory((h) => (h ? redo(h) : h))}
                onApply={applyEditorDraft}
                onDiscard={() => setHistory(startEditing(battle))}
              />
            ) : !info.started ? (
              <section className="panel setup-guide" data-testid="setup-guide">
                <span className="eyebrow">Подготовка к бою</span>
                <ol>
                  <li>Перетащите токены на нужные клетки.</li>
                  <li>Щелчок по двери открывает или закрывает её.</li>
                  <li>Площадь токена задаётся по Размеру в карточке персонажа слева.</li>
                  <li>
                    Добавьте участников в панели «Участники» слева и нажмите{' '}
                    <strong>«Начать бой»</strong> — инициатива бросится сама.
                  </li>
                </ol>
                <p className="muted small">
                  Карту и окружение меняет вкладка «Редактор карты» над картой.
                </p>
              </section>
            ) : (
              <section className="panel actions">
                {info.active && incapacity(battle, info.active) && (
                  <p className="weapon-note badge-blocked">
                    {incapacity(battle, info.active)} Нажмите «Передать ход».
                  </p>
                )}
                <div className="tabs" role="tablist" aria-label="Действия">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'move'}
                    className={tab === 'move' ? 'chosen' : ''}
                    onClick={() => setTab('move')}
                  >
                    Движение
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'attack'}
                    className={tab === 'attack' ? 'chosen' : ''}
                    onClick={() => {
                      setTab('attack');
                      setMoveMode(null);
                    }}
                  >
                    Атака
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'actions'}
                    className={tab === 'actions' ? 'chosen' : ''}
                    onClick={() => {
                      setTab('actions');
                      setMoveMode(null);
                    }}
                  >
                    Действия
                  </button>
                </div>
                {pendingLoose(battle) && (
                  <p className="note-warning">
                    Оружие выбито и отлетает на {pendingLoose(battle)!.maxDistance} м.{' '}
                    {pendingLoose(battle)!.chooser === 'attacker'
                      ? 'Атакующий выбирает направление (3+ ст.)'
                      : 'Ведущий выбирает случайное направление'}
                    : щёлкните клетку на карте.
                    {pendingLoose(battle)!.taker && (
                      <button type="button" onClick={() => run((b) => takeDisarmed(b))}>
                        Забрать себе (5+ ст.)
                      </button>
                    )}
                  </p>
                )}
                {fallActor && (
                  <p className="note-warning" data-testid="fall-note">
                    {actorName(battle, fallActor)} упал на трудной местности. Щёлкните на карте
                    клетку, где он лежит.
                  </p>
                )}
                {info.started && selected !== info.active && (
                  <p className="muted small">
                    Выбран персонаж не в свой ход — действия доступны только активному участнику.
                  </p>
                )}
                {tab === 'move' ? (
                  <MovePanel
                    options={options}
                    selectedMode={moveMode}
                    onSelectMode={setMoveMode}
                    onMoveTo={(x, y) => onMove(selected, x, y)}
                    position={posOf(battle, selected)}
                    canAct={canAct}
                    posture={actorStatus(battle, selected).posture}
                    footprint={fpOf(battle, selected)}
                    mapSize={battle.map}
                    route={route}
                    routePlan={
                      routePlan
                        ? {
                            meters: routePlan.meters,
                            difficult: routePlan.difficult,
                            cost: routePlan.cost,
                            reason: routePlan.problem
                              ? routePlan.problem.reason
                              : chosen && routePlan.cost > (chosen.maxDistance ?? 0) + 1e-9
                                ? 'Не хватает дистанции для этого режима'
                                : null,
                          }
                        : null
                    }
                    onRouteMode={(on) => setRoute(on ? [] : null)}
                    onRouteUndo={() => setRoute((r) => (r ? r.slice(0, -1) : r))}
                    onRouteGo={() => {
                      if (!route?.length) return;
                      const last = route.at(-1)!;
                      onMove(selected, last.x, last.y, previewRevision, route);
                    }}
                    onStand={() =>
                      run((b) => standUp(b, { id: commandId('stand'), actor: selected }))
                    }
                    onPosture={(to) =>
                      run((b) =>
                        changePosture(b, { id: commandId('posture'), actor: selected, to }),
                      )
                    }
                  />
                ) : tab === 'actions' ? (
                  <ActionsPanel
                    battle={battle}
                    actor={info.active}
                    canAct={canAct}
                    od={info.od}
                    onTake={(id) =>
                      run((b) =>
                        takeWeapon(b, { id: commandId('take'), actor: info.active, weapon: id }),
                      )
                    }
                    onPickUp={(id) =>
                      run((b) =>
                        pickUpWeapon(b, {
                          id: commandId('pickup'),
                          actor: info.active,
                          weapon: id,
                        }),
                      )
                    }
                    onDrop={(id) =>
                      run((b) =>
                        dropWeapon(b, { id: commandId('drop'), actor: info.active, weapon: id }),
                      )
                    }
                    onDeployShield={(weapon, col, row, height) =>
                      run((b) =>
                        deployShield(b, {
                          id: commandId('shield'),
                          actor: info.active,
                          weapon,
                          col,
                          row,
                          height,
                        }),
                      )
                    }
                    onPlasmaStandard={(weapon) =>
                      run((b) =>
                        plasmaStandard(
                          b,
                          { id: commandId('plasma'), actor: info.active, weapon },
                          source(),
                        ),
                      )
                    }
                    onToggleStock={(weapon) =>
                      run((b) =>
                        toggleStock(b, { id: commandId('stock'), actor: info.active, weapon }),
                      )
                    }
                    onRemoveBarricade={(weapon, mode) =>
                      run((b) =>
                        removeBarricade(b, {
                          id: commandId('unshield'),
                          actor: info.active,
                          weapon,
                          mode,
                        }),
                      )
                    }
                    onGrapple={(type) =>
                      run((b) =>
                        grappleAction(
                          b,
                          { id: commandId(type), actor: info.active, type },
                          source(),
                        ),
                      )
                    }
                    onFreeAim={(type) =>
                      run((b) =>
                        turnAction(
                          b,
                          { id: commandId(type), actor: info.active, type, free: true },
                          source(),
                        ),
                      )
                    }
                    onExtract={(weapon) =>
                      run((b) =>
                        extractWeapon(
                          b,
                          { id: commandId('extract'), actor: info.active, weapon },
                          source(),
                        ),
                      )
                    }
                    onStabilize={(target, medKit, modifier) =>
                      run((b) =>
                        turnAction(
                          b,
                          {
                            id: commandId('stabilize'),
                            actor: info.active,
                            type: 'stabilize',
                            target,
                            medKit,
                            ...(modifier !== undefined ? { modifier } : {}),
                          },
                          source(),
                        ),
                      )
                    }
                    onAction={(type, weapon, characteristic, zone) =>
                      run((b) =>
                        turnAction(
                          b,
                          {
                            id: commandId(type),
                            actor: info.active,
                            type,
                            ...(weapon ? { weapon } : {}),
                            ...(characteristic ? { characteristic } : {}),
                            ...(zone ? { zone } : {}),
                          },
                          source(),
                        ),
                      )
                    }
                  />
                ) : (
                  <AttackPanel
                    onStanceGrip={(change) =>
                      run((b) =>
                        changeStanceGrip(b, {
                          id: commandId('stance'),
                          actor: info.active,
                          weapon: form.weapon,
                          ...change,
                        }),
                      )
                    }
                    attacker={info.active}
                    preview={attackPreview}
                    form={form}
                    onChange={setForm}
                    canAct={canAct}
                    attackedThisTurn={info.attacked}
                    battle={battle}
                    braced={(id) => weaponBraced(battle, id)}
                    inHand={(id) => weaponInHand(battle, id)}
                    readyCost={combatStarted(battle) ? readyCost(battle, info.active) : 'до боя'}
                    onTake={(id, keep) =>
                      run((b) =>
                        takeWeapon(b, {
                          id: commandId('take'),
                          actor: info.active,
                          weapon: id,
                          ...(keep ? { keep } : {}),
                        }),
                      )
                    }
                    fromHands={heavyFromHands(battle, info.active)}
                    onWatch={(triggers, choice) =>
                      setWatchPick((v) => (v ? null : { triggers, choice }))
                    }
                    watchPicking={!!watchPick}
                    onThrowPick={() => setThrowPick((v) => !v)}
                    throwPicking={throwPick}
                    onCharge={(at) =>
                      run((b) =>
                        attack(
                          b,
                          {
                            id: commandId('charge'),
                            actor: info.active,
                            target: form.target,
                            weapon: form.weapon,
                            targetActivity: form.activity,
                            modifier: form.modifier,
                            charge: at,
                          },
                          source(),
                        ),
                      )
                    }
                    onDisarm={(weapon) =>
                      run((b) =>
                        disarm(
                          b,
                          {
                            id: commandId('disarm'),
                            actor: info.active,
                            target: form.target,
                            weapon,
                          },
                          source(),
                        ),
                      )
                    }
                    onBrace={(id) =>
                      run((b) =>
                        braceWeapon(b, { id: commandId('brace'), actor: info.active, weapon: id }),
                      )
                    }
                    onFurious={(() => {
                      const open = furiousOpen(battle, info.active);
                      return open
                        ? () =>
                            run((b) =>
                              attack(
                                b,
                                {
                                  id: commandId('furious'),
                                  actor: info.active,
                                  target: form.target,
                                  weapon: form.weapon,
                                  targetActivity: form.activity,
                                  meleeBase: 'reckless',
                                  furious: open.id,
                                  ...(open.modifier !== undefined
                                    ? { modifier: open.modifier }
                                    : {}),
                                },
                                source(),
                              ),
                            )
                        : undefined;
                    })()}
                    onAttack={() =>
                      run((b) =>
                        attack(
                          b,
                          attackCommandFrom(battle, info.active, form, commandId('attack')),
                          source(),
                        ),
                      )
                    }
                  />
                )}
              </section>
            )}
            {!editing && (
              <DoorsPanel
                doors={battle.map.doors.map((d, i) => ({
                  id: d.id,
                  label: `Дверь ${i + 1} (${d.from.x}; ${d.from.y})`,
                  open: battle.doors[d.id] ?? d.open,
                  locked: doorLocked(battle, d.id),
                }))}
                combat={info.started}
                activeName={actorName(battle, info.active)}
                canAct={info.turnActive && !busy && !fallActor}
                onCharacter={(id, open) => run((b) => setDoorOpen(b, id, open, info.active))}
                onGm={(id, open) => run((b) => setDoorOpen(b, id, open))}
                onLock={(id, locked) => run((b) => setDoorLocked(b, id, locked))}
              />
            )}
            {!editing && details && <DicePanel dice={dice} onChange={setDice} />}
            <CombatLog battle={battle} />
          </aside>
          <div className="mobile-strip">
            <div className="strip-row">
              {info.started ? (
                <>
                  <span className="strip-turn">
                    Ход: <strong>{actorName(battle, info.active)}</strong>
                  </span>
                  {info.turnActive && info.od !== null && (
                    <span className="strip-od" aria-label={`Очки действий: ${info.od}`}>
                      {Array.from({ length: Math.max(2, info.od) }, (_, i) => (
                        <Lamp
                          key={i}
                          className="pip"
                          on={i < info.od!}
                          color="amber"
                          label={`ОД ${i + 1}`}
                        />
                      ))}
                    </span>
                  )}
                  <button
                    type="button"
                    className="kit-confirm"
                    onClick={() => run((b) => nextTurn(b, source()))}
                    disabled={!!info.pending || (!info.turnActive && !info.pendingTurn)}
                  >
                    {info.pendingTurn ? 'Продолжить начало хода' : 'Передать ход'}
                  </button>
                </>
              ) : (
                <>
                  <span className="strip-turn">
                    {mode === 'editor' ? 'Редактор карты' : 'Расстановка'}
                  </span>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => run((b) => startCombat(b, source()))}
                    disabled={mode === 'editor'}
                  >
                    Начать бой
                  </button>
                </>
              )}
            </div>
            <div className="strip-keys" role="toolbar" aria-label="Разделы">
              {(info.started
                ? ([
                    ['move', 'Движение'],
                    ['attack', 'Атака'],
                    ['actions', 'Действия'],
                    ['turn', 'Очередь'],
                    ['log', 'Журнал'],
                  ] as const)
                : mode === 'editor'
                  ? ([
                      ['editor', 'Редактор'],
                      ['turn', 'Участники'],
                      ['log', 'Журнал'],
                    ] as const)
                  : ([
                      ['turn', 'Участники'],
                      ['log', 'Журнал'],
                    ] as const)
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={section === key}
                  className={section === key ? 'chosen' : ''}
                  onClick={() => toggleSection(key)}
                >
                  {label}
                </button>
              ))}
              {!info.started &&
                (mode === 'editor' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSetupMode('placement');
                      setSection(null);
                    }}
                  >
                    К расстановке
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      enterEditor();
                      setSection('editor');
                    }}
                  >
                    Редактор карты
                  </button>
                ))}
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
