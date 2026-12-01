import { fromEvents } from "@common/ui";
import { isMobile } from "@common/utils/mobile";
import type { ThemeManager } from "@common/ui/theme";
import { Halloween } from "./Halloween.tsrx";
import { NewYear } from "./NewYear.tsrx";
import { TomJerry } from "./TomJerry.tsrx";
import { Particles } from "./Particles.tsrx";
import { Smoke } from "./Smoke.tsrx";
import { Spiders } from "./Spiders.tsrx";

/** эффект выбранной темы поверх всего интерфейса; не перехватывает нажатия */
export function EffectsLayer({ theme }: { theme: ThemeManager }) @{
	const effect = fromEvents(theme, "change", () => theme.shownEffect);

	<>
		@if (effect() == "halloween") {
			<Halloween light={isMobile()} />
		}
		@if (effect() == "newyear") {
			<NewYear light={isMobile()} />
		}
		@if (effect() == "tomjerry") {
			<TomJerry light={isMobile()} />
		}
		@if (effect() == "smoke") {
			<Smoke light={isMobile()} />
		}
		@if (effect() == "spiders") {
			<Spiders light={isMobile()} />
		}
		@if (effect() == "stars" || effect() == "foxes" || effect() == "sweets" || effect() == "xmas" || effect() == "cars" || effect() == "tigers" || effect() == "crowns" || effect() == "moon" || effect() == "vice") {
			<Particles set={effect()} light={isMobile()} />
		}
	</>
}
