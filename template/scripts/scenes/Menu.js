export default class extends Scene {
  onStart() {
    game.vars.score = 0;
  }
  onUpdate() {
    if (input.anyPressed) game.goto("Level1");
  }
}
