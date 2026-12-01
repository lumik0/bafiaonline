import type { ServerClient } from "@common/net";
import type { Notifier } from "@common/ui/notifications/center";

export interface MonitorDeps {
  client: Pick<ServerClient, "on"> & { connection: { state: string } }
  notifier: Notifier
  /** идёт ли игра в комнате: тогда сервер шлёт таймер каждую секунду, и тишина значит обрыв */
  inGame: () => boolean
  /** когда комната последний раз присылала свои пакеты (мс): в игре тишину считаем по ним, а не по любым пакетам, иначе замерший таймер при живом списке комнат не заметить */
  gameActivity?: () => number | undefined
  /** сеть устройства: события `online`/`offline` и `navigator.onLine` */
  network?: EventTarget
  now?: () => number
  /** через сколько мс тишины в игре считаем, что связи нет, хотя сокет ещё «открыт» */
  staleAfter?: number
  /**
   * заново открыть соединение: сокет мог тихо умереть (телефон уснул, сменилась сеть) или сервер перестал слать данные в эту подписку.
   * Вызывается при тишине в игре; паузы между попытками растут (8, 16, 32, 60 секунд), пока не пойдут пакеты
   */
  reconnect?: () => void
  /** сокет открыт, а данных нет (`true`), и данные снова пошли (`false`): так узнаётся, что сервер игры молчит при «живом» соединении */
  onStall?: (stalled: boolean) => void
  /**
   * "пинг" вне игры (там таймер идёт каждую секунду): запрос, на который сервер обязательно отвечает (профиль), чтобы отличить тихий обрыв от простоя.
   * Вызывается после `pingAfter` мс тишины; нет ответа за `pongWait` мс - соединение считается мёртвым
   */
  ping?: () => void
  pingAfter?: number
  pongWait?: number
  schedule?: (callback: () => void, ms: number) => unknown
  cancel?: (handle: unknown) => void
}

const KEY = "connection";

/**
 * следит за связью и сообщает игроку: обрыв, нет интернета, сервер долго молчит
 * (таймер в игре стоит, и непонятно, что происходит). Когда связь вернулась - уведомление «восстановлено»
 * это часть самой игры, а не мод
 */
export class ConnectionMonitor {
  private wasOpen = false;
  private down = false;
  private stale = false;
  private attempts = 0;
  private lastMessage: number;
  private openedAt = 0;
  private lastReconnect = -Infinity;
  private reconnects = 0;
  private quiet = false;
  private pinged = false;
  private handles: { remove(): void }[] = [];
  private timer?: unknown;
  private cleanup: (() => void)[] = [];

  constructor(private deps: MonitorDeps) {
    this.lastMessage = this.now();
  }

  private now() { return (this.deps.now ?? Date.now)(); }

  start() {
    const { client, notifier, network } = this.deps;

    this.handles.push(
      client.on("open", () => {
        this.wasOpen = true;
        this.attempts = 0;
        this.pinged = false;
        this.lastMessage = this.openedAt = this.now();
        if(this.down || this.stale) this.recovered();
      }),
      client.on("close", willReconnect => {
        // пока игра ещё ни разу не соединилась, об этом говорит экран загрузки
        if(!this.wasOpen || !willReconnect || this.quiet) return;
        this.attempts++;
        this.down = true;
        this.stale = false;
        notifier.show({
          key: KEY, kind: "warning", timeout: 0, title: "Нет связи с сервером",
          text: `Соединение прервалось, переподключаюсь… (попытка ${this.attempts}). Если ты в игре, таймер может стоять.`
        });
      }),
      client.on("message", () => {
        this.lastMessage = this.now();
        this.pinged = false;
        this.reconnects = 0;
        // в игре «связь вернулась», только когда заговорила сама комната: см. check()
        if(this.stale && (!this.deps.gameActivity || !this.deps.inGame())) this.recovered();
      })
    );

    if(network) {
      const offline = () => {
        this.down = true;
        notifier.show({ key: KEY, kind: "error", timeout: 0, title: "Нет интернета", text: "Проверь подключение. Игра подключится сама, как только сеть появится." });
      };
      const online = () => notifier.show({ key: KEY, kind: "info", timeout: 3000, title: "Интернет появился", text: "Подключаюсь к серверу…" });
      network.addEventListener("offline", offline);
      network.addEventListener("online", online);
      this.cleanup.push(() => network.removeEventListener("offline", offline), () => network.removeEventListener("online", online));
    }

    this.timer = (this.deps.schedule ?? setInterval)(() => this.check(), 2000);
  }

  /** сознательное переподключение (после долгого фона): обрыв и возвращение связи показывать игроку незачем */
  quietReconnect(action: () => void) {
    this.quiet = true;
    try { action(); } finally { this.quiet = false; }
  }

  private recovered() {
    if(this.stale) this.deps.onStall?.(false);
    this.down = false;
    this.stale = false;
    this.deps.notifier.show({ key: KEY, kind: "success", timeout: 3000, title: "Связь восстановлена" });
  }

  /** сокет открыт, игра идёт, а данных нет дольше обычного */
  private check() {
    const { client, notifier, inGame, reconnect, ping, staleAfter = 8000, pingAfter = 15_000, pongWait = 8000 } = this.deps;
    if(this.down || client.connection.state != "open") return;
    const now = this.now();
    if(inGame()) {
      // тишина комнаты, а не вообще любых пакетов; после нового соединения отсчёт идёт от его открытия
      const quiet = now - (this.deps.gameActivity ? Math.max(this.deps.gameActivity() ?? 0, this.openedAt) : this.lastMessage);
      if(quiet < staleAfter) {
        if(this.stale && this.deps.gameActivity) this.recovered();
        return;
      }
    } else {
      // вне игры тишина - это норма, поэтому сначала спрашиваем сервер и ждём ответ
      if(!ping || now - this.lastMessage < pingAfter) return;
      if(!this.pinged) {
        this.pinged = true;
        try { ping(); } catch { /* сокет закрылся: обрыв заметит само соединение */ }
        return;
      }
      if(now - this.lastMessage < pingAfter + pongWait) return;
    }
    if(!this.stale) {
      this.stale = true;
      this.deps.onStall?.(true);
      notifier.show({
        key: KEY, kind: "warning", timeout: 0, title: "Нет данных от сервера",
        text: reconnect ? "Таймер мог остановиться: возможно, пропал интернет. Переподключаюсь…" : "Таймер мог остановиться: возможно, пропал интернет. Ждём ответа…"
      });
    }
    // новое соединение входит заново и садится за стол; если и оно молчит, пробуем реже, чтобы не зациклиться
    if(reconnect && now - this.lastReconnect >= Math.min(60_000, staleAfter * 2 ** this.reconnects)) {
      this.lastReconnect = now;
      this.reconnects++;
      reconnect();
    }
  }

  stop() {
    for(const handle of this.handles) handle.remove();
    this.handles = [];
    for(const undo of this.cleanup) undo();
    this.cleanup = [];
    if(this.timer !== undefined) (this.deps.cancel ?? (handle => clearInterval(handle as ReturnType<typeof setInterval>)))(this.timer);
    this.timer = undefined;
    this.deps.notifier.dismiss(KEY);
  }
}
