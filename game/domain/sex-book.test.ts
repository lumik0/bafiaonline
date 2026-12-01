import { describe, expect, test } from "bun:test";
import { SexBook, SEX_RING } from "./sex-book";
import type { PlayerProfile } from "./profile";

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function setup(sexFrames: boolean, answers: Record<string, number | undefined>) {
  const asked: string[] = [];
  const settings = { data: { game: { sexFrames } } } as never;
  const book = new SexBook({
    settings,
    loadProfile: async id => { asked.push(id); return id in answers ? { user: { sex: answers[id] } } as PlayerProfile : undefined; }
  });
  return { book, asked };
}

describe("SexBook: пол игроков для рамок", () => {
  test("выключено: ничего не запрашивается", async() => {
    const { book, asked } = setup(false, { a: 0 });
    expect(book.ring("a")).toBeUndefined();
    await tick();
    expect(asked).toEqual([]);
  });

  test("включено: пол берётся из профиля один раз, рамка синяя для мужского и красная для женского", async() => {
    const { book, asked } = setup(true, { a: 0, b: 1 });
    expect(book.ring("a")).toBeUndefined();           // пока грузится
    expect(book.ring("b")).toBeUndefined();
    await tick();
    expect(book.ring("a")).toBe(SEX_RING[0]);
    expect(book.ring("b")).toBe(SEX_RING[1]);
    expect(book.ring("a")).toBe(SEX_RING[0]);
    expect(asked.sort()).toEqual(["a", "b"]);
  });

  test("профиль не ответил или без пола: рамки нет и повторно не спрашиваем", async() => {
    const { book, asked } = setup(true, { a: undefined });
    book.ring("a"); book.ring("gone");
    await tick();
    expect(book.ring("a")).toBeUndefined();
    expect(book.ring("gone")).toBeUndefined();
    await tick();
    expect(asked.sort()).toEqual(["a", "gone"]);
  });

  test("запросы идут не больше чем по два одновременно", async() => {
    let running = 0, peak = 0;
    const book = new SexBook({
      settings: { data: { game: { sexFrames: true } } } as never,
      loadProfile: async() => { running++; peak = Math.max(peak, running); await tick(); running--; return { user: { sex: 0 } } as PlayerProfile; }
    });
    for(const id of ["1", "2", "3", "4", "5"]) book.ring(id);
    await new Promise(resolve => setTimeout(resolve, 60));
    expect(peak).toBe(2);
    expect(book.ring("5")).toBe(SEX_RING[0]);
  });
});
