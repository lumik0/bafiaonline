const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** один слой частиц: какие символы, сколько, как движутся (падают, поднимаются, мерцают на месте или бегут поперёк экрана) */
export interface ParticleLayer {
	chars: string[]
	count: number
	/** fall - падают, rise - поднимаются, twinkle - мерцают на месте, run - бегут справа налево, float - стоят на месте и покачиваются */
	kind: "fall" | "rise" | "twinkle" | "run" | "float"
	size: [number, number]
	/** сколько секунд длится один пролёт или мерцание (по умолчанию 4-8) */
	dur?: [number, number]
	/** где появляются: по горизонтали (vw) и по вертикали (vh); по умолчанию везде */
	x?: [number, number]
	y?: [number, number]
	/** прозрачность (по умолчанию 0.9) */
	alpha?: number
}

/** готовые наборы для эффектов: звёзды и мишки, лисята, клубника с шоколадом, ёлочки с мандаринками */
export const particleSets: Record<string, { layers: ParticleLayer[], glow?: string, topGlow?: string }> = {
	stars: {
		glow: "radial-gradient(ellipse at 50% 120%, rgba(255, 214, 90, .22), transparent 70%)",
		layers: [
			{ chars: ["✨", "⭐", "🌟"], count: 20, kind: "twinkle", size: [12, 26], dur: [1.8, 4.2] },
			{ chars: ["🧸"], count: 5, kind: "rise", size: [28, 44], dur: [20, 34], alpha: .85 }
		]
	},
	foxes: {
		layers: [
			{ chars: ["🦊"], count: 5, kind: "run", size: [28, 44], dur: [16, 28] },
			{ chars: ["🍁", "🍂"], count: 10, kind: "fall", size: [14, 24], dur: [10, 20], alpha: .7 }
		]
	},
	sweets: {
		glow: "radial-gradient(ellipse at 50% 120%, rgba(255, 90, 130, .2), transparent 70%)",
		layers: [
			{ chars: ["🍓"], count: 10, kind: "fall", size: [18, 32], dur: [9, 18] },
			{ chars: ["🍫"], count: 7, kind: "fall", size: [18, 32], dur: [10, 20] }
		]
	},
	cars: {
		glow: "linear-gradient(to top, rgba(40, 40, 50, .35), transparent)",
		layers: [
			{ chars: ["🚗", "🚕", "🚙", "🏎", "🚓"], count: 8, kind: "run", size: [26, 40], dur: [7, 15], y: [68, 94] },
			{ chars: ["💨"], count: 5, kind: "run", size: [16, 22], dur: [9, 16], y: [70, 92], alpha: .45 }
		]
	},
	tigers: {
		glow: "radial-gradient(ellipse at 50% 120%, rgba(255, 140, 0, .24), transparent 70%)",
		layers: [
			{ chars: ["🐯", "🐅"], count: 5, kind: "run", size: [32, 50], dur: [14, 26], y: [20, 88] },
			{ chars: ["🐾"], count: 10, kind: "fall", size: [14, 22], dur: [10, 18], alpha: .55 }
		]
	},
	crowns: {
		glow: "radial-gradient(ellipse at 50% 120%, rgba(255, 200, 40, .26), transparent 70%)",
		layers: [
			{ chars: ["👑"], count: 9, kind: "fall", size: [22, 38], dur: [10, 20] },
			{ chars: ["✨", "💎"], count: 14, kind: "twinkle", size: [12, 24], dur: [1.8, 4] }
		]
	},
	moon: {
		topGlow: "radial-gradient(ellipse at 83% 0%, rgba(200, 215, 255, .45), transparent 55%), linear-gradient(to bottom, rgba(10, 14, 40, .3), transparent)",
		layers: [
			{ chars: ["🌕"], count: 1, kind: "float", size: [88, 104], x: [78, 84], y: [5, 9], alpha: 1 },
			{ chars: ["⭐", "✨", "🌟"], count: 22, kind: "twinkle", size: [10, 22], dur: [2, 5] },
			{ chars: ["☁️"], count: 3, kind: "run", size: [60, 90], dur: [45, 70], y: [6, 30], alpha: .5 }
		]
	},
	vice: {
		glow: "linear-gradient(to top, rgba(255, 70, 160, .38), rgba(255, 150, 60, .16) 55%, transparent)",
		topGlow: "linear-gradient(to bottom, rgba(120, 40, 200, .3), transparent)",
		layers: [
			{ chars: ["🌴"], count: 2, kind: "float", size: [56, 84], x: [0, 22], y: [72, 88], alpha: .95 },
			{ chars: ["🌴"], count: 2, kind: "float", size: [56, 84], x: [76, 94], y: [72, 88], alpha: .95 },
			{ chars: ["🏎", "🚗", "🚙"], count: 4, kind: "run", size: [28, 42], dur: [8, 14], y: [82, 94] },
			{ chars: ["✨", "🌟"], count: 12, kind: "twinkle", size: [12, 22], dur: [2, 4.5], y: [3, 50] },
			{ chars: ["🕶", "💸", "🌺"], count: 6, kind: "fall", size: [18, 28], dur: [11, 20], alpha: .8 }
		]
	},
	xmas: {
		glow: "radial-gradient(ellipse at 50% 120%, rgba(60, 170, 90, .22), transparent 70%)",
		layers: [
			{ chars: ["🎄"], count: 7, kind: "fall", size: [22, 38], dur: [11, 22] },
			{ chars: ["🍊"], count: 11, kind: "fall", size: [16, 28], dur: [9, 18] }
		]
	}
};

/** частицы заранее случайные, но один раз: пересоздавать их при каждом обновлении незачем */
export function buildParticles(layers: ParticleLayer[], light: boolean) {
	const scale = light ? 0.5 : 1;
	return layers.flatMap(layer => Array.from({ length: Math.max(1, Math.round(layer.count * scale)) }, (_, index) => {
		const dur = layer.dur ?? [4, 8];
		return {
		kind: layer.kind, char: layer.chars[index % layer.chars.length]!,
		style: {
			"--x": rand(...(layer.x ?? [0, 100])).toFixed(1) + "vw", "--y": rand(...(layer.y ?? [3, 90])).toFixed(0) + "vh", "--size": rand(layer.size[0], layer.size[1]).toFixed(0) + "px",
			"--drift": rand(-10, 10).toFixed(0) + "vw", "--dur": rand(dur[0], dur[1]).toFixed(1) + "s",
			"--delay": "-" + rand(0, dur[1]).toFixed(1) + "s", "--alpha": String(layer.alpha ?? .9)
		} as Record<string, string>
		};
	}));
}

/** эффект из смайликов: падающие, поднимающиеся, мерцающие или бегущие частицы по набору из `particleSets` */
export function Particles({ set, light }: { set: string, light?: boolean }) @{
	const config = particleSets[set] ?? { layers: [] };
	const particles = buildParticles(config.layers, !!light);

	<>
		<style>
			.particles { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 9000; }
			.glow { position: absolute; left: 0; right: 0; bottom: 0; height: 30vh; }
			.topglow { position: absolute; left: 0; right: 0; top: 0; height: 40vh; }
			.p { position: absolute; font-size: var(--size); line-height: 1; opacity: 0; will-change: transform, opacity; }
			.p.fall { left: var(--x); top: -50px; animation: fall var(--dur) linear var(--delay) infinite; }
			.p.rise { left: var(--x); bottom: -60px; animation: rise var(--dur) ease-in-out var(--delay) infinite; }
			.p.rise span { display: block; animation: sway 3.4s ease-in-out infinite; }
			.p.twinkle { left: var(--x); top: var(--y); animation: twinkle var(--dur) ease-in-out var(--delay) infinite; }
			.p.float { left: var(--x); top: var(--y); opacity: var(--alpha); animation: bob 5s ease-in-out var(--delay) infinite; filter: drop-shadow(0 0 14px rgba(255, 255, 255, .35)); }
			.p.run { top: var(--y); right: 0; animation: run var(--dur) linear var(--delay) infinite; }
			.p.run span { display: block; animation: hop .7s ease-in-out infinite; }
			@keyframes fall { 0% { transform: translate(0, 0) rotate(0deg); opacity: 0; } 8% { opacity: var(--alpha); } 90% { opacity: var(--alpha); } 100% { transform: translate(var(--drift), 108vh) rotate(320deg); opacity: 0; } }
			@keyframes rise { 0% { transform: translate(0, 0); opacity: 0; } 10% { opacity: var(--alpha); } 85% { opacity: var(--alpha); } 100% { transform: translate(var(--drift), -112vh); opacity: 0; } }
			@keyframes twinkle { 0%, 100% { opacity: 0; transform: scale(.5) rotate(0deg); } 50% { opacity: var(--alpha); transform: scale(1.1) rotate(25deg); } }
			@keyframes run { from { transform: translateX(12vw); opacity: var(--alpha); } to { transform: translateX(-112vw); opacity: var(--alpha); } }
			@keyframes bob { 0%, 100% { transform: translateY(0) rotate(-3deg); } 50% { transform: translateY(-8px) rotate(3deg); } }
			@keyframes hop { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-9px) rotate(4deg); } }
			@keyframes sway { 0%, 100% { transform: rotate(-10deg); } 50% { transform: rotate(10deg); } }
			@media (prefers-reduced-motion: reduce) { .particles { display: none; } }
		</style>
		<div class="particles" aria-hidden="true">
			@if (config.topGlow) {
				<div class="topglow" style={{ background: config.topGlow }}></div>
			}
			@if (config.glow) {
				<div class="glow" style={{ background: config.glow }}></div>
			}
			@for (const particle of particles) {
				<div class={"p " + particle.kind} style={particle.style}><span>{particle.char}</span></div>
			}
		</div>
	</>
}
