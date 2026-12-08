import { finish, run } from "../systems/Campaign.js";

export default class Ferry extends Sprite {
  onCreate() {
    this.berth = { x: this.x, y: this.y };
    this.approach();
  }
  approach() {
    const remaining = run.signalLeft ?? Infinity;
    this.visible = !!run.flags.beacon && remaining <= 16;
    if (!this.visible) return;
    const distance = Math.max(0, remaining) * 12;
    this.setPosition(this.berth.x - distance, this.berth.y + distance * 0.5);
  }
  onUpdate() { this.approach(); }
  available() { return this.visible && run.signalLeft === 0; }
  prompt() { return "Подняться на борт"; }
  use() { if (this.available()) finish(); }
}
