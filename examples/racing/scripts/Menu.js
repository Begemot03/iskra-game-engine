export default class Menu extends Scene {
  onStart() {
    const car = game.find("hero");
    car.tween({ x: car.x + 44 }, 1.4, { ease: "inOutSine", yoyo: true, repeat: -1 });
    this.lights = game.find("lights");
    this.road = game.find("road");
  }

  onUpdate(dt) {
    this.lights.offsetY -= 52 * dt;
    this.road.offsetY -= 80 * dt;
  }
}
