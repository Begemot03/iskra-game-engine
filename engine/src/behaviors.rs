//! Built-in behaviors. Each behavior is a uniform struct with a float parameter/state
//! array so that JS can read/write any field by index (see runtime/schema.js).
use crate::collision::*;
use crate::math::*;
use crate::world::*;

pub const B_SOLID: u8 = 0;
pub const B_JUMPTHRU: u8 = 1;
pub const B_PLATFORM: u8 = 2;
pub const B_EIGHTDIR: u8 = 3;
pub const B_BULLET: u8 = 4;
pub const B_SINE: u8 = 5;
pub const B_ROTATE: u8 = 6;
pub const B_FADE: u8 = 7;
pub const B_WRAP: u8 = 8;
pub const B_BOUND: u8 = 9;
pub const B_DESTROY_OUTSIDE: u8 = 10;
pub const B_DRAGDROP: u8 = 11;
pub const B_PHYSICS: u8 = 12;
pub const B_MOVETO: u8 = 13;

#[derive(Clone)]
pub struct Beh {
    pub kind: u8,
    pub on: bool,
    pub p: [f32; 28],
    pub path: Vec<V2>,
}

impl Beh {
    pub fn new(kind: u8) -> Beh {
        let mut p = [0.0f32; 28];
        let d: &[f32] = match kind {
            B_PLATFORM => &[330.0, 1500.0, 1500.0, 650.0, 1500.0, 1000.0, 0.0, 0.08, 0.1, 1.0, 1.0],
            B_EIGHTDIR => &[200.0, 600.0, 500.0, 8.0, 0.0, 1.0],
            B_BULLET => &[400.0, 0.0, 0.0, 0.0, 1.0],
            B_SINE => &[0.0, 0.0, 4.0, 50.0, 0.0],
            B_ROTATE => &[180.0, 0.0],
            B_FADE => &[0.0, 1.0, 1.0, 1.0, 1.0],
            B_DESTROY_OUTSIDE => &[100.0],
            B_PHYSICS => &[0.0, 1.0, 0.5, 0.2, 0.0, 0.05, 0.0, 1.0],
            B_MOVETO => &[200.0, 0.0],
            _ => &[],
        };
        p[..d.len()].copy_from_slice(d);
        if kind == B_FADE {
            p[12] = -1.0;
        }
        Beh { kind, on: true, p, path: Vec::new() }
    }
}

const STEP_LIMIT: f32 = 8.0;

impl World {
    #[inline]
    fn blocked(&mut self, inst: &Inst, jt_bottom: Option<f32>) -> Option<u32> {
        match inst.shape() {
            Some(s) => self.obstacle(&s, jt_bottom, inst.slot()),
            None => None,
        }
    }

    /// Try to move to (x+dx) and slide back to contact if blocked. Returns true if blocked.
    fn move_axis(&mut self, inst: &mut Inst, dx: f32, dy: f32, jt_bottom: Option<f32>) -> bool {
        if dx == 0.0 && dy == 0.0 {
            return false;
        }
        let len = dx.abs().max(dy.abs());
        let size = inst.w.abs().min(inst.h.abs()).max(2.0);
        let steps = (len / (size * 0.5).clamp(1.0, STEP_LIMIT * 4.0)).ceil().max(1.0) as i32;
        let (sx, sy) = (dx / steps as f32, dy / steps as f32);
        for _ in 0..steps {
            let (ox, oy) = (inst.x, inst.y);
            inst.x += sx;
            inst.y += sy;
            if self.blocked(inst, jt_bottom).is_some() {
                // binary search to contact
                let (mut lo, mut hi) = (0.0f32, 1.0f32);
                for _ in 0..6 {
                    let mid = (lo + hi) * 0.5;
                    inst.x = ox + sx * mid;
                    inst.y = oy + sy * mid;
                    if self.blocked(inst, jt_bottom).is_some() {
                        hi = mid;
                    } else {
                        lo = mid;
                    }
                }
                inst.x = ox + sx * lo;
                inst.y = oy + sy * lo;
                return true;
            }
        }
        false
    }

    /// If spawned / moved inside a solid, push out to the nearest free spot.
    fn push_out(&mut self, inst: &mut Inst) {
        if self.blocked(inst, None).is_none() {
            return;
        }
        let (ox, oy) = (inst.x, inst.y);
        let max = inst.w.abs().max(inst.h.abs()).max(8.0) as i32;
        for d in 1..=max {
            let d = d as f32;
            for (dx, dy) in [(0.0, -d), (-d, 0.0), (d, 0.0), (0.0, d)] {
                inst.x = ox + dx;
                inst.y = oy + dy;
                if self.blocked(inst, None).is_none() {
                    return;
                }
            }
        }
        inst.x = ox;
        inst.y = oy;
    }

    fn mouse_world(&self, layer: u32) -> V2 {
        self.screen_to_world(self.mouse, layer)
    }

    pub fn tick_beh(&mut self, inst: &mut Inst, b: &mut Beh, dt: f32) {
        match b.kind {
            B_PLATFORM => self.platform(inst, b, dt),
            B_EIGHTDIR => self.eightdir(inst, b, dt),
            B_BULLET => self.bullet(inst, b, dt),
            B_SINE => sine(inst, b, dt),
            B_ROTATE => {
                b.p[0] += b.p[1] * dt;
                inst.angle += b.p[0].to_radians() * dt;
            }
            B_FADE => fade(inst, b, dt, &mut self.events),
            B_WRAP => {
                let a = inst.bbox();
                let (lw, lh) = (self.layout_w, self.layout_h);
                if a.x1 < 0.0 {
                    inst.x += lw + a.w();
                } else if a.x0 > lw {
                    inst.x -= lw + a.w();
                }
                if a.y1 < 0.0 {
                    inst.y += lh + a.h();
                } else if a.y0 > lh {
                    inst.y -= lh + a.h();
                }
            }
            B_BOUND => {
                let a = inst.bbox();
                if a.x0 < 0.0 {
                    inst.x -= a.x0;
                } else if a.x1 > self.layout_w {
                    inst.x -= a.x1 - self.layout_w;
                }
                if a.y0 < 0.0 {
                    inst.y -= a.y0;
                } else if a.y1 > self.layout_h {
                    inst.y -= a.y1 - self.layout_h;
                }
            }
            B_DESTROY_OUTSIDE => {
                let a = inst.bbox();
                let m = b.p[0];
                if a.x1 < -m || a.y1 < -m || a.x0 > self.layout_w + m || a.y0 > self.layout_h + m {
                    inst.dying = true;
                }
            }
            B_DRAGDROP => {
                let m = self.mouse_world(inst.layer);
                if b.p[12] == 0.0 {
                    if self.mouse_pressed & 1 != 0 && self.dragging == 0 && inst.visible && inst.shape_with(1.0, false).contains(m) {
                        // only pick the top-most draggable: approximated by z ordering check
                        b.p[12] = 1.0;
                        b.p[13] = inst.x - m.x;
                        b.p[14] = inst.y - m.y;
                        self.dragging = inst.id;
                    }
                } else if self.mouse_down & 1 == 0 || self.dragging != inst.id {
                    b.p[12] = 0.0;
                    if self.dragging == inst.id {
                        self.dragging = 0;
                    }
                } else {
                    let axes = b.p[0] as i32;
                    if axes != 2 {
                        inst.x = m.x + b.p[13];
                    }
                    if axes != 1 {
                        inst.y = m.y + b.p[14];
                    }
                }
            }
            B_MOVETO => {
                if b.path.is_empty() {
                    b.p[12] = 0.0;
                    return;
                }
                b.p[12] = 1.0;
                let target = b.path[0];
                let d = target - v2(inst.x, inst.y);
                let dist = d.len();
                let step = b.p[0] * dt;
                if b.p[1] != 0.0 && dist > 0.001 {
                    inst.angle = d.y.atan2(d.x);
                }
                if dist <= step {
                    inst.x = target.x;
                    inst.y = target.y;
                    b.path.remove(0);
                    if b.path.is_empty() {
                        b.p[12] = 0.0;
                        self.events.extend_from_slice(&[EV_ARRIVED, inst.id, 0]);
                    }
                } else {
                    let m = d * (step / dist);
                    inst.x += m.x;
                    inst.y += m.y;
                }
            }
            _ => {}
        }
    }

    fn platform(&mut self, inst: &mut Inst, b: &mut Beh, dt: f32) {
        let p = &mut b.p;
        let ctrl = if p[9] != 0.0 { self.controls } else { 0 };
        let pressed = ctrl & !self.controls_prev;
        let left = ctrl & C_LEFT != 0 || p[18] != 0.0;
        let right = ctrl & C_RIGHT != 0 || p[19] != 0.0;
        let jump_pressed = pressed & (C_JUMP | C_UP) != 0 || p[20] != 0.0;
        let jump_down = ctrl & (C_JUMP | C_UP) != 0 || p[20] != 0.0;
        p[18] = 0.0;
        p[19] = 0.0;
        p[20] = 0.0;

        let was_floor = p[14] != 0.0;
        self.push_out(inst);

        // moving platforms: follow the floor object
        if was_floor && p[23] > 0.0 {
            let fs = (p[23] - 1.0) as usize;
            if let Some(Some(f)) = self.insts.get(fs) {
                let (fdx, fdy) = (f.x - p[24], f.y - p[25]);
                if (fdx != 0.0 || fdy != 0.0) && fdx.abs() < 200.0 && fdy.abs() < 200.0 {
                    if fdy != 0.0 {
                        inst.y += fdy;
                    }
                    if fdx != 0.0 {
                        self.move_axis(inst, fdx, 0.0, None);
                    }
                }
            }
        }

        // horizontal
        let (max, acc, dec) = (p[0], p[1], p[2]);
        let dir = (right as i32 - left as i32) as f32;
        let mut vx = p[12];
        if dir != 0.0 {
            if vx * dir < 0.0 {
                vx += dir * dec * dt;
            }
            vx = (vx + dir * acc * dt).clamp(-max, max);
        } else {
            vx = approach(vx, 0.0, dec * dt);
        }

        // jumping
        let mut vy = p[13];
        p[16] = if was_floor { p[7] } else { p[16] - dt };
        p[17] = if jump_pressed { p[8].max(0.001) } else { p[17] - dt };
        let mut jumped = false;
        if p[17] > 0.0 && (was_floor || p[16] > 0.0) {
            vy = -p[3];
            p[16] = 0.0;
            p[17] = 0.0;
            p[15] = p[6];
            jumped = true;
        } else if jump_pressed && !was_floor && p[15] >= 1.0 {
            vy = -p[3];
            p[15] -= 1.0;
            p[17] = 0.0;
            jumped = true;
        }
        if jumped {
            p[21] = 1.0;
            p[14] = 0.0;
            self.events.extend_from_slice(&[EV_JUMPED, inst.id, 0]);
        }
        if p[10] != 0.0 && p[21] != 0.0 && !jump_down && vy < 0.0 {
            vy *= 0.5;
            p[21] = 0.0;
        }
        if vy >= 0.0 {
            p[21] = 0.0;
        }
        let on_floor_now = p[14] != 0.0;
        if !on_floor_now {
            vy = (vy + p[4] * dt).min(p[5]);
        }
        if p[22] > 0.0 {
            p[22] -= dt;
        }

        // move X (with slopes)
        let dx = vx * dt;
        if dx != 0.0 {
            let (ox, oy) = (inst.x, inst.y);
            inst.x += dx;
            if self.blocked(inst, None).is_some() {
                let mut climbed = false;
                if on_floor_now {
                    let max_up = dx.abs().ceil() + 2.0;
                    let mut up = 1.0;
                    while up <= max_up {
                        inst.y = oy - up;
                        if self.blocked(inst, None).is_none() {
                            climbed = true;
                            break;
                        }
                        up += 1.0;
                    }
                }
                if !climbed {
                    inst.x = ox;
                    inst.y = oy;
                    if self.move_axis(inst, dx, 0.0, None) {
                        vx = 0.0;
                    }
                }
            } else if on_floor_now && vy >= 0.0 {
                // stick to downward slopes
                let oy2 = inst.y;
                let bottom0 = inst.coll_bottom();
                let snap = dx.abs().ceil() + 2.0;
                let jt = if p[22] > 0.0 { None } else { Some(bottom0) };
                inst.y = oy2 + 1.0;
                let floor_below = self.blocked(inst, jt).is_some();
                inst.y = oy2;
                if !floor_below {
                    let mut found = None;
                    let mut d = 1.0;
                    while d <= snap {
                        inst.y = oy2 + d + 1.0;
                        if self.blocked(inst, jt).is_some() {
                            found = Some(d);
                            break;
                        }
                        d += 1.0;
                    }
                    inst.y = match found {
                        Some(d) => oy2 + d,
                        None => oy2,
                    };
                }
            }
        }

        // move Y
        let dy = vy * dt;
        if dy != 0.0 {
            let bottom = inst.coll_bottom();
            let jt = if dy > 0.0 && p[22] <= 0.0 { Some(bottom) } else { None };
            if self.move_axis(inst, 0.0, dy, jt) {
                vy = 0.0;
            }
        }

        // floor check
        let mut on_floor = false;
        if vy >= 0.0 {
            let bottom = inst.coll_bottom();
            let jt = if p[22] > 0.0 { None } else { Some(bottom) };
            inst.y += 1.0;
            let f = self.blocked(inst, jt);
            inst.y -= 1.0;
            if let Some(fs) = f {
                on_floor = true;
                vy = 0.0;
                if let Some(Some(fi)) = self.insts.get(fs as usize) {
                    p[23] = fs as f32 + 1.0;
                    p[24] = fi.x;
                    p[25] = fi.y;
                }
            }
        }
        if !on_floor {
            p[23] = 0.0;
        }
        if on_floor && !was_floor && !jumped {
            p[15] = p[6];
            self.events.extend_from_slice(&[EV_LANDED, inst.id, 0]);
        }
        p[14] = on_floor as i32 as f32;
        p[12] = vx;
        p[13] = vy;
        p[26] = (vx != 0.0) as i32 as f32;
    }

    fn eightdir(&mut self, inst: &mut Inst, b: &mut Beh, dt: f32) {
        let p = &mut b.p;
        let ctrl = if p[5] != 0.0 { self.controls } else { 0 };
        let mut ix = ((ctrl & C_RIGHT != 0 || p[15] != 0.0) as i32 - (ctrl & C_LEFT != 0 || p[14] != 0.0) as i32) as f32;
        let mut iy = ((ctrl & C_DOWN != 0 || p[17] != 0.0) as i32 - (ctrl & C_UP != 0 || p[16] != 0.0) as i32) as f32;
        p[14] = 0.0;
        p[15] = 0.0;
        p[16] = 0.0;
        p[17] = 0.0;
        match p[3] as i32 {
            2 => iy = 0.0,
            4 => {
                if ix != 0.0 && iy != 0.0 {
                    iy = 0.0;
                }
            }
            _ => {}
        }
        let mut input = v2(ix, iy);
        if ix != 0.0 && iy != 0.0 {
            input = input.norm();
        }
        ix = input.x;
        iy = input.y;
        let (max, acc, dec) = (p[0], p[1], p[2]);
        let mut v = v2(p[12], p[13]);
        for (vc, i) in [(&mut v.x, ix), (&mut v.y, iy)] {
            if i != 0.0 {
                if *vc * i < 0.0 {
                    *vc += i * dec * dt;
                }
                *vc += i * acc * dt;
            } else {
                *vc = approach(*vc, 0.0, dec * dt);
            }
        }
        let l = v.len();
        if l > max {
            v = v * (max / l);
        }
        self.push_out(inst);
        if v.x != 0.0 && self.move_axis(inst, v.x * dt, 0.0, None) {
            v.x = 0.0;
        }
        if v.y != 0.0 && self.move_axis(inst, 0.0, v.y * dt, None) {
            v.y = 0.0;
        }
        if p[4] != 0.0 && (v.x != 0.0 || v.y != 0.0) {
            inst.angle = v.y.atan2(v.x);
        }
        p[12] = v.x;
        p[13] = v.y;
    }

    fn bullet(&mut self, inst: &mut Inst, b: &mut Beh, dt: f32) {
        let p = &mut b.p;
        if p[14] == 0.0 {
            let (s, c) = inst.angle.sin_cos();
            p[12] = c * p[0];
            p[13] = s * p[0];
            p[14] = 1.0;
        }
        let mut v = v2(p[12], p[13]);
        if p[1] != 0.0 {
            let sp = v.len();
            let ns = (sp + p[1] * dt).max(0.0);
            v = if sp > 0.0 { v * (ns / sp) } else { v };
        }
        v.y += p[2] * dt;
        let (ox, oy) = (inst.x, inst.y);
        inst.x += v.x * dt;
        inst.y += v.y * dt;
        p[15] += v.len() * dt;
        if p[3] != 0.0 && self.blocked(inst, None).is_some() {
            inst.x = ox + v.x * dt;
            inst.y = oy;
            let bx = self.blocked(inst, None).is_some();
            inst.x = ox;
            inst.y = oy + v.y * dt;
            let by = self.blocked(inst, None).is_some();
            inst.x = ox;
            inst.y = oy;
            if bx {
                v.x = -v.x;
            }
            if by {
                v.y = -v.y;
            }
            if !bx && !by {
                v = -v;
            }
        }
        if p[4] != 0.0 && (v.x != 0.0 || v.y != 0.0) {
            inst.angle = v.y.atan2(v.x);
        }
        p[12] = v.x;
        p[13] = v.y;
    }

    pub fn beh_call(&mut self, id: u32, kind: u8, action: u32, a: f32, b2: f32) {
        let inst = match self.insts.get_mut((id & SLOT_MASK) as usize) {
            Some(Some(i)) if i.id == id => i,
            _ => return,
        };
        let body = inst.body;
        let b = match inst.behs.iter_mut().find(|b| b.kind == kind) {
            Some(b) => b,
            None => return,
        };
        match (kind, action) {
            (B_PLATFORM, 0) => b.p[18] = 1.0,
            (B_PLATFORM, 1) => b.p[19] = 1.0,
            (B_PLATFORM, 2) => b.p[20] = 1.0,
            (B_PLATFORM, 3) => b.p[22] = 0.25,
            (B_EIGHTDIR, 0..=3) => b.p[14 + action as usize] = 1.0,
            (B_EIGHTDIR, 4) => {
                b.p[12] = 0.0;
                b.p[13] = 0.0
            }
            (B_FADE, 0) => {
                b.p[12] = 0.0;
                b.p[13] = 0.0;
            }
            (B_MOVETO, 0) => {
                b.path.clear();
                b.path.push(v2(a, b2));
                b.p[12] = 1.0;
            }
            (B_MOVETO, 1) => {
                b.path.push(v2(a, b2));
                b.p[12] = 1.0;
            }
            (B_MOVETO, 2) => {
                b.path.clear();
                b.p[12] = 0.0;
            }
            (B_SINE, 0) => {
                b.p[12] = 0.0;
                b.p[13] = 0.0;
            }
            (B_DRAGDROP, 0) => {
                b.p[12] = 0.0;
                if self.dragging == id {
                    self.dragging = 0;
                }
            }
            (B_PHYSICS, _) => {
                if body < 0 {
                    // body not yet created: store velocity for creation
                    if action == 2 {
                        b.p[12] = a;
                        b.p[13] = b2;
                    }
                    return;
                }
                let bd = &mut self.physics.bodies[body as usize];
                let s = 1.0 / crate::physics::PPM;
                match action {
                    0 => bd.vel += v2(a, b2) * (s * bd.inv_m),
                    1 => bd.force += v2(a, b2) * s,
                    2 => bd.vel = v2(a, b2) * s,
                    3 => bd.w = a.to_radians(),
                    4 => bd.torque += a * s * s,
                    _ => {}
                }
            }
            _ => {}
        }
    }

    /// Velocity/property reads that need live physics data.
    pub fn phys_get(&self, inst: &Inst, idx: usize) -> Option<f32> {
        if inst.body < 0 {
            return None;
        }
        let bd = &self.physics.bodies[inst.body as usize];
        let s = crate::physics::PPM;
        Some(match idx {
            12 => bd.vel.x * s,
            13 => bd.vel.y * s,
            14 => bd.w.to_degrees(),
            15 => bd.mass,
            _ => return None,
        })
    }
}

fn wave(kind: i32, t: f32) -> f32 {
    // t in 0..1 -> -1..1
    let t = t.rem_euclid(1.0);
    match kind {
        1 => {
            if t < 0.25 {
                t * 4.0
            } else if t < 0.75 {
                2.0 - t * 4.0
            } else {
                t * 4.0 - 4.0
            }
        }
        2 => t * 2.0 - 1.0,
        3 => 1.0 - t * 2.0,
        4 => {
            if t < 0.5 {
                1.0
            } else {
                -1.0
            }
        }
        _ => (t * core::f32::consts::TAU).sin(),
    }
}

fn sine(inst: &mut Inst, b: &mut Beh, dt: f32) {
    let p = &mut b.p;
    let period = p[2].max(0.0001);
    p[12] += dt;
    let v = wave(p[1] as i32, p[12] / period + p[4]) * p[3];
    let d = v - p[13];
    p[13] = v;
    match p[0] as i32 {
        0 => inst.x += d,
        1 => inst.y += d,
        2 => {
            let (s, c) = inst.angle.sin_cos();
            inst.x += c * d;
            inst.y += s * d;
        }
        3 => inst.w += d,
        4 => inst.h += d,
        5 => {
            let r = if inst.w != 0.0 { inst.h / inst.w } else { 1.0 };
            inst.w += d;
            inst.h += d * r;
        }
        6 => inst.angle += d.to_radians(),
        7 => inst.opacity = (inst.opacity + d / 100.0).clamp(0.0, 1.0),
        _ => {}
    }
}

fn fade(inst: &mut Inst, b: &mut Beh, dt: f32, _ev: &mut [u32]) {
    let p = &mut b.p;
    if p[12] < 0.0 {
        if p[4] != 0.0 {
            p[12] = 0.0;
            p[13] = 0.0;
        } else {
            return;
        }
    }
    p[13] += dt;
    loop {
        match p[12] as i32 {
            0 => {
                if p[0] > 0.0 && p[13] < p[0] {
                    inst.opacity = p[13] / p[0];
                    return;
                }
                inst.opacity = 1.0;
                p[13] -= p[0].max(0.0);
                p[12] = 1.0;
            }
            1 => {
                if p[13] < p[1] {
                    return;
                }
                p[13] -= p[1].max(0.0);
                p[12] = 2.0;
            }
            2 => {
                if p[2] > 0.0 && p[13] < p[2] {
                    inst.opacity = 1.0 - p[13] / p[2];
                    return;
                }
                inst.opacity = 0.0;
                p[12] = 3.0;
                if p[3] != 0.0 {
                    inst.dying = true;
                }
                return;
            }
            _ => return,
        }
    }
}

#[allow(dead_code)]
fn _unused(_s: Shape) {}
