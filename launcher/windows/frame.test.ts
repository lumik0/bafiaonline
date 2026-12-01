import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { WindowManager } from "./manager";

let ui: typeof import("@common/ui");
let WindowFrame: (props: Record<string, unknown>) => unknown;
beforeAll(async() => {
  GlobalRegistrator.register();
  // компоненты общие для тестов, а DOM у каждого файла свой: привязываем клики к текущему
  (await import("solid-js/web")).delegateEvents(["click", "pointerdown"]);
  ui = await import("@common/ui");
  ({ WindowFrame } = await import("../ui/WindowFrame.tsrx") as never);
});
afterAll(() => GlobalRegistrator.unregister());

const frameOf = (manager: WindowManager, options: Parameters<WindowManager["open"]>[0]) => {
  const win = manager.open(options);
  const root = document.body.appendChild(document.createElement("div"));
  const dispose = ui.mount(() => WindowFrame({ win, manager }) as never, root);
  return { win, root, dispose };
};

describe("рамка окна лаунчера", () => {
  const popup = { title: "Настройки", popup: true, center: true, width: 340, height: 430, resizable: false, minimizable: false, maximizable: false };

  test("телефон: всплывающее окно с компактной шапкой и маленьким крестиком, без кружков macOS, и не больше экрана", () => {
    const manager = new WindowManager({ viewport: () => ({ width: 300, height: 500 }), mobile: true, closeDelay: 0 });
    const { win, root, dispose } = frameOf(manager, popup);
    expect(root.querySelector(".titlebar.compact")).not.toBeNull();
    expect(root.querySelector(".lights")).toBeNull();
    expect(root.querySelector(".cx")).not.toBeNull();
    expect(root.querySelector(".title")!.textContent).toBe("Настройки");
    expect(win.bounds.width).toBeLessThanOrEqual(300 - 24);
    expect(win.bounds.height).toBeLessThanOrEqual(500 - 48);
    dispose();
  });

  test("телефон: крестик закрывает окно", async() => {
    const manager = new WindowManager({ viewport: () => ({ width: 400, height: 700 }), mobile: true, closeDelay: 0 });
    const { win, root, dispose } = frameOf(manager, popup);
    document.body.append(root);
    root.querySelector<HTMLElement>(".cx")!.click();
    for(let i = 0; i < 50 && win.alive; i++) await new Promise(resolve => setTimeout(resolve, 10));
    expect(win.alive).toBe(false);
    dispose();
  });

  test("компьютер: всё как раньше - кружки macOS и размер как задан", () => {
    const manager = new WindowManager({ viewport: () => ({ width: 1000, height: 700 }), closeDelay: 0 });
    const { win, root, dispose } = frameOf(manager, popup);
    expect(root.querySelector(".lights")).not.toBeNull();
    expect(root.querySelector(".cx")).toBeNull();
    expect(root.querySelector(".titlebar.compact")).toBeNull();
    expect(win.bounds.width).toBe(340);
    expect(win.bounds.height).toBe(430);
    dispose();
  });
});
