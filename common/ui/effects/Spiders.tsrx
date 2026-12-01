const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** паутины и пауки: паутина по углам, пауки спускаются сверху на нитях и поднимаются обратно */
export function Spiders({ light }: { light?: boolean }) @{
	const count = light ? 3 : 6;
	const spiders = Array.from({ length: count }, (_, index) => ({
		"--x": (6 + index * (88 / count) + rand(-3, 3)).toFixed(1) + "vw", "--size": rand(20, 32).toFixed(0) + "px", "--drop": rand(14, 46).toFixed(0) + "vh",
		"--dur": rand(7, 14).toFixed(1) + "s", "--delay": "-" + rand(0, 14).toFixed(1) + "s"
	} as Record<string, string>));

	<>
		<style>
			.spiders { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 9000; }
			.web { position: absolute; font-size: 96px; line-height: 1; opacity: .32; filter: grayscale(1) brightness(1.7); }
			.web.tl { top: -6px; left: -6px; }
			.web.tr { top: -6px; right: -6px; transform: scaleX(-1); }
			.web.bl { bottom: -6px; left: -6px; transform: scaleY(-1); }
			.web.br { bottom: -6px; right: -6px; transform: scale(-1, -1); }
			.hang { position: absolute; top: 0; left: var(--x); width: 0; animation: lower var(--dur) ease-in-out var(--delay) infinite; will-change: transform; }
			.thread { position: absolute; left: 0; bottom: 0; width: 1px; height: 100vh; margin-left: -.5px; background: rgba(220, 220, 230, .55); }
			.bug { position: absolute; left: 0; top: 0; font-size: var(--size); line-height: 1; transform: translate(-50%, -30%); filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .5)); }
			@keyframes lower { 0%, 100% { transform: translateY(-4vh); } 50% { transform: translateY(var(--drop)); } }
			@media (prefers-reduced-motion: reduce) { .spiders { display: none; } }
		</style>
		<div class="spiders" aria-hidden="true">
			<div class="web tl">{"🕸"}</div>
			<div class="web tr">{"🕸"}</div>
			<div class="web bl">{"🕸"}</div>
			<div class="web br">{"🕸"}</div>
			@for (const style of spiders) {
				<div class="hang" style={style}><div class="thread"></div><div class="bug">{"🕷"}</div></div>
			}
		</div>
	</>
}
