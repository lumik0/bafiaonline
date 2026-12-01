import type { GameSettings } from "@common/storage";

export type SavedKind = "official" | "bafia";
export interface SavedRoom { id: string, name: string, at: number, data: Record<string, unknown> }

/** сколько комнат можно сохранить в каждом списке и сколько букв в названии */
export const SAVED_MAX = 30;
export const SAVED_NAME_MAX = 30;
const DATA_MAX = 24_000;

type Store = { data: Pick<GameSettings, "savedRooms" | "rehostSaved">, update(change: (data: GameSettings) => void): unknown };

export const savedList = (settings: Pick<Store, "data">, kind: SavedKind): readonly SavedRoom[] => settings.data.savedRooms[kind];
export const findSaved = (settings: Pick<Store, "data">, kind: SavedKind, id: string) => savedList(settings, kind).find(room => room.id == id);

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ").slice(0, SAVED_NAME_MAX);
const sameName = (a: string, b: string) => a.toLocaleLowerCase() == b.toLocaleLowerCase();
const randomId = () => Math.random().toString(36).slice(2, 10);

/** есть ли уже сохранённая комната с таким названием (регистр не важен) */
export const savedByName = (settings: Pick<Store, "data">, kind: SavedKind, name: string) => savedList(settings, kind).find(room => sameName(room.name, cleanName(name)));

/** настройки официальной комнаты как их хранит экран создания; чужое и битое заменяется значениями по умолчанию */
export function officialData(raw: Record<string, unknown>) {
  const num = (value: unknown, min: number, max: number, fallback: number) => typeof value == "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  const minPlayers = num(raw.minPlayers, 1, 21, 5);
  return {
    title: typeof raw.title == "string" ? raw.title.slice(0, 30) : "",
    dayTime: num(raw.dayTime, 0, 10, 0),
    minPlayers,
    maxPlayers: Math.max(minPlayers, num(raw.maxPlayers, 1, 21, 8)),
    minLevel: num(raw.minLevel, 1, 13, 1),
    selectedRoles: Array.isArray(raw.selectedRoles) ? [...new Set(raw.selectedRoles.filter((id): id is number => typeof id == "number" && Number.isInteger(id) && id >= 1 && id <= 12))] : [],
    password: typeof raw.password == "string" ? raw.password.slice(0, 40) : "",
    vip: raw.vip === true
  };
}

/**
 * сохранить комнату под названием: такое же название заменяет прежнюю запись (на месте, список не растёт), иначе новая запись сверху;
 * `false` - название пустое или список полон
 */
export function saveRoom(settings: Store, kind: SavedKind, name: string, data: Record<string, unknown>, now = Date.now()): { id: string, replaced: boolean } | false {
  const clean = cleanName(name);
  const copy = JSON.parse(JSON.stringify(kind == "official" ? officialData(data) : data)) as Record<string, unknown>;
  if(!clean || JSON.stringify(copy).length > DATA_MAX) return false;
  const old = savedByName(settings, kind, clean);
  if(!old && savedList(settings, kind).length >= SAVED_MAX) return false;
  const id = old?.id ?? randomId();
  settings.update(all => {
    const list = all.savedRooms[kind];
    const entry: SavedRoom = { id, name: clean, at: now, data: copy };
    const index = list.findIndex(room => room.id == id);
    if(index >= 0) list[index] = entry;
    else list.unshift(entry);
  });
  return { id, replaced: !!old };
}

export function removeSaved(settings: Store, kind: SavedKind, id: string) {
  settings.update(all => {
    all.savedRooms[kind] = all.savedRooms[kind].filter(room => room.id != id);
    if(kind == "official" && all.rehostSaved == id) all.rehostSaved = "";
  });
}

/** выбрать комнату для «Захостить»; тот же id второй раз - снять выбор */
export function setRehostSaved(settings: Store, id: string) {
  settings.update(all => { all.rehostSaved = all.rehostSaved == id || !all.savedRooms.official.some(room => room.id == id) ? "" : id; });
}

/** настройки для «Захостить»: выбранная сохранённая комната, а если её нет - последние настройки с экрана создания */
export function rehostSettings(settings: Pick<Store, "data"> & { data: { roomCreate: ReturnType<typeof officialData> } }) {
  const saved = settings.data.rehostSaved ? findSaved(settings, "official", settings.data.rehostSaved) : undefined;
  return saved ? officialData(saved.data) : settings.data.roomCreate;
}

const FORMAT = "bafiaonline-rooms";

/** файл для переноса между устройствами: оба списка, пароли тоже */
export function exportSaved(settings: Pick<Store, "data">): string {
  return JSON.stringify({ format: FORMAT, version: 1, official: settings.data.savedRooms.official, bafia: settings.data.savedRooms.bafia }, null, 2);
}

/** добавить комнаты из файла: совпавшие по названию заменяются, лишнее сверх лимита отбрасывается; битое пропускается */
export function importSaved(settings: Store, text: string, now = Date.now()): { added: number } | { error: string } {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { error: "Это не файл с комнатами" }; }
  if(typeof parsed != "object" || parsed === null || (parsed as { format?: unknown }).format != FORMAT) return { error: "Это не файл с комнатами Бафии" };
  let added = 0;
  for(const kind of ["official", "bafia"] as const) {
    const list = (parsed as Record<string, unknown>)[kind];
    if(!Array.isArray(list)) continue;
    for(const item of list.slice(0, SAVED_MAX)) {
      if(typeof item != "object" || item === null) continue;
      const { name, data } = item as { name?: unknown, data?: unknown };
      if(typeof name != "string" || typeof data != "object" || data === null || Array.isArray(data)) continue;
      if(saveRoom(settings, kind, name, data as Record<string, unknown>, now)) added++;
    }
  }
  return { added };
}
