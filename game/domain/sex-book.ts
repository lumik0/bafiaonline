import { createSignal } from "@common/ui";
import { Sex } from "./enums";
import type { PlayerProfile } from "./profile";
import type { SettingsStore } from "./settings";

/** рамка вокруг фото по полу: синяя - мужской, красная - женский */
export const SEX_RING: Record<number, string> = {
  [Sex.Male]: "0 0 0 3px #2f6fe0",
  [Sex.Female]: "0 0 0 3px #e5484d"
};

const MAX_KNOWN = 1500;

/**
 * пол игроков по `playerObjectId`: в чате и списках комнаты его нет, поэтому берётся из профиля, по одному запросу на игрока
 * (по два одновременно), только пока в настройках включены рамки по полу; ответ запоминается до конца игры
 */
export class SexBook {
  private known = new Map<string, number | null>();
  private waiting = new Set<string>();
  private running = 0;
  private version: () => number;
  private bump: (value: number) => void;
  private count = 0;

  constructor(private deps: { settings: Pick<SettingsStore, "data">, loadProfile: (playerObjectId: string) => Promise<PlayerProfile | undefined> }, private parallel = 2) {
    [this.version, this.bump] = createSignal(0);
  }

  get enabled() { return !!this.deps.settings.data.game.sexFrames; }

  /** пол игрока, если уже известен; неизвестного ставит в очередь на загрузку */
  get(playerObjectId: string | undefined): number | undefined {
    this.version();
    if(!playerObjectId || !this.enabled) return undefined;
    const sex = this.known.get(playerObjectId);
    if(sex !== undefined) return sex ?? undefined;
    if(!this.waiting.has(playerObjectId)) { this.waiting.add(playerObjectId); queueMicrotask(() => this.pump()); }
    return undefined;
  }

  /** `box-shadow` рамки по полу; `undefined`, пока пол неизвестен или рамки выключены */
  ring(playerObjectId: string | undefined): string | undefined {
    const sex = this.get(playerObjectId);
    return sex === undefined ? undefined : SEX_RING[sex];
  }

  /** пол уже известен (например, из рейтингов), запрос не нужен */
  set(playerObjectId: string, sex: number) {
    this.known.set(playerObjectId, sex);
    this.bump(++this.count);
  }

  private pump() {
    while(this.running < this.parallel) {
      const id = this.waiting.values().next().value as string | undefined;
      if(id === undefined) return;
      this.waiting.delete(id);
      this.running++;
      void this.deps.loadProfile(id).then(profile => profile?.user.sex ?? null, () => null).then(sex => {
        if(this.known.size >= MAX_KNOWN) this.known.clear();
        this.known.set(id, sex);
        this.running--;
        this.bump(++this.count);
        this.pump();
      });
    }
  }
}
