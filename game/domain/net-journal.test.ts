import { describe, expect, test } from "bun:test";
import { NetJournal, NET_REPORT_IDS } from "./net-journal";

describe("NetJournal: журнал связи для отчёта о зависании", () => {
  test("отчёт в формате отчёта о краше: поля сверху, события со временем в секундах назад", () => {
    let now = 100_000;
    const journal = new NetJournal(() => now);
    journal.add("сокет открыт");
    now += 12_500;
    journal.add("комната молчит 6 с");
    now += 1500;
    const text = journal.report("room", { description: "Зависание комнаты", version: "2.5.5", platform: "ios", screen: "room" });
    expect(text).toContain("Описание: Зависание комнаты");
    expect(text).toContain("Версия: 2.5.5");
    expect(text).toContain(`ID отчёта: ${NET_REPORT_IDS.room}`);
    expect(text).toContain("Экран игры: room");
    expect(text).toContain("-14.0 с  сокет открыт");
    expect(text).toContain("-1.5 с  комната молчит 6 с");
    expect(/^ID отчёта: [0-9a-f]{8,32}$/m.test(text)).toBe(true);
  });

  test("хранит только последние события и считает недавние по началу строки", () => {
    let now = 0;
    const journal = new NetJournal(() => now, 5);
    for(let i = 0; i < 9; i++) { journal.add(i % 2 ? "закрыт: код 1006" : "открыт"); now += 60_000; }
    expect(journal.report("closes", { description: "x", version: "1", platform: "p", screen: "s" }).split("\n").filter(line => line.startsWith("-"))).toHaveLength(5);
    expect(journal.recent("закрыт", 5 * 60_000)).toBe(2);
    expect(journal.recent("закрыт", 60 * 60_000)).toBe(2);
  });
});
