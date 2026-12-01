// @ts-nocheck
import { createEffect, createSignal, fromEvents, onCleanup, onMount } from "@common/ui";
import { longPress } from "@common/ui/long-press";
import type { Assets } from "@common/assets";
import { formatDateTime } from "@common/utils/format";
import { animationOf, DecorationType, nickStyle, photoRing } from "../domain/decorations";
import { colorToken, parseText, stableRows, toneToken, toRows, type ChatEntry, type Row } from "../domain/chat/message";
import { Avatar } from "./Avatar.tsrx";
import { Lottie } from "./Lottie.tsrx";
import { ChatInput } from "./ChatInput.tsrx";
import { GifMessage } from "./GifMessage.tsrx";
import { HistoryMessage } from "./HistoryMessage.tsrx";
import { CheckBadge } from "./CheckBadge.tsrx";
import { Marks } from "./Marks.tsrx";
import { avatarFrame, nickEffect, premiumFrame } from "../domain/premium-style";
import type { Bafia } from "../domain/bafia";
import type { GameContext } from "../context";
import { keepFocus } from "./keep-focus";

const EMOJI = ["sm1", "sm2", "sm3", "sm4", "sm5", "sm6"];

/** действия для других частей (например, список игроков вставляет ник) */
export interface ChatController {
	mention?: (username: string) => void
	/** прокрутить в самый низ (после своего сообщения), даже если читатель листал вверх */
	scrollToEnd?: () => void
}

/** общая часть всех чатов: сообщения по группам, смайлики, упоминания, ввод. Данные и отправку даёт экран */
export function ChatView({ ctx, entries, myName, hideName, assets, send, onAvatar, controller, note, expand, extra, nickPrefix, readonly, externalInput, bafia, openHistory, history, onMenu, placeholder = "Сообщение" }: {
	ctx: GameContext,
	entries: () => readonly ChatEntry[], myName: () => string, hideName: () => boolean, assets: Assets,
	send: (text: string) => void, onAvatar?: (playerObjectId: string) => void, controller?: ChatController,
	note?: () => string, placeholder?: string,
	/** «@3 » → ник игрока №3 (в комнате) */
	expand?: (number: number) => string | undefined,
	/** добавка под строкой (кнопки голосования за исключение) */
	extra?: (entry: ChatEntry) => unknown,
	/** номер игрока перед ником (в игре, если включено в настройках) */
	nickPrefix?: (username: string) => string | undefined,
	/** только чтение (просмотр игры из истории): без поля ввода */
	readonly?: boolean,
	/** поле ввода рисует сам экран (ChatInput): например, на телефоне оно на всю ширину под столом */
	externalInput?: boolean,
	/** сервер Бафии: гифки в сообщениях и кнопка выбора */
	bafia?: Bafia,
	/** игра из ссылки `[hist:…]`: открыть (только в личных сообщениях) */
	openHistory?: (id: string) => void,
	/** кнопка «отправить игру из истории» у поля ввода (только в личных сообщениях) */
	history?: () => void,
	/** меню сообщения (правая кнопка мыши или долгое нажатие пальцем): только в личных сообщениях */
	onMenu?: (entry: ChatEntry, event: Event) => void
}) @{
	let scroller!: HTMLDivElement;
	let content!: HTMLDivElement;
	const longTap = longPress();
	// премиум Бафии: значок и рамка ника в его цвете
	const bafiaVersion = bafia ? fromEvents(bafia, "change", () => ({})) : () => 0;
	const premiumColor = (id: string | undefined) => { bafiaVersion(); return id ? bafia?.premiumColor(id) : undefined; };
	// галочка: у премиума в его цвете, у остальных игроков Бафии обычного цвета, у особых (разработчиков) горит
	const badgeOf = (id: string | undefined, nick?: string) => {
		bafiaVersion();
		if(!id || !bafia) return undefined;
		const color = bafia.premiumColor(id), special = nick ? bafia.special(nick) : undefined;
		if(special) return { color: color ?? "var(--accent)", title: special[0]!.toUpperCase() + special.slice(1), fire: true };
		if(color) return { color, title: "Играет в Бафии, премиум", fire: false };
		return bafia.online.has(id) ? { color: "var(--accent)", title: "Играет в Бафии", fire: false } : undefined;
	};
	const lookOf = (id: string | undefined) => { bafiaVersion(); return id && bafia ? bafia.look(id) : undefined; };
	const gifAvatar = (id: string | undefined) => { bafiaVersion(); return id ? bafia?.avatar(id, true) : undefined; };
	const emoji = fromEvents(assets, "change", () => Object.fromEntries(EMOJI.map(name => [name, assets.url(`textures/emoji/${name}.png`)])) as Record<string, string>);

	let previous: Row[] = [];
	// заглушенные игроки: их сообщения не показываем
	const muted = ctx?.settings ? fromEvents(ctx.settings, "change", () => new Set(ctx.settings.data.muted)) : () => new Set<string>();
	const isMuted = (user: { objectId?: string, playerObjectId?: string } | undefined) => !!user && ((!!user.objectId && muted().has(user.objectId)) || (!!user.playerObjectId && muted().has(user.playerObjectId)));
	const visible = () => entries().filter(entry => entry.kind != "message" || !isMuted(entry.user));
	const rows = () => previous = stableRows(previous, toRows(visible()));

	// чат всегда внизу, пока читатель сам не ушёл вверх читать старое. «Ушёл» определяем только по его собственной прокрутке:
	// прокрутку, которую сделали мы (expectedTop), за уход не считаем, а от сдвигов браузера защищает overflow-anchor: none
	let stick = true;
	let expectedTop = -1;
	const onScroll = () => {
		if(scroller.scrollTop === expectedTop) { expectedTop = -1; return; }
		stick = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 75;
	};
	const toBottom = () => {
		if(!stick || !scroller) return;
		scroller.scrollTop = scroller.scrollHeight;
		expectedTop = scroller.scrollTop;
	};
	/** в самый низ насовсем: после своего сообщения видно его, а не то, что читал выше */
	const scrollToEnd = () => { stick = true; toBottom(); };
	if(controller) controller.scrollToEnd = scrollToEnd;
	createEffect(() => {
		entries();
		queueMicrotask(toBottom);
	});
	// высота списка меняется от экранной клавиатуры, высота содержимого - от картинок, шрифтов и переноса строк:
	// читатель, который был внизу, остаётся внизу
	onMount(() => {
		toBottom();
		const observer = typeof ResizeObserver != "undefined" ? new ResizeObserver(toBottom) : undefined;
		observer?.observe(scroller);
		observer?.observe(content);
		scroller.addEventListener("load", toBottom, true);
		onCleanup(() => { observer?.disconnect(); scroller.removeEventListener("load", toBottom, true); });
	});

	const lineToken = (entry: ChatEntry) => entry.tone ? toneToken(entry.tone) : colorToken(entry.type);
	const lineColor = (entry: ChatEntry) => "var(--" + lineToken(entry) + ")";
	// фон строки: токен цвета + "-bg"; по умолчанию прозрачный
	const lineBackground = (entry: ChatEntry) => "var(--" + lineToken(entry) + "-bg, transparent)";
	const eventToken = (entry: ChatEntry) => entry.kind == "join" ? "chat-join" : entry.kind == "leave" ? "chat-leave" : "chat-danger";
	<>
		<style>
			.chat { display: flex; flex-direction: column; height: 100%; min-height: 0; }
			.messages { flex: 1; min-height: 0; overflow-anchor: none; overflow-y: auto; overflow-x: hidden; margin: 8px 10px 5px; border-radius: 4px; outline: 2px solid rgba(190, 190, 190, .8); background: linear-gradient(var(--shade-now, transparent), var(--shade-now, transparent)), var(--chat-panel); color: var(--chat-text); }
			.group { display: flex; gap: 6px; padding: 4px 6px; text-align: left; align-items: flex-start; }
			.column { display: flex; flex-direction: column; min-width: 0; word-break: break-word; }
			.nick { position: relative; isolation: isolate; color: var(--chat-name); font-weight: 600; font-size: 13px; cursor: pointer; align-self: flex-start; }
			.vip { margin-left: 4px; }
			.label { font-weight: 400; font-size: 11px; opacity: .85; }
			.blur { filter: blur(5px); }
			.text { user-select: text; -webkit-user-select: text; font-size: 14px; line-height: 1.35; padding: 1px 4px; margin-left: -4px; border-radius: 4px; align-self: flex-start; }
			.text.unread { background: var(--chat-unread-bg); }
			/* сообщение с меню: долгое нажатие открывает его, поэтому системное выделение и всплывающая подсказка iOS не нужны (копировать можно из меню) */
			.text.menuable { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
			.time { display: block; font-size: 10px; opacity: .6; }
			.mention, .index { color: var(--chat-mention); font-weight: 700; }
			.text img, .emoji { width: 20px; height: 20px; vertical-align: middle; margin: 0 2px; }
			.line { margin: 3px 2px; padding: 0 6px; border-radius: 4px; text-align: center; font-size: 13px; white-space: pre-line; user-select: text; -webkit-user-select: text; }
			.event { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 4px; }
			.who { display: inline-flex; cursor: pointer; }
			.link { cursor: pointer; font-weight: 600; }
			.note { padding: 0 12px 2px; font-size: 12px; opacity: .8; }
		</style>
		<div class="chat">
			<div class="messages" ref={scroller} onScroll={onScroll}>
				<div ref={content}>
				@for (const row of rows()) {
					@if (row.type == "group") {
						<div class="group">
							<div class="grow" onClick={() => onAvatar?.(row.group.user.playerObjectId ?? "")}><Avatar photo={() => row.group.user.photo ?? ""} gif={() => gifAvatar(row.group.user.playerObjectId)} asset={() => row.group.user.asset} ring={() => avatarFrame(lookOf(row.group.user.playerObjectId), photoRing(row.group.user.decorations) ?? ctx?.sexes?.ring(row.group.user.playerObjectId))} animation={() => animationOf(row.group.user.decorations, DecorationType.PhotoBorderAnimation)} hat={() => lookOf(row.group.user.playerObjectId)?.hat == "santa"} assets={assets} size={35} /></div>
							<div class="column">
								<span class={hideName() && row.group.user.username == myName() ? "nick blur" : "nick"} data-keep style={{ ...nickStyle(row.group.user.decorations), ...premiumFrame(premiumColor(row.group.user.playerObjectId)), ...(row.group.entries[0]?.nickTone ? { color: "var(--" + toneToken(row.group.entries[0].nickTone) + ")" } : {}) }} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => controller?.mention?.(row.group.user.username)}>
									{animationOf(row.group.user.decorations, DecorationType.UsernameAnimation) ? <Lottie animation={() => animationOf(row.group.user.decorations, DecorationType.UsernameAnimation)} inset="-15% -10%" /> : null}{nickPrefix?.(row.group.user.username) ? <span class="index">{nickPrefix(row.group.user.username)}</span> : null}<span style={nickEffect(lookOf(row.group.user.playerObjectId), premiumColor(row.group.user.playerObjectId))}>{row.group.user.username}</span>{badgeOf(row.group.user.playerObjectId, row.group.user.username) ? <CheckBadge color={badgeOf(row.group.user.playerObjectId, row.group.user.username)!.color} title={badgeOf(row.group.user.playerObjectId, row.group.user.username)!.title} fire={badgeOf(row.group.user.playerObjectId, row.group.user.username)!.fire} /> : null}<Marks bafia={bafia} nick={() => row.group.user.username} /><span class="vip">{row.group.user.vip ?? ""}</span>{row.group.entries[0]?.label ? <span class="label">{" · " + row.group.entries[0].label}</span> : null}
								</span>
								@for (const entry of row.group.entries) {
									<span class={(entry.unread ? "text unread" : "text") + (onMenu ? " menuable" : "")} data-entry={entry.id} data-keep style={{ color: lineColor(entry), ...(entry.unread ? {} : { background: lineBackground(entry) }) }}
										onContextMenu={(event) => { if(!onMenu) return; event.preventDefault(); if((event as PointerEvent).pointerType != "touch") onMenu(entry, event); }}
										onPointerDown={(event) => { if(onMenu) longTap.down(event, () => onMenu(entry, event)); }} onPointerMove={longTap.move} onPointerUp={longTap.cancel} onPointerCancel={longTap.cancel} onPointerLeave={longTap.cancel}>
										@for (const part of parseText(entry.text, myName())) {
											@if (part.kind == "emoji") {
												<img src={emoji()[part.name]} alt={part.name} />
											} @else if (part.kind == "hist") {
												<HistoryMessage bafia={bafia} id={part.id} open={openHistory} />
											} @else if (part.kind == "gif") {
												<GifMessage bafia={bafia} id={part.id} />
											} @else if (part.kind == "mention") {
												<span class={part.mine ? (hideName() ? "mention blur" : "mention") : ""} data-keep>{part.text}</span>
											} @else {
												<span>{part.text}</span>
											}
										}
										@if (entry.created) {
											<span class="time">{formatDateTime(entry.created)}</span>
										}
									</span>
								}
							</div>
						</div>
					} @else if (row.entry.kind == "join" || row.entry.kind == "leave" || row.entry.kind == "kill") {
						<div class="line event" style={{ color: "var(--" + eventToken(row.entry) + ")", background: "var(--" + eventToken(row.entry) + "-bg, transparent)" }}>
							<span>{"Игрок "}</span>
							<span class="who grow" onClick={() => onAvatar?.(row.entry.user?.playerObjectId ?? "")}><Avatar photo={() => row.entry.user?.photo ?? ""} gif={() => gifAvatar(row.entry.user?.playerObjectId)} ring={() => photoRing(row.entry.user?.decorations) ?? ctx?.sexes?.ring(row.entry.user?.playerObjectId)} assets={assets} size={20} /></span>
							<span class={hideName() && row.entry.user?.username == myName() ? "link blur" : "link"} data-keep style={nickStyle(row.entry.user?.decorations)} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => controller?.mention?.(row.entry.user?.username ?? "")}>{row.entry.user?.username ?? ""}</span>
							<span>{row.entry.kind == "join" ? " вошёл" : row.entry.kind == "leave" ? " вышел" : " " + row.entry.text}</span>
						</div>
					} @else {
						<div class="line" style={{ color: lineColor(row.entry), background: lineBackground(row.entry) }}>
							@for (const part of parseText(row.entry.text, myName())) {
								@if (part.kind == "mention") {
									<span class={part.mine ? (hideName() ? "mention blur" : "mention") : ""} data-keep>{part.text}</span>
								} @else {
									<span>{part.text}</span>
								}
							}
							{extra ? extra(row.entry) : null}
						</div>
					}
				}
				</div>
			</div>
			@if (note && note()) {
				<div class="note">{note()}</div>
			}
			@if (!readonly && !externalInput) {
				<ChatInput ctx={ctx} assets={assets} send={(text: string) => { send(text); scrollToEnd(); }} expand={expand} controller={controller} bafia={bafia} history={history} placeholder={placeholder} />
			}
		</div>
	</>
}
