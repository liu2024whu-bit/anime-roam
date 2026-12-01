/* 二维邻域索引：在大量敌人与设施中只查附近对象，保留普通对象引用。 */
(() => {
  class SpatialIndex {
    constructor(cellSize = 150) {
      this.cellSize = cellSize;
      this.buckets = new Map();
    }
    rebuild(items) {
      this.buckets.clear();
      for (const item of items) {
        const key =
          Math.floor(item.x / this.cellSize) +
          ":" +
          Math.floor(item.y / this.cellSize);
        let bucket = this.buckets.get(key);
        if (!bucket) {
          bucket = [];
          this.buckets.set(key, bucket);
        }
        bucket.push(item);
      }
      return this;
    }
    within(x, y, radius, predicate = () => true) {
      const results = [],
        size = this.cellSize,
        r2 = radius * radius;
      for (
        let cy = Math.floor((y - radius) / size);
        cy <= Math.floor((y + radius) / size);
        cy++
      )
        for (
          let cx = Math.floor((x - radius) / size);
          cx <= Math.floor((x + radius) / size);
          cx++
        ) {
          const bucket = this.buckets.get(cx + ":" + cy);
          if (!bucket) continue;
          for (const item of bucket) {
            const dx = item.x - x,
              dy = item.y - y;
            if (dx * dx + dy * dy <= r2 && predicate(item)) results.push(item);
          }
        }
      return results;
    }
  }
  window.RoamSpatialIndex = SpatialIndex;
})();
