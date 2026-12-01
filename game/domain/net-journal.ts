/** виды отчётов о связи: постоянный ID отчёта группирует одинаковые случаи в списке крашей на сайте администратора */
export const NET_REPORT_IDS = { room: "57a11a00", closes: "c1051000" } as const;

export type NetReportKind = keyof typeof NET_REPORT_IDS;

/**
 * короткий журнал связи (последние события: открытия и закрытия сокета, тишина комнаты, повторный вход за стол);
 * в нём нет ни ников, ни сообщений, ни токенов - только названия событий, коды закрытия и секунды
 */
export class NetJournal {
  private lines: { at: number, text: string }[] = [];

  constructor(private now: () => number = Date.now, private max = 40) {}

  add(text: string) {
    this.lines.push({ at: this.now(), text });
    if(this.lines.length > this.max) this.lines.splice(0, this.lines.length - this.max);
  }

  /** сколько раз за `ms` мс случилось событие, начинающееся с `prefix` */
  recent(prefix: string, ms: number): number {
    const from = this.now() - ms;
    return this.lines.filter(line => line.at >= from && line.text.startsWith(prefix)).length;
  }

  /** отчёт в формате отчётов о крашах: сервер Бафии принимает его тем же сообщением */
  report(kind: NetReportKind, info: { description: string, version: string, platform: string, screen: string }): string {
    const now = this.now();
    const rows = this.lines.map(line => `-${((now - line.at) / 1000).toFixed(1)} с  ${line.text}`);
    return [
      `Описание: ${info.description}`, `Версия: ${info.version}`, `Платформа: ${info.platform}`,
      `ID отчёта: ${NET_REPORT_IDS[kind]}`, `Экран игры: ${info.screen}`, "", "Журнал связи:", ...rows
    ].join("\n");
  }
}
