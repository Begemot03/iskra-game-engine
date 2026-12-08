import { run, mark } from "../systems/Campaign.js";
export default class Gate extends Sprite {
  onCreate() {
    this.key = game.scene + "/" + this.name;
    const map = game.first("Masonry");
    map.setTileAt(this.x, this.y, run.flags[this.key] ? -1 : 4);
    this.opacity = run.flags[this.key] ? 0.28 : 1;
  }
  available() { return !run.flags[this.key]; }
  prompt() { return run.flags.tool ? "Открыть замок ключом" : "Сорвать засов • громко"; }
  use() {
    game.first("Masonry").setTileAt(this.x, this.y, -1);
    if (!run.flags.tool) emit("noise", this, 650, true);
    audio.play(run.flags.tool ? "bag" : "clang");
    this.opacity = 0.28;
    mark(this.key, "Проход свободен.");
  }
}
