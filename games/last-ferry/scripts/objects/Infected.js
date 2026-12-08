import { run, switching } from "../systems/Campaign.js";
import { clearSight, groundDistance, walk } from "../systems/Motion.js";

export default class Infected extends Sprite {
  onCreate() {
    this.home = { x: this.x, y: this.y };
    this.goal = this.home;
    this.memory = this.stun = this.think = this.routeTime = 0;
    this.patrolTime = random(1, 5);
    this.path = [];
    this.footstep = random(0.4, 1.6);
    on("noise", (p, radius, lure) => {
      if (this.sees || groundDistance(this, p) > radius) return;
      if (lure || this.memory < 4) this.track(p, lure ? 9 : 3);
    });
  }
  track(p, seconds) {
    if (groundDistance(this.goal, p) > 45) this.routeTime = 0;
    this.goal = { x: p.x, y: p.y };
    this.memory = seconds;
  }
  stagger(from) {
    this.stun = 1.65;
    const d = groundDistance(this, from) || 1;
    walk(this, (this.x - from.x) / d * 35, (this.y - from.y) / d * 35);
    this.flash(0.09, 0.35);
    audio.play("hurt", { rate: 0.73, volume: 0.45 });
  }
  onUpdate(dt) {
    if (!dt || game.paused || switching) return;
    this.stun -= dt;
    if (this.stun > 0) return;
    const p = game.first("Survivor");
    if (!p) return;
    const d = groundDistance(this, p);
    if (d > 1100 && this.memory <= 0) return;
    this.think -= dt;
    this.memory -= dt;
    this.routeTime -= dt;
    if (this.think <= 0) {
      this.think = random(0.19, 0.34);
      const range = (p.sneaking ? 80 : p.moving ? 205 : 124) * (run.minutes > 620 ? 0.82 : 1);
      this.sees = d < range && clearSight(this, p);
      if (this.sees) {
        if (this.memory <= 0) audio.play("breath", { volume: 0.38 });
        this.track(p, 5);
      }
      if (d < 33 && this.sees) p.wound();
    }
    if (this.memory <= 0) {
      this.patrolTime -= dt;
      if (this.patrolTime <= 0) {
        this.patrolTime = random(3, 7);
        const near = groundDistance(this, this.goal) < 50 ? this : this.home;
        const bearing = random(0, Math.PI * 2);
        this.goal = { x: near.x + Math.cos(bearing) * 65, y: near.y + Math.sin(bearing) * 33 };
        if (groundDistance(this, this.home) > 220) this.goal = this.home;
        this.routeTime = 0;
      }
    }
    if (groundDistance(this, this.goal) < 9) { this.play("idle"); return; }
    let next = this.goal;
    if (!clearSight(this, next)) {
      if (this.routeTime <= 0) {
        this.routeTime = random(0.65, 1.15);
        this.path = findPath(this.x, this.y, next.x, next.y, { cellSize: 20 });
      }
      while (this.path.length && groundDistance(this, this.path[0]) < 9) this.path.shift();
      next = this.path[0];
      if (!next) { this.play("idle"); return; }
    }
    const distance = groundDistance(this, next);
    const speed = this.sees ? 101 : this.memory > 0 ? 78 : 36;
    const scale = Math.min(1, speed * dt / (distance || 1));
    const moved = walk(this, (next.x - this.x) * scale, (next.y - this.y) * scale);
    this.footstep -= dt;
    if (moved && d < 285 && this.footstep <= 0) {
      this.footstep = random(0.73, 1.12);
      audio.play("step", { rate: 0.53, volume: 0.48 * (1 - d / 285), pan: clamp((this.x - p.x) / 200, -1, 1) });
    }
  }
}
