// Iskra 2D — типы API для автодополнения (редактор и VS Code).
// Все функции и объекты доступны глобально — импортировать ничего не нужно.

type Color = number | string; // 0xff8800 или "#ff8800"
interface IskraObjects {}
interface IskraNamed {}
interface IskraTags {}
interface IskraScenes {}
interface IskraTemplates {}
interface IskraInputActions {}
interface IskraSounds {}
interface IskraRefs {}
type IskraScriptType<M, Base> = M extends { default: new (...args: any[]) => infer T } ? Base & T : Base;
type IskraScriptBehavior<M> = M extends { default: infer C extends new (...args: any[]) => any }
  ? InstanceType<C> & (C extends { params: infer P } ? P : {}) : Behavior;
type ObjectName = keyof IskraObjects | (string & {});
type SceneName = keyof IskraScenes | (string & {});
type TemplateName = keyof IskraTemplates | (string & {});
type InputActionName = keyof IskraInputActions | (string & {});
type TagName = keyof IskraTags | (string & {});
type Filter = ObjectName | TagName | (new (...a: any[]) => Instance) | undefined;
type IskraMatches<K> = K extends keyof IskraObjects ? IskraObjects[K] : K extends keyof IskraTags ? IskraTags[K] : Instance;
type Point = { x: number; y: number };
type EaseName = "linear" | "inQuad" | "outQuad" | "inOutQuad" | "inCubic" | "outCubic" | "inOutCubic" | "inSine" | "outSine" | "inOutSine" | "inBack" | "outBack" | "outElastic" | "outBounce";

interface TimerHandle { cancel(): void }
/** При завершении await вернёт true, при явном cancel() — false. */
interface TweenPromise extends Promise<boolean> { cancel(): void }
interface TweenOptions { ease?: EaseName | ((t: number) => number); delay?: number; yoyo?: boolean; repeat?: number; onUpdate?: (k: number) => void }

// ------------------------------------------------------------------ behaviors
interface BehaviorBase { enabled: boolean }
interface PlatformBehavior extends BehaviorBase {
  maxSpeed: number; acceleration: number; deceleration: number; jumpStrength: number; gravity: number; maxFallSpeed: number;
  doubleJumps: number; coyoteTime: number; jumpBuffer: number; defaultControls: boolean; variableJump: boolean;
  /** Горизонтальная скорость (px/с) */ vx: number;
  /** Вертикальная скорость (px/с), отрицательная — вверх */ vy: number;
  readonly onFloor: boolean; jumpsLeft: number; readonly isMoving: boolean;
  /** Нажать «влево» в этом кадре (для ИИ и своего управления) */ simulateLeft(): void;
  simulateRight(): void; simulateJump(): void;
  /** Спрыгнуть вниз сквозь JumpThru-платформу */ fallThrough(): void;
}
interface EightDirBehavior extends BehaviorBase {
  maxSpeed: number; acceleration: number; deceleration: number; directions: 8 | 4 | 2; setAngle: boolean; defaultControls: boolean;
  vx: number; vy: number;
  simulateLeft(): void; simulateRight(): void; simulateUp(): void; simulateDown(): void; stop(): void;
}
interface BulletBehavior extends BehaviorBase {
  speed: number; acceleration: number; gravity: number; bounceOffSolids: boolean; setAngle: boolean;
  vx: number; vy: number; distanceTravelled: number;
  /** Направление полёта в градусах */ angleOfMotion: number;
}
interface SineBehavior extends BehaviorBase { movement: number; wave: number; period: number; magnitude: number; phase: number; reset(): void }
interface RotateBehavior extends BehaviorBase { speed: number; acceleration: number }
interface FadeBehavior extends BehaviorBase { fadeIn: number; wait: number; fadeOut: number; destroy: boolean; activeOnStart: boolean; restart(): void }
interface DestroyOutsideBehavior extends BehaviorBase { margin: number }
interface DragDropBehavior extends BehaviorBase { axes: number; readonly isDragging: boolean; drop(): void }
interface PhysicsBehavior extends BehaviorBase {
  bodyType: 0 | 1 | 2; density: number; friction: number; elasticity: number; linearDamping: number; angularDamping: number; fixedRotation: boolean; gravityScale: number;
  vx: number; vy: number; /** °/с */ angularVelocity: number; readonly mass: number;
  /** Импульс = масса × изменение скорости (px/с) */ applyImpulse(x: number, y: number): void;
  applyImpulseAtAngle(angle: number, power: number): void;
  applyForce(x: number, y: number): void; applyTorque(t: number): void; setVelocity(x: number, y: number): void;
}
interface NpcBehavior extends BehaviorBase {
  patrolX: number; patrolY: number; speed: number; radius: number; target: ObjectName | TagName;
}
interface MoveToBehavior extends BehaviorBase {
  speed: number; rotate: boolean; readonly isMoving: boolean;
  moveTo(x: number, y: number): void; moveTo(p: Point): void; addWaypoint(x: number, y: number): void;
  /** Пройти по пути (например, из findPath) */ followPath(points: Point[]): void; stop(): void;
}

// ------------------------------------------------------------------ UI components (Поведения → «UI: …»)
type Rect = { x: number; y: number; width: number; height: number } | { left: number; top: number; right: number; bottom: number };
interface UIContainer {
  /** Объекты внутри */ readonly items: Instance[]; readonly count: number;
  /** Добавить объекты (двигаются вместе с контейнером, обрезаются, уничтожаются вместе с ним) */ add<T extends Instance>(...insts: T[]): T;
  remove(inst: Instance): void;
  /** Убрать все (по умолчанию — уничтожить) */ clear(destroy?: boolean): void;
  /** Пересчитать раскладку и размер содержимого (после изменения размеров объектов) */ refresh(): void;
  on(name: string, fn: (...args: any[]) => void): SignalHandle;
}
interface ScrollViewComponent extends UIContainer {
  direction: "vertical" | "horizontal" | "both"; layout: "none" | "column" | "row" | "grid";
  spacing: number; padding: number; columns: number; align: "start" | "center" | "end";
  inertia: boolean; elastic: boolean; paging: boolean; wheelSpeed: number; scrollbar: boolean; scrollbarColor: string;
  scrollX: number; scrollY: number;
  readonly maxScrollX: number; readonly maxScrollY: number; readonly contentWidth: number; readonly contentHeight: number;
  /** 0..1 */ readonly progress: number;
  /** Палец тянет список (клики внутри в этот момент не срабатывают) */ readonly isDragging: boolean;
  scrollTo(x: number, y: number, sec?: number): void; scrollToTop(sec?: number): void; scrollToBottom(sec?: number): void;
  /** Прокрутить, чтобы объект (или индекс виртуального списка) стал виден */ scrollToItem(item: Instance | number, sec?: number): void;
  readonly page: number; readonly pageCount: number; goToPage(n: number, sec?: number): void; nextPage(sec?: number): void; prevPage(sec?: number): void;
  /** Виртуальный список: существуют только видимые строки, они переиспользуются. data — массив или количество */
  list<T = any>(type: string, data: T[] | number, render: (row: Instance, item: T, index: number) => void, opts?: { size?: number }): this;
  /** Новые данные виртуального списка (позиция прокрутки сохраняется) */ setData(data: any[] | number): void;
  readonly rows: { row: Instance; index: number }[];
}
interface LayoutComponent extends UIContainer { layout: "column" | "row" | "grid"; spacing: number; padding: number; columns: number; align: "start" | "center" | "end" }
interface MaskGroupComponent extends UIContainer { hide: boolean }
interface ButtonComponent {
  /** Действие со страницы «Управление», активное при удержании экранной кнопки. */ inputAction: InputActionName;
  clickAction: "" | "gotoScene" | "toggleMute"; targetScene: string; soundOnText: string; soundOffText: string;
  enabled: boolean; readonly isDown: boolean; readonly isHover: boolean;
  /** Состояние переключателя (toggle) */ checked: boolean;
  toggle: boolean; key: string; sound: string; hoverScale: number; pressScale: number; pressedColor: string; disabledOpacity: number;
  /** Задать размер, от которого считается анимация нажатия */ resize(w: number, h: number): void;
  /** "click", "change" (переключатель), "down", "up" */ on(name: string, fn: (...args: any[]) => void): SignalHandle;
}
interface SliderComponent {
  value: number; min: number; max: number; step: number; vertical: boolean;
  /** 0..1 */ t: number; readonly isDragging: boolean;
  readonly handleObject: Instance | null; readonly fillObject: Instance | null;
  /** Задать значение (с событием "change") */ set(v: number): void;
  /** "change" (value), "release" (value) */ on(name: string, fn: (value: number) => void): SignalHandle;
}
interface ProgressBarComponent { value: number; max: number; direction: "right" | "left" | "up" | "down"; smooth: number; /** 0..1 */ readonly ratio: number; readonly shown: number }
interface JoystickComponent {
  /** -1..1 */ readonly x: number; /** -1..1 */ readonly y: number;
  /** Градусы (0 — вправо, 90 — вниз) */ readonly angle: number; /** 0..1 */ readonly strength: number; readonly active: boolean;
  controls: boolean; deadZone: number; readonly knobObject: Instance | null;
  /** "start", "end" */ on(name: string, fn: () => void): SignalHandle;
}
interface TextInputComponent {
  /** Введённый текст (без подсказки) */ value: string; readonly focused: boolean; placeholder: string; maxLength: number;
  focus(): void; blur(): void;
  /** "input" (на каждую букву), "change" (закончил ввод), "submit" (Enter) */ on(name: string, fn: (value: string) => void): SignalHandle;
}

// ------------------------------------------------------------------ instances
/** Базовый класс всех объектов. Переопределяйте on*-методы в своём классе. */
declare class Instance {
  /** Имя экземпляра, заданное в редакторе (для game.find) */
  name: string;
  readonly refs: Readonly<Partial<IskraRefs>>;
  readonly id: number;
  readonly type: { name: string; kind: string; instances: Set<Instance>; def: any };
  readonly alive: boolean;
  x: number; y: number; width: number; height: number;
  /** Угол в градусах (0 — вправо, 90 — вниз) */ angle: number;
  /** 0..1 */ opacity: number;
  visible: boolean; zIndex: number; flipX: boolean; flipY: boolean;
  /** Слой с сортировкой по Y: сдвиг точки сортировки, px (+ — как будто ниже на экране, т.е. ближе) */
  sortOffset: number;
  /** Становится полупрозрачным, когда закрывает объект с xray (стены, крыши, деревья). У тайлмапов включено по умолчанию */
  occluder: boolean;
  /** Стены/крыши, нарисованные поверх этого объекта, становятся полупрозрачными (герой) */
  xray: boolean;
  /** Участвует ли в столкновениях */ collisions: boolean;
  originX: number; originY: number;
  /** Имя слоя */ layer: string;
  /** Тонировка, например 0xff0000 */ color: number;
  blend: "normal" | "additive" | "multiply";
  /** Масштаб относительно размера по умолчанию */ scale: number;
  readonly bbox: { left: number; top: number; right: number; bottom: number };
  readonly imageWidth: number; readonly imageHeight: number;
  readonly isOnScreen: boolean; readonly isMouseOver: boolean;
  /** Показывать только часть внутри прямоугольника (мировые координаты слоя объекта). null — без обрезки. Прикреплённые (pinTo) объекты обрезаются так же */
  clip: Rect | null;
  /** Показывать только там, где у другого объекта непрозрачные пиксели (круглая аватарка). null — без маски */
  mask: Instance | null;
  /** 9-slice: края картинки в пикселях [левый, верхний, правый, нижний] (или одно число) — углы не растягиваются. null — выкл */
  nineSlice: [number, number, number, number] | number | null;
  /** Масштаб краёв 9-slice */ sliceScale: number;

  // события — переопределяйте
  /** Объект создан */ onCreate?(): void;
  /** Каждый кадр. dt — секунды с прошлого кадра */ onUpdate?(dt: number): void;
  /** Перед уничтожением, в том числе при выходе со сцены для неглобальных объектов. */ onDestroy?(): void;
  /** Начал касаться другого объекта (срабатывает один раз) */ onCollide?(other: Instance): void;
  /** Контакт завершён, включая отключение коллизий или уничтожение второго объекта. */ onCollisionExit?(other: Instance): void;
  /** Клик/тап по объекту */ onClick?(): void;
  onAnimationEnd?(name: string): void;
  /** Платформер: приземлился */ onLanded?(): void;
  /** Платформер: прыгнул */ onJump?(): void;
  /** MoveTo: дошёл до цели */ onArrived?(): void;

  // анимация
  animation: string; frame: number; readonly frameCount: number; animSpeed: number; playing: boolean;
  /** Проиграть анимацию по имени. restart=true — с первого кадра */ play(name?: string, restart?: boolean): this;
  stop(): this;

  destroy(): void;
  /** Учитывает как тип объекта, так и его теги. */
  is<K extends keyof IskraObjects | keyof IskraTags>(what: K): this is this & ((K extends keyof IskraObjects ? IskraObjects[K] : never) | (K extends keyof IskraTags ? IskraTags[K] : never));
  is(what: ObjectName | TagName | Function | Instance): boolean;
  moveToTop(): this; moveToBottom(): this;
  setPosition(x: number, y: number): this; setSize(w: number, h: number): this;
  /** Сдвинуть вперёд по углу */ moveForward(dist: number): this;
  moveAtAngle(angle: number, dist: number): this;
  /** Двигаться к точке не больше чем на step. true — дошёл */
  moveToward(x: number, y: number, step: number): boolean; moveToward(p: Point, step: number): boolean;
  angleTo(x: number, y: number): number; angleTo(p: Point): number;
  distanceTo(x: number, y: number): number; distanceTo(p: Point): number;
  lookAt(x: number, y: number): this; lookAt(p: Point): this;
  rotateToward(angle: number, step: number): this;

  /** Первый пересекающийся объект типа/тега (или null). Можно передать конкретный экземпляр */
  overlaps(what?: Filter | Instance, dx?: number, dy?: number): Instance | null | boolean;
  overlapsAll(what?: Filter, dx?: number, dy?: number): Instance[];
  /** Есть ли Solid со смещением dx, dy */ solidAt(dx?: number, dy?: number): boolean;
  containsPoint(x: number, y: number): boolean;

  /** Мировая позиция точки изображения (задаётся в редакторе) */ point(name: string): Point;
  /** Создать объект в позиции этого объекта (или его точки) */
  spawn<K extends keyof IskraObjects>(type: K, opts?: { point?: string; dx?: number; dy?: number; layer?: string; [k: string]: any }): IskraObjects[K];
  spawn<T extends Instance = Instance>(type: ObjectName, opts?: { point?: string; dx?: number; dy?: number; layer?: string; [k: string]: any }): T;
  /** Прикрепить к другому объекту (двигается вместе с ним) */
  pinTo(target: Instance, opts?: { rotate?: boolean; destroyWithParent?: boolean }): this; unpin(): this;
  /** Мигание */ flash(interval?: number, duration?: number): this;
  /** Анимировать свойства: this.tween({ y: 100, opacity: 0 }, 0.5, "outBack") */
  tween(props: { [k: string]: number }, duration?: number, opts?: TweenOptions | EaseName): TweenPromise;
  /** Таймеры, привязанные к объекту (отменяются при уничтожении) */
  after(sec: number, fn: () => void): TimerHandle; every(sec: number, fn: () => void): TimerHandle; wait(sec: number): Promise<void>;
  has(behavior: string): boolean;

  // сигналы
  /** Подписаться на сигнал этого объекта: enemy.on("died", () => …). Отписка автоматическая, когда подписчик или объект умрёт */
  on(name: string, fn: (...args: any[]) => void): SignalHandle;
  once(name: string, fn: (...args: any[]) => void): SignalHandle;
  /** Отправить сигнал: подписчикам этого объекта и глобально как "Тип/имя" и "Тег/имя" */
  emit(name: string, ...args: any[]): number;

  // состояния
  /** Текущее состояние. this.state = "chase" вызовет exit_<старое>(), enter_chase(), затем каждый кадр update_chase(dt) */
  state: string;
  /** Секунд в текущем состоянии */ readonly stateTime: number;
  onStateChange?(from: string, to: string): void;

  readonly solid?: BehaviorBase; readonly jumpThru?: BehaviorBase;
  readonly platform: PlatformBehavior; readonly eightDir: EightDirBehavior; readonly bullet: BulletBehavior; readonly sine: SineBehavior;
  readonly rotate: RotateBehavior; readonly fade: FadeBehavior; readonly wrap: BehaviorBase; readonly boundToLayout: BehaviorBase;
  readonly npc: NpcBehavior;
  readonly destroyOutside: DestroyOutsideBehavior; readonly dragDrop: DragDropBehavior; readonly physics: PhysicsBehavior; readonly moveTo: MoveToBehavior;
  readonly scroll: ScrollViewComponent; readonly layout: LayoutComponent; readonly maskGroup: MaskGroupComponent; readonly button: ButtonComponent;
  readonly slider: SliderComponent; readonly progress: ProgressBarComponent; readonly joystick: JoystickComponent; readonly textInput: TextInputComponent;
  [key: string]: any; // переменные экземпляра
}
declare const GameObject: typeof Instance;
declare class Sprite extends Instance {}
// The editor augments this interface with keys from the current project.
interface IskraTranslationKeys {}
type TranslationKey = keyof IskraTranslationKeys | (string & {});

declare class Text extends Instance {
  /** Привязать надпись к переводу. Присваивание text снимает привязку. */
  setLocalizedText(key: TranslationKey, params?: Record<string, string | number>, fallback?: string): void;
  text: string; fontSize: number; font: string; textColor: string | number; outline: number; outlineColor: string | number;
  align: "left" | "center" | "right"; valign: "top" | "middle" | "bottom"; bold: boolean; italic: boolean; lineHeight: number;
  readonly textWidth: number; readonly textHeight: number;
}
declare class TiledBackground extends Instance { /** Смещение текстуры (прокрутка) */ offsetX: number; offsetY: number }
declare class Tilemap extends Instance {
  readonly cols: number; readonly rows: number; readonly tileWidth: number; readonly tileHeight: number;
  /** -1 — пусто */ getTile(col: number, row: number): number; setTile(col: number, row: number, tile: number): void;
  tileAt(x: number, y: number): number; setTileAt(x: number, y: number, tile: number): void;
  /** Ромбовидная (изометрическая) сетка */ readonly isIsometric: boolean;
  /** Высота картинки тайла (больше tileHeight у стен) */ readonly tileImageHeight: number;
  /** Мировая точка → клетка (учитывает изометрию) */ toCell(x: number, y: number): { col: number; row: number };
  /** Центр клетки в мировых координатах */ cellToWorld(col: number, row: number): Point;
  /** Контур клетки: 4 точки (ромб в изометрии) */ cellPolygon(col: number, row: number): Point[];
  /** Клетка под мышью или null */ cellAtMouse(): { col: number; row: number } | null;
  inBounds(col: number, row: number): boolean;
  loadTiles(cols: number, rows: number, data: number[]): void; getTiles(): number[];
}
declare class Particles extends Instance {
  emitting: boolean; readonly particleCount: number; burst(n?: number): void;
  rate: number; lifeMin: number; lifeMax: number; speedMin: number; speedMax: number; spread: number; gravity: number; drag: number;
  sizeStart: number; sizeEnd: number; alphaStart: number; alphaEnd: number; colorStart: Color; colorEnd: Color; rotationSpeed: number;
  duration: number; destroyWhenDone: boolean; additive: boolean; maxParticles: number;
}
/** Скелетная анимация из Spine Animator: export default class Hero extends Skeleton { … } */
declare class Skeleton extends Instance {
  /** Имена анимаций скелета */ readonly animations: string[];
  /** Текущая анимация */ animation: string;
  /** Запустить анимацию. loop=false — один раз (потом onAnimationEnd). Повторный вызов той же анимации ничего не делает (если не restart) */
  play(name?: string, loop?: boolean, restart?: boolean): this;
  stop(): this;
  playing: boolean;
  /** Скорость анимации (1 — обычная) */ animSpeed: number;
  readonly frame: number; readonly animationTime: number;
  /** Объект проигрывателя spine-animator (для продвинутых случаев) */ readonly skeleton: any;
}
/** Скрипт сцены: export default class extends Scene { onStart() {} onUpdate(dt) {} onEnd() {} } */
declare class Scene {
  readonly name: string;
  onStart?(): void; onUpdate?(dt: number): void; onEnd?(): void;
  state: string; readonly stateTime: number;
  on(name: string, fn: (...args: any[]) => void): SignalHandle; emit(name: string, ...args: any[]): number;
  after(sec: number, fn: () => void): TimerHandle; every(sec: number, fn: () => void): TimerHandle; wait(sec: number): Promise<void>;
}

interface SignalHandle { off(): void }

/**
 * Своё поведение (компонент) — логика, которую можно повесить на любые объекты в редакторе.
 * Файл scripts/behaviors/Health.js:
 *   export default class Health extends Behavior { static params = { max: 3 }; damage(n) { … } }
 * В объекте: this.health.damage(1)
 */
declare class Behavior {
  /** Параметры по умолчанию — редактируются в инспекторе объекта */ static params?: { [k: string]: number | string | boolean };
  /** Объект, к которому прикреплено поведение */ readonly object: Instance;
  readonly alive: boolean;
  onCreate?(): void; onUpdate?(dt: number): void; onDestroy?(): void; onCollide?(other: Instance): void; onClick?(): void;
  onCollisionExit?(other: Instance): void;
  onAnimationEnd?(name: string): void; onLanded?(): void; onJump?(): void; onArrived?(): void; onStateChange?(from: string, to: string): void;
  /** Сигнал от имени объекта */ emit(name: string, ...args: any[]): number;
  on(name: string, fn: (...args: any[]) => void): SignalHandle;
  once(name: string, fn: (...args: any[]) => void): SignalHandle;
  after(sec: number, fn: () => void): TimerHandle; every(sec: number, fn: () => void): TimerHandle; wait(sec: number): Promise<void>;
  tween(props: { [k: string]: number }, duration?: number, opts?: TweenOptions | EaseName): TweenPromise;
  state: string; readonly stateTime: number;
  [key: string]: any;
}

/** Подписаться на глобальный сигнал. on("Enemy/died", (enemy) => …) — сигнал died от любого Enemy (или тега) */
declare function on(name: string, fn: (...args: any[]) => void): SignalHandle;
declare function once(name: string, fn: (...args: any[]) => void): SignalHandle;
/** Отправить глобальный сигнал всем подписчикам */ declare function emit(name: string, ...args: any[]): number;
declare function off(name: string, fn?: Function): void;

// ------------------------------------------------------------------ globals
/** Создать объект: spawn("Enemy", 100, 200, { layer: "Main", angle: 45 }) */
declare function spawn<K extends keyof IskraObjects>(type: K, x?: number, y?: number, opts?: { layer?: string; [k: string]: any }): IskraObjects[K];
declare function spawn<T extends Instance = Instance>(type: ObjectName | (new () => T), x?: number, y?: number, opts?: { layer?: string; [k: string]: any }): T;
/** Подождать (игровое время): await wait(1) */ declare function wait(sec: number): Promise<void>;
declare function after(sec: number, fn: () => void): TimerHandle;
declare function every(sec: number, fn: () => void): TimerHandle;
/** Первая попытка доступна сразу. Успех запускает интервал в секундах игрового времени. */
declare function cooldown(seconds: number): { tryUse(): boolean };
/** Анимировать числовые свойства любого объекта */
declare function tween(target: object, props: { [k: string]: number }, duration?: number, opts?: TweenOptions | EaseName): TweenPromise;
declare const Ease: { [K in EaseName]: (t: number) => number };

declare const game: {
  /** Глобальные переменные, живут между сценами */ vars: { [k: string]: any };
  readonly scene: string; readonly sceneScript: Scene | null;
  /** Размер экрана (логический) */ readonly width: number; readonly height: number;
  /** Размер сцены */ readonly layoutWidth: number; readonly layoutHeight: number;
  readonly time: number; readonly dt: number; readonly fps: number;
  timeScale: number; paused: boolean;
  /** Показать коллизии (в превью также F2; F3 — статистика) */ debug: boolean;
  /** Перейти на сцену (в конце кадра) */ goto(scene: SceneName): void;
  restart(): void;
  all<K extends keyof IskraObjects | keyof IskraTags>(filter: K): IskraMatches<K>[];
  all<T extends Instance = Instance>(filter?: Filter): T[];
  first<K extends keyof IskraObjects | keyof IskraTags>(filter: K): IskraMatches<K> | null;
  first<T extends Instance = Instance>(filter?: Filter): T | null;
  count(filter?: Filter): number;
  /** Найти экземпляр по имени из редактора */ find<K extends keyof IskraNamed>(name: K): IskraNamed[K] | null;
  find<T extends Instance = Instance>(name: keyof IskraNamed | (string & {})): T | null;
  at(x: number, y: number, filter?: Filter): Instance[];
  inRect(x1: number, y1: number, x2: number, y2: number, filter?: Filter): Instance[];
  inCircle(x: number, y: number, r: number, filter?: Filter): Instance[];
  nearest<K extends keyof IskraObjects | keyof IskraTags>(x: number, y: number, filter: K): IskraMatches<K> | null;
  nearest<T extends Instance = Instance>(x: number, y: number, filter?: Filter): T | null;
  spawn: typeof spawn;
  /** Создать группу в координатах первого объекта. Возвращает экземпляры в порядке шаблона. */
  spawnTemplate(name: TemplateName, x: number, y: number): Instance[];
  setBackground(color: Color): void;
  layer(name: string): { visible: boolean; opacity: number; parallaxX: number; parallaxY: number; /** Сортировка по Y: кто ниже на экране — тот впереди */ ySort: boolean };
  readonly project: any;
};

type KeyName = "left" | "right" | "up" | "down" | "space" | "enter" | "escape" | "shift" | "ctrl" | "alt" | "tab" | "backspace" | "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k" | "l" | "m" | "n" | "o" | "p" | "q" | "r" | "s" | "t" | "u" | "v" | "w" | "x" | "y" | "z" | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | (string & {});
type PadButton = "a" | "b" | "x" | "y" | "lb" | "rb" | "lt" | "rt" | "back" | "start" | "ls" | "rs" | "up" | "down" | "left" | "right";
interface Gamepad_ { readonly connected: boolean; down(b: PadButton): boolean; pressed(b: PadButton): boolean; released(b: PadButton): boolean; axis(a: "leftX" | "leftY" | "rightX" | "rightY"): number }
declare const input: {
  /** Клавиша зажата: input.down("left"), input.down("a"), input.down("KeyA") */ down(key: KeyName): boolean;
  /** Нажата в этом кадре */ pressed(key: KeyName): boolean;
  released(key: KeyName): boolean;
  /** Активна хотя бы одна привязка действия. */ actionDown(name: InputActionName): boolean;
  /** В этом кадре действие начало или закончило удерживаться. */
  actionPressed(name: InputActionName): boolean; actionReleased(name: InputActionName): boolean;
  readonly anyPressed: boolean;
  /** -1..1: стрелки/WASD/стик */ readonly axisX: number; readonly axisY: number;
  mouse: {
    /** Позиция в мире (на основном слое) */ readonly x: number; readonly y: number;
    readonly screenX: number; readonly screenY: number;
    on(layer: string): Point;
    /** 0 — левая, 1 — средняя, 2 — правая */ down(button?: number): boolean; pressed(button?: number): boolean; released(button?: number): boolean;
    readonly wheel: number;
    over<T extends Instance = Instance>(filter?: Filter): T | null;
  };
  readonly touches: { id: number; x: number; y: number; screenX: number; screenY: number }[];
  /** Все пальцы и зажатая левая кнопка мыши в этом кадре (мультитач) */
  readonly pointers: { id: number; x: number; y: number; screenX: number; screenY: number; pressed: boolean; released: boolean; mouse: boolean }[];
  gamepad: Gamepad_; gamepads: Gamepad_[];
};

interface SoundHandle { stop(): void; volume: number; rate: number; fade(to: number, sec?: number): void }
declare const audio: {
  /** Звук: audio.play("jump", { volume: 0.5, rate: 1.2 }) */ play(name: string, opts?: { volume?: number; loop?: boolean; rate?: number; pan?: number }): SoundHandle | null;
  /** Фоновая музыка (по кругу) */ music(name: string, opts?: { volume?: number; fade?: number }): SoundHandle | null;
  stopMusic(fade?: number): void; stopAll(): void;
  volume: number; musicVolume: number; muted: boolean;
  /** Звук сейчас заглушён по любой причине (реклама, настройки площадки, вкладка скрыта, muted) */ readonly silenced: boolean;
};

/** Изометрия без тайлмапа: сетка (gx, gy) → экран x = (gx − gy)·w/2, y = (gx + gy)·h/2 */
declare const iso: {
  tileWidth: number; tileHeight: number;
  toScreen(gx: number, gy: number, w?: number, h?: number): Point;
  toGrid(x: number, y: number, w?: number, h?: number): Point;
  /** Направление вектора: "E" | "SE" | "S" | "SW" | "W" | "NW" | "N" | "NE" (для выбора анимации ходьбы) */
  dir8(dx: number, dy: number): "E" | "SE" | "S" | "SW" | "W" | "NW" | "N" | "NE" | null;
  dir8Index(dx: number, dy: number): number;
  /** Непрозрачность стен/крыш, закрывающих объект с xray (0..1, по умолчанию 0.35) */
  fadeAlpha: number;
};
interface PlatformProduct {
  id: string; title: string; description: string; imageURI: string;
  price: string; priceValue: string; priceCurrencyCode: string;
  getPriceCurrencyImage(size?: "small" | "medium" | "svg"): string;
}
interface PlatformPurchase { productID: string; purchaseToken: string; developerPayload?: string }
interface LeaderboardEntry {
  rank: number; score: number; extraData: string;
  player: {
    publicName: string; uniqueID: string;
    getAvatarSrc(size?: "small" | "medium" | "large"): string;
    getAvatarSrcSet(size?: "small" | "medium" | "large"): string;
  };
}
interface LeaderboardEntries {
  entries: LeaderboardEntry[]; userRank: number; ranges: { start: number; size: number }[];
  leaderboard: {
    name: string; appID: string; default: boolean; title: Record<string, string>;
    description: {
      invert_sort_order: boolean; sort_order: string;
      score_format: { type: "numeric" | "time"; options: { decimal_offset: number } };
    };
  };
}
/** Площадка выбирается при сборке в меню «Экспорт» или настройках проекта. */
declare const platform: {
  readonly name: "poki" | "crazygames" | "yandex" | "web";
  readonly isPoki: boolean; readonly isCrazyGames: boolean; readonly isYandex: boolean;
  /** В превью редактора реклама симулируется */ readonly simulated: boolean;
  /** SDK инициализирован */ readonly ready: Promise<void>;
  readonly adPlaying: boolean; readonly gameplayActive: boolean;
  /** Игрок начал играть (старт уровня, продолжение после паузы/меню, воскрешение) */ gameplayStart(): void;
  /** Игра остановлена (пауза, меню, конец уровня, экран смерти) */ gameplayStop(): void;
  /** Момент радости (CrazyGames: прошёл уровень, рекорд) */ happyTime(): void;
  /** Межстраничная реклама в естественной паузе. Площадка сама решает, показать ли её. → true, если показана */ showAd(): Promise<boolean>;
  /** Реклама за награду. → true, если досмотрел (дайте награду). size — только Poki */ showRewardedAd(size?: "small" | "medium" | "large"): Promise<boolean>;
  hasAdblock(): Promise<boolean>;
  /** Язык игрока: "ru", "en", … */ readonly language: string;
  readonly device: "desktop" | "mobile" | "tablet" | "tv"; readonly isMobile: boolean;
  /** Профиль игрока на CrazyGames и Яндекс Играх. У гостя вернётся null. */ getUser(): Promise<{ name: string; avatar: string } | null>;
  /** Открыть вход по нажатию кнопки игроком. */ login(): Promise<{ name: string; avatar: string } | null>;
  /** Покупки в Яндекс Играх. Отмена покупки и недоступность сервиса отклоняют Promise. */
  readonly payments: {
    getCatalog(): Promise<PlatformProduct[]>;
    purchase(id: string): Promise<PlatformPurchase>;
    getPurchases(): Promise<PlatformPurchase[]>;
    /** Подтвердить расходуемую покупку после сохранения награды и её токена. */
    consumePurchase(token: string): Promise<void>;
  };
  readonly leaderboards: {
    /** Вернёт false, если запись недоступна, например у гостя. */
    setScore(name: string, score: number, extraData?: string): Promise<boolean>;
    getEntries(name: string, options?: { quantityTop?: number; includeUser?: boolean; quantityAround?: number }): Promise<LeaderboardEntries>;
    getPlayerEntry(name: string): Promise<LeaderboardEntry | null>;
  };
  /** Ссылка на игру с параметрами (Poki shareableURL / CrazyGames inviteLink) */ shareURL(params?: { [k: string]: string | number }): Promise<string>;
  /** Параметр из ссылки, по которой открыли игру */ urlParam(name: string): string | null;
  /** Исходный SDK площадки, в Яндекс Играх — объект ysdk. */ readonly sdk: any;
};

/** UI-помощники */
declare const ui: {
  /** Палец/мышь над UI-элементом (кнопка, список, джойстик…) — чтобы тап по интерфейсу не стрелял в игре */ isPointerOverUI(): boolean;
  /** Список прокрутки, в котором находится объект */ scrollOf(inst: Instance): ScrollViewComponent | null;
  /** Сейчас вводят текст в поле ввода */ readonly typing: boolean;
};

declare const camera: {
  x: number; y: number; zoom: number; angle: number;
  /** Не выходить за границы сцены (по умолчанию true) */ clamp: boolean;
  /** Следовать за объектом. smooth: 0 — жёстко, 5..15 — плавно */ follow(inst: Instance | null, smooth?: number): void;
  stopFollow(): void;
  lookAt(x: number, y: number): void; lookAt(p: Point): void;
  shake(intensity?: number, duration?: number): void;
  toWorld(screenX: number, screenY: number, layer?: string): Point;
  toScreen(x: number, y: number, layer?: string): Point;
  viewRect(layer?: string): { left: number; top: number; right: number; bottom: number };
};

interface DrawOpts { alpha?: number; layer?: string; /** рисовать в экранных координатах */ screen?: boolean; outline?: boolean; thickness?: number; angle?: number }
/** Рисование на один кадр (вызывайте в onUpdate) */
declare const draw: {
  rect(x: number, y: number, w: number, h: number, color?: Color, opts?: DrawOpts): void;
  circle(x: number, y: number, r: number, color?: Color, opts?: DrawOpts): void;
  line(x1: number, y1: number, x2: number, y2: number, color?: Color, opts?: DrawOpts): void;
  image(name: string, x: number, y: number, opts?: DrawOpts & { width?: number; height?: number }): void;
};

/** Переводы из настроек проекта. Смена языка отправляет сигнал localeChanged. */
declare const i18n: {
  readonly locale: string; readonly locales: string[];
  t(key: TranslationKey, params?: Record<string, string | number>): string;
  setLocale(locale: string): boolean;
};

/** Сохранения (localStorage) */
declare const storage: {
  save(key: string, value: any): void; load<T = any>(key: string, fallback?: T): T;
  remove(key: string): void; has(key: string): boolean;
  /** Дождаться записи накопленных изменений. В Яндекс Играх ждёт ответа облачного хранилища. */
  flush(): Promise<void>;
};

interface Joint { id: number; remove(): void }
declare const physics: {
  /** px/с² */ gravity: number; gravityX: number;
  /** Шарнир: объекты вращаются вокруг точки. b = null — прикрепить к миру */ revolute(a: Instance, b: Instance | null, x?: number, y?: number): Joint;
  /** Жёсткий стержень */ distance(a: Instance, b: Instance | null, opts?: { ax?: number; ay?: number; bx?: number; by?: number; length?: number }): Joint;
  /** Верёвка (ограничение длины) */ rope(a: Instance, b: Instance | null, length?: number, opts?: { ax?: number; ay?: number; bx?: number; by?: number }): Joint;
};

/** random(10) → 0..10, random(5, 10) → 5..10 */ declare function random(a?: number, b?: number): number;
/** Целое от a до b включительно */ declare function randomInt(a: number, b: number): number;
declare function choose<T>(...items: T[]): T; declare function choose<T>(items: T[]): T;
/** true с вероятностью p (0..1) */ declare function chance(p: number): boolean;
declare function lerp(a: number, b: number, t: number): number;
declare function clamp(v: number, min: number, max: number): number;
declare function distance(x1: number, y1: number, x2: number, y2: number): number;
/** Угол в градусах от (x1,y1) к (x2,y2) */ declare function angle(x1: number, y1: number, x2: number, y2: number): number;
declare function dirX(angleDeg: number): number; declare function dirY(angleDeg: number): number;
/** Луч против Solid-объектов (или типа/тега) */
declare function raycast(x1: number, y1: number, x2: number, y2: number, filter?: Filter | "solid"): { hit: boolean; x: number; y: number; normalX: number; normalY: number; instance: Instance | null; distance: number };
/** Путь в обход Solid (A* по сетке) */ declare function findPath(x1: number, y1: number, x2: number, y2: number, opts?: { cellSize?: number; refresh?: boolean }): Point[];
declare function log(...args: any[]): void;
declare function parseColor(c: Color): number;

interface NetPlayer { readonly id: string; readonly connected: boolean }
type NetStatus = "connecting" | "connected" | "reconnecting" | "closed";
interface NetEvents {
  state: [state: Readonly<Record<string, any>>];
  status: [status: NetStatus];
  join: [id: string];
  leave: [id: string];
  presence: [id: string, connected: boolean];
  command: [sender: string, name: string, data: any];
  message: [name: string, data: any];
}
/** Сетевая сессия. Комната и подписки сохраняются при смене сцены и переподключении. */
interface NetRoom {
  /** Код для входа через net.join(code). */
  readonly code: string;
  /** ID текущего игрока, по которому ему можно отправить личное сообщение. */
  readonly id: string;
  /** true у игрока, который рассчитывает мир в режиме «Ведущий игрок». */
  readonly isHost: boolean;
  readonly status: NetStatus;
  readonly players: readonly NetPlayer[];
  readonly state: Readonly<Record<string, any>>;
  /** Подписывается на событие комнаты. Возвращённая функция снимает подписку. */
  on<K extends keyof NetEvents>(event: K, listener: (...args: NetEvents[K]) => void): () => void;
  /** Ведущий получает команду по имени. playerId назначает сервер. Возвращает функцию отписки. */
  onCommand(name: string, listener: (playerId: string, data: any) => void): () => void;
  /** Получает данные личного сообщения от ведущего или сервера. Ранние сообщения с этим именем выдаются при подписке. Возвращает функцию отписки. */
  onMessage(name: string, listener: (data: any) => void): () => void;
  /** Отправляет команду ведущему или серверным правилам. При отсутствии соединения возвращает false. */
  send(name: string, data?: unknown): boolean;
  /** Ведущий отправляет подключённому игроку личное сообщение для onMessage. При переподключении отправка пропускается. */
  sendTo(id: string, name: string, data?: unknown): void;
  /** Ведущий изменяет общее JSON-состояние. Ключ collection/id обозначает объект коллекции. */
  set(key: string, value: unknown): void;
  /** Ведущий удаляет ключ из общего состояния. */
  remove(key: string): void;
  /** Ведущий публикует поля экземпляра (по умолчанию x, y, angle). Публикация завершается при вызове возвращённой функции, уничтожении объекта или смене сцены. */
  publish(collection: string, id: string, instance: Instance, fields?: string[]): () => void;
  /** Создаёт копии объектов коллекции. Укажите те же поля, что в publish (по умолчанию x, y, angle). smooth сглаживает x и y и включён по умолчанию. Смена сцены или вызов возвращённой функции удаляет копии. */
  bind(collection: string, type: ObjectName, options?: { fields?: string[]; smooth?: boolean; layer?: string }): () => void;
  /** Выходит из комнаты и снимает её подписки. Выход ведущего завершает матч. */
  leave(): void;
}
declare const net: {
  readonly mode: "host" | "server";
  readonly room: NetRoom | null;
  /** Создаёт комнату. Передайте другим игрокам её code для входа. */
  create(): Promise<NetRoom>;
  /** Подключается к комнате по коду приглашения. */
  join(code: string): Promise<NetRoom>;
  /** Входит в доступную комнату или создаёт новую. */
  match(): Promise<NetRoom>;
  /** Показывает встроенную форму создания, поиска и входа в комнату. */
  lobby(): Promise<NetRoom>;
};

/** Контекст отдельного экземпляра server/rules.mjs. */
interface NetServerRoom {
  /** Публикует JSON-значение для всех игроков в room.state[key]. */
  set(key: string, value: unknown): void;
  /** Удаляет ключ из общего состояния. */
  remove(key: string): void;
  /** Отправляет личное сообщение подключённому игроку. В игре подпишитесь через room.onMessage(name, callback). */
  sendTo(playerId: string, name: string, data?: unknown): void;
  readonly clock: {
    setTimeout(callback: () => void, milliseconds: number): { clear(): void };
    setInterval(callback: () => void, milliseconds: number): { clear(): void };
  };
}

/** Обработчики, которые возвращает функция rules(room) в server/rules.mjs. */
interface NetServerRules {
  /** Игрок вошёл в комнату. */
  join?(playerId: string): void;
  /** Игрок восстановил соединение с прежним ID. */
  resume?(playerId: string): void;
  /** Игрок вышел или истёк срок переподключения. */
  leave?(playerId: string): void;
  /** Игрок вызвал room.send(name, data). Проверьте данные и право игрока на действие. */
  command?(playerId: string, name: string, data: any): void;
}
