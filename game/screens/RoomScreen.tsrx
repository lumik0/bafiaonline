import { createEffect, createSignal, fromEvents, onCleanup, untrack } from "@common/ui";
import { isMobile } from "@common/utils/mobile";
import type { ChatUser } from "../domain/chat/message";
import type { RoomSession } from "../domain/room/session";
import { sortRoles } from "../domain/rooms/room";
import { AppBar } from "../ui/AppBar.tsrx";
import { GameOverDialog } from "../ui/dialogs/GameOverDialog.tsrx";
import { RoomRolesDialog } from "../ui/dialogs/RoomRolesDialog.tsrx";
import { RoomSettingsDialog } from "../ui/dialogs/RoomSettingsDialog.tsrx";
import { Icon } from "../ui/Icon.tsrx";
import { roomInfoData } from "../mods/data";
import { ChatInput } from "../ui/ChatInput.tsrx";
import { ChatView, type ChatController } from "../ui/ChatView.tsrx";
import { PlayersPanel } from "../ui/PlayersPanel.tsrx";
import { GameInfo } from "../ui/room/GameInfo.tsrx";
import { KickVote } from "../ui/room/KickVote.tsrx";
import { KickVoteDialog } from "../ui/room/KickVoteDialog.tsrx";
import { RoomTip } from "../ui/room/room-tip";
import { sheriffClaimTarget } from "../domain/tips";
import { TipOverlay } from "../ui/room/TipOverlay.tsrx";
import { PlayersGrid } from "../ui/room/PlayersGrid.tsrx";
import type { GameContext } from "../context";

const ROLE_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** игровая комната: до игры - игроки и чат, в игре - стол с ролями, панель роли и таймер, чат */
export function RoomScreen({ ctx, session }: { ctx: GameContext, session: RoomSession }) @{
	const state = session.state;
	const controller: ChatController = {};
	let room!: HTMLDivElement;

	const view = fromEvents(session, "change", () => ({
		title: state.settings.title, playersLine: state.playersLine, loaded: state.loaded, inGame: state.inGame, night: state.inGame && state.isNight, info: state.info,
		// в игре - роли, которые выданы, и по сколько (как в окне «Роли в комнате»); до игры - те, что могут выпасть
		roles: state.inGame && state.roleCounts
			? Object.entries(state.roleCounts).map(([role, count]) => ({ role: Number(role), count })).filter(item => item.count > 0).sort((a, b) => a.role - b.role)
			: sortRoles(state.settings.roles).map(role => ({ role, count: undefined as number | undefined })),
		meAlive: state.me?.alive ?? true
	}));
	const entries = fromEvents(session, "change", () => state.messages.entries);
	const lobby = fromEvents(session, "change", (): ChatUser[] => state.lobby.map(player => ({ username: player.username, objectId: player.userObjectId, playerObjectId: player.playerObjectId, photo: player.photo, vip: player.vip })));
	// в просмотре чужой игры «я» - тот, кто её играл
	const myName = fromEvents(ctx.user, "change", () => session.playerName(ctx.user.username));
	const hideName = fromEvents(ctx.settings, "change", () => ctx.settings.data.hideUsername);
	const layout = fromEvents(ctx.settings, "change", () => ({ width: ctx.settings.data.game.widthPL, zoom: ctx.settings.data.game.zoomPL }));
	const images = fromEvents(ctx.assets, "change", () => ({
		loading: ctx.assets.url("textures/loading/2f.png"),
		roles: Object.fromEntries(ROLE_IDS.map(id => [id, ctx.assets.url(`textures/roles/${id}.png`)])) as Record<number, string>
	}));
	// обои комнаты: свои у игрока важнее, потом обои темы, потом обычные
	const roomTheme = fromEvents(ctx.theme, "change", () => ctx.theme.rooms);
	const loadedAssets = fromEvents(ctx.assets, "change", () => ({}));
	const wallpaper = (own: string, themed: string | undefined) => { loadedAssets(); return ctx.assets.url(!ctx.assets.isCustom(own) && themed ? themed : own); };
	const bg = () => ({ day: wallpaper("textures/backgrounds/day3.png", roomTheme()?.day), night: wallpaper("textures/backgrounds/night3.png", roomTheme()?.night) });
	// обои - два слоя, между которыми плавно меняется прозрачность (у background-image переходов нет)
	const layer = (url: string | undefined) => url ? "url(" + url + ")" : "none";


	// шестерёнка в шапке есть, только если какой-то мод добавил настройки комнаты
	const [hasSettings, setHasSettings] = createSignal(false);
	const checkSettings = () => void ctx.mods.menuItems("roomSettings", roomInfoData(session)).then(items => setHasSettings(items.length > 0));
	checkSettings();
	const modsChange = ctx.mods.on("change", checkSettings);
	const showSettings = () => void ctx.dialogs.manager.open({ title: "НАСТРОЙКИ", render: close => RoomSettingsDialog({ ctx, session, close }) });
	// игра закончилась: окно с итогом (один раз; в просмотре сохранённой игры его нет)
	// сервер Бафии (если игрок согласился): кто из игроков комнаты играет в Бафии и сколько партий сыграно
	const bafiaOnline = fromEvents(ctx.bafia, "change", () => ctx.bafia.online);
	const bafiaPremium = fromEvents(ctx.bafia, "change", () => ctx.bafia.premiumOnline);
	createEffect(() => ctx.bafia.watch(lobby().map(user => ({ id: user.playerObjectId, nick: user.username, photo: user.photo }))));
	const composition = session.on("roles", info => ctx.bafia.gameRoles(info));
	onCleanup(() => composition.remove());
	const over = session.on("over", () => { ctx.bafia.played(state.won); void ctx.dialogs.manager.open({ title: "ИГРА ОКОНЧЕНА", render: close => GameOverDialog({ ctx, session, close }) }); });

	// подсказки: кто-то в чате называет себя шерифом - подсвечиваем его на столе (только новые сообщения, не старая история)
	const tip = new RoomTip(ctx);
	let lastEntry = untrack(() => entries().at(-1)?.id ?? -1);
	createEffect(() => {
		const list = entries();
		const fresh = list.filter(entry => entry.id > lastEntry);
		lastEntry = list.at(-1)?.id ?? lastEntry;
		if(session.replay || !state.inGame) return;
		for(const entry of fresh) {
			if(entry.kind != "message" || !entry.user?.playerObjectId) continue;
			const author = state.playerBy(entry.user.playerObjectId);
			const target = sheriffClaimTarget(entry.text, author, state.myPlayerObjectId);
			if(target && author) return tip.offer(target, author.username, entry.id);
		}
	});
	onCleanup(() => tip.stop());

	// комната Бафии: создатель может начать игру раньше автоматического старта, когда набрался минимум
	const isBafiaHost = fromEvents(session, "change", () => !!session.bafia && state.settings.creator == session.bafia.you && !state.inGame);
	const canStartNow = fromEvents(session, "change", () => state.lobby.length >= state.settings.minPlayers);
	const canExtend = fromEvents(session, "change", () => state.timer > 0);
	const extend = async () => { await ctx.bafia.extendRoom(); };
	const startNow = async () => {
		const result = await ctx.bafia.startRoom();
		if(!result.ok) await ctx.dialogs.alert(result.reason == "bad-config" ? "Игру не начать: роли в комнате не подходят к числу игроков." : "Не получилось начать игру.", { title: "Комната Бафии" });
	};

	const showRoles = () => void ctx.dialogs.manager.open({ title: "РОЛИ В КОМНАТЕ", render: close => RoomRolesDialog({ ctx, session, close }) });
	const mention = (username: string) => controller.mention?.(username);
	const sendMessage = (text: string) => { if(!ctx.mods.runCommand(text)) session.send(text); };
	const indexInChat = fromEvents(ctx.settings, "change", () => ctx.settings.data.game.showIndexPlChat);
	const nickPrefix = (username: string) => {
		if(!indexInChat() || !state.inGame) return undefined;
		const player = state.players.find(other => other.username == username);
		return player ? (player.index + 1) + " " : undefined;
	};
	const expand = (number: number) => (state.inGame ? state.players : state.lobby)[number - 1]?.username;

	const ended = session.on("ended", async reason => {
		if(reason == "kicked") await ctx.dialogs.alert("Тебя выгнали из комнаты", { title: "Выгнали" });
		else await ctx.dialogs.alert("В комнате уже есть игрок с твоим интернет-подключением.\nЗаходить с нескольких аккаунтов с одного подключения нельзя.", { title: "Нельзя играть" });
		ctx.nav.pop();
	});
	// голосование за исключение: окно один раз за голосование (таймер обновляет объект много раз), за себя не голосуем;
	// голосования различаются номером: если конец прежнего не дошёл, новое всё равно покажет окно
	let kickDialogSerial = 0;
	const kickVote = fromEvents(session, "change", () => session.kickVote ? session.kickVoteSerial : 0);
	createEffect(() => {
		const serial = kickVote();
		const vote = session.kickVote;
		if(!serial || !vote) return;
		if(serial == kickDialogSerial || vote.voted || session.replay || (vote.targetPlayerObjectId && vote.targetPlayerObjectId == state.myPlayerObjectId)) return;
		kickDialogSerial = serial;
		void ctx.dialogs.manager.open({ title: "ГОЛОСОВАНИЕ", render: close => KickVoteDialog({ session, close }) });
	});
	const notice = session.on("notice", text => ctx.host.notifications.show({ key: "room-notice", kind: "warning", title: "Комната", text }));
	const detachMods = ctx.mods.attachRoom(session);
	// серверу Бафии сообщаем, в какой комнате официального сервера игрок (для значка "играют с Бафией")
	if(!session.replay && !session.bafia) { ctx.bafia.setRoom(session.roomId); onCleanup(() => ctx.bafia.setRoom(undefined)); }
	onCleanup(() => { ended.remove(); notice.remove(); over.remove(); modsChange.remove(); detachMods(); session.leave(); });

	let wasAlive = true;
	createEffect(() => {
		const alive = view().meAlive;
		if(wasAlive && !alive && ctx.settings.data.game.showYouDiedMessage) void ctx.dialogs.alert("Ты умер");
		wasAlive = alive;
	});

	// во время игры «назад» (кнопка, Esc, `) сначала спрашивает подтверждение
	ctx.backGuard = async () => {
		const playing = state.status == 3 && state.me?.alive;
		return true;//!playing || await ctx.dialogs.confirm("Игра идёт. Выйти из комнаты?", { yes: "Выйти" });
	};
	onCleanup(() => { ctx.backGuard = undefined; });
	const back = () => ctx.back();

	/** ширину списка игроков можно тянуть: размер запоминается */
	const startResize = (event: PointerEvent) => {
		// не даём браузеру начать выделение или перетаскивание картинки: оно прерывает жест
		event.preventDefault();
		const handle = event.currentTarget as HTMLElement;
		const startX = event.clientX, start = ctx.settings.data.game.widthPL;
		const move = (e: PointerEvent) => {
			// экранных пикселей в одной единице интерфейса: масштаб окна и страницы вместе
			const factor = room.offsetWidth ? room.getBoundingClientRect().width / room.offsetWidth : 1;
			ctx.settings.update(settings => { settings.game.widthPL = Math.round(Math.min(1600, Math.max(60, start - (e.clientX - startX) / factor))); });
		};
		handle.classList.add("active");
		// слушатели на window: жест работает, даже если курсор ушёл с ручки
		const stop = () => {
			handle.classList.remove("active");
			window.removeEventListener("pointermove", move, true);
			window.removeEventListener("pointerup", stop, true);
			window.removeEventListener("pointercancel", stop, true);
			window.removeEventListener("blur", stop);
		};
		window.addEventListener("pointermove", move, true);
		window.addEventListener("pointerup", stop, true);
		window.addEventListener("pointercancel", stop, true);
		window.addEventListener("blur", stop);
	};

	<>
		<style>
			.room { position: relative; isolation: isolate; overflow: hidden; display: flex; flex-direction: column; height: 100%; }
			/* высота обоев не зависит от клавиатуры: картинка не масштабируется заново при каждом кадре подъёма */
			.room::before, .room::after { content: ""; position: absolute; left: 0; right: 0; top: 0; height: max(100%, var(--bg-h, 100%)); z-index: -1; background-size: cover; background-position: center; pointer-events: none; }
			.room::before { background-image: var(--bg-day); }
			.room::after { background-image: var(--bg-night); opacity: var(--night-opacity, 0); transition: opacity 2s ease-in-out; }
			.title { user-select: text; -webkit-user-select: text; }
			.loading { flex: 1; display: flex; align-items: center; justify-content: center; }
			.loading img { width: 64px; height: 64px; animation: rotate 1s steps(12) infinite; }
			.info { text-align: center; margin: 6px 0 0; font-size: 14px; color: var(--chat-name); }
			.starts { display: flex; justify-content: center; gap: 8px; }
			.start { align-self: center; margin: 6px 0 0; padding: 6px 16px; font-size: 14px; }
			.body { flex: 1; min-height: 0; display: flex; }
			.left { flex: 1; min-width: 0; display: flex; flex-direction: column; }
			.chatbox { flex: 1; min-height: 0; }
			.table { position: relative; flex: none; max-width: calc(100% - 120px); display: flex; flex-direction: column; margin: 10px 4px 5px 10px; border-radius: 4px; outline: 2px solid rgba(190, 190, 190, .8); background: linear-gradient(var(--shade-now, transparent), var(--shade-now, transparent)), var(--chat-panel); }
			.table .scroll { flex: 1; min-height: 0; overflow-y: auto; border-radius: 4px; }
			.zoom { width: 100%; box-sizing: border-box; }
			/* ручка шириной 14px поверх левого края списка игроков: за тонкую полоску было трудно ухватиться */
			.splitter { position: absolute; left: -9px; top: 0; bottom: 0; width: 14px; z-index: 5; cursor: ew-resize; touch-action: none; }
			.splitter::after { content: ""; position: absolute; left: 6px; top: 0; bottom: 0; width: 2px; border-radius: 1px; background: transparent; transition: background .15s; }
			.splitter:hover::after, .splitter.active::after { background: var(--accent); }
			/* на телефоне места мало: панели чата и стола почти вплотную */
			.gear { padding: 6px; background: transparent; border: none; border-radius: 50%; display: flex; color: var(--header-text); }
			.phone .left { margin-right: -5px; }
			.phone .table { margin: 5px 4px 5px 0; }
			@keyframes rotate { to { transform: rotate(360deg); } }
		</style>
		<div class={isMobile() ? "room phone" : "room"} ref={room} style={{ "--bg-h": window.screen.height + "px", "--bg-day": layer(bg().day), "--bg-night": layer(bg().night), "--night-opacity": view().night ? "1" : "0", "--shade-now": view().night ? "var(--night-shade)" : "transparent" }}>
			<AppBar
				title={view().title}
				keepCase
				stretch
				subtitle={view().playersLine}
				onBack={() => void back()}
				right={<><RoleIcons roles={() => view().roles} images={() => images().roles} onClick={showRoles} phone={isMobile()} />{hasSettings() || !session.replay ? <button class="gear" onClick={showSettings} aria-label="Настройки комнаты"><Icon name="gear" size={20} /></button> : null}</>}
			/>
			@if (!view().loaded) {
				<div class="loading"><img src={images().loading} alt="" /></div>
			} @else if (!view().inGame) {
				<div class="body">
					<div class="left">
						<div class="info">{view().info}</div>
						@if (isBafiaHost()) {
							<div class="starts">
								<button class="start" disabled={!canStartNow()} title={canStartNow() ? "" : "Игроков меньше минимума"} onClick={() => void startNow()}>{"Начать"}</button>
								<button class="start" disabled={!canExtend()} title="Добавить 10 секунд к ожиданию" onClick={() => void extend()}>{"+10 сек"}</button>
							</div>
						}
						<PlayersPanel users={lobby} myName={myName} hideName={hideName} assets={ctx.assets} mention={mention} profile={(id: string) => ctx.openProfile(id)} inBafia={(id: string) => bafiaOnline().has(id)} badgeColor={(id: string) => { bafiaPremium(); return ctx.bafia.premiumColor(id); }} avatar={(id: string) => { bafiaPremium(); return ctx.bafia.avatar(id, true); }} bafia={ctx.bafia} sexRing={(id: string) => ctx.sexes.ring(id)} />
						<div class="chatbox"><ChatView ctx={ctx} bafia={ctx.bafia} entries={entries} myName={myName} hideName={hideName} assets={ctx.assets} send={sendMessage} onAvatar={(id: string) => ctx.openProfile(id)} controller={controller} expand={expand} nickPrefix={nickPrefix} readonly={session.replay} externalInput={isMobile()} /></div>
					</div>
				</div>
			} @else {
				<div class="body">
					<div class="left">
						<GameInfo ctx={ctx} session={session} mention={mention} />
						<div class="chatbox"><ChatView ctx={ctx} bafia={ctx.bafia} entries={entries} myName={myName} hideName={hideName} assets={ctx.assets} send={sendMessage} onAvatar={(id: string) => ctx.openProfile(id)} controller={controller} expand={expand} nickPrefix={nickPrefix} readonly={session.replay} externalInput={isMobile()} extra={(entry) => entry.kickVote ? <KickVote session={session} entryId={entry.id} /> : null} /></div>
					</div>
					<div class="table" style={{ width: (isMobile() ? 115 : layout().width) + "px" }}>
						<div class="splitter" onPointerDown={startResize}></div>
						@if (!isMobile()) {
							<input class="zoom" type="range" min="25" max="50" value={layout().zoom * 25} onInput={(event) => ctx.settings.update(settings => { settings.game.zoomPL = Number(event.currentTarget.value) / 25; })} />
						}
						<div class="scroll" style={{ zoom: layout().zoom }}><PlayersGrid ctx={ctx} session={session} mention={mention} tip={tip} /></div>
					</div>
				</div>
			}
			<TipOverlay tip={tip} />
			@if (isMobile() && view().loaded && !session.replay) {
				<ChatInput ctx={ctx} bafia={ctx.bafia} assets={ctx.assets} send={(text: string) => { sendMessage(text); controller.scrollToEnd?.(); }} expand={expand} controller={controller} />
			}
		</div>
	</>
}

/** роли комнаты в шапке; роли, которых в этой игре нет, бледнее */
function RoleIcons({ roles, images, onClick, phone }: { roles: () => { role: number, count: number | undefined }[], images: () => Record<number, string>, onClick: () => void, phone: boolean }) @{
	<>
		<style>
			/* на компьютере видны все роли и занимают всю свободную ширину шапки (если не хватило места, переносятся) */
			.roles { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 2px; cursor: pointer; }
			.roles .item { position: relative; flex: none; width: 25px; height: 35px; }
			.roles img { width: 100%; height: 100%; object-fit: contain; }
			.roles .count { position: absolute; right: -2px; bottom: -2px; min-width: 12px; padding: 0 3px; box-sizing: border-box; border-radius: 7px; background: rgba(0, 0, 0, .75); color: #fff; font-size: 10px; line-height: 13px; font-weight: 700; text-align: center; pointer-events: none; }
			/* на телефоне ровно одна строка: иконки сжимаются, пока не поместятся все */
			.roles.phone { flex-wrap: nowrap; }
			.roles.phone .item { flex: 0 1 25px; min-width: 10px; width: auto; }
		</style>
		<div class={phone ? "roles phone" : "roles"} onClick={onClick}>
			@for (const item of roles()) {
				<div class="item grow">
					<img src={images()[item.role]} alt="" />
					@if (item.count !== undefined) {
						<span class="count">{item.count}</span>
					}
				</div>
			}
		</div>
	</>
}
