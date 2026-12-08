//! Small rigid-body physics: boxes + circles, friction, restitution,
//! warm-started sequential impulses, revolute & distance joints.
//! Internally uses meters (PPM pixels per meter).
use crate::math::*;

pub const PPM: f32 = 50.0;
const SLOP: f32 = 0.01;
const BAUMGARTE: f32 = 0.2;
const BOUNCE_THRESHOLD: f32 = 1.0;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum BodyKind {
    Dynamic,
    Static,
    Kinematic,
}

#[derive(Clone, Copy, Debug)]
pub enum PShape {
    Circle(f32),
    Box(f32, f32),
}

#[derive(Clone, Debug)]
pub struct Body {
    pub key: u64,
    pub slot: u32,
    pub kind: BodyKind,
    pub shape: PShape,
    pub pos: V2,
    pub angle: f32,
    pub vel: V2,
    pub w: f32,
    pub force: V2,
    pub torque: f32,
    pub mass: f32,
    pub inv_m: f32,
    pub inv_i: f32,
    pub density: f32,
    pub friction: f32,
    pub restitution: f32,
    pub lin_damp: f32,
    pub ang_damp: f32,
    pub gravity_scale: f32,
    pub fixed_rot: bool,
    pub enabled: bool,
}

impl Body {
    pub fn new(key: u64, slot: u32, kind: BodyKind, shape: PShape, pos: V2, angle: f32) -> Body {
        let mut b = Body {
            key,
            slot,
            kind,
            shape,
            pos,
            angle,
            vel: V2::ZERO,
            w: 0.0,
            force: V2::ZERO,
            torque: 0.0,
            mass: 0.0,
            inv_m: 0.0,
            inv_i: 0.0,
            density: 1.0,
            friction: 0.5,
            restitution: 0.2,
            lin_damp: 0.0,
            ang_damp: 0.05,
            gravity_scale: 1.0,
            fixed_rot: false,
            enabled: true,
        };
        b.update_mass();
        b
    }
    pub fn update_mass(&mut self) {
        if self.kind != BodyKind::Dynamic {
            self.mass = 0.0;
            self.inv_m = 0.0;
            self.inv_i = 0.0;
            return;
        }
        let (m, i) = match self.shape {
            PShape::Circle(r) => {
                let m = self.density * core::f32::consts::PI * r * r;
                (m, 0.5 * m * r * r)
            }
            PShape::Box(hw, hh) => {
                let m = self.density * 4.0 * hw * hh;
                (m, m * (4.0 * hw * hw + 4.0 * hh * hh) / 12.0)
            }
        };
        let m = m.max(1e-4);
        self.mass = m;
        self.inv_m = 1.0 / m;
        self.inv_i = if self.fixed_rot || i <= 0.0 { 0.0 } else { 1.0 / i };
    }
    pub fn aabb(&self) -> Aabb {
        match self.shape {
            PShape::Circle(r) => Aabb::new(self.pos.x - r, self.pos.y - r, self.pos.x + r, self.pos.y + r),
            PShape::Box(hw, hh) => {
                let (s, c) = self.angle.sin_cos();
                let ex = (c * hw).abs() + (s * hh).abs();
                let ey = (s * hw).abs() + (c * hh).abs();
                Aabb::new(self.pos.x - ex, self.pos.y - ey, self.pos.x + ex, self.pos.y + ey)
            }
        }
    }
    fn verts(&self, hw: f32, hh: f32) -> ([V2; 4], [V2; 4]) {
        let (s, c) = self.angle.sin_cos();
        let lv = [v2(-hw, -hh), v2(hw, -hh), v2(hw, hh), v2(-hw, hh)];
        let ln = [v2(0., -1.), v2(1., 0.), v2(0., 1.), v2(-1., 0.)];
        let mut v = [V2::ZERO; 4];
        let mut n = [V2::ZERO; 4];
        for i in 0..4 {
            v[i] = self.pos + lv[i].rot(c, s);
            n[i] = ln[i].rot(c, s);
        }
        (v, n)
    }
}

#[derive(Clone, Copy, Default, Debug)]
struct Contact {
    p: V2,
    pen: f32,
    id: u32,
    pn: f32,
    pt: f32,
    mass_n: f32,
    mass_t: f32,
    bias: f32,
}

struct Manifold {
    n: V2,
    c: [Contact; 2],
    count: usize,
}

#[derive(Clone, Debug)]
struct Arbiter {
    ka: u64,
    kb: u64,
    ia: usize,
    ib: usize,
    n: V2,
    c: [Contact; 2],
    count: usize,
    friction: f32,
    restitution: f32,
}

#[derive(Clone, Debug)]
pub enum JointKind {
    Revolute,
    Distance { len: f32, rope: bool },
}

#[derive(Clone, Debug)]
pub struct Joint {
    pub id: u32,
    pub ka: u64,
    pub kb: u64, // 0 = world
    pub la: V2,  // local anchors
    pub lb: V2,
    pub kind: JointKind,
    /// world anchors waiting for bodies to exist (bodies are created lazily)
    pending: Option<(V2, V2)>,
    p: V2,
    lambda: f32,
    // solver temps
    ia: usize,
    ib: usize,
    r1: V2,
    r2: V2,
    m: [f32; 4],
    bias: V2,
    u: V2,
    eff: f32,
    c: f32,
}

pub struct Physics {
    pub bodies: Vec<Body>,
    pub gravity: V2,
    pub iterations: u32,
    arbiters: Vec<Arbiter>,
    pub joints: Vec<Joint>,
    next_joint: u32,
    pairs: Vec<(usize, usize)>,
    order: Vec<usize>,
    last_dt: f32,
}

fn find_max_sep(v1: &[V2; 4], n1: &[V2; 4], v2_: &[V2; 4]) -> (usize, f32) {
    let mut best = 0;
    let mut max = f32::MIN;
    for i in 0..4 {
        let n = n1[i];
        let mut si = f32::MAX;
        for v in v2_ {
            si = si.min(n.dot(*v - v1[i]));
        }
        if si > max {
            max = si;
            best = i;
        }
    }
    (best, max)
}

fn clip(vin: &[(V2, u32); 2], n: V2, offset: f32, clip_id: u32) -> ([(V2, u32); 2], usize) {
    let mut out = [(V2::ZERO, 0u32); 2];
    let mut k = 0;
    let d0 = n.dot(vin[0].0) - offset;
    let d1 = n.dot(vin[1].0) - offset;
    if d0 <= 0.0 {
        out[k] = vin[0];
        k += 1;
    }
    if d1 <= 0.0 {
        out[k] = vin[1];
        k += 1;
    }
    if d0 * d1 < 0.0 && k < 2 {
        let t = d0 / (d0 - d1);
        out[k] = (vin[0].0 + (vin[1].0 - vin[0].0) * t, clip_id);
        k += 1;
    }
    (out, k)
}

fn collide_boxes(a: &Body, ah: (f32, f32), b: &Body, bh: (f32, f32)) -> Option<Manifold> {
    let (va, na) = a.verts(ah.0, ah.1);
    let (vb, nb) = b.verts(bh.0, bh.1);
    let (ea, sa) = find_max_sep(&va, &na, &vb);
    if sa > 0.0 {
        return None;
    }
    let (eb, sb) = find_max_sep(&vb, &nb, &va);
    if sb > 0.0 {
        return None;
    }
    let (v1, n1, v2_, n2, e1, flip) = if sb > sa + 0.0005 { (&vb, &nb, &va, &na, eb, true) } else { (&va, &na, &vb, &nb, ea, false) };
    let rn = n1[e1];
    // incident edge
    let mut inc = 0;
    let mut mind = f32::MAX;
    for i in 0..4 {
        let d = rn.dot(n2[i]);
        if d < mind {
            mind = d;
            inc = i;
        }
    }
    let i2 = (inc + 1) & 3;
    let fid = (e1 as u32) << 4 | if flip { 0x100 } else { 0 };
    let incv = [(v2_[inc], fid | inc as u32), (v2_[i2], fid | i2 as u32)];
    let r1 = v1[e1];
    let r2 = v1[(e1 + 1) & 3];
    let t = (r2 - r1).norm();
    let front = rn.dot(r1);
    let (c1, k1) = clip(&incv, -t, -t.dot(r1), fid | 0x20);
    if k1 < 2 {
        return None;
    }
    let (c2, k2) = clip(&c1, t, t.dot(r2), fid | 0x40);
    if k2 < 2 {
        return None;
    }
    let mut m = Manifold { n: if flip { -rn } else { rn }, c: [Contact::default(); 2], count: 0 };
    for (p, id) in c2.iter().take(k2) {
        let sep = rn.dot(*p) - front;
        if sep <= 0.0 {
            // move point to middle of overlap
            let mid = *p - rn * (sep * 0.5);
            m.c[m.count] = Contact { p: mid, pen: -sep, id: *id, ..Default::default() };
            m.count += 1;
        }
    }
    if m.count == 0 {
        None
    } else {
        Some(m)
    }
}

/// poly = a (box), circle = b. Normal points from a to b.
fn collide_box_circle(a: &Body, ah: (f32, f32), c: V2, r: f32) -> Option<Manifold> {
    let (v, n) = a.verts(ah.0, ah.1);
    let mut sep = f32::MIN;
    let mut ni = 0;
    for i in 0..4 {
        let s = n[i].dot(c - v[i]);
        if s > r {
            return None;
        }
        if s > sep {
            sep = s;
            ni = i;
        }
    }
    let v1 = v[ni];
    let v2_ = v[(ni + 1) & 3];
    let (normal, dist);
    if sep < 1e-6 {
        normal = n[ni];
        dist = sep;
    } else {
        let u1 = (c - v1).dot(v2_ - v1);
        let u2 = (c - v2_).dot(v1 - v2_);
        if u1 <= 0.0 {
            let d = (c - v1).len();
            if d > r {
                return None;
            }
            normal = (c - v1).norm();
            dist = d;
        } else if u2 <= 0.0 {
            let d = (c - v2_).len();
            if d > r {
                return None;
            }
            normal = (c - v2_).norm();
            dist = d;
        } else {
            normal = n[ni];
            dist = sep;
        }
    }
    let pen = r - dist;
    let p = c - normal * (r - pen * 0.5);
    let mut m = Manifold { n: normal, c: [Contact::default(); 2], count: 1 };
    m.c[0] = Contact { p, pen, id: 1, ..Default::default() };
    Some(m)
}

fn collide(a: &Body, b: &Body) -> Option<Manifold> {
    match (a.shape, b.shape) {
        (PShape::Box(aw, ah), PShape::Box(bw, bh)) => collide_boxes(a, (aw, ah), b, (bw, bh)),
        (PShape::Box(aw, ah), PShape::Circle(r)) => collide_box_circle(a, (aw, ah), b.pos, r),
        (PShape::Circle(r), PShape::Box(bw, bh)) => collide_box_circle(b, (bw, bh), a.pos, r).map(|mut m| {
            m.n = -m.n;
            m
        }),
        (PShape::Circle(ra), PShape::Circle(rb)) => {
            let d = b.pos - a.pos;
            let dist = d.len();
            if dist > ra + rb {
                return None;
            }
            let n = if dist > 1e-6 { d * (1.0 / dist) } else { v2(0.0, -1.0) };
            let pen = ra + rb - dist;
            let mut m = Manifold { n, c: [Contact::default(); 2], count: 1 };
            m.c[0] = Contact { p: a.pos + n * (ra - pen * 0.5), pen, id: 1, ..Default::default() };
            Some(m)
        }
    }
}

impl Default for Physics {
    fn default() -> Self {
        Self::new()
    }
}

impl Physics {
    pub fn new() -> Physics {
        Physics {
            bodies: Vec::new(),
            gravity: v2(0.0, 1000.0 / PPM),
            iterations: 10,
            arbiters: Vec::new(),
            joints: Vec::new(),
            next_joint: 1,
            pairs: Vec::new(),
            order: Vec::new(),
            last_dt: 0.0,
        }
    }

    /// Removes body at index; returns slot of the body moved into `idx` (if any).
    pub fn remove(&mut self, idx: usize) -> Option<u32> {
        let key = self.bodies[idx].key;
        self.bodies.swap_remove(idx);
        self.arbiters.retain(|a| a.ka != key && a.kb != key);
        self.joints.retain(|j| j.ka != key && j.kb != key);
        self.bodies.get(idx).map(|b| b.slot)
    }

    pub fn clear(&mut self) {
        self.bodies.clear();
        self.arbiters.clear();
        self.joints.clear();
    }

    fn index_of(&self, key: u64) -> Option<usize> {
        self.bodies.iter().position(|b| b.key == key)
    }

    fn to_local(&self, k: u64, w: V2) -> Option<V2> {
        if k == 0 {
            return Some(w);
        }
        let i = self.index_of(k)?;
        let b = &self.bodies[i];
        let (sn, cs) = b.angle.sin_cos();
        Some((w - b.pos).inv_rot(cs, sn))
    }

    pub fn add_joint(&mut self, ka: u64, kb: u64, wa: V2, wb: V2, kind: JointKind) -> u32 {
        let kind = match kind {
            JointKind::Distance { len, rope } => JointKind::Distance { len: if len <= 0.0 { (wb - wa).len() } else { len }, rope },
            k => k,
        };
        let id = self.next_joint;
        self.next_joint += 1;
        self.joints.push(Joint {
            id,
            ka,
            kb,
            la: V2::ZERO,
            lb: V2::ZERO,
            kind,
            pending: Some((wa, wb)),
            p: V2::ZERO,
            lambda: 0.0,
            ia: 0,
            ib: 0,
            r1: V2::ZERO,
            r2: V2::ZERO,
            m: [0.0; 4],
            bias: V2::ZERO,
            u: V2::ZERO,
            eff: 0.0,
            c: 0.0,
        });
        id
    }

    pub fn remove_joint(&mut self, id: u32) {
        self.joints.retain(|j| j.id != id);
    }

    /// `extra` = temporary static bodies (e.g. tiles) appended for this step.
    pub fn step(&mut self, dt: f32, extra: Vec<Body>) {
        if dt <= 0.0 {
            return;
        }
        let n_real = self.bodies.len();
        self.bodies.extend(extra);
        let inv_dt = 1.0 / dt;
        let dt_ratio = if self.last_dt > 0.0 { dt / self.last_dt } else { 1.0 };
        self.last_dt = dt;

        // integrate forces
        let g = self.gravity;
        for b in self.bodies.iter_mut() {
            if b.kind != BodyKind::Dynamic || !b.enabled {
                continue;
            }
            b.vel += (g * b.gravity_scale + b.force * b.inv_m) * dt;
            b.w += dt * b.inv_i * b.torque;
            b.vel = b.vel * (1.0 / (1.0 + dt * b.lin_damp));
            b.w *= 1.0 / (1.0 + dt * b.ang_damp);
            if b.fixed_rot {
                b.w = 0.0;
            }
        }

        // broadphase: sort & sweep on x
        let aabbs: Vec<Aabb> = self.bodies.iter().map(|b| b.aabb().expand(0.01)).collect();
        self.order.clear();
        self.order.extend((0..self.bodies.len()).filter(|&i| self.bodies[i].enabled));
        self.order.sort_unstable_by(|&a, &b| aabbs[a].x0.partial_cmp(&aabbs[b].x0).unwrap_or(core::cmp::Ordering::Equal));
        self.pairs.clear();
        for oi in 0..self.order.len() {
            let i = self.order[oi];
            for &j in &self.order[oi + 1..] {
                if aabbs[j].x0 > aabbs[i].x1 {
                    break;
                }
                let (bi, bj) = (&self.bodies[i], &self.bodies[j]);
                if bi.kind != BodyKind::Dynamic && bj.kind != BodyKind::Dynamic {
                    continue;
                }
                if aabbs[i].overlaps(&aabbs[j]) {
                    self.pairs.push((i, j));
                }
            }
        }

        // narrowphase + arbiter merging
        let mut old = core::mem::take(&mut self.arbiters);
        old.sort_unstable_by_key(|a| (a.ka, a.kb));
        let mut arbs = Vec::with_capacity(self.pairs.len());
        for &(i, j) in &self.pairs {
            let (i, j) = if self.bodies[i].key < self.bodies[j].key { (i, j) } else { (j, i) };
            let (a, b) = (&self.bodies[i], &self.bodies[j]);
            if let Some(m) = collide(a, b) {
                let mut arb = Arbiter {
                    ka: a.key,
                    kb: b.key,
                    ia: i,
                    ib: j,
                    n: m.n,
                    c: m.c,
                    count: m.count,
                    friction: (a.friction * b.friction).sqrt(),
                    restitution: a.restitution.max(b.restitution),
                };
                if let Ok(k) = old.binary_search_by_key(&(a.key, b.key), |o| (o.ka, o.kb)) {
                    let o = &old[k];
                    for c in arb.c.iter_mut().take(arb.count) {
                        if let Some(oc) = o.c.iter().take(o.count).find(|oc| oc.id == c.id) {
                            c.pn = oc.pn * dt_ratio;
                            c.pt = oc.pt * dt_ratio;
                        }
                    }
                }
                arbs.push(arb);
            }
        }

        // pre-step contacts
        for arb in arbs.iter_mut() {
            let (b1, b2) = (&self.bodies[arb.ia], &self.bodies[arb.ib]);
            let n = arb.n;
            let t = v2(n.y, -n.x);
            for c in arb.c.iter_mut().take(arb.count) {
                let r1 = c.p - b1.pos;
                let r2 = c.p - b2.pos;
                let rn1 = r1.dot(n);
                let rn2 = r2.dot(n);
                let kn = b1.inv_m + b2.inv_m + b1.inv_i * (r1.len_sq() - rn1 * rn1) + b2.inv_i * (r2.len_sq() - rn2 * rn2);
                c.mass_n = if kn > 0.0 { 1.0 / kn } else { 0.0 };
                let rt1 = r1.dot(t);
                let rt2 = r2.dot(t);
                let kt = b1.inv_m + b2.inv_m + b1.inv_i * (r1.len_sq() - rt1 * rt1) + b2.inv_i * (r2.len_sq() - rt2 * rt2);
                c.mass_t = if kt > 0.0 { 1.0 / kt } else { 0.0 };
                let dv = b2.vel + V2::cross_sv(b2.w, r2) - b1.vel - V2::cross_sv(b1.w, r1);
                let vn = dv.dot(n);
                let bounce = if vn < -BOUNCE_THRESHOLD { -arb.restitution * vn } else { 0.0 };
                c.bias = (BAUMGARTE * inv_dt * (c.pen - SLOP).max(0.0)).max(bounce);
            }
        }
        // warm start
        for arb in &arbs {
            let n = arb.n;
            let t = v2(n.y, -n.x);
            for c in arb.c.iter().take(arb.count) {
                let p = n * c.pn + t * c.pt;
                self.apply(arb.ia, arb.ib, c.p, p);
            }
        }

        // joints pre-step
        let mut joints = core::mem::take(&mut self.joints);
        joints.retain_mut(|j| {
            if let Some((wa, wb)) = j.pending {
                match (self.to_local(j.ka, wa), self.to_local(j.kb, wb)) {
                    (Some(la), Some(lb)) => {
                        j.la = la;
                        j.lb = lb;
                        j.pending = None;
                    }
                    _ => return true, // bodies not created yet
                }
            }
            let ia = if j.ka == 0 { usize::MAX } else { match self.index_of(j.ka) { Some(i) => i, None => return false } };
            let ib = if j.kb == 0 { usize::MAX } else { match self.index_of(j.kb) { Some(i) => i, None => return false } };
            j.ia = ia;
            j.ib = ib;
            self.joint_prestep(j, inv_dt, dt_ratio);
            true
        });

        for _ in 0..self.iterations {
            for arb in arbs.iter_mut() {
                self.solve_arbiter(arb);
            }
            for j in joints.iter_mut() {
                if j.pending.is_none() {
                    self.solve_joint(j);
                }
            }
        }
        self.joints = joints;

        for b in self.bodies.iter_mut() {
            if b.kind == BodyKind::Static || !b.enabled {
                continue;
            }
            b.pos += b.vel * dt;
            b.angle += b.w * dt;
            b.force = V2::ZERO;
            b.torque = 0.0;
        }
        self.bodies.truncate(n_real);
        self.arbiters = arbs;
    }

    #[inline]
    fn body_params(&self, i: usize) -> (V2, f32, f32, f32, V2) {
        if i == usize::MAX {
            return (V2::ZERO, 0.0, 0.0, 0.0, V2::ZERO);
        }
        let b = &self.bodies[i];
        (b.vel, b.w, b.inv_m, b.inv_i, b.pos)
    }

    #[inline]
    fn apply(&mut self, ia: usize, ib: usize, p_world: V2, p: V2) {
        if ia != usize::MAX {
            let b = &mut self.bodies[ia];
            let r = p_world - b.pos;
            b.vel -= p * b.inv_m;
            b.w -= b.inv_i * r.cross(p);
        }
        if ib != usize::MAX {
            let b = &mut self.bodies[ib];
            let r = p_world - b.pos;
            b.vel += p * b.inv_m;
            b.w += b.inv_i * r.cross(p);
        }
    }

    fn solve_arbiter(&mut self, arb: &mut Arbiter) {
        let n = arb.n;
        let t = v2(n.y, -n.x);
        for ci in 0..arb.count {
            let c = arb.c[ci];
            let (v1, w1, _, _, p1) = self.body_params(arb.ia);
            let (v2_, w2, _, _, p2) = self.body_params(arb.ib);
            let r1 = c.p - p1;
            let r2 = c.p - p2;
            let dv = v2_ + V2::cross_sv(w2, r2) - v1 - V2::cross_sv(w1, r1);
            let vn = dv.dot(n);
            let mut dpn = c.mass_n * (-vn + c.bias);
            let pn0 = c.pn;
            let pn = (pn0 + dpn).max(0.0);
            dpn = pn - pn0;
            arb.c[ci].pn = pn;
            self.apply(arb.ia, arb.ib, c.p, n * dpn);

            let (v1, w1, ..) = self.body_params(arb.ia);
            let (v2_, w2, ..) = self.body_params(arb.ib);
            let dv = v2_ + V2::cross_sv(w2, r2) - v1 - V2::cross_sv(w1, r1);
            let vt = dv.dot(t);
            let mut dpt = c.mass_t * (-vt);
            let max_pt = arb.friction * pn;
            let pt0 = arb.c[ci].pt;
            let pt = (pt0 + dpt).clamp(-max_pt, max_pt);
            dpt = pt - pt0;
            arb.c[ci].pt = pt;
            self.apply(arb.ia, arb.ib, c.p, t * dpt);
        }
    }

    fn anchor(&self, i: usize, local: V2) -> (V2, V2) {
        if i == usize::MAX {
            return (local, V2::ZERO);
        }
        let b = &self.bodies[i];
        let (s, c) = b.angle.sin_cos();
        let r = local.rot(c, s);
        (b.pos + r, r)
    }

    fn joint_prestep(&mut self, j: &mut Joint, inv_dt: f32, dt_ratio: f32) {
        let (pa, r1) = self.anchor(j.ia, j.la);
        let (pb, r2) = self.anchor(j.ib, j.lb);
        j.r1 = r1;
        j.r2 = r2;
        let (_, _, m1, i1, _) = self.body_params(j.ia);
        let (_, _, m2, i2, _) = self.body_params(j.ib);
        match j.kind {
            JointKind::Revolute => {
                let k11 = m1 + m2 + i1 * r1.y * r1.y + i2 * r2.y * r2.y;
                let k12 = -i1 * r1.x * r1.y - i2 * r2.x * r2.y;
                let k22 = m1 + m2 + i1 * r1.x * r1.x + i2 * r2.x * r2.x;
                let det = k11 * k22 - k12 * k12;
                let inv = if det.abs() > 1e-12 { 1.0 / det } else { 0.0 };
                j.m = [k22 * inv, -k12 * inv, -k12 * inv, k11 * inv];
                j.bias = (pb - pa) * (-BAUMGARTE * inv_dt);
                j.p = j.p * dt_ratio;
                let p = j.p;
                self.apply_r(j.ia, j.ib, r1, r2, p);
            }
            JointKind::Distance { len, .. } => {
                let d = pb - pa;
                let l = d.len();
                j.u = if l > 1e-6 { d * (1.0 / l) } else { v2(1.0, 0.0) };
                j.c = l - len;
                let cr1 = r1.cross(j.u);
                let cr2 = r2.cross(j.u);
                let k = m1 + m2 + i1 * cr1 * cr1 + i2 * cr2 * cr2;
                j.eff = if k > 0.0 { 1.0 / k } else { 0.0 };
                j.bias = v2(j.c * BAUMGARTE * inv_dt, 0.0);
                j.lambda *= dt_ratio;
                let p = j.u * j.lambda;
                self.apply_r(j.ia, j.ib, r1, r2, p);
            }
        }
    }

    fn apply_r(&mut self, ia: usize, ib: usize, r1: V2, r2: V2, p: V2) {
        if ia != usize::MAX {
            let b = &mut self.bodies[ia];
            b.vel -= p * b.inv_m;
            b.w -= b.inv_i * r1.cross(p);
        }
        if ib != usize::MAX {
            let b = &mut self.bodies[ib];
            b.vel += p * b.inv_m;
            b.w += b.inv_i * r2.cross(p);
        }
    }

    fn solve_joint(&mut self, j: &mut Joint) {
        let (v1, w1, ..) = self.body_params(j.ia);
        let (v2_, w2, ..) = self.body_params(j.ib);
        let dv = v2_ + V2::cross_sv(w2, j.r2) - v1 - V2::cross_sv(w1, j.r1);
        match j.kind {
            JointKind::Revolute => {
                let rhs = j.bias - dv;
                let imp = v2(j.m[0] * rhs.x + j.m[1] * rhs.y, j.m[2] * rhs.x + j.m[3] * rhs.y);
                j.p += imp;
                self.apply_r(j.ia, j.ib, j.r1, j.r2, imp);
            }
            JointKind::Distance { rope, .. } => {
                let cdot = dv.dot(j.u);
                let mut l;
                if rope && j.c < 0.0 {
                    l = -j.lambda; // slack rope: release accumulated impulse
                    j.lambda = 0.0;
                } else {
                    l = -j.eff * (cdot + j.bias.x);
                    if rope {
                        let old = j.lambda;
                        j.lambda = (old + l).min(0.0);
                        l = j.lambda - old;
                    } else {
                        j.lambda += l;
                    }
                }
                let p = j.u * l;
                self.apply_r(j.ia, j.ib, j.r1, j.r2, p);
            }
        }
    }

    /// Raw contact query: does body idx touch any other body? (used for "is touching" checks)
    pub fn touching(&self, key: u64) -> Vec<u64> {
        let mut out = Vec::new();
        for a in &self.arbiters {
            if a.ka == key {
                out.push(a.kb);
            } else if a.kb == key {
                out.push(a.ka);
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn box_rests_on_ground() {
        let mut p = Physics::new();
        p.gravity = v2(0.0, 10.0);
        p.bodies.push(Body::new(1, 0, BodyKind::Static, PShape::Box(10.0, 0.5), v2(0.0, 5.0), 0.0));
        p.bodies.push(Body::new(2, 1, BodyKind::Dynamic, PShape::Box(0.5, 0.5), v2(0.0, 0.0), 0.0));
        p.bodies.push(Body::new(3, 2, BodyKind::Dynamic, PShape::Circle(0.5), v2(3.0, 0.0), 0.0));
        for _ in 0..300 {
            p.step(1.0 / 60.0, vec![]);
        }
        let b = &p.bodies[1];
        assert!((b.pos.y - 4.0).abs() < 0.05, "box y = {}", b.pos.y);
        assert!(b.vel.len() < 0.1);
        let c = &p.bodies[2];
        assert!((c.pos.y - 4.0).abs() < 0.05, "circle y = {}", c.pos.y);
    }
    #[test]
    fn stack() {
        let mut p = Physics::new();
        p.gravity = v2(0.0, 10.0);
        p.bodies.push(Body::new(100, 0, BodyKind::Static, PShape::Box(10.0, 0.5), v2(0.0, 10.0), 0.0));
        for i in 0..5 {
            p.bodies.push(Body::new(i + 1, i as u32 + 1, BodyKind::Dynamic, PShape::Box(0.5, 0.5), v2(0.0, 9.0 - i as f32 * 1.0), 0.0));
        }
        for _ in 0..600 {
            p.step(1.0 / 60.0, vec![]);
        }
        let top = &p.bodies[5];
        assert!((top.pos.x).abs() < 0.2, "stack drifted {}", top.pos.x);
        assert!((top.pos.y - 5.0).abs() < 0.2, "top y {}", top.pos.y);
    }
    #[test]
    fn pendulum() {
        let mut p = Physics::new();
        p.gravity = v2(0.0, 10.0);
        p.bodies.push(Body::new(1, 0, BodyKind::Dynamic, PShape::Circle(0.25), v2(2.0, 0.0), 0.0));
        p.add_joint(0, 1, v2(0.0, 0.0), v2(2.0, 0.0), JointKind::Distance { len: 0.0, rope: false });
        for _ in 0..200 {
            p.step(1.0 / 60.0, vec![]);
        }
        let d = p.bodies[0].pos.len();
        assert!((d - 2.0).abs() < 0.05, "len {}", d);
    }
}
