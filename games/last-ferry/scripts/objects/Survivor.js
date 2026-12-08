import { run, depart, switching } from "../systems/Campaign.js";
import { spend } from "../systems/Inventory.js";
import { clearSight, groundDistance, walk } from "../systems/Motion.js";

export default class Survivor extends Sprite {
  onCreate() {
    this.stamina = 100;
    this.stepTime = this.grace = this.pushDelay = 0;
    this.focus = null;
  }
  wound() {
    if (this.grace > 0 || switching) return;
    this.grace = 1.8;
    run.hp = Math.max(0, run.hp - 22);
    camera.shake(4, 0.18);
    this.flash(0.12, 0.7);
    audio.play("hurt");
    emit("notice", "Рана! Отойдите за угол. [1] — перевязка.");
    emit("change");
    if (!run.hp) depart("Lost");
  }
  useSupply(item) {
    if (item === "wrap" && run.hp === 100) return emit("notice", "Повязка пока не нужна.");
    if (!spend(run.bag, item)) return emit("notice", "В рюкзаке пусто в этом кармане.");
    if (item === "wrap") run.hp = Math.min(100, run.hp + 44);
    if (item === "meal") { this.stamina = 100; run.hp = Math.min(100, run.hp + 12); }
    if (item === "tin") {
      const dx = input.mouse.x - this.x, dy = input.mouse.y - this.y;
      const scale = Math.min(1, 260 / (Math.hypot(dx, dy) || 1));
      const landing = raycast(this.x, this.y, this.x + dx * scale, this.y + dy * scale);
      const target = { x: this.x + dx * scale, y: this.y + dy * scale };
      if (landing.hit) { target.x = landing.x - dx * 0.015; target.y = landing.y - dy * 0.015; }
      emit("noise", target, 620, true);
      audio.play("clang");
      emit("notice", "Звон банки отвлечёт тех, кто вас потерял.");
    } else audio.play("bag");
    emit("change");
  }
  onUpdate(dt) {
    if (!dt || game.paused || switching) return;
    this.grace -= dt;
    this.pushDelay -= dt;
    const dx = input.axisX, dy = input.axisY, len = Math.hypot(dx, dy);
    const stealth = input.down("c"), sprint = len && input.down("shift") && !stealth && !this.wind;
    const carryingFood = run.day === 2 && run.freight === "провизия";
    const speed = stealth ? 56 : sprint ? (carryingFood ? 145 : 192) : 110;
    this.stamina = clamp(this.stamina + dt * (sprint ? -17 : 9), 0, 100);
    if (!this.stamina) this.wind = true;
    if (this.stamina > 25) this.wind = false;
    this.sneaking = stealth;
    this.moving = walk(this, dx / (len || 1) * speed * dt, dy / (len || 1) * speed * dt * 0.5);
    this.stepTime -= dt;
    if (this.moving && this.stepTime <= 0) {
      this.stepTime = sprint ? 0.31 : stealth ? 0.66 : 0.48;
      audio.play("step", { volume: stealth ? 0.09 : 0.24, rate: random(0.9, 1.1) });
      emit("noise", this, stealth ? 24 : sprint ? 275 : 90, false);
    }
    if (input.pressed("space") && this.pushDelay <= 0 && this.stamina >= 17) {
      this.pushDelay = 0.85;
      this.stamina -= 17;
      emit("noise", this, 145, false);
      const foe = game.nearest(this.x, this.y, "Infected");
      if (foe && groundDistance(this, foe) < 76 && clearSight(this, foe)) foe.stagger(this);
    }
    if (input.pressed("1")) this.useSupply("wrap");
    if (input.pressed("2")) this.useSupply("meal");
    if (input.pressed("3")) this.useSupply("tin");
    const target = game.all("usable").filter(o => o.available?.() !== false && groundDistance(this, o) < 87 &&
      (o.is("Gate") || clearSight(this, o))).sort((a,b) => groundDistance(this,a) - groundDistance(this,b))[0];
    if (target !== this.focus) { this.focus = target; emit("focus", target); }
    if (target && input.pressed("e")) target.use(this);
  }
}
