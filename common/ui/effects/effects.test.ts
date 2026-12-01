import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import Events from "@common/utils/emitter";

let ui: typeof import("@common/ui");
let EffectsLayer: (props: Record<string, unknown>) => unknown;
let effects: typeof import("@common/ui/theme").effects;

beforeAll(async() => {
  GlobalRegistrator.register();
  ui = await import("@common/ui");
  ({ EffectsLayer } = await import("./EffectsLayer.tsrx") as never);
  ({ effects } = await import("@common/ui/theme"));
});
afterAll(() => GlobalRegistrator.unregister());

describe("эффекты поверх интерфейса", () => {
  const mountEffect = (id: string) => {
    const theme = Object.assign(new Events<{ change: () => void }>(), { shownEffect: id });
    const root = document.body.appendChild(document.createElement("div"));
    const dispose = ui.mount(() => EffectsLayer({ theme }) as never, root);
    return { root, dispose };
  };

  test("каждый эффект из списка рисуется, а «без эффектов» ничего не рисует", () => {
    for(const { id } of effects) {
      const { root, dispose } = mountEffect(id);
      expect(root.children.length > 0 && root.querySelector("[aria-hidden]") !== null).toBe(id != "none");
      dispose();
      root.remove();
    }
  });

  test("новые эффекты содержат свои частицы: смайлики, клубы дыма, пауки на нитях", () => {
    const text = (id: string) => { const { root, dispose } = mountEffect(id); const value = root.textContent ?? "", html = root.innerHTML; dispose(); root.remove(); return { value, html }; };
    expect(text("stars").value).toContain("🧸");
    expect(text("foxes").value).toContain("🦊");
    expect(text("sweets").value).toContain("🍓");
    expect(text("sweets").value).toContain("🍫");
    expect(text("xmas").value).toContain("🎄");
    expect(text("xmas").value).toContain("🍊");
    expect(text("spiders").value).toContain("🕷");
    expect(text("spiders").value).toContain("🕸");
    expect(text("smoke").html).toContain("puff");
    expect(text("moon").value).toContain("🌕");
    expect(text("vice").value).toContain("🌴");
    expect(text("crowns").value).toContain("👑");
    expect(/[🚗🚕🚙🏎🚓]/u.test(text("cars").value)).toBe(true);
    expect(/[🐯🐅]/u.test(text("tigers").value)).toBe(true);
  });
});
