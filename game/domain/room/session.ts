import type { ServerClient } from "@common/net";
import { parseChatMessage, type ServerMessage } from "@common/protocol";
import type { GameSettings } from "@common/storage";
import Events from "@common/utils/emitter";
import { isBlacklisted } from "../blacklist";
import { applyBarmanEffect } from "../chat/message";
import { withRecord, type HistoryFile, type HistoryRecord } from "../history";
import type { DocumentStore } from "../store";
import { toRoomEntry, visitedEntry, visitEntry } from "./messages";
import { RoomState, type RoomSettings } from "./state";

type Handle = { remove(): void };
export type EndReason = "doubleAccount" | "kicked";

export interface SessionDeps {
  client: ServerClient
  history: DocumentStore<HistoryFile>
  settings: DocumentStore<GameSettings>
  myPlayerObjectId: string
  /** ваш ник и аккаунт (`userObjectId`): попадают в запись истории, чтобы игру можно было смотреть как вашу и показывать только вам */
  myUsername?: string
  accountId?: string
}

/** голосование за исключение игрока, идущее сейчас */
export interface KickVote {
  targetPlayerObjectId?: string
  timer: number
  /** вы уже проголосовали */
  voted: boolean
}

/**
 * участие в одной комнате: подписка на пакеты, действия игрока и сохранение истории
 * создаётся сразу при входе, ещё до показа экрана, чтобы не потерять пакеты во время анимации перехода
 */
/** состав игры: сколько игроков, какие роли были включены в комнате и сколько каких раздано */
export interface RoleComposition { room: string, players: number, enabled: number[], counts: Record<number, number> }

/** пакеты самой комнаты: по ним сторож понимает, что подписка жива */
const ROOM_PACKETS = new Set<string>(["timer", "gameDayTime", "gameStatus", "playersStat", "userData", "chatMessage", "roomStatistics", "playerJoined", "playerLeft", "chatUsers", "knownRoles", "rolesRevealed", "kickVoteTimer"]);
/** через сколько мс тишины комнаты в игре садимся за стол заново и как часто повторяем, пока тишина не пройдёт */
const REVIVE_AFTER = 6000;
const REVIVE_EVERY = 12_000;

export class RoomSession extends Events<{ change: () => void, revived: () => void, ended: (reason: EndReason) => void, over: () => void, notice: (text: string) => void, roles: (composition: RoleComposition) => void }> {
  readonly state: RoomState;
  kickVote?: KickVote;
  /** чёрный список: кого уже пытались выгнать, очередь, таймер между голосованиями и последний, кого отправили */
  private autoKicked = new Set<string>();
  private kickQueue: string[] = [];
  private autoKickTimer?: ReturnType<typeof setTimeout>;
  /** когда сервер последний раз присылал таймер: если пакеты пропали, считаем секунды сами */
  private lastTimerAt = 0;
  private tick?: ReturnType<typeof setInterval>;
  /** когда пришёл последний пакет самой комнаты (таймер, статус, чат, состав); другие пакеты (друзья, чат, список комнат) не считаются */
  private lastActivityAt = Date.now();
  private lastRevive = 0;
  private lastAutoKick?: string;
  /** номер голосования: растёт с каждым новым, чтобы окно открывалось на каждое, даже если конец прежнего потерялся */
  kickVoteSerial = 0;
  /** до какого времени (мс) голосование считается идущим, если пакет о его конце не пришёл */
  private kickVoteUntil = 0;
  private handle?: Handle;
  /** сообщения в том виде, как их присылал сервер: нужны для истории */
  private rawMessages: unknown[] = [];
  /** уже показанные сообщения (сырые): статистика присылает историю заново */
  private seen = new Set<string>();
  private lastStat?: unknown;
  private gotStatistics = false;
  private saved = false;
  private finishedEmitted = false;
  /** запись этой игры в истории: роли иногда раскрываются уже после сохранения, запись дополняем */
  private record?: HistoryRecord;
  private left = false;
  /** просмотр сохранённой игры: сети нет, ходить и писать нельзя */
  readonly replay: boolean;
  /** комната Бафии: адаптер, через который идёт игра (нет - обычная комната официального сервера) */
  bafia?: { you: string };
  /** в просмотре: ник того, чья это игра (из записи); «твоя роль» и ник рядом с ней показываются его, а не зрителя */
  ownerName?: string;

  constructor(private deps: SessionDeps, settings: RoomSettings, replay = false) {
    super();
    this.replay = replay;
    this.state = new RoomState(settings, deps.myPlayerObjectId);
    this.state.on("change", () => this.emit("change"));
    this.state.onVisited = roles => {
      if(this.replay || !this.state.me?.alive) return;
      for(const role of roles) {
        const entry = visitedEntry(role);
        if(entry) this.state.messages.add(entry);
      }
    };
  }

  /** просмотр игры из истории: состояние собирается из записи, сеть не нужна */
  static fromHistory(deps: SessionDeps, record: HistoryRecord, id: string): RoomSession {
    // «я» в просмотре - тот, чья игра (если запись это помнит), а не тот, кто смотрит: ему могли прислать чужую игру
    const session = new RoomSession({ ...deps, myPlayerObjectId: record.me?.playerObjectId ?? deps.myPlayerObjectId }, {
      id, modelType: record.modelType ?? 0, title: record.title ?? "Игра", minPlayers: record.minPlayers ?? 1, maxPlayers: record.maxPlayers ?? 8,
      minLevel: record.minLevel ?? 1, vip: !!record.isVipEnabled, roles: record.selectedRoles ?? []
    }, true);
    session.ownerName = record.me?.username || undefined;
    session.state.restore(record);
    for(const wire of record.messages ?? []) {
      try {
        session.state.messages.add(toRoomEntry(parseChatMessage(wire)));
      } catch {
        // повреждённое сообщение в старой записи пропускаем
      }
    }
    return session;
  }

  get roomId() { return this.state.settings.id; }

  /** ник игрока, от лица которого смотрим на стол: свой в игре, а в просмотре - того, чья игра */
  playerName(own: string): string {
    return this.replay ? this.state.me?.username ?? this.ownerName ?? own : own;
  }

  /** `first` - ответ сервера на вход: в нём уже может быть состояние комнаты */
  start(first?: ServerMessage) {
    const { client } = this.deps;
    this.handle = client.on("message", message => this.receive(message));

    if(first) this.receive(first);
    this.lastActivityAt = Date.now();
    if(!this.replay) this.tick = setInterval(() => {
      this.watch();
      // без связи таймер не крутим: иначе комната выглядит живой, хотя сервер уже убрал игрока
      if(this.left || this.state.timer <= 0 || Date.now() - this.lastTimerAt < 1800 || (client.connection && client.connection.state != "open")) return;
      this.state.setTimer(this.state.timer - 1);
    }, 1000);
    // игрока создаём после входа: сервер тогда присылает состояние комнаты
    client.trySend("createPlayer", { roomId: this.roomId, modelType: this.state.settings.modelType });
  }

  /** когда комната последний раз что-то присылала: по этому видно, что подписка на неё умерла, даже если сокет открыт и другие пакеты идут */
  get activityAt() { return this.lastActivityAt; }

  /**
   * сторож подписки: в игре сервер шлёт таймер каждую секунду. Если пакеты комнаты замолчали, а сокет открыт, подписку потеряли
   * (в списке комнат всё работает, потому что он шлёт свои пакеты): садимся за стол заново на том же соединении, как при выходе и входе
   */
  watch(now = Date.now()) {
    if(this.replay || this.left || this.state.status != 3 || (this.deps.client.connection && this.deps.client.connection.state != "open")) return;
    if(now - this.lastActivityAt < REVIVE_AFTER || now - this.lastRevive < REVIVE_EVERY) return;
    this.lastRevive = now;
    this.deps.client.trySend("createPlayer", { roomId: this.roomId, modelType: this.state.settings.modelType });
    this.emit("revived");
  }

  /** связь вернулась: сервер забыл игрока, садимся за стол заново (как официальное приложение) */
  rejoin() {
    if(this.replay || this.left || this.state.status == 4) return;
    this.kickVote = undefined;
    this.kickVoteUntil = 0;
    this.deps.client.trySend("createPlayer", { roomId: this.roomId, modelType: this.state.settings.modelType });
    this.emit("change");
  }

  private receive(message: ServerMessage) {
    const { state } = this;
    if(ROOM_PACKETS.has(message.name)) this.lastActivityAt = Date.now();
    switch(message.name) {
      case "roomStatistics": return this.statistics(message.data.statistics);
      case "chatMessage": return this.addMessage(message.data.message, (message.raw as { m?: unknown }).m);
      case "chatUsers": if(state.inGame) return; state.setLobby(message.data.users); return this.watchBlacklist();
      case "playerJoined": if(state.inGame) return; state.playerJoined(message.data.player); return this.watchBlacklist();
      case "playerLeft": return state.inGame ? undefined : state.playerLeft(message.data.playerObjectId);
      case "timer": this.lastTimerAt = Date.now(); return state.setTimer(message.data.seconds);
      case "playersStat": {
        this.lastStat = message.raw;
        const { canGiveUp, ...counts } = message.data;
        return state.setStat({ ...counts, canGiveUp: canGiveUp === undefined ? undefined : !!canGiveUp });
      }
      case "gameStatus": state.applyStatus(message.data.status); state.changed(); return this.maybeSave();
      case "gameDayTime": {
        const wasDay = state.dayTime == 2;
        if(message.data.timer !== undefined) this.lastTimerAt = Date.now();
        state.setDayTime(message.data.dayTime, message.data.timer);
        // хост рулетки в начале дня (обсуждение) пишет в чат, кто за кого голосует
        if(!this.replay && !wasDay && message.data.dayTime == 2 && state.phase == "game") {
          const chain = state.chainText;
          if(chain) this.send(chain);
        }
        return;
      }
      case "userData": return state.applyPlayersData(message.data.players);
      case "rolesRevealed": state.revealRoles(message.data.roles); this.refreshRecord(); return this.shareComposition();
      case "knownRoles": return state.setKnownRoles(message.data.players, !!message.data.reset);
      case "kickVoteStarted": return this.startKickVote(message.data.playerObjectId, message.data.timer ?? 10);
      case "kickVoteTimer": return this.kickTimer(message.data.timer);
      case "gameFinished": {
        const { team, experience, silver, activity, rating, rewardItem, rewardDecoration } = message.data;
        state.finish = { experience, silver, activity, rating, rewardItem, rewardDecoration };
        if(team !== undefined) state.winner = team == 1 ? "peaceful" : team == 2 ? "mafia" : "draw";
        return;
      }
      case "userDoubleAccount": return this.emit("ended", "doubleAccount");
      case "userKicked": return this.emit("ended", "kicked");
      case "kickAlreadyStarted":
        // чужое голосование уже идёт: наш автокик возвращается в очередь и повторится после него
        if(this.lastAutoKick) { this.kickQueue.unshift(this.lastAutoKick); this.lastAutoKick = undefined; }
        return this.emit("notice", "Голосование за исключение уже идёт, дождись его конца");
      case "kickGameStarted": this.kickQueue = []; return this.emit("notice", "Пока идёт игра, выгонять игроков нельзя");
      case "kickNotInRoom": return this.emit("notice", "Этого игрока уже нет в комнате");
      case "kickPrice": this.kickQueue = []; return this.emit("notice", `Чтобы выгнать игрока, нужно серебра: ${message.data.silver}`);
      case "kickNotEnough": this.kickQueue = []; return this.emit("notice", `Не хватает серебра, чтобы выгнать игрока. У тебя: ${message.data.mine}, у него: ${message.data.theirs}`);
    }
  }

  private statistics(stats: Parameters<RoomState["applyStatistics"]>[0]) {
    this.state.applyStatistics(stats);

    // первый раз - сообщения комнаты целиком. Позже история приходит заново при смене фазы:
    // подготовка и конец игры переписку не трогают, начало игры заменяет её, если так выбрано в настройках
    const first = !this.gotStatistics;
    const touchesMessages = first || this.state.status == 3;
    if(touchesMessages) {
      if(first || this.deps.settings.data.game.clearMessages) {
        this.rawMessages = [];
        this.seen.clear();
        this.state.messages.replace([]);
      }
      for(const wire of stats.messages ?? []) this.addWire(wire, toRoomEntry(parseChatMessage(wire)));
    }
    this.gotStatistics = true;
    this.state.changed();
    this.maybeSave();
  }

  /** добавляет сообщение, если такого ещё не было */
  private addWire(wire: unknown, entry: ReturnType<typeof toRoomEntry>) {
    const key = JSON.stringify(wire);
    if(this.seen.has(key)) return;
    this.seen.add(key);
    this.rawMessages.push(wire);
    this.state.messages.add(entry);
    // итог игры приходит системным сообщением: 16 - победили мирные, 17 - мафия, 22 без игрока - ничья
    if(entry.type == 16) this.state.winner = "peaceful";
    else if(entry.type == 17) this.state.winner = "mafia";
    else if(entry.type == 22 && !entry.user && entry.kind == "system") this.state.winner = "draw";
  }

  private addMessage(message: Parameters<typeof toRoomEntry>[0], wire: unknown) {
    const entry = toRoomEntry(message);
    // как в старой версии: кнопки по самому сообщению, даже если пакет "ku" не дошёл или пришёл позже
    // прежнее голосование, у которого вышел срок, но конец не пришёл, новому не мешает
    if(entry.kickVote && (!this.kickVote || Date.now() > this.kickVoteUntil)) this.beginKickVote(entry.kickVote.targetPlayerObjectId, 10);
    else if(message.type == 25) this.kickVote = undefined;
    this.addWire(wire, entry);
    this.state.changed();
  }

  private beginKickVote(targetPlayerObjectId: string | undefined, timer: number) {
    this.kickVote = { targetPlayerObjectId, timer, voted: false };
    this.kickVoteSerial++;
    this.kickVoteUntil = Date.now() + (timer + 5) * 1000;
  }

  private startKickVote(targetPlayerObjectId: string | undefined, timer: number) {
    const current = this.kickVote;
    // тот же пакет повторно (идущее голосование за того же игрока): окно второй раз не нужно, только обновляем время
    if(current && current.targetPlayerObjectId == targetPlayerObjectId && Date.now() <= this.kickVoteUntil) this.kickVote = { ...current, timer };
    else this.beginKickVote(targetPlayerObjectId, timer);
    this.emit("change");
  }

  private kickTimer(timer: number) {
    if(!this.kickVote) return;
    this.kickVote = timer < 1 ? undefined : { ...this.kickVote, timer };
    this.emit("change");
  }

  // --- действия игрока ---

  /** походить на игрока: убить, вылечить, проверить, проголосовать - смотря какая у вас роль и время суток */
  act(playerObjectId: string) {
    if(this.replay) return;
    // рулетка: ход, который правила не разрешают, не уходит (в том числе из модов)
    if(this.state.roulette) {
      const target = this.state.playerBy(playerObjectId);
      if(!target || !this.state.actionFor(target)) return;
    }
    this.deps.client.send("roleAction", { playerObjectId, roomId: this.roomId, modelType: this.state.settings.modelType });
    this.announceVisit(playerObjectId);
    this.state.changed();
  }

  private lastVisit?: { id: number, target: string }

  /** ночной ход сразу виден в чате (только тебе): сервер о нём молчит. Повторный клик по тому же игроку не дублирует строку */
  private announceVisit(playerObjectId: string) {
    const { state } = this;
    const me = state.me, target = state.playerBy(playerObjectId);
    if(!state.isNight || state.phase != "game" || !me?.alive || !target) return;
    if(this.lastVisit?.target == playerObjectId && state.messages.entries.at(-1)?.id == this.lastVisit.id) return;
    const entry = visitEntry(me.role, target, target.playerObjectId == me.playerObjectId);
    if(!entry) return;
    state.messages.add(entry);
    this.lastVisit = { id: entry.id, target: playerObjectId };
  }

  giveUp() {
    if(this.replay) return;
    this.deps.client.send("giveUp", { roomId: this.roomId });
  }

  send(text: string) {
    if(this.replay) return;
    const message = applyBarmanEffect(text, this.deps.settings.data.game.barmanEffect);
    if(!message.trim()) return;
    this.deps.client.send("sendRoomMessage", { message: { text: message, style: 0, sticker: false }, roomId: this.roomId, modelType: this.state.settings.modelType });
  }

  /** игроки из чёрного списка в лобби: их по одному пробуем выгнать (если автокик включён); только официальные комнаты и только до игры */
  private watchBlacklist() {
    const { settings } = this.deps;
    if(this.replay || this.bafia || this.state.inGame || !settings.data.blacklistKick || !settings.data.blacklist.length) return;
    for(const player of this.state.lobby) {
      if(player.playerObjectId == this.deps.myPlayerObjectId || this.autoKicked.has(player.playerObjectId)) continue;
      if(!isBlacklisted(settings.data.blacklist, { userId: player.userObjectId, playerId: player.playerObjectId, nick: player.username })) continue;
      this.autoKicked.add(player.playerObjectId);
      this.kickQueue.push(player.playerObjectId);
    }
    this.pumpKicks();
  }

  private pumpKicks(): void {
    if(this.autoKickTimer || !this.kickQueue.length || this.left) return;
    if(this.state.inGame) { this.kickQueue = []; return; }
    const id = this.kickQueue.shift()!;
    const name = this.state.lobby.find(player => player.playerObjectId == id)?.username;
    if(!name) return this.pumpKicks();   // уже вышел
    this.lastAutoKick = id;
    this.emit("notice", `Чёрный список: голосование за исключение «${name}»`);
    this.kick(id);
    // голосование идёт около 10 секунд: следующее (если есть) после него
    this.autoKickTimer = setTimeout(() => { this.autoKickTimer = undefined; this.lastAutoKick = undefined; this.pumpKicks(); }, 12_000);
  }

  /** начать голосование за исключение игрока; условия (серебро, регистрация) проверяет сервер */
  kick(playerObjectId: string) {
    if(this.replay) return;
    this.deps.client.send("kickUser", { roomId: this.roomId, playerObjectId });
  }

  voteKick(vote: boolean) {
    if(this.replay) return;
    this.deps.client.send("voteKick", { roomId: this.roomId, vote });
    if(this.kickVote) this.kickVote = { ...this.kickVote, voted: true };
    this.emit("change");
  }

  /** выйти из комнаты и отписаться от пакетов */
  leave() {
    if(this.left || this.replay) return;
    this.left = true;
    clearTimeout(this.autoKickTimer);
    clearInterval(this.tick);
    this.kickQueue = [];
    this.handle?.remove();
    try {
      this.deps.client.send("leaveRoom", { roomId: this.roomId });
    } catch {
      // связи нет - сервер сам уберёт игрока
    }
  }

  // --- история ---

  private compositionSent = false;

  /** роли раскрыты в конце игры: состав стола (без ников) уходит один раз; для комнат официального сервера, не Бафии */
  private shareComposition() {
    if(this.compositionSent || this.replay || this.bafia) return;
    const players = this.state.players;
    // роль неизвестна максимум у одного-двух игроков (вышли, не пришла): иначе состав не считаем
    const known = players.filter(player => player.role !== undefined);
    if(known.length < 3 || known.length < players.length * 0.8) return;
    this.compositionSent = true;
    const counts: Record<number, number> = {};
    for(const player of known) counts[player.role!] = (counts[player.role!] ?? 0) + 1;
    this.emit("roles", { room: this.roomId, players: known.length, enabled: [...this.state.settings.roles], counts });
  }

  /** игра закончилась: сохраняем в историю, если включено в настройках (один раз) */
  private maybeSave() {
    // игра закончилась: сообщаем один раз (окно «Игра окончена»), даже если историю сохранять не нужно
    if(this.state.status == 4 && !this.replay && !this.finishedEmitted) {
      this.finishedEmitted = true;
      this.emit("over");
    }
    if(this.state.status != 4 || this.saved || !this.deps.settings.data.game.saveHistory) return;
    this.saved = true;
    const { settings } = this.state;
    const record: HistoryRecord = {
      messages: this.rawMessages, playersStat: this.lastStat, playersData: this.snapshotPlayers(), modelType: settings.modelType, title: settings.title,
      maxPlayers: settings.maxPlayers, minPlayers: settings.minPlayers, minLevel: settings.minLevel, isVipEnabled: settings.vip,
      selectedRoles: settings.roles, gameDayTime: this.state.dayTime, createdAt: Date.now(),
      me: { playerObjectId: this.deps.myPlayerObjectId, username: this.state.me?.username ?? this.deps.myUsername ?? "" }, owner: this.deps.accountId || undefined
    };
    this.record = record;
    this.deps.history.update(history => { history.rooms = withRecord(history.rooms, record); });
    void this.deps.history.flush();
  }

  private snapshotPlayers() {
    return Object.fromEntries(this.state.players.map(player => [player.playerObjectId, { ...player }]));
  }

  /** роли раскрылись после того, как игра сохранена: дописываем их в запись */
  private refreshRecord() {
    if(!this.record) return;
    this.record.playersData = this.snapshotPlayers();
    this.deps.history.update(() => {});
    void this.deps.history.flush();
  }
}
