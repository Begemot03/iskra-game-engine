import { arrival, run, switching } from "../systems/Campaign.js";
import { rememberWalkers, restoreWalkers, timeSignal } from "../systems/NightWatch.js";
import { checkpoint } from "../systems/Save.js";

export default class District extends Scene {
  onStart() {
    this.hero = game.first("Survivor");
    const door = game.all("Passage").find(p => p.destination === arrival);
    if (door) this.hero.setPosition(door.x, door.y);
    camera.lookAt(this.hero.x, this.hero.y);
    camera.follow(this.hero, 8);
    this.weather = audio.play(game.scene === "Shelter" ? "room" : "water", { loop: true, volume: 0.26 });
    restoreWalkers();
    this.wave = 4;
    this.tick = 0;
    if (game.scene === "Shelter") checkpoint(run);
    emit("change");
  }
  onUpdate(dt) {
    if (!dt || game.paused || switching) return;
    if (game.scene !== "Shelter") {
      const before = run.minutes;
      run.minutes += dt * 0.95;
      timeSignal(before, run.minutes);
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.3;
      const dusk = Math.min(0.48, Math.max(0, (run.minutes - 480) / 650));
      game.find("night").opacity = game.scene === "Shelter" ? 0 : dusk;
      emit("clock");
    }
    if (game.scene !== "Docks" || !run.flags.beacon || run.signalLeft <= 0) return;
    run.signalLeft = Math.max(0, run.signalLeft - dt);
    this.wave -= dt;
    if (this.wave <= 0) {
      this.wave = 11;
      const entries = game.all("Mooring");
      const entry = entries[Math.floor(Math.random() * entries.length)];
      if (entry && game.count("Infected") < 17) {
        const z = spawn("Infected", entry.x, entry.y, { name: "landing" + game.count("Infected") });
        z.track(game.all("station").find(s => s.task === "beacon"), 14);
      }
      audio.play("horn", { volume: 0.3 });
    }
    if (run.signalLeft === 0) {
      audio.play("horn");
      emit("notice", "«Четвёртый, принимаю!» Катер подошёл. Бегите к трапу.");
      emit("change");
    }
  }
  onEnd() {
    this.weather?.stop();
    if (game.scene !== "Shelter") rememberWalkers();
  }
}
