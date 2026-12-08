import { guide } from "./Navigation.js";
export default class FieldMap {
  constructor() {
    this.map = game.first("Masonry");
    this.walls = [];
    for (let r = 0; r < this.map.rows; r++) for (let c = 0; c < this.map.cols; c++) {
      if (this.map.getTile(c, r) >= 0) this.walls.push([c, r]);
    }
    this.scale = Math.min(340 / this.map.cols, 320 / this.map.rows);
  }
  dot(obj, color, size) {
    if (!obj) return;
    const {col,row} = this.map.toCell(obj.x,obj.y);
    draw.circle(588 + (col + 0.5) * this.scale, 102 + (row + 0.5) * this.scale, size, color, { layer: "Chart" });
  }
  render() {
    const k = this.scale;
    for (const [c,r] of this.walls)
      draw.rect(588 + c*k, 102 + r*k, k, k, 0x42605e, {layer:"Chart"});
    for (const p of game.all("Passage")) this.dot(p, 0x83c6b1, 4);
    for (const p of game.all("Cache")) if (p.available()) this.dot(p, 0xabb8a2, 2);
    this.dot(guide(), 0xf79759, 6);
    this.dot(game.first("Survivor"), 0xffe7ab, 4);
  }
}
