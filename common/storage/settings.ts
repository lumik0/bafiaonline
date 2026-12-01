import { JsonDocument } from "./document";
import type { FileStore } from "./files";

export const SETTINGS_VERSION = 6;

export const defaultGameSettings = (mobile: boolean) => ({
  version: SETTINGS_VERSION,
  debug: false,
  developer: false,
  hideUsername: false,
  /** соревновательный: принимать найденную игру сразу, без нажатия */
  autoAcceptMatch: false,
  /** весь интерфейс с маленькой буквы (ники, сообщения и названия комнат не меняются) */
  lowercase: false,
  /** анимация перехода между экранами, как на Android */
  navAnimation: true,
  /** экономия ресурсов для слабых телефонов: без анимаций украшений ников и рамок, эффектов праздников и переходов между экранами */
  lowPower: false,
  /** личные сообщения, удалённые у себя: по дружбе (`friendshipId`) список ключей сообщений; собеседник их по-прежнему видит */
  hiddenPrivate: {} as Record<string, string[]>,
  /** заглушенные игроки (постоянный `objectId` пользователя, `playerObjectId` в каждой игре новый): их сообщения в чатах не показываются */
  muted: [] as string[],
  /** чёрный список (только официальные комнаты): кто в нём заходит в комнату, того сразу пробуют выгнать; хранится и на сервере Бафии, если игрок согласился */
  blacklist: [] as { userId?: string, playerId?: string, nick: string, at: number }[],
  /** выгонять игроков из чёрного списка автоматически */
  blacklistKick: true,
  /** когда чёрный список менялся на сервере в последний раз (то, что знает это устройство) и есть ли изменения, ещё не ушедшие на сервер */
  blacklistAt: 0,
  blacklistDirty: false,
  /** ники заглушённых (id -> ник на момент заглушки): чтобы в списке настроек было видно, кого заглушил */
  mutedNames: {} as Record<string, string>,
  /** сервер Бафии: только с согласия; `key` - случайный ключ установки, с аккаунтом не связан */
  bafia: {
    enabled: false,
    /** игрока уже спросили (окно при первом заходе) */
    asked: false,
    key: "",
    /** код премиума: по нему премиум возвращается после потери данных сервера */
    code: "",
    /** цвет значка премиума (название из PREMIUM_COLORS) */
    color: "gold",
    /** избранные гифки (новые первыми): номер и название, по названию ищут во вкладке «Избранное» */
    favorites: [] as { id: string, title: string }[],
    /** избранные игроки (ники): уведомление, когда зашли в Бафию */
    watched: [] as string[],
    /** день (число суток с 1970), когда игроку напомнили, что премиум скоро закончится */
    expiryWarned: 0,
    /** какой статус обращения (id -> статус) игрок уже видел: новые ответы и «разобрано» показываются значком на кнопке «Идеи и баги» */
    feedbackSeen: {} as Record<string, string>,
    /** обращения, которые не ушли из-за связи: отправятся сами, когда она появится (не больше пяти) */
    outbox: [] as { kind: string, text: string, notice?: number, direct?: number }[]
  },
  /** пароли комнат, в которые игрок уже входил (id комнаты -> хеш пароля и когда): второй раз пароль не спрашивается, хранится сутки */
  roomPasswords: {} as Record<string, { hash: string, at: number }>,
  /** личные заметки об игроках: постоянный `objectId` пользователя -> текст; хранятся только здесь, сервер их не видит */
  notes: {} as Record<string, string>,
  /** подсказки: `enabled` - показывать ли, `done` - какие игрок уже выполнил (больше не появляются), `shown` - сколько раз показана (если игнорируют, надоедать перестаём) */
  tips: {
    enabled: true,
    done: [] as string[],
    shown: {} as Record<string, number>
  },
  window: {
    zoom: 1
  },
  game: {
    widthPL: 130,
    zoomPL: 1,
    showYouDiedMessage: true,
    saveHistory: true,
    /** опыт: спрашивать заявки в друзья во время игры (`gsfrl`); может сбить подписку, выключено */
    pollRequests: false,
    clearMessages: true,
    showIndexPl: false,
    showIndexPlChat: false,
    /** солнце днём и луна ночью в панели с таймером */
    skyAnimation: true,
    /** играть GIF-аватарки в чате и списках (по умолчанию статичное превью: так легче слабым телефонам) */
    animateChatAvatars: false,
    /** рамка вокруг фото игрока по полу: синяя - мужской, красная - женский (пол берётся из профиля) */
    sexFrames: false,
    barmanEffect: "!"
  },
  /** последние настройки комнаты Бафии (экран создания сам кладёт сюда всё, что выбрано) */
  bafiaRoom: {} as Record<string, unknown>,
  /** сохранённые комнаты (шаблоны экрана создания): отдельно для официальных комнат и для комнат Бафии; пароль хранится вместе с остальным, только на этом устройстве */
  savedRooms: { official: [] as { id: string, name: string, at: number, data: Record<string, unknown> }[], bafia: [] as { id: string, name: string, at: number, data: Record<string, unknown> }[] },
  /** какая сохранённая официальная комната нужна кнопке «Захостить» (id); пусто - последние настройки с экрана создания */
  rehostSaved: "",
  roomCreate: {
    title: "",
    dayTime: 0,
    minPlayers: 5,
    maxPlayers: 8,
    minLevel: 1,
    selectedRoles: [6, 9, 11, 2, 5, 7, 8, 10],
    password: "",
    vip: false
  }
});

export type GameSettings = ReturnType<typeof defaultGameSettings>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value == "object" && value !== null && !Array.isArray(value);

/** сохранённые значения побеждают, недостающие берём из значений по умолчанию */
function mergeDefaults<T>(defaults: T, saved: unknown): T {
  if(!isRecord(defaults) || !isRecord(saved)) return (saved === undefined || typeof saved != typeof defaults ? defaults : saved) as T;

  const result: Record<string, unknown> = { ...saved };
  for(const key of Object.keys(defaults)) result[key] = mergeDefaults(defaults[key], saved[key]);
  return result as T;
}

/** путь зависит от версии игры в старом коде: `${config.path}/settings.json`, по умолчанию `/game` */
export const gameSettings = (files: FileStore, mobile: boolean, path = "/game/settings.json") =>
  new JsonDocument<GameSettings>(files, {
    path,
    defaults: () => defaultGameSettings(mobile),
    migrate: raw => {
      const settings = { ...mergeDefaults(defaultGameSettings(mobile), raw), version: SETTINGS_VERSION };
      // старая версия на телефоне ставила масштаб 0.6 сама (всё мелкое); при переносе возвращаем обычный
      if(mobile && settings.window.zoom == .6) settings.window.zoom = 1;
      return settings;
    }
  });
