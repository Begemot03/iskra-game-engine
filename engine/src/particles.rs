//! Particle emitters (simulated in world space).
use crate::math::*;

// parameter indices (see runtime/schema.js)
pub const P_RATE: usize = 0;
pub const P_LIFE_MIN: usize = 1;
pub const P_LIFE_MAX: usize = 2;
pub const P_SPEED_MIN: usize = 3;
pub const P_SPEED_MAX: usize = 4;
pub const P_SPREAD: usize = 5;
pub const P_GRAVITY: usize = 6;
pub const P_DRAG: usize = 7;
pub const P_SIZE0: usize = 8;
pub const P_SIZE1: usize = 9;
pub const P_ALPHA0: usize = 10;
pub const P_ALPHA1: usize = 11;
pub const P_COLOR0: usize = 12;
pub const P_COLOR1: usize = 15;
pub const P_ROT: usize = 18;
pub const P_DURATION: usize = 19;
pub const P_BURST: usize = 20;
pub const P_DESTROY: usize = 21;
pub const P_ADDITIVE: usize = 22;
pub const P_MAX: usize = 23;

pub fn default_params() -> [f32; 24] {
    [
        30.0, 0.5, 1.0, 50.0, 150.0, 360.0, 0.0, 0.0, 16.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2000.0,
    ]
}

#[derive(Clone, Copy)]
pub struct Particle {
    pub pos: V2,
    pub vel: V2,
    pub life: f32,
    pub max_life: f32,
    pub rot: f32,
    pub vrot: f32,
}

pub struct Emitter {
    pub p: [f32; 24],
    pub parts: Vec<Particle>,
    pub acc: f32,
    pub t: f32,
    pub emitting: bool,
    pub started: bool,
    pub pending: u32,
}

impl Emitter {
    pub fn new(p: [f32; 24]) -> Emitter {
        Emitter { p, parts: Vec::new(), acc: 0.0, t: 0.0, emitting: true, started: false, pending: 0 }
    }

    fn emit(&mut self, x: f32, y: f32, angle: f32, rng: &mut Rng) {
        if self.parts.len() as f32 >= self.p[P_MAX] {
            return;
        }
        let spread = self.p[P_SPREAD].to_radians();
        let a = angle + rng.range(-spread * 0.5, spread * 0.5);
        let sp = rng.range(self.p[P_SPEED_MIN], self.p[P_SPEED_MAX]);
        let life = rng.range(self.p[P_LIFE_MIN], self.p[P_LIFE_MAX]).max(0.01);
        let rs = self.p[P_ROT];
        self.parts.push(Particle {
            pos: v2(x, y),
            vel: v2(a.cos() * sp, a.sin() * sp),
            life: 0.0,
            max_life: life,
            rot: rng.range(0.0, core::f32::consts::TAU),
            vrot: rng.range(-rs, rs).to_radians(),
        });
    }

    pub fn burst(&mut self, n: u32) {
        self.pending += n;
    }

    /// Returns true when the emitter finished and should be destroyed.
    pub fn update(&mut self, dt: f32, x: f32, y: f32, angle: f32, rng: &mut Rng) -> bool {
        if !self.started {
            self.started = true;
            self.pending += self.p[P_BURST].max(0.0) as u32;
        }
        while self.pending > 0 {
            self.pending -= 1;
            self.emit(x, y, angle, rng);
        }
        self.t += dt;
        if self.p[P_DURATION] > 0.0 && self.t >= self.p[P_DURATION] {
            self.emitting = false;
        }
        if self.emitting && self.p[P_RATE] > 0.0 {
            self.acc += dt * self.p[P_RATE];
            while self.acc >= 1.0 {
                self.acc -= 1.0;
                self.emit(x, y, angle, rng);
            }
        }
        let g = self.p[P_GRAVITY];
        let drag = 1.0 / (1.0 + self.p[P_DRAG] * dt);
        self.parts.retain_mut(|q| {
            q.life += dt;
            if q.life >= q.max_life {
                return false;
            }
            q.vel.y += g * dt;
            q.vel = q.vel * drag;
            q.pos += q.vel * dt;
            q.rot += q.vrot * dt;
            true
        });
        let finite = self.p[P_DURATION] > 0.0 || self.p[P_RATE] <= 0.0;
        self.p[P_DESTROY] != 0.0 && finite && self.parts.is_empty() && self.pending == 0 && self.t > 0.05
    }
}
