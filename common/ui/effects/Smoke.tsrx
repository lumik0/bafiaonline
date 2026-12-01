const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** дым: мягкие серые клубы поднимаются снизу, растут и тают; без смайликов, только градиенты */
export function Smoke({ light }: { light?: boolean }) @{
	const count = light ? 6 : 12;
	const puffs = Array.from({ length: count }, () => ({
		"--x": rand(-5, 95).toFixed(0) + "vw", "--size": rand(160, 320).toFixed(0) + "px", "--drift": rand(-14, 14).toFixed(0) + "vw",
		"--dur": rand(14, 26).toFixed(1) + "s", "--delay": "-" + rand(0, 26).toFixed(1) + "s", "--alpha": rand(.28, .5).toFixed(2)
	} as Record<string, string>));

	<>
		<style>
			.smoke { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 9000; }
			.haze { position: absolute; left: 0; right: 0; bottom: 0; height: 30vh; background: linear-gradient(to top, rgba(150, 150, 160, .22), transparent); }
			.puff { position: absolute; left: var(--x); bottom: -30vh; width: var(--size); height: var(--size); border-radius: 50%; background: radial-gradient(circle, rgba(200, 200, 210, .85), rgba(150, 150, 160, .4) 45%, transparent 70%); opacity: 0; animation: puff var(--dur) ease-out var(--delay) infinite; will-change: transform, opacity; }
			@keyframes puff { 0% { transform: translate(0, 0) scale(.5); opacity: 0; } 15% { opacity: var(--alpha); } 100% { transform: translate(var(--drift), -125vh) scale(2.6); opacity: 0; } }
			@media (prefers-reduced-motion: reduce) { .smoke { display: none; } }
		</style>
		<div class="smoke" aria-hidden="true">
			<div class="haze"></div>
			@for (const style of puffs) {
				<div class="puff" style={style}></div>
			}
		</div>
	</>
}
