export default class extends Scene {
  onStart() {
    game.find("result").text = `Собрано монет: ${game.vars.score}`;
    // салют
    this.every(0.4, () => {
      const s = spawn("Sparkle", random(100, 860), random(60, 300));
      s.colorStart = choose(0xff6fa8, 0x6bd04f, 0x4aa8ff, 0xffd23f);
      s.burst(30);
    });
    this.after(5, () => game.goto("Menu"));
  }
}
