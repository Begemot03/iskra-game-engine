//! Grid A* pathfinding around solids.
use crate::collision::Shape;
use crate::math::*;
use crate::world::{World, F_SOLID, SLOT_MASK};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

pub struct NavGrid {
    pub cell: f32,
    pub cols: i32,
    pub rows: i32,
    pub blocked: Vec<bool>,
    footprint: Aabb,
    ignore: u32,
}

impl NavGrid {
    #[inline]
    fn free(&self, c: i32, r: i32) -> bool {
        c >= 0 && r >= 0 && c < self.cols && r < self.rows && !self.blocked[(r * self.cols + c) as usize]
    }
    fn line_free(&self, a: V2, b: V2) -> bool {
        let d = b - a;
        let len = d.len();
        let steps = (len / (self.cell * 0.25)).ceil().max(1.0) as i32;
        let pad = self.cell * 0.3;
        let n = d.perp().norm() * pad;
        for i in 0..=steps {
            let p = a + d * (i as f32 / steps as f32);
            for q in [p, p + n, p - n] {
                if !self.free((q.x / self.cell).floor() as i32, (q.y / self.cell).floor() as i32) {
                    return false;
                }
            }
        }
        true
    }
}

impl World {
    fn nav_build(&mut self, cell: f32, footprint: Aabb, ignore: u32) {
        let cell = cell.max(4.0);
        let cols = (self.layout_w / cell).ceil().max(1.0) as i32;
        let rows = (self.layout_h / cell).ceil().max(1.0) as i32;
        let mut blocked = vec![false; (cols * rows) as usize];
        for r in 0..rows {
            for c in 0..cols {
                let x = c as f32 * cell;
                let y = r as f32 * cell;
                let s = Shape::rect(x + 1.0 + footprint.x0, y + 1.0 + footprint.y0, x + cell - 1.0 + footprint.x1, y + cell - 1.0 + footprint.y1);
                blocked[(r * cols + c) as usize] = self.obstacle(&s, None, ignore).is_some();
            }
        }
        self.path_cache = Some(NavGrid { cell, cols, rows, blocked, footprint, ignore });
    }

    pub fn find_path(&mut self, from: V2, to: V2, cell: f32) -> Vec<f32> {
        self.route(from, to, cell, Aabb::default(), u32::MAX)
    }

    pub fn find_path_for(&mut self, id: u32, to: V2, cell: f32) -> Vec<f32> {
        let Some(inst) = self.get(id) else { return Vec::new() };
        let from = v2(inst.x, inst.y);
        let footprint = inst.shape().map_or(Aabb::default(), |s| {
            let b = s.aabb();
            Aabb::new((b.x0 - from.x).floor(), (b.y0 - from.y).floor(), (b.x1 - from.x).ceil(), (b.y1 - from.y).ceil())
        });
        let ignore = if inst.flags & F_SOLID != 0 { id & SLOT_MASK } else { u32::MAX };
        self.route(from, to, cell, footprint, ignore)
    }

    fn route(&mut self, from: V2, to: V2, cell: f32, footprint: Aabb, ignore: u32) -> Vec<f32> {
        let need = match &self.path_cache {
            Some(g) => (g.cell - cell.max(4.0)).abs() > 0.01 || g.footprint != footprint || g.ignore != ignore,
            None => true,
        };
        if need {
            self.nav_build(cell, footprint, ignore);
        }
        let g = self.path_cache.as_ref().unwrap();
        let cs = g.cell;
        let nearest_free = |c: (i32, i32)| -> Option<(i32, i32)> {
            if g.free(c.0, c.1) {
                return Some(c);
            }
            for r in 1..6 {
                for dy in -r..=r {
                    for dx in -r..=r {
                        if (dx as i32).abs() == r || (dy as i32).abs() == r {
                            if g.free(c.0 + dx, c.1 + dy) {
                                return Some((c.0 + dx, c.1 + dy));
                            }
                        }
                    }
                }
            }
            None
        };
        let sc = ((from.x / cs).floor() as i32, (from.y / cs).floor() as i32);
        let gc0 = ((to.x / cs).floor() as i32, (to.y / cs).floor() as i32);
        let (Some(sc), Some(gc)) = (nearest_free(sc), nearest_free(gc0)) else {
            return Vec::new();
        };
        let to = if gc == gc0 { to } else { v2((gc.0 as f32 + 0.5) * cs, (gc.1 as f32 + 0.5) * cs) };
        if sc == gc {
            return if (to - from).len() > 0.001 { vec![to.x, to.y] } else { Vec::new() };
        }
        let n = (g.cols * g.rows) as usize;
        let idx = |c: i32, r: i32| (r * g.cols + c) as usize;
        let mut gs = vec![f32::INFINITY; n];
        let mut from_v = vec![-1i32; n];
        let mut closed = vec![false; n];
        let mut open = BinaryHeap::new();
        let h = |c: i32, r: i32| {
            let dx = (c - gc.0).abs() as f32;
            let dy = (r - gc.1).abs() as f32;
            dx.max(dy) + 0.414 * dx.min(dy)
        };
        let si = idx(sc.0, sc.1);
        gs[si] = 0.0;
        open.push(Reverse(((h(sc.0, sc.1) * 1000.0) as u32, si as u32)));
        let gi = idx(gc.0, gc.1);
        let mut found = false;
        let mut iters = 0;
        while let Some(Reverse((_, cur))) = open.pop() {
            let cur = cur as usize;
            if closed[cur] {
                continue;
            }
            closed[cur] = true;
            if cur == gi {
                found = true;
                break;
            }
            iters += 1;
            if iters > 200_000 {
                break;
            }
            let c = cur as i32 % g.cols;
            let r = cur as i32 / g.cols;
            for (dc, dr) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (nc, nr) = (c + dc, r + dr);
                if !g.free(nc, nr) {
                    continue;
                }
                if dc != 0 && dr != 0 && (!g.free(c + dc, r) || !g.free(c, r + dr)) {
                    continue;
                }
                let ni = idx(nc, nr);
                if closed[ni] {
                    continue;
                }
                let cost = gs[cur] + if dc != 0 && dr != 0 { 1.414 } else { 1.0 };
                if cost < gs[ni] {
                    gs[ni] = cost;
                    from_v[ni] = cur as i32;
                    open.push(Reverse((((cost + h(nc, nr)) * 1000.0) as u32, ni as u32)));
                }
            }
        }
        if !found {
            return Vec::new();
        }
        let mut cells = Vec::new();
        let mut c = gi as i32;
        while c >= 0 {
            cells.push(c as usize);
            if c as usize == si {
                break;
            }
            c = from_v[c as usize];
        }
        cells.reverse();
        let center = |i: usize| v2(((i as i32 % g.cols) as f32 + 0.5) * cs, ((i as i32 / g.cols) as f32 + 0.5) * cs);
        let mut pts: Vec<V2> = cells.iter().map(|&i| center(i)).collect();
        if let Some(l) = pts.last_mut() {
            *l = to;
        }
        if !pts.is_empty() {
            pts[0] = from;
        }
        // string pulling
        let mut out = Vec::new();
        let mut i = 0;
        while i + 1 < pts.len() {
            let mut j = pts.len() - 1;
            while j > i + 1 && !g.line_free(pts[i], pts[j]) {
                j -= 1;
            }
            out.push(pts[j].x);
            out.push(pts[j].y);
            i = j;
        }
        out
    }
}
