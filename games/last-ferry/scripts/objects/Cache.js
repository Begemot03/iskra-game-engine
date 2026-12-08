import { run } from "../systems/Campaign.js";
import { take, supplies } from "../systems/Inventory.js";
export default class Cache extends Sprite {
  onCreate() {
    this.key = game.scene + "/" + this.name;
    let hash = run.seed;
    for (const char of this.key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    this.item = this.stock || Object.keys(supplies)[(hash >>> 0) % 3];
    this.opacity = this.available() ? 1 : 0.42;
  }
  available() { return !run.loot[this.key]; }
  prompt() { return "Взять • " + supplies[this.item]; }
  use() {
    if (!take(run.bag, this.item)) return emit("notice", "Рюкзак полон. Используйте припас [1–3] или оставьте находку.");
    run.loot[this.key] = true;
    this.opacity = 0.42;
    audio.play("bag");
    emit("notice", "В рюкзаке: " + supplies[this.item]);
    emit("change");
  }
}
