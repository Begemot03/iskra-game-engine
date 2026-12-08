import { run, mark, rest } from "../systems/Campaign.js";

const actions = {
  isolate() { mark("isolate", "Сигнализация депо обесточена. Теперь щит можно вскрыть тихо."); },
  fuse() {
    if (!run.flags.isolate) {
      audio.play("clang");
      emit("noise", this, 1050, true);
    }
    return mark("fuse", "Предохранитель цел. Катушка лежит на верстаке мастерской в другом конце депо."); },
  coil() { return mark("coil", "На катушке процарапано: «Речники — канал 16». Теперь можно чинить приёмник."); },
  radio() {
    if (run.flags.radio) return emit("notice", "«Причал указан в журнале эвакуации. Копия в аптеке. Выходим на третье утро».");
    if (!run.flags.fuse || !run.flags.coil) return emit("notice", "Сгорели катушка и предохранитель. Запасные есть в депо, за жилыми дворами.");
    emit("dial");
  },
  bed() {
    if (run.day === 3) return emit("notice", "Катер придёт сегодня. Пора на речной вокзал.");
    if (!(run.day === 1 ? run.flags.radio : run.flags.route && run.flags.cargo))
      return emit("notice", "До ночлега осталось дело. Сверьтесь с журналом [Tab].");
    rest();
    emit("notice", run.day === 2 ? "День 2. Речникам нужен груз. В больничном квартале хранят список эвакуации." : "День 3. Вода отступила. Путь на вокзал открыт.");
  },
  manifest() {
    if (run.day < 2) return emit("notice", "На двери аптеки: «Дежурная с ключом придёт завтра утром».");
    mark("route", "В журнале: причал № 4. Речники примут медикаменты или ящик провизии.");
  },
  cargo() {
    if (!run.flags.route) return emit("notice", "Сначала узнайте в аптеке, что нужно экипажу.");
    run.freight = this.freight;
    if (this.freight === "лекарства") {
      audio.play("clang");
      emit("noise", this, 1000, true);
    }
    mark("cargo", this.freight === "лекарства" ? "Сработала сигнализация холодильника. Забирайте лекарства и уходите!" : "Тяжёлый ящик мешает бежать. Несите его в диспетчерскую.");
  },
  tool() { mark("tool", "Связка ключей открывает ворота без шума и короткий путь со склада на причал."); },
  power() { emit("switchboard"); },
  beacon() {
    if (!run.flags.power) return emit("notice", "Нет питания. Найдите рубильник подстанции в западном крыле вокзала.");
    run.signalLeft = 100;
    mark("beacon", "Створный огонь зажжён. Катер в пути — приготовьтесь к шуму.");
    emit("noise", this, 1400, true);
    audio.play("horn");
  },

  bell() {
    if (this.nextBell > game.time) return emit("notice", "Механизм звонка ещё взводится.");
    this.nextBell = game.time + 12;
    emit("noise", this, 1000, true);
    audio.play("clang");
    emit("notice", "Звон разносится вдоль путей. Уходите, пока заражённые идут на звук.");
  },
  letter() {
    if (!run.letters.includes(this.name)) run.letters.push(this.name);
    emit("letter", this.caption, this.story);
    emit("change");
  }
};

export default class Station extends Sprite {
  prompt() { return this.caption; }
  available() {
    if (this.task === "letter" || this.task === "radio" || this.task === "bed" || this.task === "bell") return true;
    return !run.flags[this.task];
  }
  use() { actions[this.task].call(this); }
}
