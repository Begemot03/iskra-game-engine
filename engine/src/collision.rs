//! Collision shapes, overlap tests (SAT), ray casts and a spatial hash grid.
use crate::math::*;

#[derive(Clone, Copy, Debug)]
pub enum Shape {
    /// Convex quad (rotated rectangle), corners in order.
    Poly([V2; 4]),
    Circle(V2, f32),
}

impl Shape {
    pub fn rect(x0: f32, y0: f32, x1: f32, y1: f32) -> Shape {
        Shape::Poly([v2(x0, y0), v2(x1, y0), v2(x1, y1), v2(x0, y1)])
    }
    pub fn aabb(&self) -> Aabb {
        match self {
            Shape::Poly(p) => {
                let mut a = Aabb::new(p[0].x, p[0].y, p[0].x, p[0].y);
                for q in &p[1..] {
                    a.x0 = a.x0.min(q.x);
                    a.y0 = a.y0.min(q.y);
                    a.x1 = a.x1.max(q.x);
                    a.y1 = a.y1.max(q.y);
                }
                a
            }
            Shape::Circle(c, r) => Aabb::new(c.x - r, c.y - r, c.x + r, c.y + r),
        }
    }
    pub fn translate(&self, d: V2) -> Shape {
        match self {
            Shape::Poly(p) => Shape::Poly([p[0] + d, p[1] + d, p[2] + d, p[3] + d]),
            Shape::Circle(c, r) => Shape::Circle(*c + d, *r),
        }
    }
    pub fn contains(&self, pt: V2) -> bool {
        match self {
            Shape::Circle(c, r) => (pt - *c).len_sq() <= r * r,
            Shape::Poly(p) => point_in_poly(pt, p),
        }
    }
}

fn point_in_poly(pt: V2, p: &[V2; 4]) -> bool {
    let mut sign = 0.0f32;
    for i in 0..4 {
        let a = p[i];
        let b = p[(i + 1) & 3];
        let c = (b - a).cross(pt - a);
        if c.abs() < 1e-9 {
            continue;
        }
        if sign == 0.0 {
            sign = c.signum();
        } else if c.signum() != sign {
            return false;
        }
    }
    true
}

fn project(p: &[V2; 4], axis: V2) -> (f32, f32) {
    let mut lo = p[0].dot(axis);
    let mut hi = lo;
    for q in &p[1..] {
        let d = q.dot(axis);
        lo = lo.min(d);
        hi = hi.max(d);
    }
    (lo, hi)
}

const EPS: f32 = 0.001;

fn poly_poly(a: &[V2; 4], b: &[V2; 4]) -> bool {
    for poly in [a, b] {
        for i in 0..2 {
            // rectangles: two unique axes per polygon
            let e = poly[i + 1] - poly[i];
            let axis = e.perp();
            if axis.len_sq() < 1e-12 {
                continue;
            }
            let (a0, a1) = project(a, axis);
            let (b0, b1) = project(b, axis);
            let l = axis.len();
            if a1 - b0 <= EPS * l || b1 - a0 <= EPS * l {
                return false;
            }
        }
    }
    true
}

fn closest_on_segment(p: V2, a: V2, b: V2) -> V2 {
    let ab = b - a;
    let l = ab.len_sq();
    if l < 1e-12 {
        return a;
    }
    let t = ((p - a).dot(ab) / l).clamp(0.0, 1.0);
    a + ab * t
}

fn circle_poly(c: V2, r: f32, p: &[V2; 4]) -> bool {
    if point_in_poly(c, p) {
        return true;
    }
    let rr = (r - EPS).max(0.0);
    for i in 0..4 {
        let q = closest_on_segment(c, p[i], p[(i + 1) & 3]);
        if (q - c).len_sq() < rr * rr {
            return true;
        }
    }
    false
}

pub fn overlap(a: &Shape, b: &Shape) -> bool {
    match (a, b) {
        (Shape::Poly(p), Shape::Poly(q)) => poly_poly(p, q),
        (Shape::Circle(c, r), Shape::Poly(p)) | (Shape::Poly(p), Shape::Circle(c, r)) => circle_poly(*c, *r, p),
        (Shape::Circle(c1, r1), Shape::Circle(c2, r2)) => {
            let rr = r1 + r2 - EPS;
            (*c1 - *c2).len_sq() < rr * rr
        }
    }
}

/// Segment o -> o+d against shape. Returns (t in 0..1, normal).
pub fn ray_shape(o: V2, d: V2, s: &Shape) -> Option<(f32, V2)> {
    match s {
        Shape::Circle(c, r) => {
            let m = o - *c;
            let a = d.len_sq();
            if a < 1e-12 {
                return None;
            }
            let b = m.dot(d);
            let cc = m.len_sq() - r * r;
            if cc <= 0.0 {
                return Some((0.0, (-d).norm()));
            }
            let disc = b * b - a * cc;
            if disc < 0.0 {
                return None;
            }
            let t = (-b - disc.sqrt()) / a;
            if !(0.0..=1.0).contains(&t) {
                return None;
            }
            let hit = o + d * t;
            Some((t, (hit - *c).norm()))
        }
        Shape::Poly(p) => {
            let centroid = (p[0] + p[1] + p[2] + p[3]) * 0.25;
            let mut te = 0.0f32;
            let mut tx = 1.0f32;
            let mut nrm = (-d).norm();
            for i in 0..4 {
                let a = p[i];
                let e = p[(i + 1) & 3] - a;
                let mut n = e.perp().norm();
                if n.dot(a - centroid) < 0.0 {
                    n = -n;
                }
                let denom = n.dot(d);
                let num = n.dot(a - o);
                if denom.abs() < 1e-12 {
                    if num < 0.0 {
                        return None;
                    }
                    continue;
                }
                let t = num / denom;
                if denom < 0.0 {
                    if t > te {
                        te = t;
                        nrm = n;
                    }
                } else if t < tx {
                    tx = t;
                }
                if te > tx {
                    return None;
                }
            }
            Some((te, nrm))
        }
    }
}

/// Spatial hash grid keyed by instance slot.
pub struct Grid {
    pub cell: f32,
    buckets: Vec<Vec<u32>>,
    mask: usize,
    big: Vec<u32>,
    ranges: Vec<[i32; 5]>, // x0,y0,x1,y1, state (0 none, 1 grid, 2 big)
    stamp: Vec<u32>,
    cur: u32,
}

const MAX_CELLS: i32 = 256;

impl Grid {
    pub fn new(cell: f32) -> Grid {
        let n = 4096;
        Grid { cell, buckets: (0..n).map(|_| Vec::new()).collect(), mask: n - 1, big: Vec::new(), ranges: Vec::new(), stamp: Vec::new(), cur: 1 }
    }
    #[inline]
    fn bucket(&self, cx: i32, cy: i32) -> usize {
        ((cx.wrapping_mul(73856093) ^ cy.wrapping_mul(19349663)) as u32 as usize) & self.mask
    }
    fn range_of(&self, a: &Aabb) -> [i32; 4] {
        let c = self.cell;
        [(a.x0 / c).floor() as i32, (a.y0 / c).floor() as i32, (a.x1 / c).floor() as i32, (a.y1 / c).floor() as i32]
    }
    fn ensure(&mut self, slot: usize) {
        if self.ranges.len() <= slot {
            self.ranges.resize(slot + 1, [0, 0, 0, 0, 0]);
            self.stamp.resize(slot + 1, 0);
        }
    }
    pub fn remove(&mut self, slot: u32) {
        let s = slot as usize;
        if s >= self.ranges.len() {
            return;
        }
        let r = self.ranges[s];
        match r[4] {
            1 => {
                for cy in r[1]..=r[3] {
                    for cx in r[0]..=r[2] {
                        let b = self.bucket(cx, cy);
                        let v = &mut self.buckets[b];
                        if let Some(i) = v.iter().position(|&x| x == slot) {
                            v.swap_remove(i);
                        }
                    }
                }
            }
            2 => {
                if let Some(i) = self.big.iter().position(|&x| x == slot) {
                    self.big.swap_remove(i);
                }
            }
            _ => {}
        }
        self.ranges[s][4] = 0;
    }
    pub fn update(&mut self, slot: u32, a: &Aabb) {
        let s = slot as usize;
        self.ensure(s);
        let r = self.range_of(a);
        let old = self.ranges[s];
        if old[4] != 0 && old[0] == r[0] && old[1] == r[1] && old[2] == r[2] && old[3] == r[3] {
            return;
        }
        self.remove(slot);
        let cells = (r[2] - r[0] + 1) as i64 * (r[3] - r[1] + 1) as i64;
        if cells > MAX_CELLS as i64 || !a.x0.is_finite() || !a.y0.is_finite() || !a.x1.is_finite() || !a.y1.is_finite() {
            self.big.push(slot);
            self.ranges[s] = [r[0], r[1], r[2], r[3], 2];
        } else {
            for cy in r[1]..=r[3] {
                for cx in r[0]..=r[2] {
                    let b = self.bucket(cx, cy);
                    self.buckets[b].push(slot);
                }
            }
            self.ranges[s] = [r[0], r[1], r[2], r[3], 1];
        }
    }
    /// Collect candidate slots whose cells touch the area (deduplicated).
    pub fn query(&mut self, a: &Aabb, out: &mut Vec<u32>) {
        self.cur = self.cur.wrapping_add(1);
        if self.cur == 0 {
            self.stamp.iter_mut().for_each(|x| *x = 0);
            self.cur = 1;
        }
        let cur = self.cur;
        for &s in &self.big {
            if self.stamp[s as usize] != cur {
                self.stamp[s as usize] = cur;
                out.push(s);
            }
        }
        let r = self.range_of(a);
        let cells = (r[2] - r[0] + 1) as i64 * (r[3] - r[1] + 1) as i64;
        if cells > 4096 || cells <= 0 {
            // huge query: scan all buckets
            for b in &self.buckets {
                for &s in b {
                    if self.stamp[s as usize] != cur {
                        self.stamp[s as usize] = cur;
                        out.push(s);
                    }
                }
            }
            return;
        }
        for cy in r[1]..=r[3] {
            for cx in r[0]..=r[2] {
                let b = self.bucket(cx, cy);
                for &s in &self.buckets[b] {
                    if self.stamp[s as usize] != cur {
                        self.stamp[s as usize] = cur;
                        out.push(s);
                    }
                }
            }
        }
    }
    pub fn clear(&mut self) {
        for b in &mut self.buckets {
            b.clear();
        }
        self.big.clear();
        for r in &mut self.ranges {
            r[4] = 0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rect_overlap() {
        let a = Shape::rect(0., 0., 10., 10.);
        let b = Shape::rect(5., 5., 15., 15.);
        let c = Shape::rect(10., 0., 20., 10.);
        assert!(overlap(&a, &b));
        assert!(!overlap(&a, &c)); // touching edges is not overlap
        let circ = Shape::Circle(v2(12., 5.), 3.);
        assert!(overlap(&circ, &a));
        let circ2 = Shape::Circle(v2(14., 5.), 3.);
        assert!(!overlap(&circ2, &a));
    }
    #[test]
    fn ray() {
        let a = Shape::rect(10., -5., 20., 5.);
        let (t, n) = ray_shape(v2(0., 0.), v2(100., 0.), &a).unwrap();
        assert!((t - 0.1).abs() < 1e-4);
        assert!((n.x + 1.0).abs() < 1e-4);
        assert!(ray_shape(v2(0., 10.), v2(100., 0.), &a).is_none());
    }
    #[test]
    fn grid() {
        let mut g = Grid::new(64.0);
        g.update(3, &Aabb::new(0., 0., 10., 10.));
        g.update(5, &Aabb::new(500., 500., 510., 510.));
        let mut out = vec![];
        g.query(&Aabb::new(0., 0., 20., 20.), &mut out);
        assert_eq!(out, vec![3]);
        g.update(3, &Aabb::new(490., 490., 500., 500.));
        out.clear();
        g.query(&Aabb::new(0., 0., 20., 20.), &mut out);
        assert!(out.is_empty());
    }
}
