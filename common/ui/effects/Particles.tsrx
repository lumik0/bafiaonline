const rand = (min: number, max: number) => min + Math.random() * (max - min);

/** один слой частиц: какие символы, сколько, как движутся (падают, поднимаются, мерцают на месте или бегут поперёк экрана) */
export interface ParticleLayer {
	chars: string[]
	count: number
	kind: "fall" | "rise" | "twinkle" | "run"
	size: [number, number]
	dur: [number, number]
	/** прозрачность (по умолчанию 0.9) */
	alpha?: number
}

/** готовые наборы для эффектов: звёзды и мишки, лисята, клубника с шоколадом, ёлочки с мандаринками */
export const particleSets: Record<string, { layers: ParticleLayer[], glow?: string }> = {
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
	return layers.flatMap(layer => Array.from({ length: Math.max(1, Math.round(layer.count * scale)) }, (_, index) => ({
		kind: layer.kind, char: layer.chars[index % layer.chars.length]!,
		style: {
			"--x": rand(0, 100).toFixed(1) + "vw", "--y": rand(3, 90).toFixed(0) + "vh", "--size": rand(layer.size[0], layer.size[1]).toFixed(0) + "px",
			"--drift": rand(-10, 10).toFixed(0) + "vw", "--dur": rand(layer.dur[0], layer.dur[1]).toFixed(1) + "s",
			"--delay": "-" + rand(0, layer.dur[1]).toFixed(1) + "s", "--alpha": String(layer.alpha ?? .9)
		} as Record<string, string>
	})));
}

/** эффект из смайликов: падающие, поднимающиеся, мерцающие или бегущие частицы по набору из `particleSets` */
export function Particles({ set, light }: { set: string, light?: boolean }) @{
	const config = particleSets[set] ?? { layers: [] };
	const particles = buildParticles(config.layers, !!light);

	<>
		<style>
			.particles { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 9000; }
			.glow { position: absolute; left: 0; right: 0; bottom: 0; height: 26vh; }
			.p { position: absolute; font-size: var(--size); line-height: 1; opacity: 0; will-change: transform, opacity; }
			.p.fall { left: var(--x); top: -50px; animation: fall var(--dur) linear var(--delay) infinite; }
			.p.rise { left: var(--x); bottom: -60px; animation: rise var(--dur) ease-in-out var(--delay) infinite; }
			.p.rise span { display: block; animation: sway 3.4s ease-in-out infinite; }
			.p.twinkle { left: var(--x); top: var(--y); animation: twinkle var(--dur) ease-in-out var(--delay) infinite; }
			.p.run { top: var(--y); right: 0; animation: run var(--dur) linear var(--delay) infinite; }
			.p.run span { display: block; animation: hop .7s ease-in-out infinite; }
			@keyframes fall { 0% { transform: translate(0, 0) rotate(0deg); opacity: 0; } 8% { opacity: var(--alpha); } 90% { opacity: var(--alpha); } 100% { transform: translate(var(--drift), 108vh) rotate(320deg); opacity: 0; } }
			@keyframes rise { 0% { transform: translate(0, 0); opacity: 0; } 10% { opacity: var(--alpha); } 85% { opacity: var(--alpha); } 100% { transform: translate(var(--drift), -112vh); opacity: 0; } }
			@keyframes twinkle { 0%, 100% { opacity: 0; transform: scale(.5) rotate(0deg); } 50% { opacity: var(--alpha); transform: scale(1.1) rotate(25deg); } }
			@keyframes run { from { transform: translateX(12vw); opacity: var(--alpha); } to { transform: translateX(-112vw); opacity: var(--alpha); } }
			@keyframes hop { 0%, 100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-9px) rotate(4deg); } }
			@keyframes sway { 0%, 100% { transform: rotate(-10deg); } 50% { transform: rotate(10deg); } }
			@media (prefers-reduced-motion: reduce) { .particles { display: none; } }
		</style>
		<div class="particles" aria-hidden="true">
			@if (config.glow) {
				<div class="glow" style={{ background: config.glow }}></div>
			}
			@for (const particle of particles) {
				<div class={"p " + particle.kind} style={particle.style}><span>{particle.char}</span></div>
			}
		</div>
	</>
}
