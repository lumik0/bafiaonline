import { fromEvents } from "@common/ui";
import { BafiaIcon } from "./BafiaIcon.tsrx";
import { longPress } from "@common/ui/long-press";
import { roomRank, sortRoles, statusColor, statusText, type RoomItem } from "../domain/rooms/room";
import type { GameContext } from "../context";

const ROLE_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** карточка комнаты: уровень, название, статус, роли, игроки; нажатие - вход */
export function RoomCard({ ctx, room, open, menu, players, fresh = false }: {
	ctx: GameContext, room: RoomItem, open: () => void,
	menu?: (event: Event) => void, players?: () => void,
	/** комнату только что создали: карточка появляется с анимацией (при обычных обновлениях списка анимации нет) */
	fresh?: boolean
}) @{
	const images = fromEvents(ctx.assets, "change", () => ({
		roles: Object.fromEntries(ROLE_IDS.map(id => [id, ctx.assets.url(`textures/roles/${id}.png`)])) as Record<number, string>,
		ranks: Object.fromEntries([1, 2, 3, 4, 5, 6].map(rank => [rank, ctx.assets.url(`textures/rank/rank${rank}_36.png`)])) as Record<number, string>,
		friends: ctx.assets.url("textures/ui/4v.png")
	}));
	const press = longPress();
	// в комнате играют с Бафией: красный значок (тот же, что у друзей)
	const withBafia = fromEvents(ctx.bafia, "change", () => ctx.bafia.inRoom(room.id));

	<>
		<style>
			.room { width: 100%; box-sizing: border-box; align-self: stretch; padding: 8px 10px; border-radius: 10px; background: var(--surface); color: var(--text-dark); cursor: pointer; transition: background .15s; text-align: left; }
			.room.fresh { animation: appear .3s ease; }
			@media (hover: hover) { .room:hover { filter: brightness(1.08); } }
			.room.playing { background: rgba(137, 242, 165, .45); }
			.room.invited { background: rgba(160, 140, 210, .5); }
			.room.killed { background: rgba(255, 138, 146, .45); }
			.banner { text-align: center; font-size: 13px; padding: 2px 0 6px; }
			.invite { position: relative; text-align: center; font-size: 13px; padding: 2px 28px 6px; font-weight: 600; }
			.invite button { position: absolute; right: -4px; top: -4px; width: 26px; height: 26px; padding: 0; display: flex; align-items: center; justify-content: center; border: none; border-radius: 50%; background: transparent; color: inherit; font-size: 15px; line-height: 1; }
			.invite button:active { background: rgba(0, 0, 0, .15); }
			.head { display: flex; align-items: center; gap: 6px; }
			.head img { width: 24px; height: 24px; flex: none; }
			.title { flex: 1; min-width: 0; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
			.status { font-size: 12px; flex: none; }
			.bottom { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; margin-top: 6px; }
			.roles { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 2px; }
			.roles img { width: 25px; height: 35px; object-fit: contain; }
			.players { display: inline-flex; align-items: center; gap: 4px; flex: none; padding: 4px 10px; border-radius: 6px; background: rgba(200, 200, 200, .35); font-size: 13px; }
			.players img { width: 18px; height: 18px; }
			@keyframes appear { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
		</style>
		<div
			class={"room" + (room.myStatus == 0 ? " playing" : room.myStatus == 1 ? " killed" : room.inviter ? " invited" : "") + (fresh ? " fresh" : "")}
			onClick={open}
			onContextMenu={(event) => { if(!menu) return; event.preventDefault(); if((event as PointerEvent).pointerType != "touch") menu(event); }}
			onPointerDown={(event) => { if(menu) press.down(event, () => menu(event)); }}
			onPointerMove={press.move}
			onPointerUp={press.cancel}
			onPointerCancel={press.cancel}
			onPointerLeave={press.cancel}
		>
			@if (room.inviter) {
				<div class="invite"><span data-keep>{"Приглашение от: " + room.inviter}</span><button aria-label="Убрать приглашение" onClick={(event) => { event.stopPropagation(); ctx.rooms.dismissInvite(room.id); }}>{"✕"}</button></div>
			}
			@if (room.myStatus == 0) {
				<div class="banner">{"Ты играешь в этой комнате"}</div>
			} @else if (room.myStatus == 1) {
				<div class="banner">{"Тебя убили в этой комнате"}</div>
			}
			<div class="head">
				<img src={images().ranks[roomRank(room.minLevel)]} alt="" />
				<span class="title" data-keep>{(room.hasPassword ? "🔒 " : "") + (room.vip ? "👑 " : "") + (room.title || "Комната игрока")}</span>
				<span class="status" style={{ color: statusColor(room.status) }}>{statusText(room.status)}</span>
			</div>
			<div class="bottom">
				<div class="roles">
					@for (const role of sortRoles(room.roles)) {
						<img src={images().roles[role]} alt="" />
					}
				</div>
				<div class="players" onClick={(event) => { if(!players) return; event.stopPropagation(); players(); }}>
					@if (room.friendsInRoom > 0) {
						<img src={images().friends} alt="" />
					}
					@if (withBafia() > 0) {
						<BafiaIcon url={images().friends} size={18} title="Играют с Бафией" />
					}
					<span>{"Игроки: " + room.playersNum + (room.minPlayers ? " [" + room.minPlayers + "/" + room.maxPlayers + "]" : "") + (players ? " ⭣" : "")}</span>
				</div>
			</div>
		</div>
	</>
}
