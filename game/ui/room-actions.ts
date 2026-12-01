import { createSignal } from "@common/ui";
import { enterRoom } from "../domain/rooms/enter";
import { WaitDialog } from "./dialogs/WaitDialog.tsrx";
import type { RoomItem } from "../domain/rooms/room";
import type { GameContext } from "../context";

/** ждать свободного места в комнате (окно с «Отмена») и зайти, когда появится */
export async function waitAndJoin(ctx: GameContext, roomId: string): Promise<void> {
  const room = ctx.rooms.get(roomId);
  if(!room) throw new Error("Этой комнаты нет в списке");

  const [players, setPlayers] = createSignal(room.playersNum);
  const waiting = ctx.rooms.waitForSlot(room, setPlayers);
  void ctx.dialogs.manager.open({ title: "ЖДЁМ", dismissable: true, render: () => WaitDialog({ text: () => "Игроков в комнате: " + players(), cancel: () => waiting.cancel() }) });
  const result = await waiting.done;
  ctx.dialogs.manager.closeAll();
  if(result == "slot") await enterRoom(ctx, room.id, room.hasPassword);
  else if(result == "started") await ctx.dialogs.alert("Игра началась");
}

/**
 * ждать, пока появится комната, подходящая под `match`, и сразу зайти (окно с «Отмена»); `existing` - подходят ли и уже созданные комнаты.
 * Список комнат должен быть открыт: комнаты приходят его событиями
 */
export async function waitForRoom(ctx: GameContext, text: string, match: (room: RoomItem) => boolean, existing?: (room: RoomItem) => boolean, password = "", replace = false): Promise<void> {
  const waiting = ctx.rooms.waitForRoom(match, existing);
  void ctx.dialogs.manager.open({ title: "ЖДЁМ", dismissable: true, render: () => WaitDialog({ text: () => text, cancel: () => waiting.cancel() }) });
  const result = await waiting.done;
  ctx.dialogs.manager.closeAll();
  if(result != "cancelled") await enterRoom(ctx, result.id, result.hasPassword, password, replace);
}

/** комната, которую можно считать рехостом старой: другая комната с тем же создателем или тем же названием */
export const isRehostOf = (oldRoom: { id: string, title: string, creator?: string }) => (room: RoomItem) =>
  room.id != oldRoom.id && ((!!oldRoom.creator && room.creator == oldRoom.creator) || room.title.trim().toLowerCase() == oldRoom.title.trim().toLowerCase());

/**
 * ждать новую комнату хоста после конца игры: выходим из этой комнаты, открываем список и ждём комнату того же создателя
 * (а если создатель неизвестен - с тем же названием); уже созданная, ждущая игроков комната тоже подойдёт, кроме этой самой
 */
export async function waitForHostRoom(ctx: GameContext, oldRoom: { id: string, title: string, creator?: string }): Promise<void> {
  const same = isRehostOf(oldRoom);
  ctx.nav.replace("rooms");
  // новая комната встаёт на место списка, а не поверх него: «назад» после нескольких игр подряд не листает старые экраны
  await waitForRoom(ctx, "Ждём, пока хост создаст новую комнату", same, room => same(room) && room.status == 0, "", true);
}

/**
 * из списка комнат: ждать, пока уже играющую комнату перезапустят (рехост), и зайти в новую с тем же названием;
 * у новой может быть пароль: если у этой он был, спрашиваем его заранее
 */
export async function waitForRehost(ctx: GameContext, oldRoom: RoomItem): Promise<void> {
  let password = "";
  if(oldRoom.hasPassword) {
    const typed = await ctx.dialogs.prompt({ title: "ПАРОЛЬ КОМНАТЫ", text: "Если у новой комнаты будет такой же пароль, введи его, и игра зайдёт сама. Если пароль другой или его нет, оставь поле пустым.", placeholder: "Пароль (необязательно)", secret: true, ok: "Ждать", cancel: "Назад" });
    if(typed === undefined) return;
    password = typed.trim();
  }
  ctx.bafia.track("feature:wait-rehost");
  const same = isRehostOf({ id: oldRoom.id, title: oldRoom.title, creator: oldRoom.creator });
  await waitForRoom(ctx, `Ждём, пока комнату «${oldRoom.title}» создадут заново`, same, room => same(room) && room.status == 0, password);
}
