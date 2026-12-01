import type { ServerClient } from "@common/net";
import type { ServerMessage } from "@common/protocol";
import Events from "@common/utils/emitter";
import { md5salt } from "@common/utils/md5";
import { sortRooms, toRoom, type RoomItem } from "./room";

type Handle = { remove(): void };

export type JoinFailure = "wrongPassword" | "started" | "anotherRoom" | "doubleAccount" | "levelTooLow" | "kicked" | "full" | "notVip";
export type JoinResult =
  | { status: "ok", roomId?: string, first: ServerMessage }
  | { status: JoinFailure };

export const joinProblems: Record<JoinFailure, string> = {
  wrongPassword: "Неправильный пароль!",
  started: "Игра уже началась",
  anotherRoom: "Нельзя зайти: ты уже в другой комнате",
  doubleAccount: "В этой комнате уже есть игрок с твоим интернет-подключением.\nВозможно, ты пользуешься общей точкой доступа. Заходить с нескольких аккаунтов с одного подключения нельзя.",
  levelTooLow: "Твой уровень маленький",
  kicked: "Тебя выгнали из этой комнаты",
  full: "Комната переполнена",
  notVip: "Только VIP-игроки могут зайти в VIP-комнату"
};

const ENTER_REPLIES = ["roomEntered", "roomCreated", "roomStatistics", "roomPasswordWrong", "gameAlreadyStarted", "userInAnotherRoom", "userDoubleAccount", "userLevelNotEnough", "userKicked", "roomFull", "userNotVip"] as const;

const FAILURES: Partial<Record<ServerMessage["name"], JoinFailure>> = {
  roomPasswordWrong: "wrongPassword", gameAlreadyStarted: "started", userInAnotherRoom: "anotherRoom", userDoubleAccount: "doubleAccount",
  userLevelNotEnough: "levelTooLow", userKicked: "kicked", roomFull: "full", userNotVip: "notVip"
};

/** результат ответа сервера на вход или создание комнаты */
export function toJoinResult(message: ServerMessage): JoinResult {
  const failure = FAILURES[message.name];
  if(failure) return { status: failure };
  const room = message.name == "roomEntered" || message.name == "roomCreated" ? message.data.room : undefined;
  return { status: "ok", roomId: room?.id, first: message };
}

/** список комнат: приходит целиком, потом дополняется событиями */
export class RoomsList extends Events<{ change: () => void }> {
  private byId = new Map<string, RoomItem>();
  /** когда пришла комната, созданная только что (событие «добавлена»); комнаты из полного списка сюда не попадают */
  private createdAt = new Map<string, number>();
  private handles: Handle[] = [];
  loaded = false;
  /**
   * можно ли сейчас просить список: запрос переключает подписку клиента, поэтому в комнате его слать нельзя (игра и таймер встанут).
   * Пока не задано, считается, что можно
   */
  isActive?: () => boolean;
  private retry?: ReturnType<typeof setTimeout>;

  constructor(private client: ServerClient, private retryAfter = 5000) {
    super();
  }

  get rooms(): RoomItem[] { return sortRooms([...this.byId.values()]); }

  /** комната из списка (после закрытия экрана список остаётся в памяти) */
  get(id: string): RoomItem | undefined { return this.byId.get(id); }

  /** комнату создали только что (пришла событием или появилась в обновлённом списке): карточка «появляется» анимацией; при обычных обновлениях (игроки, статус) карточки не мигают */
  isFresh(id: string, now = Date.now(), ms = 500): boolean {
    const at = this.createdAt.get(id);
    return at !== undefined && now - at < ms;
  }

  open() {
    this.loaded = false;
    this.createdAt.clear();
    const update = (change: () => void) => { change(); this.emit("change"); };
    this.handles.push(
      this.client.on("rooms", data => update(() => {
        // сервер может присылать список заново при изменениях: новой считаем комнату, которой не было в прошлом списке (первый список после открытия - нет)
        const known = new Set(this.byId.keys()), wasLoaded = this.loaded;
        this.byId.clear();
        for(const info of data.rooms) {
          const room = toRoom(info);
          if(room) this.byId.set(room.id, room);
        }
        this.loaded = true;
        if(wasLoaded) {
          const now = Date.now();
          for(const id of this.byId.keys()) if(!known.has(id)) this.createdAt.set(id, now);
        }
        for(const [id, at] of this.createdAt) if(!this.byId.has(id) || Date.now() - at > 60_000) this.createdAt.delete(id);
      })),
      this.client.on("roomAdded", data => update(() => {
        const room = toRoom(data.room);
        if(!room) return;
        // новая, а не уже известная: обновление известной комнаты анимацию не запускает
        if(!this.byId.has(room.id) && this.loaded) {
          const now = Date.now();
          for(const [id, at] of this.createdAt) if(now - at > 60_000) this.createdAt.delete(id);
          this.createdAt.set(room.id, now);
        }
        this.byId.set(room.id, room);
      })),
      this.client.on("roomRemoved", data => update(() => { this.byId.delete(data.roomId); })),
      this.client.on("roomPlayersChanged", data => update(() => {
        const room = this.byId.get(data.state.roomId);
        if(!room) return;
        this.byId.set(room.id, {
          ...room,
          ...(data.state.playersInRoom !== undefined ? { playersNum: data.state.playersInRoom } : {}),
          ...(data.state.invited !== undefined ? { inviter: data.state.invited && data.state.inviter ? data.state.inviter : undefined } : {})
        });
      })),
      this.client.on("roomStatusChanged", data => update(() => {
        const room = this.byId.get(data.roomId);
        if(room) this.byId.set(room.id, { ...room, status: data.status });
      }))
    );
    this.client.trySend("addClientToRoomsList");
    this.watchLoad(0);
  }

  /** ответ на запрос мог потеряться (связь моргнула при запуске): без него экран висит на «Загрузка…», поэтому спрашиваем ещё до трёх раз */
  private watchLoad(attempt: number) {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      if(this.loaded || !this.handles.length || attempt >= 3 || !(this.isActive?.() ?? true)) return;
      try { this.client.send("addClientToRoomsList"); } catch { /* связи нет: повторим в следующий раз */ }
      this.watchLoad(attempt + 1);
    }, this.retryAfter);
  }

  /** заново запросить список (кнопка «Обновить», переподключение) */
  refresh() {
    this.client.trySend("addClientToRoomsList");
  }

  /** убрать приглашение с карточки (крестик): сообщаем серверу и сразу прячем */
  dismissInvite(roomId: string) {
    const room = this.byId.get(roomId);
    if(room?.inviter) { this.byId.set(roomId, { ...room, inviter: undefined }); this.emit("change"); }
    this.client.send("removeInvite", { roomId });
  }

  async join(roomId: string, password = ""): Promise<JoinResult> {
    return this.joinHashed(roomId, password ? md5salt(password) : "");
  }

  /** вход с готовым хешем пароля (запомненным при прошлом входе) */
  async joinHashed(roomId: string, hash: string): Promise<JoinResult> {
    const reply = await this.client.request("enterRoom", { password: hash, roomId }, ENTER_REPLIES, { timeout: 8000 });
    return toJoinResult(reply);
  }

  async create(room: { title: string, minPlayers: number, maxPlayers: number, minLevel: number, selectedRoles: number[], password: string, vip: boolean }): Promise<JoinResult> {
    const reply = await this.client.request("createRoom", {
      room: { ...room, daytime: 0, password: room.password ? md5salt(room.password) : "" }
    }, ENTER_REPLIES, { timeout: 8000 });
    return toJoinResult(reply);
  }

  /** игроки в комнате, не заходя в неё */
  async players(roomId: string) {
    const answer = await this.client.request("getPlayersInRoom", { roomId }, "playersInRoom");
    return answer.data.players;
  }

  /**
   * ждёт, пока в комнате останется одно свободное место, и сообщает, как закончилось
   * `onUpdate` получает текущее число игроков
   */
  waitForSlot(room: RoomItem, onUpdate: (players: number) => void): { done: Promise<"slot" | "started" | "cancelled">, cancel(): void } {
    let finish!: (result: "slot" | "started" | "cancelled") => void;
    const done = new Promise<"slot" | "started" | "cancelled">(resolve => { finish = resolve; });
    const handles: Handle[] = [
      this.client.on("roomPlayersChanged", data => {
        if(data.state.roomId != room.id || data.state.playersInRoom === undefined) return;
        onUpdate(data.state.playersInRoom);
        if(room.maxPlayers - data.state.playersInRoom == 1) finish("slot");
      }),
      this.client.on("roomStatusChanged", data => { if(data.roomId == room.id && data.status == 2) finish("started"); })
    ];
    void done.then(() => handles.forEach(handle => handle.remove()));
    return { done, cancel: () => finish("cancelled") };
  }

  /**
   * ждёт новую комнату, подходящую под `match`, и сообщает её. Слушает события списка комнат, поэтому список должен быть открыт.
   * `existing` - подходят ли и комнаты, уже имеющиеся в списке (когда они пришли: например, хост создал комнату, пока мы выходили)
   */
  waitForRoom(match: (room: RoomItem) => boolean, existing?: (room: RoomItem) => boolean): { done: Promise<RoomItem | "cancelled">, cancel(): void } {
    let finish!: (result: RoomItem | "cancelled") => void;
    const done = new Promise<RoomItem | "cancelled">(resolve => { finish = resolve; });
    const handles: Handle[] = [
      this.client.on("roomAdded", data => { const room = toRoom(data.room); if(room && match(room)) finish(room); }),
      this.client.on("rooms", data => {
        for(const info of data.rooms) { const room = toRoom(info); if(room && existing?.(room)) return finish(room); }
      })
    ];
    for(const room of this.byId.values()) if(existing?.(room)) { finish(room); break; }
    void done.then(() => handles.forEach(handle => handle.remove()));
    return { done, cancel: () => finish("cancelled") };
  }

  close() {
    clearTimeout(this.retry);
    for(const handle of this.handles) handle.remove();
    this.handles = [];
  }
}
