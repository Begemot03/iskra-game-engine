export default class Menu extends Scene {
  onStart() {
    const ship = game.find("hero");
    ship.tween({ y: ship.y - 16 }, 1, { ease: "inOutSine", yoyo: true, repeat: -1 });
    this.field = game.find("field");
  }

  onUpdate(dt) {
    this.field.offsetY -= 18 * dt;
  }
}
