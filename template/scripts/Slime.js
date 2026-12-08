// Враг-слизень: ходит туда-сюда, разворачивается у стен и у края обрыва.
export default class Slime extends Sprite {
  onUpdate(dt) {
    const p = this.platform;
    if (this.dir < 0) p.simulateLeft();
    else p.simulateRight();

    const wall = this.solidAt(this.dir * 2, -2);
    const ahead = this.x + this.dir * 18;
    const ground = raycast(ahead, this.y, ahead, this.y + 40);
    if (wall || (p.onFloor && !ground.hit)) this.dir *= -1;

    this.flipX = this.dir > 0;
  }
}
