// Scripting guide & API reference: data + the "Справка" tab. One source for docs, palette and Monaco snippets.
import { BEHAVIORS, PARTICLE_PARAMS, UI_COMPONENTS } from "/runtime/schema.js";
import { h, icon, ibtn, btn } from "./ui.js";
import { toast, store } from "./app.js";
import { insertIntoEditor } from "./code.js";

// Blocks: "text with `code`" | ["code", "..."] | { sig, d, ex } (API entry) | ["h", "subtitle"]
export const DOCS = [
  {
    id: "first-game", title: "Первый запуск", icon: "play", blocks: [
      ["h", "Попробуйте платформер"],
      "В окне «Новый проект» выберите **Платформер** и нажмите **Создать**. Запустите игру клавишей **F5**. На экране меню нажмите любую клавишу, чтобы начать уровень.",
      ["h", "Измените скорость игрока"],
      "Вернитесь в редактор. Откройте сцену **Level1** и выберите **Player**. В инспекторе откройте поведение **Платформер** и измените **Макс. скорость** с 260 на 400.",
      "Запустите игру снова (**F5**) и сравните скорость бега. Стрелки двигают игрока, пробел отвечает за прыжок.",
      ["h", "Повторите группу в другом уровне"],
      "Выделите несколько экземпляров и нажмите в инспекторе **Сохранить выделение как шаблон**. На другой сцене нажмите **A**, выберите группу из раздела **Шаблоны** и укажите место. Каждый клик создаёт отдельную копию с собственными связями. Esc завершает размещение, Ctrl+Z отменяет последний клик.",
    ],
  },
  {
    id: "start", title: "Как устроены скрипты", icon: "bolt", blocks: [
      "Игра состоит из **сцен** (уровни, меню) и **объектов** (игрок, враги, монеты, надписи). Логику объекта пишут в его **скрипте** — это класс, где `this` означает конкретный экземпляр на сцене.",
      "Создать скрипт: откройте объект → кнопка «Создать скрипт». Получится файл `scripts/ИмяОбъекта.js`:",
      ["code", `export default class Player extends Sprite {
  // вызывается один раз, когда объект появился
  onCreate() {
    this.speed = 200;          // своя переменная
  }

  // вызывается каждый кадр; dt — сколько секунд прошло с прошлого кадра
  onUpdate(dt) {
    if (input.down("right")) this.x += this.speed * dt;
    if (input.down("left"))  this.x -= this.speed * dt;
  }
}`],
      "Почему `* dt`: кадры бывают разной длины (60 или 144 в секунду), а умножение на `dt` делает скорость одинаковой везде. `200 * dt` — это «200 пикселей в секунду».",
      ["h", "Три вида скриптов"],
      "**Скрипт объекта** — `extends Sprite` (или `Text`, `TiledBackground`, `Tilemap`, `Particles`, `Skeleton` — по виду объекта). Работает для каждого экземпляра отдельно.",
      "**Скрипт сцены** — `extends Scene`, методы `onStart()`, `onUpdate(dt)`, `onEnd()`. Удобен для правил уровня: таймер, волны врагов, победа.",
      "**Главный скрипт** `scripts/main.js` — работает всю игру во всех сценах: глобальные клавиши, музыка, общие переменные.",
      ["h", "Всё доступно сразу"],
      "Ничего не нужно импортировать: `spawn`, `input`, `audio`, `camera`, `game`, `wait`, `random`… доступны в любом скрипте. В редакторе кода нажмите **Ctrl+Space** — появятся подсказки, а **F1** на слове откроет справку о нём.",
      ["h", "Как найти ошибку"],
      "Выберите **Проверить проект** в меню рядом с F5. В списке проблем нажмите сообщение, чтобы перейти к его источнику. Для проверки работающей игры нажмите **Пауза** в окне превью и щёлкните по экземпляру. Видны его координаты, состояние, переменные и ссылки. **Шаг** выполняет один кадр длительностью 1/60 с. В сетевой игре остальные окна продолжают работать.",
      "Запустите игру (**F5**). Ошибки появятся поверх игры и в консоли редактора (**Ctrl+J**); клик по `Player.js:12` откроет нужную строку. Для отладки пишите `log(\"x =\", this.x)` — сообщение появится в консоли.",
    ],
  },
  {
    id: "events", title: "События объекта", icon: "bolt", blocks: [
      "Объявите в классе метод с таким именем — движок сам вызовет его в нужный момент.",
      { sig: "onCreate()", d: "Объект появился (на старте сцены или через spawn). Здесь задают начальные переменные.", ex: "onCreate() {\n  this.hp = 3;\n}" },
      { sig: "onUpdate(dt)", d: "Каждый кадр. dt — секунды с прошлого кадра.", ex: "onUpdate(dt) {\n  this.angle += 90 * dt; // 90° в секунду\n}" },
      { sig: "onCollide(other)", d: "Начал касаться другого объекта (один раз за касание). other — тот объект.", ex: 'onCollide(other) {\n  if (other.is("Coin")) {\n    game.vars.score++;\n    other.destroy();\n  }\n}' },
      { sig: "onCollisionExit(other)", d: "Контакт закончился. Событие приходит и при выключении коллизий или удалении второго объекта. При выгрузке сцены контакты очищаются. См. рецепт «Нажимная плита»." },
      { sig: "onClick()", d: "Клик мышью или тап по объекту (берётся самый верхний).", ex: 'onClick() {\n  game.goto("Level1");\n}' },
      { sig: "onDestroy()", d: "Перед уничтожением. Координаты ещё доступны — удобно для взрыва.", ex: 'onDestroy() {\n  spawn("Explosion", this.x, this.y);\n}' },
      { sig: "onAnimationEnd(name)", d: "Анимация без повтора закончилась.", ex: 'onAnimationEnd(name) {\n  if (name === "attack") this.play("idle");\n}' },
      { sig: "onLanded() · onJump()", d: "Поведение «Платформер»: приземлился / прыгнул.", ex: 'onJump() {\n  audio.play("jump");\n}' },
      { sig: "onArrived()", d: "Поведение «Движение к точке»: дошёл до цели." },
    ],
  },
  {
    id: "props", title: "Свойства объекта", icon: "box", blocks: [
      "Читаются и меняются как обычные переменные: `this.x += 5`, `enemy.opacity = 0.5`.",
      { sig: "x, y", d: "Позиция (точка опоры) в пикселях. Y растёт вниз." },
      { sig: "width, height, scale", d: "Размер. scale — множитель от размера по умолчанию.", ex: "this.scale = 2; // вдвое больше" },
      { sig: "angle", d: "Угол в градусах: 0 — вправо, 90 — вниз." },
      { sig: "opacity, visible", d: "Прозрачность 0..1 и видимость." },
      { sig: "flipX, flipY", d: "Отражение картинки.", ex: "this.flipX = this.platform.vx < 0;" },
      { sig: "color", d: "Тонировка: 0xff0000 — красный, 0xffffff — без изменений." },
      { sig: "zIndex · moveToTop() · moveToBottom()", d: "Порядок отрисовки внутри слоя." },
      { sig: "layer", d: "Имя слоя. Можно переложить: this.layer = \"UI\"." },
      { sig: "name, type.name, id", d: "Имя из редактора, имя объекта, уникальный номер." },
      { sig: "is(\"Enemy\")", d: "Это объект такого типа или с таким тегом? Теги задаются в свойствах объекта.", ex: 'if (other.is("Enemy")) this.hp--;' },
      { sig: "Свои переменные", d: "Любое новое имя через this — своя переменная экземпляра. Значения по умолчанию можно задать в разделе «Переменные» объекта и поменять у отдельного экземпляра на сцене.", ex: "this.hp = 3;\nthis.hp -= 1;\nif (this.hp <= 0) this.destroy();" },
      "Осторожно: не называйте свои переменные как встроенные свойства (`x`, `angle`, `text`, `layer`…).",
    ],
  },
  {
    id: "move", title: "Движение и столкновения", icon: "cursor", blocks: [
      { sig: "moveForward(dist)", d: "Сдвинуться вперёд по углу.", ex: "this.moveForward(300 * dt);" },
      { sig: "moveToward(x, y, step) → true, когда дошёл", d: "Двигаться к точке или объекту.", ex: 'const p = game.find("player");\nthis.moveToward(p, 100 * dt);' },
      { sig: "angleTo(x, y) · distanceTo(x, y) · lookAt(x, y)", d: "Угол/расстояние до точки или объекта; повернуться к ней.", ex: "this.lookAt(input.mouse.x, input.mouse.y);" },
      { sig: "rotateToward(angle, step)", d: "Плавно повернуться к углу (как турель)." },
      { sig: "overlaps(\"Enemy\") → объект | null", d: "Касается ли сейчас объекта такого типа/тега. Можно передать конкретный объект.", ex: 'const e = this.overlaps("Enemy");\nif (e) e.destroy();' },
      { sig: "overlapsAll(\"Coin\")", d: "Все касающиеся объекты." },
      { sig: "solidAt(dx, dy)", d: "Есть ли твёрдое препятствие со смещением — удобно проверить стену впереди.", ex: "if (this.solidAt(this.dir * 2, 0)) this.dir *= -1;" },
      { sig: "raycast(x1, y1, x2, y2)", d: "Луч до первого твёрдого препятствия: { hit, x, y, distance, instance }.", ex: "const r = raycast(this.x, this.y, this.x, this.y + 50);\nconst onGround = r.hit;" },
      { sig: "findPath(x1, y1, x2, y2) → [{x, y}]", d: "Путь в обход твёрдых препятствий. Передайте его поведению «Движение к точке».", ex: "const p = game.find(\"player\");\nthis.moveTo.followPath(findPath(this.x, this.y, p.x, p.y));" },
      { sig: "game.at(x, y) · game.inRect(…) · game.inCircle(x, y, r, \"Enemy\")", d: "Объекты в точке / прямоугольнике / круге.", ex: "for (const e of game.inCircle(this.x, this.y, 100, \"Enemy\")) e.destroy();" },
      "Для типичного движения лучше взять готовое **поведение** (платформер, 8 направлений, пуля) — см. раздел «Поведения».",
    ],
  },
  {
    id: "spawn", title: "Создание и поиск объектов", icon: "addBox", blocks: [
      { sig: "spawn(\"Name\", x, y, { layer, angle, … })", d: "Создать объект. Возвращает экземпляр.", ex: 'const b = spawn("Bullet", this.x, this.y);\nb.angle = this.angle;' },
      { sig: "this.spawn(\"Name\", { point, dx, dy })", d: "Создать в позиции этого объекта или его точки изображения (задаётся в «Хитбокс и точки»).", ex: 'this.spawn("Bullet", { point: "gun", angle: this.angle });' },
      { sig: 'game.spawnTemplate("Lift", x, y)', d: "Поместить сохранённый шаблон группы в сцену. Координаты задают положение первого объекта. Результат — массив экземпляров в порядке шаблона. Внутренние ссылки и соединения каждой копии готовы к onCreate.", ex: 'const lift = game.spawnTemplate("Lift", 320, 240);\nlog(lift.length);' },
      { sig: "destroy()", d: "Удалить объект.", ex: "other.destroy();" },
      { sig: "game.all(\"Enemy\") · game.first(…) · game.count(…)", d: "Все / первый / количество объектов типа или тега.", ex: 'if (game.count("Enemy") === 0) game.goto("Win");' },
      { sig: "game.find(\"player\")", d: "Найти экземпляр по имени (поле «Имя» у экземпляра на сцене)." },
      { sig: "this.refs.door", d: "В инспекторе экземпляра откройте «Ссылки экземпляра», добавьте поле door и выберите дверь пипеткой или из списка. В onCreate ссылка уже доступна. Пустая ссылка или удалённая цель дают null.", ex: 'this.refs.door?.open(); // open() — метод скрипта двери' },
      { sig: "game.nearest(x, y, \"Enemy\")", d: "Ближайший объект." },
      { sig: "pinTo(other) · unpin()", d: "Прикрепить к другому объекту (оружие, полоска здоровья).", ex: 'const bar = spawn("HpBar", this.x, this.y - 30);\nbar.pinTo(this, { destroyWithParent: true });' },
    ],
  },
  {
    id: "anim", title: "Анимация", icon: "image", blocks: [
      ["h", "Спрайты"],
      { sig: "play(\"run\") · stop()", d: "Запустить анимацию по имени (из раздела «Анимации» объекта). Повторный вызов той же анимации ничего не сбрасывает — можно вызывать каждый кадр.", ex: 'if (Math.abs(this.platform.vx) > 10) this.play("run");\nelse this.play("idle");' },
      { sig: "animation · frame · animSpeed · playing", d: "Текущая анимация, кадр, скорость (1 — обычная)." },
      ["h", "Скелеты (Spine Animator)"],
      "Экспорт из Spine Animator («Экспорт для игры») даёт `<имя>.json` и `<имя>.png`. Перетащите оба файла в окно редактора — появится в разделе «Скелеты»; оттуда перетащите на сцену. Скрипт: `extends Skeleton`.",
      { sig: "play(\"ходьба\") · play(\"удар\", false)", d: "Запустить анимацию скелета; false — один раз, затем onAnimationEnd.", ex: 'export default class Hero extends Skeleton {\n  onUpdate(dt) {\n    const moving = input.axisX !== 0;\n    this.play(moving ? "ходьба" : "стоит");\n    if (input.axisX) this.flipX = input.axisX < 0;\n  }\n}' },
      { sig: "animations · animation · animSpeed", d: "Список анимаций, текущая, скорость." },
      ["h", "Твины — плавное изменение"],
      { sig: "this.tween({ y: 100, opacity: 0 }, 0.5, \"outQuad\")", d: "Плавно изменить свойства за время. Можно дождаться через await.", ex: 'async onCreate() {\n  await this.tween({ scale: 1.5 }, 0.3, "outBack");\n  await this.tween({ opacity: 0 }, 0.5);\n  this.destroy();\n}' },
      { sig: "tween(obj, props, sec, ease)", d: "То же для любого объекта: камеры, текста, переменных.", ex: 'tween(camera, { zoom: 2 }, 1, "inOutSine");' },
      { sig: "await animation · animation.cancel()", d: "Завершение возвращает true, явная отмена — false. Пример для сцены заставки с надписью title и кнопкой skip. После анимации или нажатия «Пропустить» открывается меню.", ex: 'async onStart() {\n  const title = game.find("title");\n  const animation = title.tween({ opacity: 0 }, 2);\n  game.find("skip").once("click", () => animation.cancel());\n  await animation;\n  game.goto("Menu");\n}' },
      "Плавности: `linear`, `inQuad`, `outQuad`, `inOutQuad`, `inCubic`, `outCubic`, `outBack`, `outElastic`, `outBounce`, `inOutSine`…",
      { sig: "flash(interval, duration)", d: "Мигание (неуязвимость после удара).", ex: "this.flash(0.1, 1);" },
    ],
  },
  {
    id: "input", title: "Ввод: клавиатура, мышь, тач, геймпад", icon: "cursor", blocks: [
      { sig: "input.actionDown(name) · input.actionPressed(name) · input.actionReleased(name)", d: "В панели **Проект** откройте **Управление**, добавьте действие и привяжите к нему клавиши и кнопки первого геймпада. В компоненте экранной кнопки выберите то же действие. Нажатие приходит при первой активной привязке, отпускание — когда отпущена последняя.", ex: 'if (input.actionPressed("boost")) log("Турбо включено");' },
      { sig: "input.down(\"left\")", d: "Клавиша зажата. Имена: \"left\" \"right\" \"up\" \"down\" \"space\" \"enter\" \"escape\" \"shift\", буквы \"a\"…\"z\", цифры \"0\"…\"9\"." },
      { sig: "input.pressed(\"space\") · input.released(…)", d: "Нажата / отпущена именно в этом кадре (для прыжка, выстрела).", ex: 'if (input.pressed("space")) this.shoot();' },
      { sig: "input.axisX · input.axisY", d: "-1..1 со стрелок, WASD и стика геймпада — удобно для движения.", ex: "this.x += input.axisX * 200 * dt;\nthis.y += input.axisY * 200 * dt;" },
      { sig: "input.mouse.x / y", d: "Мышь в координатах мира (с учётом камеры)." },
      { sig: "input.mouse.pressed() · down() · released()", d: "Левая кнопка (0); правая — 2.", ex: 'if (input.mouse.pressed()) spawn("Bullet", this.x, this.y).angle = this.angleTo(input.mouse.x, input.mouse.y);' },
      { sig: "input.mouse.over(\"Button\")", d: "Объект под курсором." },
      { sig: "input.touches", d: "Пальцы на экране: [{ x, y, id }]. Нажатие пальцем также считается левой кнопкой мыши." },
      { sig: "input.gamepad.pressed(\"a\") · .axis(\"leftX\")", d: "Геймпад: кнопки a b x y lb rb lt rt start back up down left right." },
      { sig: "input.anyPressed", d: "Нажато что угодно (\"нажмите любую клавишу\")." },
    ],
  },
  {
    id: "sound", title: "Звук", icon: "music", blocks: [
      "Добавьте WAV/MP3/OGG в проект (перетащить в окно). Имя звука — имя файла без расширения.",
      { sig: "audio.play(\"jump\", { volume, rate, loop })", d: "Проиграть звук.", ex: 'audio.play("hit", { volume: 0.5, rate: random(0.9, 1.1) });' },
      { sig: "audio.music(\"theme\")", d: "Фоновая музыка по кругу (повторный вызов той же — ничего не делает)." },
      { sig: "audio.stopMusic(fade) · audio.stopAll()", d: "Остановить." },
      { sig: "audio.volume · audio.musicVolume · audio.muted", d: "Громкость и выключение звука.", ex: 'if (input.pressed("m")) audio.muted = !audio.muted;' },
    ],
  },
  {
    id: "camera", title: "Камера", icon: "target", blocks: [
      { sig: "camera.follow(obj, smooth)", d: "Следовать за объектом; smooth 0 — жёстко, 5–15 — плавно.", ex: "camera.follow(this, 8);" },
      { sig: "camera.shake(сила, сек)", d: "Тряска.", ex: "camera.shake(8, 0.3);" },
      { sig: "camera.x · y · zoom · angle", d: "Положение (центр), приближение, поворот." },
      { sig: "camera.clamp", d: "Не выходить за границы сцены (по умолчанию да)." },
      "Объекты интерфейса (очки, жизни) кладите на **UI-слой** — он не двигается вместе с камерой.",
    ],
  },
  {
    id: "game", title: "Сцены, переменные, время", icon: "scene", blocks: [
      { sig: "game.goto(\"Level2\") · game.restart()", d: "Перейти на сцену / перезапустить текущую.", ex: 'onCollide(other) {\n  if (other.is("Exit")) game.goto("Level2");\n}' },
      { sig: "game.vars", d: "Глобальные переменные — сохраняются при смене сцены (счёт, жизни).", ex: "game.vars.score = (game.vars.score || 0) + 10;" },
      { sig: "game.scene", d: "Имя текущей сцены." },
      { sig: "game.paused · game.timeScale", d: "На паузе игровое время останавливается. Ввод и onUpdate(0) продолжают работать. Обработайте кнопки меню до проверки паузы, а стрельбу и движение — после неё.", ex: 'onUpdate(dt) {\n  if (input.pressed("escape")) game.paused = !game.paused;\n  if (game.paused) return;\n  if (input.actionPressed("fire")) this.shoot();\n}' },
      { sig: "game.width / height · layoutWidth / layoutHeight", d: "Размер экрана и сцены." },
      ["h", "Таймеры"],
      { sig: "cooldown(seconds) · tryUse()", d: "Создайте отдельную перезарядку для каждого оружия. Первая попытка доступна сразу. Успешная попытка начинает новый интервал по игровому времени.", ex: 'onCreate() { this.weapon = cooldown(0.25); }\nonUpdate() {\n  if (!game.paused && input.actionDown("fire") && this.weapon.tryUse()) this.spawn("Bullet");\n}' },
      { sig: "await wait(сек)", d: "Подождать (в async-методе).", ex: 'async onCreate() {\n  await wait(2);\n  this.destroy();\n}' },
      { sig: "this.after(сек, fn) · this.every(сек, fn)", d: "Один раз через время / повторять. Отменяются сами при уничтожении объекта.", ex: 'this.every(1.5, () => this.spawn("Bullet"));' },
      { sig: "Глобальные: after() · every()", d: "То же без привязки к объекту (отменяются при смене сцены)." },
    ],
  },
  {
    id: "net", title: "Сетевые игры", icon: "play", blocks: [
      "В режиме **«Ведущий игрок»** мир рассчитывает браузер создателя комнаты. Так устроена арена «Сбор искр»: в её главном скрипте ведущий принимает движение игроков, двигает персонажей и считает собранные искры. Этот режим удобен, когда правила уже используют объекты сцены и физику Искры.",
      "В режиме **«Серверные правила»** матч ведёт Node.js. Браузеры передают действия игроков и рисуют полученное состояние. Откройте соседнюю главу **«Серверные правила: первая игра»** — там можно собрать небольшую игру из двух скриптов и сыграть в двух окнах.",
      { sig: "net.lobby()", d: "Открывает готовый экран комнат. Для своего меню используйте net.create(), net.join(code) и net.match().", ex: "const room = await net.lobby();\nlog(room.code, room.id);" },
      { sig: "room.send(name, data)", d: "Отправляет команду ведущему или серверным правилам. ID отправителя устанавливает сервер.", ex: 'room.send("move", { x: input.axisX, y: input.axisY });' },
      { sig: "room.onCommand(name, callback)", d: "В режиме «Ведущий игрок» обработчик у ведущего получает ID отправителя и данные команды с указанным именем. Вызовите возвращённую функцию для отписки.", ex: 'const stop = room.onCommand("move", (id, data) => log(id, data));' },
      { sig: "room.onMessage(name, callback)", d: "Получает личные сообщения с указанным именем. До первой подписки комната сохраняет до 64 сообщений. Именованная подписка забирает из очереди сообщения своего имени, общая подписка на message забирает остаток.", ex: 'room.onMessage("hand", cards => { this.hand = cards; });' },
      { sig: "room.set(key, value)", d: "Ведущий меняет общее состояние. Участники читают room.state при входе и в обработчике state.", ex: 'if (room.isHost) room.set("score", 1);\nroom.on("state", state => log(state.score));' },
      { sig: "room.publish(collection, id, object, fields)", d: "Публикует поля экземпляра до уничтожения или смены сцены. bind создаёт отображаемые копии. Имена полей должны совпадать.", ex: 'if (room.isHost) room.publish("players", room.id, spawn("Player", 80, 80));\nelse room.bind("players", "Player");' },
      { sig: "room.on(event, callback)", d: "События state, status, join, leave, presence, command и message. Возвращает функцию отписки. room.players содержит текущих участников." },
    ],
  },
  {
    id: "server-rules", title: "Серверные правила: первая игра", icon: "code", blocks: [
      "Соберём игру «Семь камней». На столе лежат семь камней. Двое играют по очереди: за ход можно забрать один или два камня. Кто забрал последний, тот выиграл.",
      "Представьте один ход. Маша нажимает **2**. Её браузер посылает «хочу взять два». Сервер знает, кто отправил команду, проверяет очередь и остаток камней. Если ход разрешён, сервер уменьшает остаток и передаёт ход Саше. Оба браузера получают один и тот же результат — даже если Саша в это время тоже нажал клавишу.",
      ["h", "1. Подготовьте пустой проект"],
      "Создайте в хабе отдельный **пустой проект**. В **Настройки → Мультиплеер → Режим** раскройте список и выберите **«Серверные правила»**. Поставьте **2** в поле «Игроков в комнате». Для локального предпросмотра нужен Node.js 22.13 или новее. Поле «Сервер публикации» можно оставить пустым.",
      "Создайте объект вида **Текст** с именем типа **Табло**. Поставьте один его экземпляр на стартовую сцену, например в точку (40, 80), и растяните примерно до 900 × 240. Здесь будут видны код комнаты, остаток камней и подсказка игроку.",
      ["h", "2. Напишите правила матча на сервере"],
      { sig: "server/rules.mjs", d: "В настройках нажмите **«Открыть правила комнаты»**. Замените содержимое заготовки кодом ниже. Искра вызывает функцию rules отдельно для каждой созданной комнаты. Переменные внутри неё сохраняются между ходами и принадлежат только этому матчу.", ex: `/**
 * @param {NetServerRoom} room
 * @returns {NetServerRules}
 */
export default function rules(room) {
  const players = [];
  let stones = 7;
  let turn = null;
  let winner = null;

  function publish() {
    room.set("table", { stones, turn, winner });
  }

  return {
    join(id) {
      players.push(id);
      if (players.length === 2) turn = players[0];
      publish();
    },

    command(id, name, amount) {
      if (name !== "take" || id !== turn) return;
      if ((amount !== 1 && amount !== 2) || amount > stones) return;

      stones -= amount;
      if (stones === 0) {
        winner = id;
        turn = null;
      } else {
        turn = players.find(player => player !== id);
      }
      publish();
    },

    leave(id) {
      const index = players.indexOf(id);
      if (index >= 0) players.splice(index, 1);
      stones = 7;
      turn = null;
      winner = null;
      publish();
    },
  };
}` },
      "Движок сам вызывает **join(id)** при входе и **command(id, name, data)** при получении команды. Параметр id приходит от сервера. В примере name — строка take, а data — число, которое мы назвали amount. Первые две проверки означают «сейчас ход этого игрока» и «на столе достаточно камней для такого хода». Только после проверок меняется счёт.",
      "Вызов **room.set** публикует снимок стола под ключом **table**. Его получают оба игрока, а вошедший позже сразу увидит актуальное значение. В переменных внутри rules можно хранить и закрытые данные, например колоду.",
      ["h", "3. Свяжите клавиатуру и табло с комнатой"],
      { sig: "scripts/main.js", d: "В **Настройки → Игра → Главный скрипт** нажмите **«Открыть»** или **«Создать»**. Замените содержимое главного скрипта этого учебного проекта. Этот файл выполняется в браузере каждого игрока. После входа room.id содержит ID именно этого игрока.", ex: `export default {
  async onStart() {
    this.room = await net.lobby();
  },

  onUpdate() {
    const room = this.room;
    const label = game.first("Табло");
    if (!room || !label) return;
    if (room.status === "closed") {
      label.text = "Комната закрыта. Обновите страницу для новой игры.";
      return;
    }
    if (room.status === "reconnecting") {
      label.text = "Восстанавливаем связь…";
      return;
    }

    const table = room.state.table;
    if (!table) return;
    let hint = "Ждём второго игрока";
    if (table.winner) {
      hint = table.winner === room.id ? "Вы победили!" : "Победил соперник";
    } else if (table.turn === room.id) {
      hint = "Ваш ход. Нажмите 1 или 2";
      if (input.pressed("Digit1")) room.send("take", 1);
      else if (input.pressed("Digit2")) room.send("take", 2);
    } else if (table.turn) {
      hint = "Ход соперника";
    }
    label.text = ["Комната " + room.code, "Камней: " + table.stones, hint].join("\\n");
  },
};` },
      "Связь между файлами задают два имени. Браузер отправляет **take**, сервер обрабатывает команду **take**. Сервер публикует **table**, браузер читает **room.state.table**. При нажатии клавиши браузер просит сделать ход. Число на табло меняется, когда приходит результат с сервера.",
      ["h", "4. Сыграйте в двух окнах"],
      "Сохраните проект, нажмите **F5 → Создать комнату**. На табло появится код. В редакторе раскройте стрелку рядом с запуском и выберите **«Открыть ещё одного игрока»**. Во втором окне введите код первого и нажмите **«Войти по коду»**.",
      "В первом окне нажмите **2**. В обоих окнах останется пять камней, а подсказка «Ваш ход» перейдёт во второе окно. Повторное нажатие в первом окне ничего не меняет. Заберите последние камни и сравните две надписи о победителе.",
      ["h", "Как перенести этот подход в свою игру"],
      "Начните с одного действия. Для карточной игры это «сыграть карту»: браузер отправляет номер карты, сервер проверяет очередь и наличие карты в руке, затем публикует новый стол. Для движения это «идти вправо»: браузер отправляет направление, сервер рассчитывает позицию, а объекты на сцене показывают результат. В серверном файле доступны данные комнаты и её таймеры. Ввод, отрисовка, spawn и физика сцены работают в браузере.",
      { sig: "room.sendTo(id, name, data)", d: "Используйте для личных данных. В шаблоне «Карточная дуэль» сервер хранит руки в Map и отправляет карты только владельцу.", ex: 'room.sendTo(id, "hand", cards);' },
      { sig: "room.onMessage(\"hand\", callback)", d: "В главном скрипте подпишитесь после входа в комнату. Этот игрок получит карты, адресованные его ID.", ex: `room.onMessage("hand", cards => {
  this.hand = cards;
});` },
      { sig: "resume(id) и leave(id)", d: "После краткого обрыва сервер держит место 15 секунд. Если связь восстановится в открытой вкладке, правила получат resume(id) с прежним ID. Здесь можно повторно отправить личную руку. При явном выходе или истечении срока вызывается leave(id). В «Семи камнях» оставшийся игрок ждёт нового соперника, после его входа начинается новая партия." },
    ],
  },
  {
    id: "beh", title: "Поведения", icon: "bolt", blocks: () => {
      const out = ["Выберите объект и откройте **Поведения → Добавить**. Найдите поведение по названию или имени в коде. Свойство `enabled` включает и выключает поведение."];
      for (const b of Object.values(BEHAVIORS)) {
        const props = [...Object.keys(b.params), ...Object.keys(b.state)];
        const acts = Object.keys(b.actions).filter((a) => a[0] !== "_");
        out.push({ title: b.title, alias: b.alias, sig: "this." + b.prop, d: b.desc + (props.length ? `\nСвойства: ${props.join(", ")}.` : "") + (acts.length ? `\nМетоды: ${acts.map((a) => a + "()").join(", ")}.` : ""), ex: BEH_EX[b.prop] });
      }
      return out;
    },
  },
  {
    id: "physics", title: "Физика", icon: "box", blocks: [
      "Добавьте объекту поведение «Физика» — он будет падать, сталкиваться, катиться. Сталкивается с другими физическими объектами, твёрдыми препятствиями и тайлмапами.",
      { sig: "this.physics.applyImpulse(x, y)", d: "Толкнуть. Импульс = масса × скорость.", ex: "this.physics.applyImpulse(0, -500 * this.physics.mass); // подбросить" },
      { sig: "setVelocity(x, y) · vx · vy · angularVelocity", d: "Скорость напрямую." },
      { sig: "physics.revolute(a, b, x, y)", d: "Шарнир (b = null — прибить к миру).", ex: "physics.revolute(door, null, door.x - 20, door.y);" },
      { sig: "physics.distance(a, b) · physics.rope(a, b, длина)", d: "Жёсткая связь и верёвка." },
      { sig: "physics.gravity", d: "Гравитация (px/с²), по умолчанию 1000." },
    ],
  },
  {
    id: "kinds", title: "Текст, тайлмап, частицы", icon: "type", blocks: [
      ["h", "Текст"],
      { sig: "this.text = `Очки: ${game.vars.score}`", d: "Текст объекта. Также: fontSize, textColor, align, bold, outline." },
      ["h", "Тайлмап"],
      { sig: "getTile(col, row) · setTile(col, row, n)", d: "Читать/менять тайлы (-1 — пусто).", ex: "map.setTileAt(this.x, this.y + 20, -1); // сломать блок под ногами" },
      { sig: "tileAt(x, y) · toCell(x, y) · cellToWorld(c, r)", d: "Перевод координат." },
      ["h", "Частицы"],
      { sig: "burst(n) · emitting", d: "Выпустить n частиц / включить поток.", ex: 'const fx = spawn("Sparkle", this.x, this.y);\nfx.burst(30);' },
      { sig: Object.keys(PARTICLE_PARAMS).slice(0, 8).join(", ") + "…", d: "Параметры частиц можно менять из кода." },
      ["h", "Рисование на кадр"],
      { sig: "draw.rect · draw.circle · draw.line", d: "Нарисовать на один кадр (вызывайте в onUpdate). { screen: true } — в координатах экрана.", ex: "draw.rect(10, 10, this.hp * 20, 8, 0xff4d6d, { screen: true });" },
    ],
  },
  {
    id: "save", title: "Сохранения и математика", icon: "save", blocks: [
      { sig: "storage.save(key, value) · storage.load(key, fallback)", d: "Сохранить между запусками. В Яндекс Играх движок загружает облачное сохранение до выполнения скриптов.", ex: 'const best = storage.load("best", 0);\nif (game.vars.score > best) storage.save("best", game.vars.score);' },
      { sig: "await storage.flush()", d: "Дождаться записи накопленных изменений. Используйте перед подтверждением расходуемой покупки. При ошибке записи оставьте покупку для повторной обработки." },
      { sig: "random(a, b) · randomInt(a, b) · choose(…) · chance(p)", d: "Случайности.", ex: 'if (chance(0.3)) spawn(choose("Coin", "Gem"), this.x, this.y);' },
      { sig: "lerp(a, b, t) · clamp(v, min, max)", d: "Смешивание и ограничение." },
      { sig: "distance(x1, y1, x2, y2) · angle(x1, y1, x2, y2)", d: "Расстояние и угол между точками." },
      { sig: "dirX(deg) · dirY(deg)", d: "Направление по углу (cos/sin)." },
    ],
  },
  {
    id: "logic", title: "Сложная логика", icon: "layers", blocks: [
      "Когда игра растёт, код в `onUpdate` превращается в кашу из `if`. Четыре инструмента, которые держат его простым:",
      "**Свои поведения** — общий код для многих объектов. **Состояния** — поведение по шагам (патруль → погоня → атака). **Сигналы** — объекты сообщают о событиях, не зная друг о друге. **Модули** — общие функции.",
      ["h", "1. Свои поведения (компоненты)"],
      "Здоровье нужно игроку, врагам и ящикам? Напишите его один раз и добавляйте объектам в редакторе: Поведения → «Добавить» → «Создать своё поведение…». Файл появится в `scripts/behaviors/`.",
      ["code", `// scripts/behaviors/Health.js
export default class Health extends Behavior {
  static params = { max: 3, invulnerable: 0.5 };   // видны и меняются в редакторе

  onCreate() {
    this.hp = this.max;
    this.safe = 0;
  }
  onUpdate(dt) {
    this.safe -= dt;
  }
  damage(n = 1) {
    if (this.safe > 0) return;
    this.hp -= n;
    this.safe = this.invulnerable;
    this.object.flash(0.08, this.invulnerable);   // this.object — объект-владелец
    this.emit("hurt", this.hp);
    if (this.hp <= 0) {
      this.emit("died");
      this.object.destroy();
    }
  }
}`],
      "После подключения поведения в скрипте объекта наберите `this.health.` и нажмите Ctrl+Space для выбора метода. У экземпляра, полученного через `spawn(\"Enemy\", x, y)`, также доступны методы подключённых поведений.",
      ["code", `// в скрипте пули
onCollide(other) {
  if (other.has("health")) {
    other.health.damage(1);
    this.destroy();
  }
}`],
      { sig: "static params = { … }", d: "Параметры по умолчанию. У каждого объекта их можно поменять в редакторе; в коде — this.max." },
      { sig: "this.object", d: "Объект, к которому прикреплено поведение (x, y, platform, destroy() …)." },
      { sig: "События", d: "В поведении работают те же события: onCreate, onUpdate, onCollide, onClick, onDestroy, onAnimationEnd… Они вызываются раньше, чем у самого объекта." },
      { sig: "obj.has(\"health\") · obj.health", d: "Проверить наличие и обратиться к поведению. Имя — имя класса с маленькой буквы." },
      ["h", "2. Состояния"],
      "Вместо флажков `isChasing`, `isAttacking` объявите состояния методами — движок сам вызовет нужные.",
      ["code", `export default class Guard extends Sprite {
  onCreate() {
    this.state = "patrol";            // → enter_patrol()
  }

  update_patrol(dt) {                 // каждый кадр, пока state === "patrol"
    this.moveForward(60 * dt);
    if (this.distanceTo(game.find("player")) < 200) this.state = "chase";
  }

  enter_chase() {
    audio.play("alert");
  }
  update_chase(dt) {
    this.moveToward(game.find("player"), 140 * dt);
    if (this.stateTime > 5) this.state = "patrol";   // секунд в состоянии
  }

  async enter_stunned() {
    this.play("stunned");
    await this.wait(2);               // если состояние сменится раньше — код дальше не пойдёт
    this.state = "patrol";
  }
}`],
      { sig: "this.state = \"имя\"", d: "Сменить состояние: exit_<старое>(новое) → enter_<новое>(старое) → onStateChange(старое, новое). Каждый кадр — update_<имя>(dt)." },
      { sig: "this.stateTime", d: "Сколько секунд объект в текущем состоянии." },
      "**Важно:** таймеры (`this.after`, `this.every`) и `this.wait` внутри состояния автоматически отменяются при смене состояния. Это убирает самый частый баг ИИ — «старая» атака срабатывает уже после побега.",
      "Состояния есть и у своих поведений, и у сцены (`this.state = \"boss\"` в скрипте сцены).",
      ["h", "3. Сигналы"],
      "Объект сообщает «что случилось», а кто хочет — реагирует. Отправитель не знает о получателях, поэтому код не переплетается.",
      { sig: "this.emit(\"died\", …данные)", d: "Сигнал от объекта: получают подписчики этого объекта и глобальные подписчики «Тип/died» и «Тег/died».", ex: 'this.emit("died", this.x, this.y);' },
      { sig: "obj.on(\"died\", fn)", d: "Подписаться на сигнал конкретного объекта.", ex: 'boss.on("hurt", (hp) => bar.width = hp * 10);' },
      { sig: "on(\"Enemy/died\", (enemy) => …)", d: "Сигнал от любого объекта типа или с тегом Enemy. Первый аргумент — сам объект.", ex: `on("Enemy/died", (e) => {
  game.vars.score += 10;
  spawn("Coin", e.x, e.y);
});` },
      { sig: "emit(\"name\") · on(\"name\", fn) · once(…)", d: "Глобальные сигналы, например «уровень пройден», «открыть двери».", ex: `emit("doorsOpen");
// в скрипте двери:
onCreate() { on("doorsOpen", () => this.tween({ y: this.y - 64 }, 0.5)); }` },
      "**Не нужно отписываться вручную:** подписка исчезает, когда умирает подписчик, отправитель или заканчивается сцена (подписки из главного скрипта живут всю игру). Если нужно раньше: `const s = on(…); s.off();`.",
      "Безопасно: можно уничтожать объекты и подписываться прямо внутри обработчика. Если сигналы зациклятся (A шлёт B, B шлёт A…), движок остановит цикл и покажет ошибку.",
      ["h", "4. Общие функции (модули)"],
      "Функцию, нужную в нескольких скриптах, вынесите в отдельный файл («Скрипты» → +) и подключите через `import`:",
      ["code", `// scripts/utils.js
export function explode(x, y, power = 1) {
  spawn("Sparkle", x, y).burst(20 * power);
  camera.shake(4 * power, 0.2);
  audio.play("boom");
}

// в любом скрипте (в самом верху файла):
import { explode } from "./utils.js";      // из scripts/scenes/… — "../utils.js"`],
      ["h", "Асинхронный код безопасно"],
      "В `async`-методах используйте `this.wait(сек)`, а не `wait`: если объект уничтожат во время ожидания, код после `await` просто не выполнится — никаких ошибок «объект уже удалён».",
    ],
  },
  {
    id: "ui", title: "Интерфейс (UI)", icon: "grid", blocks: [
      "Сложные элементы интерфейса — готовые компоненты. Добавьте объекту: Поведения → «Добавить» → «Интерфейс». Параметры правятся в инспекторе, в коде компонент доступен как `this.scroll`, `this.button` и т.д. (или `obj.scroll` у другого объекта). Обычно интерфейс лежит на слое с параллаксом 0 (не двигается с камерой).",
      ...Object.values(UI_COMPONENTS).map((c) => ({ title: c.title, alias: c.alias, sig: "this." + c.prop, d: c.desc })),
      ["h", "Список с прокруткой"],
      "Объект (спрайт-фон или 9-slice панель) становится окном прокрутки. Всё, что стоит внутри него на сцене, прокручивается пальцем/мышью/колесом и обрезается по краям окна. Параметры: направление, раскладка (столбец/строка/сетка), отступы, инерция, пружина у краёв, постраничная прокрутка (карусель).",
      { sig: "this.scroll.add(spawn(\"Row\"))", d: "Добавить объект в список. С раскладкой «Столбец/Сетка» он сам встанет на место. Объекты, прикреплённые к строке через pinTo (надписи, иконки), прокручиваются и обрезаются вместе с ней.", ex: 'const list = game.find("Shop").scroll;\nfor (const item of items) {\n  const row = list.add(spawn("ShopRow"));\n  row.title.text = item.name;\n}' },
      { sig: "this.scroll.list(type, data, render)", d: "Виртуальный список на тысячи строк: существуют только видимые строки, при прокрутке они переиспользуются, render вызывается для строки, получившей новые данные. setData(arr) — обновить данные.", ex: 'onCreate() {\n  this.scroll.list("ScoreRow", scores, (row, s, i) => {\n    row.text = `${i + 1}. ${s.name} — ${s.points}`;\n  });\n}' },
      { sig: "scrollY · scrollTo(x, y, сек) · scrollToItem(obj) · scrollToBottom()", d: "Позиция и прокрутка из кода. Для карусели: page, pageCount, nextPage(), prevPage(), goToPage(n). Событие \"scroll\"." },
      "**Клики внутри списка.** `onClick()` у объектов внутри прокрутки срабатывает при отпускании и не срабатывает, если список тянули — можно спокойно листать кнопки. Списки можно вкладывать: горизонтальная карусель из вертикальных списков работает.",
      ["h", "Маска и обрезка"],
      { sig: "obj.mask = maskObj", d: "Показывать объект только там, где у maskObj непрозрачные пиксели (круглая аватарка, окно сложной формы). Сама маска может быть невидимой. null — снять.", ex: 'avatar.mask = game.find("AvatarCircle");' },
      { sig: "obj.clip = { x, y, width, height }", d: "Показывать только часть внутри прямоугольника (мировые координаты слоя). Прикреплённые через pinTo объекты обрезаются так же. null — снять.", ex: "// показать верхнюю половину\nthis.clip = { x: this.bbox.left, y: this.bbox.top, width: this.width, height: this.height / 2 };" },
      "Компонент **«Маска»** делает то же для всех объектов, стоящих внутри маски на сцене, и двигает их вместе с ней.",
      ["h", "9-slice"],
      { sig: "obj.nineSlice = [l, t, r, b]", d: "Углы картинки не растягиваются — панели и кнопки любого размера из одной маленькой картинки. В редакторе: объект → Свойства → 9-slice. sliceScale — масштаб краёв (для пиксель-арта).", ex: "panel.nineSlice = 12;\npanel.width = 400;" },
      ["h", "Кнопка"],
      { sig: "onClick() · this.button", d: "Наведение, нажатие (масштаб, тон), отключение, переключатель. onClick() вызывается при отпускании пальца над кнопкой. Если у спрайта есть анимации normal / hover / pressed / disabled — они включаются сами.", ex: 'onClick() { game.goto("Level1"); }' },
      "Для меню задайте у кнопки **При клике → Перейти на сцену** и выберите сцену. Чтобы одна кнопка открывала другую сцену, выделите её на сцене и выберите **Экземпляр → Переход**. Действие **Переключить звук** запоминает настройку игрока. У текстовой кнопки можно задать подписи для включённого и выключенного звука.",
      { sig: "button.enabled · button.checked · on(\"change\")", d: "Отключить кнопку; состояние переключателя (звук вкл/выкл).", ex: 'soundBtn.button.on("change", (on) => audio.muted = !on);' },
      { sig: "Параметр «Держать клавишу»", d: "Пока кнопку держат, считается нажатой клавиша: \"space\" — прыжок платформера, \"x\" — выстрел. Так делается экранное управление для телефонов, код игрока не меняется. Мультитач работает." },
      ["h", "Ползунок, полоса прогресса"],
      { sig: "this.slider.value · on(\"change\")", d: "Объект — дорожка; ручка и заливка — другие объекты, выбираются в параметрах.", ex: 'volume.slider.on("change", (v) => audio.volume = v / 100);' },
      { sig: "this.progress.value", d: "Показывает часть картинки обрезкой (не растягивая её). max — максимум, направление, плавность.", ex: "hpBar.progress.max = 5;\nhpBar.progress.value = player.hp;" },
      ["h", "Джойстик и поле ввода"],
      { sig: "this.joystick.x · y · angle · strength", d: "Экранный стик. С параметром «Управлять как стрелки» двигает «Платформер» и «8 направлений» без кода. «Только на сенсорных экранах» — прячется на компьютере.", ex: "if (stick.joystick.active) this.angle = stick.joystick.angle;" },
      { sig: "this.textInput.value · on(\"submit\")", d: "Текстовый объект становится полем ввода (имя игрока). Открывает экранную клавиатуру на телефоне.", ex: 'nameField.textInput.on("submit", (name) => storage.save("name", name));' },
      { sig: "ui.isPointerOverUI()", d: "Палец/мышь над элементом интерфейса — чтобы тап по кнопке не считался выстрелом в игре.", ex: 'if (input.mouse.pressed() && !ui.isPointerOverUI()) shoot();' },
      { sig: "input.pointers", d: "Все пальцы (мультитач) и зажатая кнопка мыши в этом кадре: id, x, y, pressed, released." },
    ],
  },
  {
    id: "localization", title: "Переводы и языки", icon: "type", blocks: [
      "В панели **Проект** откройте **Переводы → Новый ключ**. В записи `menu.play` введите «Играть» для русского языка. Другие языки добавляются через **Языки проекта**. У надписи выберите **Текст → Ключ перевода → menu.play**. Поле текста покажет перевод выбранного языка, карандаш откроет его запись. Кнопка **+** у ключа превращает обычный текст в перевод. Язык сцены действует и при запуске по F5.",
      { sig: "i18n.locale · i18n.locales · i18n.setLocale(code)", d: "Движок учитывает сохранённый выбор игрока, в Яндекс Играх — язык площадки, затем языки браузера. Запасной вариант — основной язык проекта. setLocale сохраняет выбор, обновляет надписи и отправляет сигнал localeChanged. Возвращает false для неподдерживаемого языка.", ex: 'i18n.setLocale("en");' },
      { sig: "i18n.t(key, params)", d: "Получить строку и подставить значения вместо {name}, {count} и других параметров. Если перевод пуст, движок ищет его в родительском и основном языке. Для отсутствующего ключа возвращается сам ключ.", ex: 'log(i18n.t("welcome", { name: "Alex" }));' },
      { sig: "text.setLocalizedText(key, params)", d: "Привязать надпись к ключу с параметрами. Вызывайте повторно при изменении счёта. При смене языка перевод обновится автоматически. Присваивание text вернёт обычный текст.", ex: 'this.setLocalizedText("hud.score", { score: game.vars.score });' },
      "В записи ключа включите **Склонения** и заполните формы рядом с примерами чисел. Для `score` русская форма `few` может содержать «{count} очка». Вызов `this.setLocalizedText('score', { count: 22 })` покажет «22 очка». Без числового параметра `count` используется основной текст. При выключении склонений введённые формы сохраняются.",
    ],
  },
  {
    id: "iso", title: "Изометрия и глубина", icon: "layers", blocks: [
      "Изометрические игры и вид сверху с «глубиной» (герой заходит за стены и деревья). Типичная сцена: слой **Пол** (обычный) с тайлмапом пола и слой **Main** с включённой **сортировкой по Y**, в нём стены (второй тайлмап), герой, враги, деревья.",
      ["h", "Изометрический тайлмап"],
      "Объект-тайлмап → Тайлсет → **Изометрия**. Тайл W×H — размер ромба клетки (обычно 2:1, например 64×32). **Высота картинки** — высота тайла в тайлсете: у стен и кубов она больше H, картинка стоит на клетке и торчит вверх (низ картинки = низ ромба). Столкновения, лучи и поиск пути работают по ромбам. Рисование кистью в редакторе — тоже по ромбам.",
      { sig: "map.toCell(x, y) · map.cellToWorld(col, row)", d: "Мировая точка → клетка и центр клетки → мировая точка. Работают и для обычных, и для изометрических карт.", ex: 'const map = game.find("Walls");\nconst c = map.toCell(player.x, player.y);\nif (map.getTile(c.col, c.row - 1) >= 0) log("сверху стена");' },
      { sig: "map.cellAtMouse() · map.cellPolygon(col, row)", d: "Клетка под мышью (или null) и её контур — 4 точки (ромб). Удобно подсвечивать клетку и строить по клику.", ex: 'onUpdate() {\n  const c = map.cellAtMouse();\n  if (c && input.mouse.pressed()) map.setTile(c.col, c.row, 2);\n}' },
      { sig: "map.isIsometric · map.tileImageHeight", d: "Изометрическая ли карта, высота картинки тайла." },
      ["h", "Сортировка по Y"],
      "Слой → **Сортировка по Y**: кто ниже на экране, тот впереди. Объекты сортируются по нижнему краю (ногам), тайлмап — по рядам клеток (в изометрии — по диагоналям), поэтому стены и персонажи перекрывают друг друга правильно. Пол держите на отдельном слое ниже, без сортировки. Опору спрайтов персонажей удобно ставить в ноги (Опора → низ по центру).",
      { sig: "obj.sortOffset", d: "Сдвиг точки сортировки в пикселях: + — объект рисуется так, будто стоит ниже (ближе к камере). Объекты, прикреплённые через pinTo (оружие, шапка), сортируются вместе с тем, к чему прикреплены, а между собой — по zIndex.", ex: "shadow.sortOffset = -1000; // тень всегда под персонажами" },
      { sig: "game.layer(\"Main\").ySort = true", d: "Включить или выключить сортировку из кода." },
      ["h", "Хитбокс по ногам"],
      "Объект → Хитбокс и точки → **Хитбокс, %** (или кнопка «Только ноги»). Коллизия занимает только низ спрайта: герой упирается в стену ногами, а верхней частью заходит за неё — как в изометрии и видах сверху и положено.",
      ["h", "Прозрачные стены"],
      "У героя включите **Виден сквозь стены** (объект → Свойства). Всё, что нарисовано поверх него и помечено как **Прозрачная стена**, становится полупрозрачным: стены (тайлмапы — по умолчанию), крыши, деревья, большие здания-спрайты. Тайлы прозрачнеют поштучно, спрайты — плавно.",
      { sig: "obj.xray · obj.occluder", d: "То же из кода: xray — объект видно сквозь стены, occluder — объект прозрачнеет, когда его закрывает.", ex: "player.xray = true;\ngame.find(\"House\").occluder = true;" },
      { sig: "iso.fadeAlpha", d: "Насколько прозрачными становятся стены (0..1, по умолчанию 0.35)." },
      ["h", "Изометрическая математика"],
      { sig: "iso.toScreen(gx, gy) · iso.toGrid(x, y)", d: "Сетка → экран и обратно без тайлмапа: x = (gx − gy)·w/2, y = (gx + gy)·h/2. Размер ромба — iso.tileWidth / iso.tileHeight (64×32) или третьим и четвёртым аргументом. Работает и для векторов: так движение «по сетке» превращается в движение по экрану.", ex: "// стрелки двигают героя вдоль осей сетки\nconst v = iso.toScreen(input.axisX, input.axisY);\nthis.x += v.x * dt * 3;\nthis.y += v.y * dt * 3;" },
      { sig: "iso.dir8(dx, dy)", d: "Направление вектора: \"E\", \"SE\", \"S\", \"SW\", \"W\", \"NW\", \"N\", \"NE\" — для выбора анимации ходьбы в 8 сторон (iso.dir8Index — номер 0..7).", ex: 'const d = iso.dir8(this.eightDir.vx, this.eightDir.vy);\nif (d) this.play("walk_" + d);' },
      "**Ограничение:** тела с поведением «Физика» с изометрическими тайлами не сталкиваются (только «8 направлений», «Платформер», «Движение к точке», лучи и запросы). Стены из объектов-спрайтов с поведением «Твёрдое препятствие» работают и с физикой.",
    ],
  },
  {
    id: "platform", title: "Площадки, реклама и покупки", icon: "download", blocks: [
      "Выберите **Poki**, **CrazyGames**, **Яндекс Игры** или веб в **Настройки → Сборка → Площадка** либо в меню «Экспорт». Для Яндекс Игр загрузите полученный ZIP в черновик игры в Консоли Яндекса.",
      "**В превью (F5)** реклама за награду предлагает досмотреть ролик или закрыть его раньше. Для Яндекс Игр также доступны тестовая оплата и отмена, восстановление покупок после перезапуска и локальный рейтинг.",
      "Движок сообщает площадке о готовности первой сцены, ставит игру на паузу и выключает звук на время рекламы. CrazyGames и Яндекс Игры сохраняют прогресс в облако через `storage`.",
      ["h", "Игровой процесс"],
      { sig: "platform.gameplayStart() · platform.gameplayStop()", d: "Сообщить площадке, что игрок играет / перестал (меню, пауза, смерть, конец уровня). Повторные вызовы безопасны.", ex: "// скрипт уровня\nonStart() { platform.gameplayStart(); }\nonEnd() { platform.gameplayStop(); }" },
      { sig: "platform.happyTime()", d: "Момент радости (CrazyGames): прошёл уровень, поставил рекорд." },
      ["h", "Реклама"],
      { sig: "await platform.showAd()", d: "Межстраничная реклама в естественной паузе: между уровнями, после смерти. Площадка сама решает, показывать ли (частоту ограничивает она). На время рекламы игра на паузе и без звука; gameplayStop/Start вызываются сами.", ex: 'async next() {\n  await platform.showAd();\n  game.goto("Level2");\n}' },
      { sig: "await platform.showRewardedAd()", d: "Реклама за награду — только по кнопке, которую игрок нажал сам («Воскреснуть за рекламу»). true — досмотрел, давайте награду.", ex: 'async onClick() {\n  if (await platform.showRewardedAd()) {\n    game.vars.coins += 100;\n  }\n}' },
      { sig: "on(\"adStart\") · on(\"adEnd\")", d: "Глобальные сигналы начала и конца рекламы (если нужно что-то кроме паузы и звука)." },
      ["h", "Покупки в Яндекс Играх"],
      { sig: "await platform.payments.getCatalog()", d: "Заведите товары в Консоли Яндекса. Метод вернёт массив товаров с ID, названием, картинкой и локализованной ценой. В F5 доступны примеры coins100 и no_ads.", ex: 'for (const item of await platform.payments.getCatalog()) log(item.id, item.title, item.price);' },
      { sig: "await platform.payments.purchase(id)", d: "Вызывайте по кнопке. При успехе получите productID и purchaseToken. Отмена и ошибка отклоняют Promise. Используйте один обработчик выдачи для новой покупки и для восстановления." },
      { sig: "await platform.payments.getPurchases() · consumePurchase(token)", d: "При каждом запуске получите покупки игрока. Сохраняйте начисление и обработанный токен в одной записи. После await storage.flush() подтвердите расходуемую покупку. Постоянные покупки проверяйте по productID при запуске.", ex: 'async function deliver({ productID, purchaseToken }) {\n  if (productID !== "coins100") return;\n  const wallet = storage.load("wallet", { coins: 0, applied: [] });\n  if (!wallet.applied.includes(purchaseToken)) {\n    wallet.coins += 100;\n    wallet.applied.push(purchaseToken);\n    storage.save("wallet", wallet);\n  }\n  await storage.flush();\n  await platform.payments.consumePurchase(purchaseToken);\n}\nfor (const item of await platform.payments.getPurchases()) await deliver(item);' },
      ["h", "Лидерборды Яндекс Игр"],
      { sig: "await platform.leaderboards.getEntries(name, options)", d: "Передайте техническое имя таблицы из Консоли. Топ доступен гостям. quantityTop задаёт число первых строк, includeUser и quantityAround добавляют соседей игрока.", ex: 'const { entries } = await platform.leaderboards.getEntries("best", { quantityTop: 10 });\nfor (const row of entries) log(row.rank, row.player.publicName, row.score);' },
      { sig: "await platform.leaderboards.setScore(name, score) · getPlayerEntry(name)", d: "Отправить результат и получить собственное место. У гостя setScore вернёт false. Если своей записи нет, getPlayerEntry вернёт null. Предложите войти по отдельной кнопке." },
      ["h", "Прочее"],
      { sig: "platform.name · isPoki · isCrazyGames · isYandex", d: "Выбранная площадка — poki, crazygames, yandex или web." },
      { sig: "platform.language · device · isMobile", d: "Язык игрока (\"ru\", \"en\"…) и тип устройства.", ex: 'title.text = platform.language === "ru" ? "Играть" : "Play";' },
      { sig: "await platform.getUser() · login()", d: "Профиль игрока CrazyGames или Яндекс Игр в виде { name, avatar }. У гостя вернётся null. Вызывайте login() по нажатию игрока." },
      { sig: "await platform.shareURL(params) · platform.urlParam(name)", d: "Ссылка на игру с параметрами и чтение параметра из ссылки (вызов друга, сид уровня)." },
      { sig: "platform.sdk", d: "Исходный SDK площадки. В Яндекс Играх это инициализированный ysdk, в превью значение равно null." },
    ],
  },
  {
    id: "recipes", title: "Рецепты", icon: "list", blocks: () => RECIPES.flatMap((r) => [["h", r.title], r.d, ["code", r.code]]),
  },
];

const BEH_EX = {
  platform: 'if (this.platform.onFloor && input.pressed("down")) this.platform.fallThrough();',
  eightDir: "this.eightDir.maxSpeed = input.down(\"shift\") ? 300 : 150; // бег",
  bullet: "this.bullet.speed = 600;\nthis.bullet.angleOfMotion = this.angle;",
  physics: "this.physics.applyImpulse(0, -400 * this.physics.mass);",
  moveTo: "this.moveTo.moveTo(input.mouse.x, input.mouse.y);",
  fade: "this.fade.restart();",
  sine: "this.sine.magnitude = 20;",
  dragDrop: "if (this.dragDrop.isDragging) this.opacity = 0.7;",
};

export const RECIPES = [
  { id: "shoot", title: "Стрельба", d: "Привяжите действие fire к пробелу в разделе «Управление». Объект Bullet использует поведения «Пуля» и «Уничтожать за сценой».", code: `onCreate() {
  this.weapon = cooldown(0.25);
}
onUpdate() {
  if (!game.paused && input.actionDown("fire") && this.weapon.tryUse()) {
    const b = this.spawn("Bullet");
    b.angle = this.flipX ? 180 : 0;
    audio.play("shoot", { volume: 0.4 });
  }
}` },
  { id: "pressure-plate", title: "Нажимная плита", d: "Задайте персонажам тег Player. В ссылке door у плиты выберите закрытую дверь с поведением «Твёрдое препятствие». Последний ушедший или удалённый персонаж освобождает плиту.", code: `onCreate() {
  this.players = new Set();
}
onCollide(other) {
  if (!other.is("Player")) return;
  this.players.add(other);
  this.setDoorOpen(true);
}
onCollisionExit(other) {
  if (this.players.delete(other) && this.players.size === 0) this.setDoorOpen(false);
}
setDoorOpen(open) {
  const door = this.refs.door;
  if (!door) return;
  door.solid.enabled = !open;
  door.visible = !open;
}` },
  { id: "aim", title: "Стрельба в сторону мыши", d: "Для вида сверху.", code: `onUpdate(dt) {
  this.lookAt(input.mouse.x, input.mouse.y);
  if (input.mouse.pressed()) {
    const b = this.spawn("Bullet");
    b.angle = this.angle;
  }
}` },
  { id: "patrol", title: "Враг ходит туда-сюда", d: "Поведение «Платформер» с выключенным управлением по умолчанию.", code: `onCreate() {
  this.dir = -1;
}

onUpdate(dt) {
  if (this.dir < 0) this.platform.simulateLeft();
  else this.platform.simulateRight();
  // развернуться у стены или у края обрыва
  const ahead = this.x + this.dir * 20;
  const ground = raycast(ahead, this.y, ahead, this.y + 40);
  if (this.solidAt(this.dir * 2, -2) || !ground.hit) this.dir *= -1;
  this.flipX = this.dir > 0;
}` },
  { id: "chase", title: "Враг преследует игрока", d: "Догоняет, если игрок ближе 300 пикселей.", code: `onUpdate(dt) {
  const p = game.find("player");
  if (p && this.distanceTo(p) < 300) {
    this.moveToward(p, 120 * dt);
    this.flipX = p.x < this.x;
  }
}` },
  { id: "pickup", title: "Сбор монет и счёт", d: "В скрипте игрока. Текст на UI-слое показывает счёт.", code: `onCollide(other) {
  if (other.is("Coin")) {
    game.vars.score = (game.vars.score || 0) + 1;
    audio.play("coin");
    other.destroy();
  }
}

// в скрипте текстового объекта Score:
// onUpdate() { this.text = "Монеты: " + (game.vars.score || 0); }` },
  { id: "health", title: "Здоровье и неуязвимость после удара", d: "Полсекунды мигания, в это время урон не проходит.", code: `onCreate() {
  this.hp = 3;
  this.invulnerable = 0;
}

onUpdate(dt) {
  this.invulnerable -= dt;
}

onCollide(other) {
  if (other.is("Enemy") && this.invulnerable <= 0) {
    this.hp--;
    this.invulnerable = 1;
    this.flash(0.1, 1);
    camera.shake(6, 0.2);
    if (this.hp <= 0) game.restart();
  }
}` },
  { id: "stomp", title: "Прыжок на врага сверху", d: "Как в классических платформерах.", code: `onCollide(other) {
  if (other.is("Enemy")) {
    if (this.platform.vy > 0 && this.bbox.bottom < other.y) {
      other.destroy();
      this.platform.vy = -400; // отскок
    } else {
      game.restart();
    }
  }
}` },
  { id: "button", title: "Кнопка в меню", d: "Спрайт или текст на UI-слое.", code: `onUpdate() {
  this.scale = this.isMouseOver ? 1.1 : 1; // подсветка при наведении
}

onClick() {
  audio.play("click");
  game.goto("Level1");
}` },
  { id: "pause", title: "Пауза", d: "В главном скрипте main.js. Текст «Пауза» с именем pauseText на UI-слое.", code: `onUpdate(dt) {
  if (input.pressed("escape")) {
    game.paused = !game.paused;
    const t = game.find("pauseText");
    if (t) t.visible = game.paused;
  }
}` },
  { id: "levels", title: "Переход на следующий уровень", d: "Объект Exit на каждом уровне; сцены называются Level1, Level2…", code: `onCollide(other) {
  if (other.is("Exit")) {
    const n = parseInt(game.scene.replace("Level", "")) + 1;
    game.goto(game.project.scenes.some((s) => s.name === "Level" + n) ? "Level" + n : "Win");
  }
}` },
  { id: "waves", title: "Волны врагов", d: "Скрипт сцены: каждые 2 секунды враг в случайном месте сверху, волны ускоряются.", code: `export default class extends Scene {
  onStart() {
    this.delay = 2;
    this.next = this.delay;
  }
  onUpdate(dt) {
    this.next -= dt;
    if (this.next <= 0) {
      spawn("Enemy", random(50, game.layoutWidth - 50), -40);
      this.delay = Math.max(0.4, this.delay * 0.95);
      this.next = this.delay;
    }
  }
}` },
  { id: "best", title: "Рекорд", d: "Сохраняется в браузере между запусками.", code: `const best = storage.load("best", 0);
if (game.vars.score > best) {
  storage.save("best", game.vars.score);
}
game.find("bestText").text = "Рекорд: " + storage.load("best", 0);` },
  { id: "topdown", title: "Движение вид сверху без поведения", d: "Нормализуем диагональ, чтобы по ней не было быстрее.", code: `onUpdate(dt) {
  let dx = input.axisX, dy = input.axisY;
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  this.x += dx * 220 * dt;
  this.y += dy * 220 * dt;
}` },
  { id: "fsm", title: "Враг на состояниях: патруль → погоня → атака", d: "Каждое состояние — свои методы. Таймеры внутри состояния отменяются при выходе из него.", code: `export default class Enemy extends Sprite {
  onCreate() { this.state = "patrol"; this.dir = 1; }

  update_patrol(dt) {
    this.x += this.dir * 60 * dt;
    if (this.solidAt(this.dir * 2, 0)) this.dir *= -1;
    if (this.distanceTo(game.find("player")) < 220) this.state = "chase";
  }

  update_chase(dt) {
    const p = game.find("player");
    if (!p) return (this.state = "patrol");
    this.moveToward(p, 130 * dt);
    if (this.distanceTo(p) < 40) this.state = "attack";
    else if (this.distanceTo(p) > 400) this.state = "patrol";
  }

  async enter_attack() {
    this.play("attack", true);
    await this.wait(0.3);                  // замах
    const p = this.overlaps("Player");
    if (p && p.has("health")) p.health.damage(1);
    await this.wait(0.5);                  // отдых
    this.state = "chase";
  }
}` },
  { id: "signals", title: "Счёт и эффекты через сигналы", d: "Враги не знают про счёт и эффекты: они только сообщают о смерти. Всё остальное — в одном месте (скрипт сцены или main.js).", code: `// в поведении Health (или в скрипте врага) при смерти:
this.emit("died");

// в скрипте сцены:
export default class extends Scene {
  onStart() {
    on("Enemy/died", (e) => {
      game.vars.score += 10;
      spawn("Sparkle", e.x, e.y).burst(20);
    });
    on("Player/died", () => this.after(1, () => game.restart()));
  }
}` },
  { id: "healthcomp", title: "Поведение «Здоровье» для любых объектов", d: "Создайте: Поведения → Добавить → «Создать своё поведение…» → Health. Потом добавляйте его игроку, врагам, ящикам.", code: `export default class Health extends Behavior {
  static params = { max: 3, invulnerable: 0.5 };
  onCreate() { this.hp = this.max; this.safe = 0; }
  onUpdate(dt) { this.safe -= dt; }
  damage(n = 1) {
    if (this.safe > 0) return;
    this.hp -= n;
    this.safe = this.invulnerable;
    this.object.flash(0.08, this.invulnerable);
    this.emit("hurt", this.hp);
    if (this.hp <= 0) { this.emit("died"); this.object.destroy(); }
  }
  heal(n = 1) { this.hp = Math.min(this.max, this.hp + n); this.emit("hurt", this.hp); }
}` },
  { id: "revive", title: "Воскрешение за рекламу", d: "Кнопка ReviveButton (с компонентом «Кнопка») на экране смерти. Работает на Poki и CrazyGames; в превью — симуляция.", code: `export default class ReviveButton extends Sprite {
  async onClick() {
    this.button.enabled = false;
    if (await platform.showRewardedAd()) {
      game.vars.hp = 3;
      game.goto(game.vars.lastLevel);
    } else {
      this.button.enabled = true;
    }
  }
}` },
  { id: "levelads", title: "Реклама между уровнями", d: "Скрипт сцены уровня.", code: `export default class extends Scene {
  onStart() { platform.gameplayStart(); }
  async win() {
    platform.gameplayStop();
    platform.happyTime();
    await platform.showAd();      // площадка сама решает, показывать ли
    game.goto("Level2");
  }
}` },
  { id: "leaderboard", title: "Таблица рекордов на 1000 строк", d: "Объект Board с компонентом «Прокрутка», строка ScoreRow — текстовый объект.", code: `export default class Board extends Sprite {
  onCreate() {
    const scores = storage.load("scores", []);
    this.scroll.list("ScoreRow", scores, (row, s, i) => {
      row.text = \`\${i + 1}. \${s.name}   \${s.points}\`;
    });
  }
}` },
  { id: "skel", title: "Персонаж-скелет: ходьба и удар", d: "Объект вида «Скелет» с поведением «Платформер».", code: `export default class Hero extends Skeleton {
  onUpdate(dt) {
    if (this.attacking) return;
    const vx = this.platform.vx;
    if (vx !== 0) this.flipX = vx < 0;
    this.play(Math.abs(vx) > 10 ? "ходьба" : "стоит");
    if (input.pressed("x")) {
      this.attacking = true;
      this.play("удар", false);
    }
  }
  onAnimationEnd(name) {
    if (name === "удар") this.attacking = false;
  }
}` },
];

// ------------------------------------------------------------------ rendering
const blocksOf = (t) => (typeof t.blocks === "function" ? t.blocks() : t.blocks);
function inline(text) {
  const out = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    out.push(text.slice(last, m.index));
    const s = m[0];
    out.push(s[0] === "`" ? h("code", {}, s.slice(1, -1)) : h("b", {}, s.slice(2, -2)));
    last = re.lastIndex;
  }
  out.push(text.slice(last));
  return out;
}
function codeBlock(code) {
  return h("div", { class: "doc-code" }, h("pre", {}, code), h("div", { class: "doc-code-acts" },
    btn("Вставить в скрипт", () => insertIntoEditor(code), { cls: "ghost", icon: "addBox", title: "Вставить в открытый скрипт в место курсора" }),
    ibtn("copy", "Копировать", () => { navigator.clipboard?.writeText(code); toast("Скопировано"); }, { size: 14 })));
}
function renderBlock(b) {
  if (typeof b === "string") return h("p", { class: "doc-p" }, inline(b));
  if (Array.isArray(b)) return b[0] === "code" ? codeBlock(b[1]) : h("h4", { class: "doc-h" }, b[1]);
  return h("div", { class: "doc-entry", "data-sig": b.sig }, b.title ? h("b", {}, b.title) : null, h("div", { class: "doc-sig" }, b.sig), b.d ? h("div", { class: "doc-d" }, b.d.split("\n").map((l) => h("div", {}, inline(l)))) : null, b.ex ? codeBlock(b.ex) : null);
}
function blockText(b) { return typeof b === "string" ? b : Array.isArray(b) ? b[1] : `${b.sig} ${b.d || ""} ${b.ex || ""}`; }

/** Flat list of searchable entries for the palette: { topic, title, text } */
export function docIndex() {
  const out = [];
  for (const t of DOCS) {
    out.push({ topic: t.id, title: t.title, entry: null });
    for (const b of blocksOf(t)) if (b && typeof b === "object" && !Array.isArray(b)) out.push({ topic: t.id, title: b.sig, entry: b.sig });
  }
  for (const r of RECIPES) out.push({ topic: "recipes", title: "Рецепт: " + r.title, entry: r.title });
  return out;
}

let api = null;
export function create(el) {
  const state = { topic: store.get("docTopic", "first-game"), q: "" };
  const search = h("input", { placeholder: "Поиск по справке…", spellcheck: "false" });
  const nav = h("div", { class: "doc-nav-list" });
  const body = h("div", { class: "pane-in doc-body" });
  const pane = h("div", { class: "objed-pane" }, body);
  el.append(h("div", { class: "objed" }, h("div", { class: "objed-body" }, h("nav", { class: "objed-nav" }, h("div", { class: "filter" }, icon("search", 14), search), nav), pane)));

  function renderNav() {
    nav.innerHTML = "";
    for (const [label, topics] of [
      ["Начало работы", DOCS.filter((t) => ["first-game", "start"].includes(t.id))],
      ["Рецепты", DOCS.filter((t) => t.id === "recipes")],
      ["Справочник", DOCS.filter((t) => !["first-game", "start", "recipes"].includes(t.id))],
    ]) {
      nav.append(h("h3", { class: "doc-group" }, label));
      for (const t of topics) nav.append(h("button", { class: "tree-row" + (t.id === state.topic && !state.q ? " active" : ""), onclick: () => show(t.id) },
        h("span", { class: "ico" }, icon(t.icon, 14)), h("span", { class: "name" }, t.id === "recipes" ? "Все рецепты" : t.title)));
    }
  }
  function show(topic, anchor) {
    state.topic = topic;
    state.q = "";
    search.value = "";
    store.set("docTopic", topic);
    const t = DOCS.find((x) => x.id === topic) || DOCS[0];
    body.innerHTML = "";
    body.append(h("h2", { class: "doc-title" }, t.title), ...blocksOf(t).map(renderBlock));
    renderNav();
    pane.scrollTop = 0;
    if (anchor != null) requestAnimationFrame(() => {
      const target = typeof anchor === "number" ? body.children[anchor + 1] : [...body.querySelectorAll(".doc-entry, .doc-h")].find((x) => (x.dataset.sig || x.textContent) === anchor);
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "start" });
        target.classList.add("flash");
        setTimeout(() => target.classList.remove("flash"), 1200);
      }
    });
  }
  function find(q) {
    state.q = q.trim().toLowerCase();
    if (!state.q) return show(state.topic);
    body.innerHTML = "";
    const words = state.q.split(/\s+/);
    const matches = (text) => words.every((w) => text.toLowerCase().includes(w));
    const results = [];
    for (const t of DOCS) {
      const blocks = blocksOf(t);
      const topicMatches = matches(t.title);
      if (topicMatches) results.push({ topic: t, title: t.title, excerpt: blockText(blocks[0]), rank: 0 });
      let heading = "";
      blocks.forEach((block, index) => {
        const isHeading = Array.isArray(block) && block[0] === "h";
        if (isHeading) heading = block[1];
        const text = blockText(block);
        const label = block.title || block.sig || (isHeading ? heading : "");
        const content = [label, text, block.alias].join(" ");
        if (!matches(topicMatches ? content : t.title + " " + content)) return;
        const excerpt = isHeading && blocks[index + 1] ? blockText(blocks[index + 1]) : text;
        results.push({ topic: t, index, title: label || heading || t.title, excerpt,
          rank: matches(label) || matches(block.sig || "") ? 0 : 1 });
      });
    }
    results.sort((a, b) => a.rank - b.rank);
    for (const result of results) {
      const text = result.excerpt.replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim();
      const at = Math.max(0, text.toLowerCase().indexOf(words[0]) - 36);
      const snippet = (at ? "…" : "") + text.slice(at, at + 135) + (at + 135 < text.length ? "…" : "");
      body.append(h("button", { class: "doc-result", onclick: () => show(result.topic.id, result.index) },
        result.title !== result.topic.title ? h("small", {}, result.topic.title) : null,
        h("b", {}, result.title), snippet ? h("span", {}, snippet) : null));
    }
    if (!results.length) body.append(h("div", { class: "empty" }, "Ничего не найдено. Попробуйте «прыжок», «звук» или «камера»."));
    pane.scrollTop = 0;
    renderNav();
  }
  search.addEventListener("input", () => find(search.value));
  search.addEventListener("keydown", (e) => { if (e.key === "Escape") { search.value = ""; find(""); } });
  show(state.topic);
  api = { show, find: (q) => {
    for (const [topic, schema] of [["beh", BEHAVIORS], ["ui", UI_COMPONENTS]]) {
      if (Object.values(schema).some((b) => q === "this." + b.prop)) {
        return show(topic, q);
      }
    }
    q = q.replace(/^this\./, "");
    search.value = q;
    find(q);
    search.focus();
  } };
  return { props: () => null, onShow() { if (!state.q) show(state.topic); } };
}
/** Called by app after the tab exists */
export function docsApi() { return api; }
