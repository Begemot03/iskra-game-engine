export default class Hud extends Text {
  onUpdate() {
    this.text = `Монеты: ${game.vars.score}`;
  }
}
