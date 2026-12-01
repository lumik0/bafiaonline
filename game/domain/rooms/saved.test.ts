import { describe, expect, test } from "bun:test";
import { defaultGameSettings } from "@common/storage/settings";
import { exportSaved, findSaved, importSaved, officialData, rehostSettings, removeSaved, saveRoom, SAVED_MAX, savedByName, savedList, setRehostSaved } from "./saved";

const store = () => {
  const data = defaultGameSettings(false);
  return { data, update(change: (all: typeof data) => void) { change(data); } };
};
const room = { title: "Рулетка", dayTime: 0, minPlayers: 5, maxPlayers: 8, minLevel: 3, selectedRoles: [9, 11, 2], password: "секрет", vip: true };

describe("сохранённые комнаты", () => {
  test("сохраняется копия со всеми настройками и паролем; такое же название (регистр не важен) заменяет запись на месте", () => {
    const settings = store();
    const first = saveRoom(settings, "official", "  Моя   комната ", room, 1000);
    expect(first).toMatchObject({ replaced: false });
    expect(savedList(settings, "official")[0]).toMatchObject({ name: "Моя комната", at: 1000, data: room });
    room.selectedRoles.push(99);                                     // правка исходного объекта не меняет сохранённое
    expect(findSaved(settings, "official", (first as { id: string }).id)!.data.selectedRoles).toEqual([9, 11, 2]);
    room.selectedRoles.pop();

    saveRoom(settings, "official", "другая", { ...room, title: "Другая" }, 2000);
    const again = saveRoom(settings, "official", "МОЯ КОМНАТА", { ...room, minLevel: 5 }, 3000);
    expect(again).toMatchObject({ replaced: true, id: (first as { id: string }).id });
    expect(savedList(settings, "official").map(item => item.name)).toEqual(["другая", "МОЯ КОМНАТА"]);
    expect(savedByName(settings, "official", "моя комната")!.data.minLevel).toBe(5);
  });

  test("списки официальных комнат и комнат Бафии отдельные; пустое название и переполнение отклоняются", () => {
    const settings = store();
    saveRoom(settings, "bafia", "Эпидемия", { own: { title: "x" }, preset: "epidemic" });
    expect(savedList(settings, "bafia")).toHaveLength(1);
    expect(savedList(settings, "official")).toHaveLength(0);
    expect(saveRoom(settings, "official", "   ", room)).toBe(false);
    for(let i = 0; i < SAVED_MAX; i++) expect(saveRoom(settings, "official", "комната " + i, room)).not.toBe(false);
    expect(saveRoom(settings, "official", "лишняя", room)).toBe(false);
    expect(saveRoom(settings, "official", "комната 3", { ...room, vip: false })).toMatchObject({ replaced: true });   // замена в полном списке работает
  });

  test("настройки официальной комнаты проверяются: мусор заменяется, максимум не меньше минимума, сервер чужого не получит", () => {
    expect(officialData({ title: 5, minPlayers: 99, maxPlayers: 2, minLevel: -4, selectedRoles: [2, "x", 2, 50, 7], password: 1, vip: "да", extra: 1 })).toEqual({ title: "", dayTime: 0, minPlayers: 21, maxPlayers: 21, minLevel: 1, selectedRoles: [2, 7], password: "", vip: false });
  });

  test("«Захостить» берёт выбранную сохранённую комнату, а без выбора (или после её удаления) - последние настройки экрана", () => {
    const settings = store();
    const saved = saveRoom(settings, "official", "для хоста", { ...room, title: "Хост" }) as { id: string };
    expect(rehostSettings(settings).title).toBe(settings.data.roomCreate.title);
    setRehostSaved(settings, saved.id);
    expect(rehostSettings(settings)).toMatchObject({ title: "Хост", password: "секрет", minLevel: 3 });
    setRehostSaved(settings, saved.id);                              // второй раз - снять выбор
    expect(settings.data.rehostSaved).toBe("");
    setRehostSaved(settings, saved.id);
    removeSaved(settings, "official", saved.id);
    expect(settings.data.rehostSaved).toBe("");
    expect(rehostSettings(settings).title).toBe(settings.data.roomCreate.title);
    setRehostSaved(settings, "нет такой");
    expect(settings.data.rehostSaved).toBe("");
  });

  test("экспорт и импорт: оба списка переезжают с паролями, одноимённые заменяются, чужие и битые файлы отклоняются", () => {
    const from = store();
    saveRoom(from, "official", "А", room);
    saveRoom(from, "bafia", "Б", { own: { title: "б" }, preset: "chaos" });
    const text = exportSaved(from);

    const to = store();
    saveRoom(to, "official", "а", { ...room, minLevel: 9 });
    expect(importSaved(to, text, 5)).toEqual({ added: 2 });
    expect(savedList(to, "official")).toHaveLength(1);
    expect(savedList(to, "official")[0]!.data.minLevel).toBe(3);
    expect(savedList(to, "bafia")[0]).toMatchObject({ name: "Б", data: { preset: "chaos" } });

    expect(importSaved(to, "не json")).toHaveProperty("error");
    expect(importSaved(to, JSON.stringify({ format: "other" }))).toHaveProperty("error");
    expect(importSaved(to, JSON.stringify({ format: "bafiaonline-rooms", official: [1, { name: 5 }, { name: "ok", data: [] }, { name: "норм", data: room }] }))).toEqual({ added: 1 });
  });
});
