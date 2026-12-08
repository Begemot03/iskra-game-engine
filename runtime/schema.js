// Shared schema: object kinds, behaviors and their parameters.
// Used by the runtime (to talk to the Rust engine) and by the editor (to build forms).

export const KINDS = { sprite: 0, text: 1, tiled: 2, tilemap: 3, particles: 4, skeleton: 5 };
export const GAMEPAD_BUTTONS = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, select: 8, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
export const KIND_TITLES = { sprite: "Спрайт", text: "Текст", tiled: "Плиточный фон", tilemap: "Тайлмап", particles: "Частицы", skeleton: "Скелет" };

// p(index, default, label, extra)
const p = (i, def, label, extra = {}) => ({ i, def, label, ...extra });
const bool = (i, def, label) => p(i, def, label, { type: "bool" });
const sel = (i, def, label, options) => p(i, def, label, { type: "select", options });

/**
 * Behaviors. `params` are editable in the editor and readable/writable from scripts.
 * `state` are runtime-only properties. `actions` map method names to engine action ids.
 */
export const BEHAVIORS = {
  npc: {
    prop: "npc", title: "Патруль и погоня", section: "Движение", alias: "NPC: патруль и погоня", desc: "Патрулирует между точками и преследует ближайшую цель в радиусе.",
    params: {
      patrolX: { def: 128, label: "Смещение патруля X" }, patrolY: { def: 0, label: "Смещение патруля Y" },
      speed: { def: 96, label: "Скорость (px/с)" }, radius: { def: 192, label: "Радиус обнаружения" },
      target: { def: "", label: "Тип или тег цели", type: "target" },
    }, state: {}, actions: {},
  },
  solid: { id: 0, prop: "solid", title: "Твёрдое препятствие", section: "Столкновения и физика", alias: "Solid (твёрдое)", desc: "Создаёт стену или пол для движущихся объектов.", params: {}, state: {}, actions: {} },
  jumpthru: { id: 1, prop: "jumpThru", title: "Односторонняя платформа", section: "Столкновения и физика", alias: "JumpThru (платформа-сквозная)", desc: "Можно запрыгнуть снизу и стоять сверху.", params: {}, state: {}, actions: {} },
  platform: {
    id: 2, prop: "platform", title: "Платформер", section: "Движение", desc: "Бег, прыжки, гравитация, склоны, движущиеся платформы. По умолчанию: стрелки/WASD + пробел.",
    params: {
      maxSpeed: p(0, 330, "Макс. скорость"),
      acceleration: p(1, 1500, "Ускорение"),
      deceleration: p(2, 1500, "Торможение"),
      jumpStrength: p(3, 650, "Сила прыжка"),
      gravity: p(4, 1500, "Гравитация"),
      maxFallSpeed: p(5, 1000, "Макс. скорость падения"),
      doubleJumps: p(6, 0, "Доп. прыжков в воздухе"),
      coyoteTime: p(7, 0.08, "Койот-тайм (сек)"),
      jumpBuffer: p(8, 0.1, "Буфер прыжка (сек)"),
      defaultControls: bool(9, true, "Управление по умолчанию"),
      variableJump: bool(10, true, "Высота прыжка зависит от нажатия"),
    },
    state: { vx: p(12), vy: p(13), onFloor: p(14, 0, "", { type: "bool", ro: true }), jumpsLeft: p(15), isMoving: p(26, 0, "", { type: "bool", ro: true }) },
    actions: { simulateLeft: 0, simulateRight: 1, simulateJump: 2, fallThrough: 3 },
  },
  eightdir: {
    id: 3, prop: "eightDir", title: "8 направлений", section: "Движение", desc: "Движение в игре с видом сверху. По умолчанию: стрелки/WASD.",
    params: {
      maxSpeed: p(0, 200, "Макс. скорость"),
      acceleration: p(1, 600, "Ускорение"),
      deceleration: p(2, 500, "Торможение"),
      directions: sel(3, 8, "Направления", { 8: "8 направлений", 4: "4 направления", 2: "Только влево-вправо" }),
      setAngle: bool(4, false, "Поворачивать по движению"),
      defaultControls: bool(5, true, "Управление по умолчанию"),
    },
    state: { vx: p(12), vy: p(13) },
    actions: { simulateLeft: 0, simulateRight: 1, simulateUp: 2, simulateDown: 3, stop: 4 },
  },
  bullet: {
    id: 4, prop: "bullet", title: "Пуля", section: "Движение", desc: "Летит в направлении угла объекта.",
    params: {
      speed: p(0, 400, "Скорость"),
      acceleration: p(1, 0, "Ускорение"),
      gravity: p(2, 0, "Гравитация"),
      bounceOffSolids: bool(3, false, "Отскакивать от препятствий"),
      setAngle: bool(4, true, "Поворачивать по движению"),
    },
    state: { vx: p(12), vy: p(13), distanceTravelled: p(15), angleOfMotion: p(16, 0, "", { deg: true }) },
    actions: {},
  },
  sine: {
    id: 5, prop: "sine", title: "Колебания", section: "Эффекты и границы сцены", alias: "Синус", desc: "Колебания позиции, размера, угла или прозрачности.",
    params: {
      movement: sel(0, 0, "Что колеблется", { 0: "Горизонталь", 1: "Вертикаль", 2: "Вперёд-назад", 3: "Ширина", 4: "Высота", 5: "Размер", 6: "Угол", 7: "Прозрачность" }),
      wave: sel(1, 0, "Волна", { 0: "Синус", 1: "Треугольник", 2: "Пила", 3: "Обратная пила", 4: "Меандр" }),
      period: p(2, 4, "Период (сек)"),
      magnitude: p(3, 50, "Амплитуда"),
      phase: p(4, 0, "Сдвиг фазы (0..1)"),
    },
    state: {},
    actions: { reset: 0 },
  },
  rotate: { id: 6, prop: "rotate", title: "Вращение", section: "Движение", desc: "Постоянно вращает объект.", params: { speed: p(0, 180, "Скорость (°/сек)"), acceleration: p(1, 0, "Ускорение") }, state: {}, actions: {} },
  fade: {
    id: 7, prop: "fade", title: "Затухание", section: "Эффекты и границы сцены", desc: "Появление, ожидание, исчезновение и уничтожение.",
    params: {
      fadeIn: p(0, 0, "Появление (сек)"),
      wait: p(1, 1, "Ожидание (сек)"),
      fadeOut: p(2, 1, "Исчезание (сек)"),
      destroy: bool(3, true, "Уничтожить в конце"),
      activeOnStart: bool(4, true, "Запуск сразу"),
    },
    state: {},
    actions: { restart: 0 },
  },
  wrap: { id: 8, prop: "wrap", title: "Переход через край", section: "Эффекты и границы сцены", alias: "Wrap (через край)", desc: "Уходя за край сцены, появляется с другой стороны.", params: {}, state: {}, actions: {} },
  bound: { id: 9, prop: "boundToLayout", title: "Не выходить за сцену", section: "Эффекты и границы сцены", desc: "Не даёт объекту покинуть границы сцены.", params: {}, state: {}, actions: {} },
  destroyoutside: { id: 10, prop: "destroyOutside", title: "Уничтожать за сценой", section: "Эффекты и границы сцены", desc: "Уничтожает объект, когда он улетел за границы сцены.", params: { margin: p(0, 100, "Отступ") }, state: {}, actions: {} },
  dragdrop: {
    id: 11, prop: "dragDrop", title: "Перетаскивание", section: "Движение", desc: "Можно таскать мышью/пальцем.",
    params: { axes: sel(0, 0, "Оси", { 0: "Обе", 1: "Только X", 2: "Только Y" }) },
    state: { isDragging: p(12, 0, "", { type: "bool", ro: true }) },
    actions: { drop: 0 },
  },
  physics: {
    id: 12, prop: "physics", title: "Физика", section: "Столкновения и физика", desc: "Твёрдое тело: гравитация, столкновения, трение, упругость. Сталкивается с твёрдыми препятствиями и тайлмапами.",
    params: {
      bodyType: sel(0, 0, "Тип тела", { 0: "Динамическое", 1: "Статическое", 2: "Кинематическое" }),
      density: p(1, 1, "Плотность"),
      friction: p(2, 0.5, "Трение"),
      elasticity: p(3, 0.2, "Упругость"),
      linearDamping: p(4, 0, "Линейное затухание"),
      angularDamping: p(5, 0.05, "Угловое затухание"),
      fixedRotation: bool(6, false, "Без вращения"),
      gravityScale: p(7, 1, "Множитель гравитации"),
    },
    state: { vx: p(12), vy: p(13), angularVelocity: p(14), mass: p(15, 0, "", { ro: true }) },
    actions: { _impulse: 0, _force: 1, _velocity: 2, _angular: 3, _torque: 4 },
  },
  moveto: {
    id: 13, prop: "moveTo", title: "Движение к точке", section: "Движение", alias: "Move To (движение к точке)", desc: "Ведёт объект к цели или по заданному пути.",
    params: { speed: p(0, 200, "Скорость"), rotate: bool(1, false, "Поворачивать к цели") },
    state: { isMoving: p(12, 0, "", { type: "bool", ro: true }) },
    actions: { _moveTo: 0, _addWaypoint: 1, stop: 2 },
  },
};

export const PARTICLE_PARAMS = {
  rate: p(0, 30, "Частиц в секунду"),
  lifeMin: p(1, 0.5, "Жизнь мин (сек)"),
  lifeMax: p(2, 1, "Жизнь макс (сек)"),
  speedMin: p(3, 50, "Скорость мин"),
  speedMax: p(4, 150, "Скорость макс"),
  spread: p(5, 360, "Разброс угла (°)"),
  gravity: p(6, 0, "Гравитация"),
  drag: p(7, 0, "Сопротивление"),
  sizeStart: p(8, 16, "Размер в начале"),
  sizeEnd: p(9, 0, "Размер в конце"),
  alphaStart: p(10, 1, "Непрозрачность в начале"),
  alphaEnd: p(11, 0, "Непрозрачность в конце"),
  colorStart: p(12, "#ffffff", "Цвет в начале", { type: "color" }),
  colorEnd: p(15, "#ffffff", "Цвет в конце", { type: "color" }),
  rotationSpeed: p(18, 0, "Вращение (°/сек ±)"),
  duration: p(19, 0, "Длительность (0 = бесконечно)"),
  burst: p(20, 0, "Взрыв при создании (шт)"),
  destroyWhenDone: bool(21, false, "Уничтожить, когда закончит"),
  additive: bool(22, false, "Аддитивное смешивание (свечение)"),
  maxParticles: p(23, 2000, "Максимум частиц"),
};

export function parseColor(c) {
  if (typeof c === "number") return c >>> 0;
  if (typeof c === "string") {
    let s = c.trim();
    if (s[0] === "#") s = s.slice(1);
    if (s.length === 3) s = s.split("").map((x) => x + x).join("");
    const n = parseInt(s.slice(0, 6), 16);
    if (!isNaN(n)) return n;
  }
  return 0xffffff;
}

export function applyParticleParams(engine, type, params) {
  for (const [name, value] of Object.entries(params || {})) {
    const p = PARTICLE_PARAMS[name];
    if (!p) continue;
    if (p.type === "color") {
      const rgb = parseColor(value);
      engine.type_part(type, p.i, ((rgb >> 16) & 255) / 255);
      engine.type_part(type, p.i + 1, ((rgb >> 8) & 255) / 255);
      engine.type_part(type, p.i + 2, (rgb & 255) / 255);
    } else {
      engine.type_part(type, p.i, Number(value));
    }
  }
}

export const SCALE_MODES = { letterbox: 0, "scale-outer": 1, stretch: 2, none: 3, "letterbox-integer": 4 };
export const BLEND = { normal: 0, additive: 1, multiply: 2 };

export function defaultObject(kind, name) {
  const o = { name, kind, width: 64, height: 64, behaviors: [], vars: {}, tags: [] };
  if (kind === "sprite") Object.assign(o, { origin: [0.5, 0.5], collision: "box", animations: [{ name: "default", image: "", frameWidth: 0, frameHeight: 0, frames: [0], speed: 8, loop: true }] });
  if (kind === "text") Object.assign(o, { width: 240, height: 40, origin: [0, 0], collision: "none", text: "Текст", font: "sans-serif", fontSize: 24, color: "#ffffff", align: "left", valign: "top", bold: false, italic: false, outline: 0, outlineColor: "#000000", lineHeight: 1.2 });
  if (kind === "tiled") Object.assign(o, { width: 256, height: 256, origin: [0, 0], collision: "box", image: "" });
  if (kind === "tilemap") Object.assign(o, { width: 640, height: 320, origin: [0, 0], collision: "box", image: "", tileWidth: 32, tileHeight: 32, nonSolidTiles: [] });
  if (kind === "particles") Object.assign(o, { width: 32, height: 32, origin: [0.5, 0.5], collision: "none", image: "", particles: Object.fromEntries(Object.entries(PARTICLE_PARAMS).map(([k, v]) => [k, v.def])) });
  if (kind === "skeleton") Object.assign(o, { width: 80, height: 160, origin: [0.5, 1], collision: "box", skeleton: "", animation: "", loop: true, animSpeed: 1 });
  return o;
}

// ------------------------------------------------------------------ UI components
// Built-in JS components (runtime/ui.js). Added to objects like behaviors; params are edited in the inspector.
// type: number (default) | bool | select | color | object (object type name) | sound | string
const u = (def, label, extra = {}) => ({ def, label, ...extra });
const ub = (def, label, extra = {}) => u(def, label, { type: "bool", ...extra });
const us = (def, label, options, hint) => u(def, label, { type: "select", options, hint });
const LAYOUTS = { none: "Свободно", column: "Столбец", row: "Строка", grid: "Сетка" };
const ALIGNS = { start: "К началу", center: "По центру", end: "К концу" };
export const UI_COMPONENTS = {
  scroll: {
    prop: "scroll", title: "Прокрутка", alias: "UI: Прокрутка (ScrollView)", icon: "list",
    desc: "Прокручивает содержимое окна. Объекты внутри него прокручиваются пальцем, мышью и колесом и обрезаются по краям. Можно раскладывать списком/сеткой и делать виртуальный список на тысячи строк.",
    params: {
      direction: us("vertical", "Направление", { vertical: "Вертикально", horizontal: "Горизонтально", both: "Обе оси" }),
      layout: us("none", "Раскладка", LAYOUTS),
      spacing: u(8, "Промежуток"),
      padding: u(8, "Отступ", { hint: "от краёв окна до содержимого" }),
      columns: u(3, "Колонок", { hint: "для раскладки «Сетка»" }),
      align: us("start", "Выравнивание", ALIGNS),
      inertia: ub(true, "Инерция"),
      elastic: ub(true, "Пружина", { hint: "можно чуть потянуть за край, список пружинит обратно" }),
      paging: ub(false, "Карусель", { hint: "прокрутка постранично, со щелчком на каждой странице" }),
      wheelSpeed: u(80, "Скорость колеса"),
      scrollbar: ub(true, "Полоса прокрутки"),
      scrollbarColor: u("#ffffff", "Цвет полосы", { type: "color" }),
      collect: ub(true, "Забрать внутри", { hint: "при старте сцены забрать объекты, стоящие внутри этого объекта" }),
    },
  },
  layout: {
    prop: "layout", title: "Раскладка", alias: "UI: Раскладка (Layout)", icon: "grid",
    desc: "Расставляет объекты внутри панели столбцом, строкой или сеткой. Объекты двигаются вместе с панелью.",
    params: {
      layout: us("column", "Раскладка", { column: "Столбец", row: "Строка", grid: "Сетка" }),
      spacing: u(8, "Промежуток"),
      padding: u(8, "Отступ", { hint: "от краёв окна до содержимого" }),
      columns: u(3, "Колонок", { hint: "для раскладки «Сетка»" }),
      align: us("center", "Выравнивание", ALIGNS),
      collect: ub(true, "Забрать внутри", { hint: "при старте сцены забрать объекты, стоящие внутри этого объекта" }),
    },
  },
  maskgroup: {
    prop: "maskGroup", title: "Маска", alias: "UI: Маска", icon: "image",
    desc: "Объекты внутри видны только там, где у этого объекта непрозрачные пиксели (круглая аватарка, окно сложной формы). Объекты двигаются вместе с маской.",
    params: {
      hide: ub(true, "Скрыть саму маску"),
      collect: ub(true, "Забрать внутри", { hint: "при старте сцены забрать объекты, стоящие внутри этого объекта" }),
    },
  },
  button: {
    prop: "button", title: "Кнопка", alias: "UI: Кнопка", icon: "bolt",
    desc: "Наведение, нажатие, отключение, переключатель. onClick() срабатывает при отпускании и не срабатывает, если список прокрутили. Может «нажимать клавишу» — для экранного управления.",
    params: {
      hoverScale: u(1.05, "Наведение", { hint: "масштаб при наведении мыши" }),
      pressScale: u(0.92, "Нажатие", { hint: "масштаб при нажатии" }),
      pressedColor: u("#d8d8d8", "Тон нажатия", { type: "color", hint: "тонировка при нажатии" }),
      disabledOpacity: u(0.5, "Выключена", { hint: "непрозрачность отключённой кнопки (0..1)" }),
      sound: u("", "Звук", { type: "sound", hint: "звук при нажатии" }),
      clickAction: u("", "При клике", { type: "select", options: { "": "Только onClick", gotoScene: "Перейти на сцену", toggleMute: "Переключить звук" } }),
      targetScene: u("", "Сцена по умолчанию", { type: "scene", hint: "для отдельной кнопки сцену можно выбрать в разделе «Экземпляр»" }),
      soundOnText: u("Звук: вкл.", "Звук включён", { type: "string" }),
      soundOffText: u("Звук: выкл.", "Звук выключен", { type: "string" }),
      toggle: ub(false, "Переключатель", { hint: "кнопка вкл/выкл: button.checked и событие «change»" }),
      key: u("", "Клавиша", { type: "string", placeholder: "space, left, …", hint: "пока кнопку держат, считается нажатой эта клавиша (экранное управление)" }),
      inputAction: u("", "Действие ввода", { type: "inputAction", hint: "действие со страницы «Управление», активное при удержании кнопки" }),
    },
  },
  slider: {
    prop: "slider", title: "Ползунок", alias: "UI: Ползунок (Slider)", icon: "distH",
    desc: "Позволяет менять значение, передвигая ручку по дорожке. Ручка и заливка — другие объекты (необязательно). Событие «change».",
    params: {
      min: u(0, "Минимум"),
      max: u(100, "Максимум"),
      value: u(50, "Значение"),
      step: u(1, "Шаг", { hint: "0 — плавно, без шага" }),
      handle: u("", "Ручка", { type: "object", hint: "объект, который создаётся как ручка" }),
      fill: u("", "Заливка", { type: "object", hint: "объект на всю дорожку, видна часть до ручки" }),
      vertical: ub(false, "Вертикальный"),
    },
  },
  progress: {
    prop: "progress", title: "Полоса прогресса", alias: "UI: Полоса прогресса", icon: "distH",
    desc: "Показывает часть картинки (обрезкой, без растягивания): здоровье, загрузка, опыт.",
    params: {
      value: u(1, "Значение"),
      max: u(1, "Максимум"),
      direction: us("right", "Заполняется", { right: "Вправо", left: "Влево", up: "Вверх", down: "Вниз" }),
      smooth: u(0.15, "Плавность", { hint: "секунд на анимацию изменения" }),
    },
  },
  joystick: {
    prop: "joystick", title: "Джойстик", alias: "UI: Джойстик", icon: "target",
    desc: "Экранный стик для телефонов. Может управлять поведениями «Платформер» и «8 направлений» вместо стрелок.",
    params: {
      knob: u("", "Ручка", { type: "object", hint: "объект, который создаётся как ручка" }),
      radius: u(0, "Радиус", { hint: "насколько далеко отходит ручка; 0 — половина ширины" }),
      floating: ub(false, "Плавающий", { hint: "появляется там, где коснулись экрана" }),
      zone: us("left", "Зона", { left: "Левая половина", right: "Правая половина", all: "Весь экран" }, "где можно коснуться (для плавающего)"),
      controls: ub(true, "Как стрелки", { hint: "двигает «Платформер» и «8 направлений» вместо стрелок" }),
      deadZone: u(0.15, "Мёртвая зона", { hint: "малые отклонения ручки (0..1) не считаются" }),
      mobileOnly: ub(false, "Только тач", { hint: "скрыт на компьютерах без сенсорного экрана" }),
    },
  },
  textinput: {
    prop: "textInput", title: "Поле ввода", alias: "UI: Поле ввода", icon: "edit",
    desc: "Текстовый объект становится полем ввода (имя игрока, промокод). Работает с экранной клавиатурой телефона. События «change» и «submit».",
    params: {
      placeholder: u("Введите текст", "Подсказка", { type: "string" }),
      maxLength: u(20, "Макс. длина", { hint: "0 — без ограничения" }),
      type: us("text", "Тип", { text: "Текст", number: "Число", password: "Пароль" }),
    },
  },
};
