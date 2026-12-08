// Плиточный фон можно "прокручивать" смещением текстуры.
export default class Clouds extends TiledBackground {
  onUpdate(dt) {
    this.offsetX += 12 * dt;
  }
}
