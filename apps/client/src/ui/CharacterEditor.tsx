import {
  MOUNT_POINTS,
  UNIVERSAL_MOUNT,
  mountPointName,
  type MountPoint,
} from '../../../../packages/canonical-data/src/weapon-mounts';
import { MAG, MAG_OFF, magSources } from '../../../../packages/canonical-data/src/mag-power';
import { suitProblem } from '../game/power-armour';
import { canonicalTalent } from '../game/talents';
import { Fragment, useEffect, useState } from 'react';
import { mountMoveTargets, moveMountedModule } from '../game/mount-moves';
import {
  ARMOUR_ZONES,
  armourZoneName,
  CHARACTERISTICS,
  characterProblems,
  emptyCharacter,
  type CharacterDocument,
  type InventoryItem,
} from '../game/character';
import {
  characterFromProfile,
  parseCharacterFile,
  PROFILE_CHARACTERS,
  serializeCharacter,
} from '../game/character-file';
import { footprintForSize } from '../game/grid';
import { loadLibrary, saveLibrary } from './character-library';
import {
  ammoOptions,
  armourById,
  armourFromItems,
  withArmourFromItems,
  armourSummary,
  arsenal,
  searchArsenal,
  weaponById,
  weaponSummary,
} from '../game/arsenal';
/** Sources the author allowed for «Маг-ускорение» (lasgun batteries and power packs). */
const MAG_SOURCES = magSources(arsenal);
import { saveTextFile } from './download';
import {
  skillCharacteristic,
  skillNames,
  talentEntries,
  talentInSheets,
  talentSummary,
} from '../game/profiles-lists';
import {
  characterFromGenerator,
  readGeneratorOutbox,
  removeFromGeneratorOutbox,
  type GeneratorCharacter,
} from '../game/generator-import';

type Notify = (text: string, tone: 'success' | 'warning' | 'error' | 'info') => void;
const newId = () => `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** Character editor and library (author rulings 47–51). */
/** Personal force fields of «Силовые поля» that act on infantry (ruling 204). */
const PERSONAL_FIELDS = [
  'Рефрактерное поле',
  'Конверсионное поле',
  'Силовое поле (персонаж)',
  'Поле переноса',
  'Ионный щит (личное)',
  'Укрепляющее поле Скватов',
];

export function CharacterEditor(props: {
  onClose: () => void;
  notify: Notify;
  /** The scene's battle has started (`info.started`): modules are not moved meanwhile. */
  combatActive?: boolean;
}) {
  const [library, setLibrary] = useState<CharacterDocument[]>(() => loadLibrary());
  const [doc, setDoc] = useState<CharacterDocument>(() => library[0] ?? emptyCharacter(newId()));
  const problems = [...characterProblems(doc), ...((p) => (p ? [p] : []))(suitProblem(doc))];
  // Characters sent by the generator («В KADAT VTT»); re-read when the tab comes back.
  const [outbox, setOutbox] = useState<GeneratorCharacter[]>(() => readGeneratorOutbox());
  useEffect(() => {
    const refresh = () => setOutbox(readGeneratorOutbox());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const takeFromGenerator = (g: GeneratorCharacter) => {
    setDoc(characterFromGenerator(g, newId()));
    removeFromGeneratorOutbox(g.name);
    setOutbox(readGeneratorOutbox());
    props.notify(
      `«${g.name}» взят из генератора. Проверьте оружие и броню (ОБ — «Взять ОБ из брони») и сохраните в библиотеку.`,
      'info',
    );
  };
  const set = (patch: Partial<CharacterDocument>) => setDoc((d) => ({ ...d, ...patch }));
  const footprint = (() => {
    try {
      const f = footprintForSize(doc.size);
      return `${f.width} × ${f.height}`;
    } catch {
      return 'не задана для Размера больше 2';
    }
  })();

  const storeInLibrary = () => {
    if (problems.length) {
      props.notify(`Не сохранено: ${problems.join('; ')}`, 'error');
      return;
    }
    const next = [doc, ...library.filter((c) => c.id !== doc.id)];
    setLibrary(next);
    const stored = saveLibrary(next);
    props.notify(
      stored
        ? `«${doc.name}» сохранён в библиотеке этого браузера. Для надёжности сохраните и в файл.`
        : 'Браузер не дал сохранить библиотеку. Сохраните персонажа в файл.',
      stored ? 'success' : 'warning',
    );
  };
  const saveFile = () => {
    let text: string;
    try {
      text = serializeCharacter(doc);
    } catch (e) {
      props.notify(e instanceof Error ? e.message : String(e), 'error');
      return;
    }
    saveTextFile(`${doc.name.replace(/[\\/:*?"<>|]+/g, '_')}.kadat-character.json`, text);
    props.notify(`Файл персонажа «${doc.name}» сохранён.`, 'success');
  };
  const openFile = async (file: File) => {
    try {
      const opened = parseCharacterFile(await file.text());
      setDoc(opened);
      props.notify(
        `Открыт «${opened.name}». Сохраните в библиотеку, чтобы он был под рукой.`,
        'info',
      );
    } catch (e) {
      props.notify(`Файл не открыт: ${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  };
  const remove = () => {
    const next = library.filter((c) => c.id !== doc.id);
    setLibrary(next);
    saveLibrary(next);
    setDoc(next[0] ?? emptyCharacter(newId()));
    props.notify(`«${doc.name}» убран из библиотеки браузера (файлы не тронуты).`, 'info');
  };

  return (
    <div className="character-editor" data-testid="character-editor">
      <aside className="panel char-list">
        <div className="char-list-head">
          <h2>Персонажи</h2>
          <button type="button" className="btn-ghost" onClick={props.onClose}>
            К сцене
          </button>
        </div>
        <div className="stack">
          <button type="button" className="primary" onClick={() => setDoc(emptyCharacter(newId()))}>
            Новый персонаж
          </button>
          <label className="file-button btn-ghost">
            Открыть файл персонажа…
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void openFile(f);
              }}
            />
          </label>
          <a className="btn-ghost button-link" href="./generator/index.html">
            Создать в генераторе…
          </a>
          {outbox.length > 0 && (
            <div className="generator-outbox" aria-label="Из генератора">
              <h3>Из генератора</h3>
              {outbox.map((g) => (
                <button
                  key={`${g.name}-${g.exportedAt}`}
                  type="button"
                  onClick={() => takeFromGenerator(g)}
                >
                  <strong>{g.name}</strong>
                  <span className="muted small">
                    {g.race.name} · {g.specialty.name}
                  </span>
                </button>
              ))}
            </div>
          )}
          <details>
            <summary className="muted small">Из профиля таблицы</summary>
            <div className="stack" style={{ marginTop: 8 }}>
              {PROFILE_CHARACTERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDoc({ ...characterFromProfile(p.id), id: newId() })}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </details>
        </div>
        <h3>Библиотека браузера</h3>
        {library.length === 0 ? (
          <p className="muted small">Пусто. Сохраните персонажа — он появится здесь.</p>
        ) : (
          <ul className="char-items">
            {library.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={c.id === doc.id ? 'chosen' : ''}
                  onClick={() => setDoc(c)}
                >
                  <strong>{c.name}</strong>
                  <span className="muted small">
                    {c.kind === 'npc' ? 'НПС' : 'персонаж'} · раны {c.wounds}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="panel char-form">
        <div className="row">
          <label>
            Имя
            <input value={doc.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label style={{ flex: '0 1 160px' }}>
            Вид
            <select
              value={doc.kind}
              onChange={(e) => set({ kind: e.target.value as CharacterDocument['kind'] })}
            >
              <option value="character">Персонаж</option>
              <option value="npc">НПС</option>
            </select>
          </label>
        </div>
        <label>
          Описание
          <input value={doc.description} onChange={(e) => set({ description: e.target.value })} />
        </label>

        <h3>Характеристики</h3>
        <div className="char-stats">
          {CHARACTERISTICS.map((k) => (
            <div key={k} className="char-stat">
              <span className="char-stat-name">{k}</span>
              <input
                aria-label={`${k}: значение`}
                type="number"
                value={doc.characteristics[k].value}
                onChange={(e) =>
                  set({
                    characteristics: {
                      ...doc.characteristics,
                      [k]: { ...doc.characteristics[k], value: Number(e.target.value) },
                    },
                  })
                }
              />
              <input
                aria-label={`${k}: Сверх`}
                title="Сверххарактеристика"
                type="number"
                className="char-super"
                value={doc.characteristics[k].super}
                onChange={(e) =>
                  set({
                    characteristics: {
                      ...doc.characteristics,
                      [k]: { ...doc.characteristics[k], super: Number(e.target.value) },
                    },
                  })
                }
              />
            </div>
          ))}
        </div>
        <p className="muted small">Второе поле — Сверххарактеристика.</p>

        <div className="row">
          <label>
            Раны (максимум)
            <input
              type="number"
              value={doc.wounds}
              onChange={(e) => set({ wounds: Number(e.target.value) })}
            />
          </label>
          <label>
            Размер
            <input
              type="number"
              value={doc.size}
              onChange={(e) => set({ size: Number(e.target.value) })}
            />
            <span className="small">Токен: {footprint}</span>
          </label>
        </div>

        <h3>Движение (СКР)</h3>
        <p className="muted small">
          Варианты из профиля; выбранный действует в бою, его можно переключать во время игры.
        </p>
        {doc.movement.options.map((o, i) => (
          <div key={i} className="row char-row">
            <label className="check" style={{ flex: '0 0 auto' }}>
              <input
                type="radio"
                name="skr"
                checked={doc.movement.current === i}
                onChange={() => set({ movement: { ...doc.movement, current: i } })}
              />
              действует
            </label>
            <label>
              Название
              <input
                value={o.label}
                onChange={(e) =>
                  set({
                    movement: {
                      ...doc.movement,
                      options: doc.movement.options.map((x, j) =>
                        j === i ? { ...x, label: e.target.value } : x,
                      ),
                    },
                  })
                }
              />
            </label>
            <label style={{ flex: '0 1 110px' }}>
              СКР, м
              <input
                type="number"
                step={0.5}
                value={o.skr}
                onChange={(e) =>
                  set({
                    movement: {
                      ...doc.movement,
                      options: doc.movement.options.map((x, j) =>
                        j === i ? { ...x, skr: Number(e.target.value) } : x,
                      ),
                    },
                  })
                }
              />
            </label>
            <button
              type="button"
              className="btn-ghost"
              disabled={doc.movement.options.length < 2}
              onClick={() =>
                set({
                  movement: {
                    options: doc.movement.options.filter((_, j) => j !== i),
                    current: Math.max(
                      0,
                      doc.movement.current > i
                        ? doc.movement.current - 1
                        : doc.movement.current === i
                          ? 0
                          : doc.movement.current,
                    ),
                  },
                })
              }
            >
              Убрать
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn-ghost"
          onClick={() =>
            set({
              movement: {
                ...doc.movement,
                options: [...doc.movement.options, { label: 'Вариант', skr: currentOr(doc) }],
              },
            })
          }
        >
          + Вариант СКР
        </button>

        <h3>Броня (ОБ по зонам)</h3>
        <div className="row">
          {ARMOUR_ZONES.map((z) => (
            <label key={z} style={{ flex: '1 1 90px' }}>
              {armourZoneName[z]}
              <input
                type="number"
                value={doc.armour[z]}
                onChange={(e) => set({ armour: { ...doc.armour, [z]: Number(e.target.value) } })}
              />
            </label>
          ))}
        </div>

        <h3>Поддоспешник (ОБ при попадании в сочленения)</h3>
        <div className="row">
          {ARMOUR_ZONES.map((z) => (
            <label key={z} style={{ flex: '1 1 90px' }}>
              {armourZoneName[z]}
              <input
                type="number"
                placeholder="нет"
                value={doc.undersuit[z] ?? ''}
                onChange={(e) =>
                  set({
                    undersuit: {
                      ...doc.undersuit,
                      [z]: e.target.value === '' ? null : Number(e.target.value),
                    },
                  })
                }
              />
            </label>
          ))}
        </div>

        <h3>Навыки</h3>
        <p className="muted small">
          Бонус +0 — тест по характеристике; +10, +15 — бонус добавляется. Навыка нет — штраф
          выбирает ведущий в бою.
        </p>
        <datalist id="profile-skills">
          {skillNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {doc.skills.map((s, i) => (
          <div key={i} className="row char-row">
            <label>
              Навык
              {skillCharacteristic(s.name) && (
                <span className="muted small"> ({skillCharacteristic(s.name)})</span>
              )}
              <input
                list="profile-skills"
                placeholder="начните вводить: Уклонение, Атлетика…"
                value={s.name}
                onChange={(e) =>
                  set({
                    skills: doc.skills.map((x, j) =>
                      j === i ? { ...x, name: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <label style={{ flex: '0 1 100px' }}>
              Бонус
              <input
                type="number"
                step={5}
                value={s.bonus}
                onChange={(e) =>
                  set({
                    skills: doc.skills.map((x, j) =>
                      j === i ? { ...x, bonus: Number(e.target.value) } : x,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => set({ skills: doc.skills.filter((_, j) => j !== i) })}
            >
              Убрать
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn-ghost"
          onClick={() => set({ skills: [...doc.skills, { name: '', bonus: 0 }] })}
        >
          + Навык
        </button>

        <label>
          Фракции (теги через запятую, для «Ненависти»)
          <input
            value={(doc.factions ?? []).join(', ')}
            placeholder="например: Империум, Астра Милитарум"
            onChange={(e) =>
              set({
                factions: e.target.value
                  .split(',')
                  .map((f) => f.trimStart())
                  .filter((f, i, all) => f || i === all.length - 1),
              })
            }
            onBlur={() =>
              set({ factions: (doc.factions ?? []).map((f) => f.trim()).filter(Boolean) })
            }
          />
        </label>
        <h3>Таланты</h3>
        <label>
          По одному на строке
          <textarea
            rows={5}
            value={doc.talents.join('\n')}
            onChange={(e) =>
              set({
                talents: e.target.value
                  .split('\n')
                  .map((t) => t.trimStart())
                  .filter((t, i, all) => t.trim() || i === all.length - 1),
              })
            }
            onBlur={() => set({ talents: doc.talents.map((t) => t.trim()).filter(Boolean) })}
          />
        </label>
        {(() => {
          const unknown = doc.talents
            .map((t) => t.trim())
            .filter((t) => t && !talentInSheets(canonicalTalent(t)));
          return unknown.length ? (
            <p className="weapon-note badge-partial">
              Нет в листах талантов «Профилей персонажей» — в бою не учитываются:{' '}
              {unknown.join(', ')}.
            </p>
          ) : null;
        })()}
        <ArsenalSearch
          label="Найти талант в «Профилях персонажей»"
          placeholder="например: спринт, мастер, парное"
          search={(q) => searchArsenal(talentEntries, q)}
          describe={talentSummary}
          onPick={(t) =>
            set({
              talents: [...doc.talents.map((x) => x.trim()).filter(Boolean), t.name].filter(
                (x, i, all) => all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i,
              ),
            })
          }
        />

        <h3>Оружие (Арсенал)</h3>
        <ItemList
          items={doc.weapons}
          describe={(ref) => {
            const w = ref ? weaponById(ref) : undefined;
            return w ? weaponSummary(w) : 'нет в Арсенале — только название';
          }}
          onRemove={(i) => set({ weapons: doc.weapons.filter((_, j) => j !== i) })}
          onSling={(i, sling) =>
            set({
              weapons: doc.weapons.map((w, j) =>
                j === i ? withoutKey({ ...w, sling: true }, sling ? null : 'sling') : w,
              ),
            })
          }
          countable={(ref) => (ref ? weaponById(ref)?.weaponClass === 'Метательное' : false)}
          onCount={(i, count) =>
            set({ weapons: doc.weapons.map((w, j) => (j === i ? { ...w, count } : w)) })
          }
          ammoFor={(ref) => (ref ? ammoOptions(weaponById(ref)) : [])}
          onAmmo={(i, ammo) =>
            set({
              weapons: doc.weapons.map((w, j) =>
                j === i ? (ammo ? { ...w, ammo } : withoutKey(w, 'ammo')) : w,
              ),
            })
          }
          magazineFed={(ref) => {
            const w = ref ? weaponById(ref) : undefined;
            return !!w && w.weaponClass !== 'Метательное' && (w.magazine ?? 0) > 0;
          }}
          onSpares={(i, spares) =>
            set({
              weapons: doc.weapons.map((w, j) =>
                j === i ? (spares === null ? withoutKey(w, 'spares') : { ...w, spares }) : w,
              ),
            })
          }
          onMagSource={(i, source) =>
            set({
              weapons: doc.weapons.map((w, j) =>
                j === i
                  ? source === null
                    ? withoutKey(w, 'magSource')
                    : { ...w, magSource: source }
                  : w,
              ),
            })
          }
          moveTargets={(i, from) => mountMoveTargets(doc.weapons[i]!, from)}
          onMoveModule={(i, from, to) => {
            const w = doc.weapons[i]!;
            set({
              weapons: doc.weapons.map((x, j) => (j === i ? moveMountedModule(x, from, to) : x)),
            });
            props.notify(
              `${w.mounts?.[from]}: «${mountPointName[from]}» → «${mountPointName[to]}». Сохраните персонажа, чтобы перестановка осталась.`,
              'info',
            );
          }}
          movesLocked={
            props.combatActive
              ? 'Идёт бой — перестановка модулей недоступна (только вне боя).'
              : null
          }
        />
        <ArsenalSearch
          label="Найти оружие в Арсенале"
          placeholder="например: лазган, болтер, цепной меч"
          search={(q) => searchArsenal(arsenal.weapons, q)}
          describe={weaponSummary}
          onPick={(w) => set({ weapons: [...doc.weapons, { name: w.name, ref: w.id }] })}
        />

        <h3>Броня (Арсенал)</h3>
        <ItemList
          items={doc.armourItems}
          describe={(ref) => {
            const a = ref ? armourById(ref) : undefined;
            return a ? armourSummary(a) : 'нет в Арсенале — только название';
          }}
          onRemove={(i) =>
            setDoc((d) =>
              withArmourFromItems({ ...d, armourItems: d.armourItems.filter((_, j) => j !== i) }),
            )
          }
        />
        <ArsenalSearch
          label="Найти броню в Арсенале"
          placeholder="например: флак, панцирь, шлем"
          search={(q) => searchArsenal(arsenal.armour, q)}
          describe={armourSummary}
          onPick={(a) =>
            setDoc((d) =>
              withArmourFromItems({
                ...d,
                armourItems: [...d.armourItems, { name: a.name, ref: a.id }],
              }),
            )
          }
        />
        {(() => {
          const fill = armourFromItems(doc.armourItems);
          if (!doc.armourItems.length) return null;
          return (
            <p className="muted small">
              {fill.armour
                ? 'ОБ по зонам выше взяты из этой брони автоматически.'
                : `ОБ не пересчитаны: ${fill.reason ?? 'нет данных'}. Задайте их вручную.`}
            </p>
          );
        })()}

        <h3>Силовое поле (Арсенал)</h3>
        <label>
          Поле
          <select
            aria-label="Силовое поле"
            value={doc.forceField ?? ''}
            onChange={(e) =>
              setDoc((d) =>
                e.target.value ? { ...d, forceField: e.target.value } : withoutKey(d, 'forceField'),
              )
            }
          >
            <option value="">— нет —</option>
            {PERSONAL_FIELDS.map((name) => {
              const f = arsenal.fields.find((x) => x.name.trim() === name);
              return f ? (
                <option key={f.id} value={f.id}>
                  {name}
                </option>
              ) : null;
            })}
          </select>
        </label>
        {arsenal.fields.find((x) => x.id === doc.forceField)?.name.trim() ===
          'Рефрактерное поле' && (
          <label>
            Паттерн поля
            <select
              aria-label="Паттерн силового поля"
              value={doc.forceFieldPattern ?? ''}
              onChange={(e) =>
                setDoc((d) =>
                  e.target.value
                    ? {
                        ...d,
                        forceFieldPattern: e.target.value as NonNullable<
                          CharacterDocument['forceFieldPattern']
                        >,
                      }
                    : withoutKey(d, 'forceFieldPattern'),
                )
              }
            >
              <option value="">— без паттерна —</option>
              <option value="Механикус">Механикус (синергия +5 за генератор, до +20)</option>
              <option value="Латы скитариев">
                Латы скитариев (1к10+2, +5 за генератор, до +20)
              </option>
              <option value="Корвус">Астартес: рефрактор Корвус (+20 к скрытности)</option>
              <option value="Ультима">Астартес: рефрактор Ультима (+1 за генератор)</option>
            </select>
          </label>
        )}
        {doc.forceField && (
          <p className="muted small">
            {arsenal.fields.find((x) => x.id === doc.forceField)?.properties ?? ''}
          </p>
        )}

        <h3>Инвентарь</h3>
        <InventoryList
          items={doc.inventory ?? []}
          onChange={(inventory) =>
            setDoc((d) => (inventory.length ? { ...d, inventory } : withoutKey(d, 'inventory')))
          }
        />

        <h3>Особенности и импланты</h3>
        <textarea rows={3} value={doc.traits} onChange={(e) => set({ traits: e.target.value })} />
        <h3>Заметки</h3>
        <textarea rows={3} value={doc.notes} onChange={(e) => set({ notes: e.target.value })} />

        {problems.length > 0 && (
          <ul className="problems" data-testid="character-problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        )}
        <div className="row char-actions">
          <button type="button" className="primary" onClick={storeInLibrary}>
            Сохранить в библиотеку
          </button>
          <button type="button" onClick={saveFile}>
            Сохранить в файл
          </button>
          {library.some((c) => c.id === doc.id) && (
            <button type="button" className="btn-ghost" onClick={remove}>
              Убрать из библиотеки
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
/** A copy without the key (null — unchanged). */
function withoutKey<T extends object>(o: T, key: string | null): T {
  if (key === null) return o;
  const copy = { ...o } as Record<string, unknown>;
  delete copy[key];
  return copy as T;
}
const currentOr = (d: CharacterDocument) => d.movement.options[d.movement.current]?.skr ?? 3;

/** Items chosen from the Arsenal, with their profile line. */
/** Other things carried: kept as handed over, without game effects (starting kit, 2026-12). */
function InventoryList(props: {
  items: readonly InventoryItem[];
  onChange: (items: InventoryItem[]) => void;
}) {
  if (!props.items.length) return <p className="muted small">Пусто.</p>;
  const total = props.items.reduce(
    (sum, it) => (it.massKg === undefined ? sum : sum + it.massKg * it.quantity),
    0,
  );
  const unknownMass = props.items.some((it) => it.massKg === undefined);
  return (
    <>
      <ul className="arsenal-items" data-testid="inventory">
        {props.items.map((it, i) => (
          <li key={`${it.ref ?? it.name}-${it.quality ?? ''}-${i}`}>
            <div>
              <strong>{it.name}</strong>
              <span className="muted small">
                {[
                  it.sheet,
                  it.quality ? `качество «${it.quality}»` : null,
                  it.massKg !== undefined
                    ? `масса ${String(it.massKg).replace('.', ',')} кг`
                    : it.massText
                      ? `масса: ${it.massText}`
                      : 'масса не указана',
                  it.origin,
                  it.ref ? null : 'только название',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <label className="small">
                штук{' '}
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={it.quantity}
                  aria-label={`Количество: ${it.name}`}
                  style={{ width: '4em' }}
                  onChange={(e) =>
                    props.onChange(
                      props.items.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              quantity: Math.max(
                                1,
                                Math.min(999, Math.round(Number(e.target.value) || 1)),
                              ),
                            }
                          : x,
                      ),
                    )
                  }
                />
              </label>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => props.onChange(props.items.filter((_, j) => j !== i))}
            >
              Убрать
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">
        Масса известных предметов: {String(Math.round(total * 1000) / 1000).replace('.', ',')} кг
        {unknownMass ? ' (у части предметов масса не указана)' : ''}. Игровых эффектов у инвентаря
        нет.
      </p>
    </>
  );
}

function ItemList(props: {
  items: readonly {
    name: string;
    ref: string | null;
    sling?: boolean;
    count?: number;
    spares?: number;
    ammo?: string;
    quality?: string;
    mods?: readonly string[];
    mounts?: Readonly<Partial<Record<MountPoint, string>>>;
    magSource?: string;
  }[];
  describe: (ref: string | null) => string;
  /** «Маг-ускорение» (author, 2026-12-04): connect a lasgun battery or power pack; null — none. */
  onMagSource?: (index: number, source: string | null) => void;
  onRemove: (index: number) => void;
  /** Weapons: «на ремне / цепи» (rulings 81–82). */
  onSling?: (index: number, sling: boolean) => void;
  /** Thrown items: how many are carried (ruling 154). */
  countable?: (ref: string | null) => boolean;
  onCount?: (index: number, count: number) => void;
  /** Launchers: the ammunition to load (ruling 167). */
  ammoFor?: (ref: string | null) => readonly { id: string; name: string; damageText: string }[];
  onAmmo?: (index: number, ammo: string | null) => void;
  /** Magazine-fed weapons: spare magazines (ruling 156); null — not tracked. */
  magazineFed?: (ref: string | null) => boolean;
  onSpares?: (index: number, spares: number | null) => void;
  /** Workshop weapons: empty compatible points a placed module may move to (out of combat). */
  moveTargets?: (index: number, from: MountPoint) => readonly MountPoint[];
  onMoveModule?: (index: number, from: MountPoint, to: MountPoint) => void;
  /** Why moving is unavailable right now (an active battle); null — available. */
  movesLocked?: string | null;
}) {
  if (!props.items.length) return <p className="muted small">Пока ничего не выбрано.</p>;
  return (
    <ul className="arsenal-items">
      {props.items.map((it, i) => (
        <li key={`${it.ref ?? it.name}-${i}`}>
          <div>
            <strong>{it.name}</strong>
            {it.quality && it.quality !== 'Обычное' && (
              <span className="small"> · качество «{it.quality}»</span>
            )}
            <span className="muted small">{props.describe(it.ref)}</span>
            <WeaponModules
              mods={it.mods}
              mounts={it.mounts}
              targets={props.moveTargets ? (from) => props.moveTargets!(i, from) : undefined}
              onMove={
                props.onMoveModule ? (from, to) => props.onMoveModule!(i, from, to) : undefined
              }
              locked={props.movesLocked ?? null}
            />
            {props.onMagSource && it.mods?.includes(MAG) && (
              <label className="small" data-testid="mag-source">
                Питание «{MAG}»{' '}
                <select
                  value={it.magSource ?? ''}
                  onChange={(e) => props.onMagSource!(i, e.target.value || null)}
                >
                  <option value="">— не подключено (только «{MAG_OFF}») —</option>
                  {MAG_SOURCES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.capacity} зар.)
                    </option>
                  ))}
                </select>
              </label>
            )}
            {props.onSling && (
              <label className="check small">
                <input
                  type="checkbox"
                  checked={!!it.sling}
                  onChange={(e) => props.onSling!(i, e.target.checked)}
                />
                на ремне / цепи
              </label>
            )}
            {props.onCount && props.countable?.(it.ref) && (
              <label className="small">
                штук{' '}
                <input
                  type="number"
                  min={0}
                  max={99}
                  value={it.count ?? 1}
                  style={{ width: '4em' }}
                  onChange={(e) =>
                    props.onCount!(
                      i,
                      Math.max(0, Math.min(99, Math.round(Number(e.target.value) || 0))),
                    )
                  }
                />
              </label>
            )}
            {props.onAmmo &&
              (() => {
                const options = props.ammoFor?.(it.ref) ?? [];
                if (!options.length) return null;
                return (
                  <label className="small">
                    боеприпас{' '}
                    <select
                      value={it.ammo ?? ''}
                      onChange={(e) => props.onAmmo!(i, e.target.value || null)}
                    >
                      <option value="">— не выбран (в бою нельзя) —</option>
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} — {o.damageText}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })()}
            {props.onSpares && props.magazineFed?.(it.ref) && (
              <label className="small">
                запасных магазинов{' '}
                <input
                  type="number"
                  min={0}
                  max={99}
                  placeholder="∞"
                  value={it.spares ?? ''}
                  style={{ width: '4em' }}
                  onChange={(e) =>
                    props.onSpares!(
                      i,
                      e.target.value === ''
                        ? null
                        : Math.max(0, Math.min(99, Math.round(Number(e.target.value) || 0))),
                    )
                  }
                />
                <span className="muted"> (пусто — не считать)</span>
              </label>
            )}
          </div>
          <button type="button" className="btn-ghost" onClick={() => props.onRemove(i)}>
            Убрать
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Modules of a workshop weapon, each named once: those on the universal-mount points under
 * «Крепления» (every point, empty ones too), the rest under «Дополнения». Without a layout
 * (older files and builds) every module is listed as before and no point is shown.
 */
function WeaponModules(props: {
  mods?: readonly string[] | undefined;
  mounts?: Readonly<Partial<Record<MountPoint, string>>> | undefined;
  /** Empty compatible points for the module on `from` (the workshop data). */
  targets?: ((from: MountPoint) => readonly MountPoint[]) | undefined;
  onMove?: ((from: MountPoint, to: MountPoint) => void) | undefined;
  locked?: string | null;
}) {
  const mods = props.mods ?? [];
  const mounts = props.mounts;
  if (!mods.length && !mounts) return null;
  const onMounts = new Set(mounts ? Object.values(mounts) : []);
  const plain = mods.filter((m) => !onMounts.has(m) && !(mounts && m === UNIVERSAL_MOUNT));
  return (
    <div className="weapon-modules small">
      {plain.length > 0 && <div data-testid="weapon-mods">Дополнения: {plain.join(', ')}</div>}
      {mounts && (
        <div data-testid="weapon-mounts">
          {UNIVERSAL_MOUNT}:{' '}
          {MOUNT_POINTS.map((p) => (
            <Fragment key={p}>
              {p !== MOUNT_POINTS[0] && ' · '}
              <span data-mount={p} className={mounts[p] ? 'mount-slot' : 'mount-slot muted'}>
                {mountPointName[p]} — {mounts[p] ?? 'пусто'}
              </span>
            </Fragment>
          ))}
        </div>
      )}
      {mounts && props.onMove && props.targets && (
        <MountMoves
          mounts={mounts}
          targets={props.targets}
          onMove={props.onMove}
          locked={props.locked ?? null}
        />
      )}
    </div>
  );
}

/**
 * Out-of-combat move of a placed module to an empty compatible point. Only such points get a
 * button; occupied and incompatible ones are not offered. Nothing is swapped, removed or added.
 */
function MountMoves(props: {
  mounts: Readonly<Partial<Record<MountPoint, string>>>;
  targets: (from: MountPoint) => readonly MountPoint[];
  onMove: (from: MountPoint, to: MountPoint) => void;
  locked: string | null;
}) {
  const placed = MOUNT_POINTS.filter((p) => props.mounts[p]);
  if (props.locked)
    return (
      <div className="mount-moves muted" data-testid="mount-moves-locked">
        {props.locked}
      </div>
    );
  return (
    <div className="mount-moves" data-testid="mount-moves">
      {placed.map((from) => {
        const name = props.mounts[from]!;
        const to = props.targets(from);
        return (
          <div key={from} className="mount-move" data-move-from={from}>
            <span className="mount-slot">Переставить {name}:</span>{' '}
            {to.length ? (
              to.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="btn-ghost mount-move-button"
                  data-move-to={p}
                  aria-label={`Переставить ${name} с точки «${mountPointName[from]}» на «${mountPointName[p]}»`}
                  onClick={() => props.onMove(from, p)}
                >
                  → {mountPointName[p]}
                </button>
              ))
            ) : (
              <span className="muted">нет свободной подходящей точки</span>
            )}
          </div>
        );
      })}
      <div className="muted">
        Только на свободную подходящую точку. Обмена, снятия и установки здесь нет; справка: замена
        модуля в бою — 2 ОД (Арсенал).
      </div>
    </div>
  );
}

/** Search box over the Arsenal: type words of the name, click a result to add it. */
function ArsenalSearch<
  T extends { id: string; name: string; sheet: string; group: string | null },
>(props: {
  label: string;
  placeholder?: string;
  search: (query: string) => T[];
  describe: (item: T) => string;
  onPick: (item: T) => void;
}) {
  const [query, setQuery] = useState('');
  const results = props.search(query);
  return (
    <div className="arsenal-search">
      <label>
        {props.label}
        <input
          value={query}
          placeholder={props.placeholder ?? 'например: лазган, флак, цепной'}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {query.trim() && (
        <ul className="arsenal-results" role="listbox">
          {results.length === 0 && <li className="muted small">Ничего не найдено.</li>}
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => {
                  props.onPick(r);
                  setQuery('');
                }}
              >
                <strong>{r.name}</strong>
                <span className="muted small">
                  {r.sheet.trim()} · {props.describe(r)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
