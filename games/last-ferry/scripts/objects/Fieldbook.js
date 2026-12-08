import { areas, clock, depart, mark, objective, run, switching } from "../systems/Campaign.js";
import { changeVolume } from "../systems/Save.js";
import { capacity, loadCount } from "../systems/Inventory.js";
import { directions, guide, heading } from "../systems/Navigation.js";
import FieldMap from "../systems/FieldMap.js";

export default class Fieldbook extends Text {
  onCreate() {
    this.hero = game.first("Survivor");
    this.map = new FieldMap();
    this.tip = "";
    this.until = 0;
    this.mode = "";
    this.focus = null;
    on("notice", text => { this.tip = text; this.until = game.time + 5; this.refresh(); });
    on("focus", obj => { this.focus = obj; this.refresh(); });
    on("clock", () => this.refresh());
    on("change", () => this.refresh());
    on("letter", (title, story) => this.open("letter", title, story));
    on("dial", () => { this.channel = 12; this.open("dial"); });
    on("switchboard", () => { this.switches = ""; this.open("switchboard"); });
    this.refresh();
  }
  refresh() {
    this.text = areas[game.scene] + "   /   День " + run.day + "   " + clock();
    const g = guide();
    game.find("objective").text = (g ? heading(this.hero, g) + "   " : "") + objective()[2];
    game.find("vitals").text = "Здоровье " + run.hp + "    Дыхание " + Math.round(this.hero.stamina) +
      "    •    [1] Бинт " + run.bag.wrap + "    [2] Паёк " + run.bag.meal + "    [3] Приманка " + run.bag.tin;
    const timer = run.flags.beacon && game.scene === "Docks" ? (run.signalLeft > 0 ? "До катера " + Math.ceil(run.signalLeft) + " с" : "Катер у трапа") : "";
    game.find("message").text = this.until > game.time ? this.tip : timer || "WASD — идти    Shift — бег    C — красться    Пробел — оттолкнуть    Tab — карта";
    game.find("action").text = this.focus?.available?.() === false || !this.focus ? "" : "[E]  " + this.focus.prompt();
  }
  open(mode, title = "", body = "") {
    this.mode = mode;
    game.paused = true;
    for (const layer of ["Paper","Ink"]) game.layer(layer).visible = true;
    game.layer("Chart").visible = mode === "journal";
    const head = game.find("pageTitle"), page = game.find("pageBody");
    head.text = title;
    page.text = body;
    if (mode === "journal") {
      head.text = "Полевой журнал";
      page.text = "ДЕНЬ " + run.day + "  /  " + areas[game.scene] + "\n\n" + objective()[2] +
        "\n\nВыходы на местности\n" + directions(this.hero) +
        "\n\nРюкзак: " + loadCount(run.bag) + " / " + capacity + "     Письма: " + run.letters.length + " / 3" +
        "\n\nБанку бросают клавишей [3] в сторону курсора. Заражённые идут на звук, когда теряют вас из виду.";
    }
    if (mode === "pause") {
      head.text = "Пауза";
      page.text = "[Esc]   Продолжить\n[V]       Громкость: " + Math.round(audio.volume*100) +
        "%\n[Tab]   Полевой журнал\n[M]      В главное меню\n\nПрогресс записывается в диспетчерской.";
    }
    if (mode === "dial") {
      head.text = "Речной диапазон";
      page.text = "Контакты припаяны. Сквозь треск слышно обрывки голосов. На найденной катушке указан канал 16.\n\n←   Канал " + this.channel + "   →\n\n[Enter]   Передать позывной";
    }
    if (mode === "switchboard") {
      head.text = "Щит береговой сети";
      page.text = "Под стеклом карточка дежурного:\n«Сперва землю, затем берег, последним — огонь».\n\n[1]  Огонь     [2]  Земля     [3]  Берег\n\nВключены: " + (this.switches || "—");
    }
    game.find("legend").visible = mode === "journal";
  }
  close() {
    for (const layer of ["Paper","Chart","Ink"]) game.layer(layer).visible = false;
    this.mode = "";
    game.paused = false;
    this.refresh();
  }
  onUpdate() {
    if (switching) return;
    if (input.pressed("escape")) {
      if (this.mode) this.close(); else this.open("pause");
      return;
    }
    if (input.pressed("tab")) {
      if (this.mode === "journal") this.close(); else this.open("journal");
      return;
    }
    if (this.mode === "journal") this.map.render();
    if (this.mode === "pause") {
      if (input.pressed("v")) { changeVolume(); this.open("pause"); }
      if (input.pressed("m")) depart("Menu");
    }
    if (this.mode === "letter" && input.pressed("enter")) this.close();
    if (this.mode === "dial") {
      if (input.pressed("left") || input.pressed("right")) {
        this.channel = 10 + (this.channel - 10 + (input.pressed("left") ? 9 : 1)) % 10;
        audio.play("static", { volume: 0.32 });
        this.open("dial");
      }
      if (input.pressed("enter")) {
        if (this.channel !== 16) { audio.play("static"); return; }
        this.close();
        audio.play("tuned");
        mark("radio", "«Диспетчерская, слышу вас. Список в аптеке. Выходим на третье утро». Можно ложиться.");
      }
    }
    if (this.mode === "switchboard") {
      for (const key of ["1","2","3"]) if (input.pressed(key)) {
        this.switches += key;
        if (!"231".startsWith(this.switches)) { this.switches = ""; audio.play("static"); }
        else audio.play("tuned", { volume: 0.4 });
        if (this.switches === "231") {
          this.close();
          mark("power", "Напряжение есть. Теперь нужен створный огонь у воды.");
        } else this.open("switchboard");
        break;
      }
    }
  }
}
