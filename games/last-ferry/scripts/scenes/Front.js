import { begin, depart, run } from "../systems/Campaign.js";
import { changeVolume, readCheckpoint } from "../systems/Save.js";

export default class Front extends Scene {
  onStart() {
    game.paused = false;
    camera.stopFollow();
    const saved = readCheckpoint();
    this.canResume = saved && !saved.completed;
    this.confirm = false;
    const title = game.find("title"), copy = game.find("copy");
    if (game.scene === "Lost") {
      title.text = "Эфир оборвался";
      copy.text = "В наушниках остался только шум реки.\n\nМожно вернуться к последней записи в диспетчерской и выбрать другой путь.";
    } else if (game.scene === "Ending") {
      title.text = "На другом берегу";
      copy.text = "Причал исчезает в тумане. На палубе пахнет соляркой и мокрым деревом.\n\n" +
        (run.freight === "лекарства" ? "Фельдшер уже распаковывает ваши лекарства." : "Из ваших запасов кок готовит первую горячую еду.") +
        "\nПисьма, вывезенные из города: " + run.letters.length + " из 3.";
    }
    this.labels();
    on("menuAction", action => this.choose(action));
    this.ambience = audio.play("water", { volume: 0.3, loop: true });
  }
  labels() {
    const lost = game.scene === "Lost";
    game.find("primary").text = game.scene === "Ending" ? "В главное меню    ↵" : this.canResume ? (lost ? "Повторить вылазку    ↵" : "Продолжить смену    ↵") : "Начать смену    ↵";
    const second = game.find("secondary");
    second.visible = game.scene !== "Ending" && !!this.canResume;
    second.text = this.confirm ? "Стереть прошлую смену?   [N] ещё раз" : "Начать заново    [N]";
    game.find("volume").text = "Громкость    " + Math.round(audio.volume * 100) + "%    [V]";
  }
  choose(action) {
    if (action === "volume") changeVolume();
    if (action === "primary") {
      if (game.scene === "Ending") return depart("Menu");
      return begin(this.canResume);
    }
    if (action === "secondary" && game.find("secondary").visible) {
      if (this.confirm) return begin(false);
      this.confirm = true;
    }
    this.labels();
  }
  onUpdate() {
    if (input.pressed("enter")) this.choose("primary");
    if (input.pressed("n")) this.choose("secondary");
    if (input.pressed("v")) this.choose("volume");
    if (input.pressed("escape") && this.confirm) { this.confirm = false; this.labels(); }
  }
  onEnd() { this.ambience?.stop(); }
}
