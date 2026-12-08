//! Iskra 2D engine core (Rust -> WebAssembly).
pub mod behaviors;
pub mod collision;
pub mod math;
pub mod particles;
pub mod pathfind;
pub mod physics;
pub mod render;
pub mod world;

use behaviors::*;
use math::*;
use physics::{JointKind, PPM};
use render::{DrawCmd, Renderer};
use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, HtmlImageElement};
use world::*;

#[wasm_bindgen]
pub struct Engine {
    w: World,
    r: Renderer,
}

fn b(v: f64) -> bool {
    v != 0.0
}

#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new(canvas: HtmlCanvasElement, pixel_art: bool) -> Result<Engine, JsValue> {
        let r = Renderer::new(canvas, pixel_art)?;
        Ok(Engine { w: World::new(), r })
    }

    // ---------------- screen ----------------
    pub fn set_scale_mode(&mut self, mode: u32, w: f32, h: f32) {
        self.r.scale_mode = mode;
        self.r.base_w = w;
        self.r.base_h = h;
    }
    pub fn resize(&mut self, css_w: f32, css_h: f32, dpr: f32) {
        let (vw, vh) = self.r.resize(css_w, css_h, dpr);
        self.w.view_w = vw;
        self.w.view_h = vh;
    }
    pub fn view_w(&self) -> f32 {
        self.w.view_w
    }
    pub fn view_h(&self) -> f32 {
        self.w.view_h
    }

    // ---------------- textures ----------------
    pub fn load_texture(&mut self, img: &HtmlImageElement) -> Result<u32, JsValue> {
        self.r.load_image(img)
    }
    pub fn texture_w(&self, t: u32) -> f32 {
        self.r.tex_size(t).0
    }
    pub fn texture_h(&self, t: u32) -> f32 {
        self.r.tex_size(t).1
    }
    pub fn delete_texture(&mut self, t: u32) {
        self.r.delete_tex(t);
    }

    // ---------------- object types ----------------
    pub fn type_new(&mut self, kind: u8) -> u32 {
        self.w.types.push(ObjType::new(kind));
        (self.w.types.len() - 1) as u32
    }
    pub fn type_set(&mut self, t: u32, prop: u32, v: f64) {
        let ty = match self.w.types.get_mut(t as usize) {
            Some(t) => t,
            None => return,
        };
        let f = v as f32;
        match prop {
            0 => ty.w = f,
            1 => ty.h = f,
            2 => ty.ox = f,
            3 => ty.oy = f,
            4 => ty.coll = v as u8,
            5 => ty.cs = f,
            6 => ty.tex = v as i32,
            7 => ty.tile_w = f.max(1.0),
            8 => ty.tile_h = f.max(1.0),
            9 => ty.listen = b(v),
            10 => ty.tags |= 1u64 << ((v as u32) & 63),
            11 => ty.tags = 0,
            12..=15 => ty.slice[(prop - 12) as usize] = f.max(0.0),
            16 => ty.slice[4] = if f > 0.0 { f } else { 1.0 },
            17 => ty.tile_iso = b(v),
            18 => ty.tile_ih = f.max(0.0),
            19..=22 => ty.hb[(prop - 19) as usize] = f,
            23 => ty.listen_exit = b(v),
            _ => {}
        }
    }
    pub fn type_anim(&mut self, t: u32, speed: f32, looping: bool) -> u32 {
        let ty = &mut self.w.types[t as usize];
        ty.anims.push(Anim { frames: Vec::new(), speed, looping });
        (ty.anims.len() - 1) as u32
    }
    #[allow(clippy::too_many_arguments)]
    pub fn type_frame(&mut self, t: u32, anim: u32, tex: u32, sx: f32, sy: f32, sw: f32, sh: f32) {
        let (tw, th) = self.r.tex_size(tex);
        let (sw, sh) = (if sw <= 0.0 { tw } else { sw }, if sh <= 0.0 { th } else { sh });
        let ty = &mut self.w.types[t as usize];
        if let Some(a) = ty.anims.get_mut(anim as usize) {
            a.frames.push(Frame { tex, uv: [sx / tw, sy / th, (sx + sw) / tw, (sy + sh) / th], w: sw, h: sh });
        }
    }
    pub fn type_beh(&mut self, t: u32, kind: u8) -> u32 {
        let ty = &mut self.w.types[t as usize];
        ty.behs.push(Beh::new(kind));
        (ty.behs.len() - 1) as u32
    }
    pub fn type_beh_set(&mut self, t: u32, bi: u32, idx: u32, v: f32) {
        if let Some(b) = self.w.types.get_mut(t as usize).and_then(|t| t.behs.get_mut(bi as usize)) {
            if (idx as usize) < b.p.len() {
                b.p[idx as usize] = v;
            }
        }
    }
    pub fn type_beh_on(&mut self, t: u32, bi: u32, on: bool) {
        if let Some(b) = self.w.types.get_mut(t as usize).and_then(|t| t.behs.get_mut(bi as usize)) {
            b.on = on;
        }
    }
    pub fn type_tile_solid(&mut self, t: u32, tile: u32, solid: bool) {
        let ty = &mut self.w.types[t as usize];
        if ty.tile_solid.len() <= tile as usize {
            ty.tile_solid.resize(tile as usize + 1, true);
        }
        ty.tile_solid[tile as usize] = solid;
    }
    pub fn type_part(&mut self, t: u32, idx: u32, v: f32) {
        if let Some(ty) = self.w.types.get_mut(t as usize) {
            if (idx as usize) < ty.part.len() {
                ty.part[idx as usize] = v;
            }
        }
    }

    // ---------------- scene ----------------
    pub fn clear(&mut self) {
        // destroy text textures
        for i in self.w.insts.iter().flatten() {
            if let Some(t) = i.text.as_ref().and_then(|t| t.tex) {
                self.r.delete_tex(t);
            }
        }
        self.w.clear_all();
        self.w.cam.follow = 0;
        self.w.cam.zoom = 1.0;
        self.w.cam.angle = 0.0;
        self.w.cam.shake_t = 0.0;
    }
    pub fn layers_reset(&mut self) {
        self.w.layers.clear();
        self.w.reset_contacts();
    }
    pub fn layer_add(&mut self, px: f32, py: f32, zoom_rate: f32, visible: bool, opacity: f32) -> u32 {
        self.w.layers.push(Layer { px, py, zoom_rate, visible, opacity, ysort: false });
        (self.w.layers.len() - 1) as u32
    }
    pub fn layer_set(&mut self, l: u32, prop: u32, v: f32) {
        if let Some(l) = self.w.layers.get_mut(l as usize) {
            match prop {
                0 => l.px = v,
                1 => l.py = v,
                2 => l.zoom_rate = v,
                3 => l.visible = v != 0.0,
                4 => l.opacity = v,
                5 => l.ysort = v != 0.0,
                _ => {}
            }
        }
    }
    pub fn layer_get(&self, l: u32, prop: u32) -> f32 {
        match self.w.layers.get(l as usize) {
            Some(l) => match prop {
                0 => l.px,
                1 => l.py,
                2 => l.zoom_rate,
                3 => l.visible as i32 as f32,
                4 => l.opacity,
                5 => l.ysort as i32 as f32,
                _ => 0.0,
            },
            None => 0.0,
        }
    }
    /// Opacity of occluders (walls, roofs) while they cover an x-ray object.
    pub fn set_xray_alpha(&mut self, a: f32) {
        self.r.xray_alpha = a.clamp(0.0, 1.0);
    }
    pub fn xray_alpha(&self) -> f32 {
        self.r.xray_alpha
    }
    pub fn set_layout(&mut self, w: f32, h: f32) {
        self.w.layout_w = w;
        self.w.layout_h = h;
        self.w.path_cache = None;
    }
    pub fn layout_w(&self) -> f32 {
        self.w.layout_w
    }
    pub fn layout_h(&self) -> f32 {
        self.w.layout_h
    }
    pub fn set_bg(&mut self, color: u32) {
        self.w.bg = [((color >> 16) & 255) as f32 / 255.0, ((color >> 8) & 255) as f32 / 255.0, (color & 255) as f32 / 255.0];
    }

    // ---------------- instances ----------------
    pub fn spawn(&mut self, t: u32, x: f32, y: f32, layer: u32) -> u32 {
        self.w.spawn(t, x, y, layer)
    }
    pub fn destroy(&mut self, id: u32) {
        if let Some(t) = self.w.get(id).and_then(|i| i.text.as_ref()).and_then(|t| t.tex) {
            self.r.delete_tex(t);
        }
        self.w.destroy(id);
    }
    pub fn alive(&self, id: u32) -> bool {
        self.w.get(id).is_some()
    }
    pub fn count(&self) -> u32 {
        self.w.count
    }
    pub fn inst_type(&self, id: u32) -> u32 {
        self.w.get(id).map_or(u32::MAX, |i| i.ty)
    }

    pub fn get(&mut self, id: u32, p: u32) -> f64 {
        if (p == 36 || p == 37) && self.w.get(id).is_some_and(|i| i.text.as_ref().is_some_and(|t| t.dirty)) {
            // measure text now
            let slot = (id & SLOT_MASK) as usize;
            if let Some(mut inst) = self.w.insts[slot].take() {
                let scale = self.r.vp[2] / self.w.view_w;
                let scale = (scale.max(1.0) * 2.0).round() / 2.0;
                self.render_text(&mut inst, scale);
                self.w.insts[slot] = Some(inst);
            }
        }
        let tex_size = |r: &Renderer, i: &Inst, w: &World| -> (f32, f32) {
            match w.types[i.ty as usize].anims.get(i.anim as usize).and_then(|a| a.frames.get(i.frame as usize)) {
                Some(f) => (f.w, f.h),
                None => {
                    let t = w.types[i.ty as usize].tex;
                    if t >= 0 {
                        r.tex_size(t as u32)
                    } else {
                        (i.w, i.h)
                    }
                }
            }
        };
        let i = match self.w.get(id) {
            Some(i) => i,
            None => return 0.0,
        };
        let v: f32 = match p {
            0 => i.x,
            1 => i.y,
            2 => i.w,
            3 => i.h,
            4 => i.angle,
            5 => i.opacity,
            6 => i.visible as i32 as f32,
            7 => i.layer as f32,
            8 => i.z,
            9 => i.tint[0],
            10 => i.tint[1],
            11 => i.tint[2],
            12 => i.blend as f32,
            13 => i.flip_x as i32 as f32,
            14 => i.flip_y as i32 as f32,
            15 => i.collide as i32 as f32,
            16 => i.anim as f32,
            17 => i.frame as f32,
            18 => i.anim_speed,
            19 => i.playing as i32 as f32,
            20 => self.w.types[i.ty as usize].anims.get(i.anim as usize).map_or(0, |a| a.frames.len()) as f32,
            21 => tex_size(&self.r, i, &self.w).0,
            22 => tex_size(&self.r, i, &self.w).1,
            23 => i.ox,
            24 => i.oy,
            25..=28 => {
                let a = i.bbox();
                [a.x0, a.y0, a.x1, a.y1][(p - 25) as usize]
            }
            29..=37 => match &i.text {
                Some(t) => match p {
                    29 => t.size,
                    30 => t.align as f32,
                    31 => t.valign as f32,
                    32 => t.bold as i32 as f32,
                    33 => t.italic as i32 as f32,
                    34 => t.outline,
                    35 => t.line_h,
                    36 => t.content_w,
                    _ => t.content_h,
                },
                None => 0.0,
            },
            38 => i.off.x,
            39 => i.off.y,
            40..=43 => match &i.tiles {
                Some(t) => [t.cols as f32, t.rows as f32, t.tw, t.th][(p - 40) as usize],
                None => 0.0,
            },
            44 => i.em.as_ref().map_or(0, |e| e.parts.len()) as f32,
            45 => i.em.as_ref().is_some_and(|e| e.emitting) as i32 as f32,
            46 => i.coll as f32,
            47 => i.cs,
            48 => i.occluder as i32 as f32,
            49 => i.xray as i32 as f32,
            50 => i.tiles.as_ref().is_some_and(|t| t.iso) as i32 as f32,
            51 => i.tiles.as_ref().map_or(0.0, |t| t.img_h()),
            52 => i.sort_off,
            _ => 0.0,
        };
        v as f64
    }

    pub fn set(&mut self, id: u32, p: u32, v: f64) {
        let f = v as f32;
        let i = match self.w.get_mut(id) {
            Some(i) => i,
            None => return,
        };
        let mut moved = true;
        match p {
            0 => i.x = f,
            1 => i.y = f,
            2 => {
                if i.tiles.is_none() {
                    i.w = f
                }
            }
            3 => {
                if i.tiles.is_none() {
                    i.h = f
                }
            }
            4 => i.angle = f,
            23 => i.ox = f,
            24 => i.oy = f,
            13 => i.flip_x = b(v),
            14 => i.flip_y = b(v),
            15 => i.collide = b(v),
            46 => i.coll = v as u8,
            47 => i.cs = f,
            _ => {
                moved = false;
                match p {
                    5 => i.opacity = f.clamp(0.0, 1.0),
                    6 => i.visible = b(v),
                    7 => i.layer = v as u32,
                    8 => i.z = f,
                    9 => i.tint[0] = f,
                    10 => i.tint[1] = f,
                    11 => i.tint[2] = f,
                    12 => i.blend = v as u8,
                    17 => {
                        i.frame = v as u32;
                        i.ftime = 0.0;
                    }
                    18 => i.anim_speed = f,
                    19 => i.playing = b(v),
                    29..=35 => {
                        if let Some(t) = &mut i.text {
                            match p {
                                29 => t.size = f,
                                30 => t.align = v as u8,
                                31 => t.valign = v as u8,
                                32 => t.bold = b(v),
                                33 => t.italic = b(v),
                                34 => t.outline = f,
                                _ => t.line_h = f,
                            }
                            t.dirty = true;
                        }
                    }
                    38 => i.off.x = f,
                    39 => i.off.y = f,
                    48 => i.occluder = b(v),
                    49 => i.xray = b(v),
                    52 => i.sort_off = f,
                    45 => {
                        if let Some(e) = &mut i.em {
                            e.emitting = b(v);
                            if b(v) {
                                e.t = 0.0;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        if moved {
            if p == 7 {
                return;
            }
            let s = id & SLOT_MASK;
            self.w.mark(s);
        }
    }

    pub fn z_top(&mut self, id: u32) {
        self.w.z_counter += 1.0;
        let z = self.w.z_counter;
        if let Some(i) = self.w.get_mut(id) {
            i.z = z;
        }
    }
    pub fn z_bottom(&mut self, id: u32) {
        let mut minz = 0.0f32;
        for i in self.w.insts.iter().flatten() {
            minz = minz.min(i.z);
        }
        if let Some(i) = self.w.get_mut(id) {
            i.z = minz - 1.0;
        }
    }

    pub fn set_text(&mut self, id: u32, s: &str) {
        if let Some(t) = self.w.get_mut(id).and_then(|i| i.text.as_mut()) {
            if t.text != s {
                t.text = s.to_string();
                t.dirty = true;
            }
        }
    }
    pub fn text(&self, id: u32) -> String {
        self.w.get(id).and_then(|i| i.text.as_ref()).map(|t| t.text.clone()).unwrap_or_default()
    }
    /// which: 0 font family, 1 color, 2 outline color
    pub fn set_text_style(&mut self, id: u32, which: u32, s: &str) {
        if let Some(t) = self.w.get_mut(id).and_then(|i| i.text.as_mut()) {
            match which {
                0 => t.font = s.to_string(),
                1 => t.color = s.to_string(),
                _ => t.outline_color = s.to_string(),
            }
            t.dirty = true;
        }
    }
    pub fn text_style(&self, id: u32, which: u32) -> String {
        self.w
            .get(id)
            .and_then(|i| i.text.as_ref())
            .map(|t| match which {
                0 => t.font.clone(),
                1 => t.color.clone(),
                _ => t.outline_color.clone(),
            })
            .unwrap_or_default()
    }

    pub fn play(&mut self, id: u32, anim: u32, from_frame: i32) {
        let n = match self.w.get(id) {
            Some(i) => self.w.types[i.ty as usize].anims.len() as u32,
            None => return,
        };
        if let Some(i) = self.w.get_mut(id) {
            if anim >= n {
                return;
            }
            if i.anim != anim || from_frame >= 0 || !i.playing {
                if i.anim != anim || from_frame >= 0 {
                    i.frame = from_frame.max(0) as u32;
                    i.ftime = 0.0;
                }
                i.anim = anim;
            }
            i.playing = true;
        }
    }

    // ---------------- tilemaps ----------------
    pub fn tile(&self, id: u32, c: i32, r: i32) -> i32 {
        self.w.get(id).and_then(|i| i.tiles.as_ref()).map_or(-1, |t| t.get(c, r))
    }
    pub fn set_tile(&mut self, id: u32, c: i32, r: i32, v: i32) {
        if let Some(t) = self.w.get_mut(id).and_then(|i| i.tiles.as_mut()) {
            if c >= 0 && r >= 0 && (c as u32) < t.cols && (r as u32) < t.rows {
                t.data[(r as u32 * t.cols + c as u32) as usize] = v;
            }
        }
        self.w.path_cache = None;
    }
    pub fn tiles_load(&mut self, id: u32, cols: u32, rows: u32, data: &[i32]) {
        if let Some(i) = self.w.get_mut(id) {
            if let Some(t) = i.tiles.as_mut() {
                t.cols = cols.max(1);
                t.rows = rows.max(1);
                let n = (t.cols * t.rows) as usize;
                t.data = vec![-1; n];
                let k = data.len().min(n);
                t.data[..k].copy_from_slice(&data[..k]);
                (i.w, i.h) = t.size();
            }
        }
        self.w.mark(id & SLOT_MASK);
        self.w.path_cache = None;
    }
    pub fn tiles_data(&self, id: u32) -> Vec<i32> {
        self.w.get(id).and_then(|i| i.tiles.as_ref()).map(|t| t.data.clone()).unwrap_or_default()
    }

    // ---------------- behaviors ----------------
    pub fn beh_has(&self, id: u32, kind: u8) -> bool {
        self.w.get(id).is_some_and(|i| i.behs.iter().any(|b| b.kind == kind))
    }
    pub fn beh_get(&self, id: u32, kind: u8, idx: u32) -> f64 {
        let i = match self.w.get(id) {
            Some(i) => i,
            None => return 0.0,
        };
        let bh = match i.behs.iter().find(|b| b.kind == kind) {
            Some(b) => b,
            None => return 0.0,
        };
        if kind == B_PHYSICS {
            if let Some(v) = self.w.phys_get(i, idx as usize) {
                return v as f64;
            }
        }
        if kind == B_BULLET && idx == 16 {
            return bh.p[13].atan2(bh.p[12]) as f64;
        }
        if kind == B_BULLET && idx == 0 && bh.p[14] != 0.0 {
            return v2(bh.p[12], bh.p[13]).len() as f64;
        }
        if idx == 100 {
            return bh.on as i32 as f64;
        }
        bh.p.get(idx as usize).copied().unwrap_or(0.0) as f64
    }
    pub fn beh_set(&mut self, id: u32, kind: u8, idx: u32, v: f64) {
        let f = v as f32;
        if kind == B_PHYSICS && (idx == 12 || idx == 13) {
            let (vx, vy) = (self.beh_get(id, kind, 12) as f32, self.beh_get(id, kind, 13) as f32);
            let (nx, ny) = if idx == 12 { (f, vy) } else { (vx, f) };
            self.w.beh_call(id, kind, 2, nx, ny);
            return;
        }
        if kind == B_PHYSICS && idx == 14 {
            self.w.beh_call(id, kind, 3, f, 0.0);
            return;
        }
        let i = match self.w.get_mut(id) {
            Some(i) => i,
            None => return,
        };
        let bh = match i.behs.iter_mut().find(|b| b.kind == kind) {
            Some(b) => b,
            None => return,
        };
        if idx == 100 {
            bh.on = v != 0.0;
            World::refresh_flags(i);
            self.w.mark(id & SLOT_MASK);
            return;
        }
        if kind == B_BULLET && (idx == 0 || idx == 16) && bh.p[14] != 0.0 {
            let vel = v2(bh.p[12], bh.p[13]);
            let (sp, ang) = if idx == 0 { (f, vel.y.atan2(vel.x)) } else { (vel.len(), f) };
            bh.p[12] = ang.cos() * sp;
            bh.p[13] = ang.sin() * sp;
            if idx == 0 {
                bh.p[0] = f;
            }
            return;
        }
        if kind == B_BULLET && idx == 16 {
            // before first tick: motion angle comes from instance angle
            i.angle = f;
            return;
        }
        if let Some(slot) = bh.p.get_mut(idx as usize) {
            *slot = f;
        }
        if kind == B_PHYSICS {
            bh.p[25] = 1.0;
        }
    }
    pub fn beh_call(&mut self, id: u32, kind: u8, action: u32, a: f32, b2: f32) {
        self.w.beh_call(id, kind, action, a, b2);
    }
    pub fn beh_path(&mut self, id: u32, pts: &[f32]) {
        if let Some(bh) = self.w.get_mut(id).and_then(|i| i.behs.iter_mut().find(|b| b.kind == B_MOVETO)) {
            bh.path.clear();
            for c in pts.chunks(2) {
                if c.len() == 2 {
                    bh.path.push(v2(c[0], c[1]));
                }
            }
            bh.p[12] = (!bh.path.is_empty()) as i32 as f32;
        }
    }

    // ---------------- particles ----------------
    pub fn part_get(&self, id: u32, idx: u32) -> f32 {
        self.w.get(id).and_then(|i| i.em.as_ref()).and_then(|e| e.p.get(idx as usize).copied()).unwrap_or(0.0)
    }
    pub fn part_set(&mut self, id: u32, idx: u32, v: f32) {
        if let Some(e) = self.w.get_mut(id).and_then(|i| i.em.as_mut()) {
            if let Some(s) = e.p.get_mut(idx as usize) {
                *s = v;
            }
        }
    }
    pub fn part_burst(&mut self, id: u32, n: u32) {
        if let Some(e) = self.w.get_mut(id).and_then(|i| i.em.as_mut()) {
            e.burst(n);
        }
    }

    // ---------------- skeletal meshes ----------------
    /// Replace the instance's triangle mesh: data = [x, y, u, v] × 3 per triangle (local space).
    pub fn set_mesh(&mut self, id: u32, tex: u32, data: &[f32]) {
        if let Some(i) = self.w.get_mut(id) {
            let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
            for v in data.chunks_exact(4) {
                b[0] = b[0].min(v[0]);
                b[1] = b[1].min(v[1]);
                b[2] = b[2].max(v[0]);
                b[3] = b[3].max(v[1]);
            }
            match &mut i.mesh {
                Some(m) => {
                    m.tex = tex;
                    m.tris.clear();
                    m.tris.extend_from_slice(data);
                    m.bounds = b;
                }
                None => i.mesh = Some(Box::new(Mesh { tex, tris: data.to_vec(), bounds: b })),
            }
        }
    }

    // ---------------- pin / flash ----------------
    pub fn pin(&mut self, id: u32, target: u32, rotate: bool, destroy_with: bool) {
        let t = match self.w.get(target) {
            Some(t) => (t.x, t.y, t.angle),
            None => return,
        };
        if let Some(i) = self.w.get_mut(id) {
            let (s, c) = t.2.sin_cos();
            let off = v2(i.x - t.0, i.y - t.1).inv_rot(c, s);
            i.pin = Some(Pin { target, off, da: i.angle - t.2, rotate, destroy_with });
        }
    }
    pub fn unpin(&mut self, id: u32) {
        if let Some(i) = self.w.get_mut(id) {
            i.pin = None;
        }
    }
    pub fn flash(&mut self, id: u32, interval: f32, duration: f32) {
        if let Some(i) = self.w.get_mut(id) {
            i.flash = [interval.max(0.01), duration, 0.0];
        }
    }

    // ---------------- clip / mask / nine-slice ----------------
    /// Clip rect in world coords of the instance's layer. Pass x1 < x0 to remove
    /// (a zero-size rect is a valid clip that hides everything).
    pub fn set_clip(&mut self, id: u32, x0: f32, y0: f32, x1: f32, y1: f32) {
        if let Some(i) = self.w.get_mut(id) {
            i.clip = if x1 >= x0 { [x0, y0, x1, y1.max(y0)] } else { NO_CLIP };
        }
    }
    /// Mask an instance by the shape (opaque pixels) of another instance. 0 removes the mask.
    pub fn set_mask(&mut self, id: u32, mask: u32) {
        if let Some(i) = self.w.get_mut(id) {
            i.mask = if mask == id { 0 } else { mask };
        }
    }
    /// Nine-slice borders (source pixels) and border scale. All zeros disable it.
    pub fn set_slice(&mut self, id: u32, l: f32, t: f32, r: f32, b2: f32, scale: f32) {
        if let Some(i) = self.w.get_mut(id) {
            i.slice = [l.max(0.0), t.max(0.0), r.max(0.0), b2.max(0.0), if scale > 0.0 { scale } else { 1.0 }];
        }
    }
    pub fn slice(&self, id: u32) -> Vec<f32> {
        self.w.get(id).map_or(vec![0.0; 5], |i| i.slice.to_vec())
    }
    /// Move pinned instances to their targets now (call after scripts moved things, before render).
    pub fn sync_pins(&mut self) {
        self.w.update_pins();
    }
    /// Logical screen coords -> css px relative to the canvas.
    pub fn screen_to_css(&self, x: f32, y: f32) -> Vec<f32> {
        let r = &self.r;
        let (vw, vh) = (self.w.view_w.max(1.0), self.w.view_h.max(1.0));
        vec![(x / vw * r.vp[2] + r.vp[0]) / r.dpr, (y / vh * r.vp[3] + r.vp[1]) / r.dpr]
    }

    // ---------------- queries ----------------
    pub fn overlapping(&mut self, id: u32, filter: u32, dx: f32, dy: f32) -> Vec<u32> {
        let mut out = Vec::new();
        self.w.overlapping(id, filter, dx, dy, &mut out);
        out
    }
    pub fn overlaps(&mut self, a: u32, b2: u32) -> bool {
        let sa = match self.w.get(a).and_then(|i| i.shape()) {
            Some(s) => s,
            None => return false,
        };
        let ib = match self.w.get(b2) {
            Some(i) => i,
            None => return false,
        };
        if let (Some(ia), true) = (self.w.get(a), ib.tiles.is_none()) {
            if ia.tiles.is_some() {
                return ib.shape().is_some_and(|s| World::shape_hits(&s, ia));
            }
        }
        World::shape_hits(&sa, ib)
    }
    pub fn at_point(&mut self, x: f32, y: f32, filter: u32) -> Vec<u32> {
        let mut out = Vec::new();
        let s = collision::Shape::Circle(v2(x, y), 0.01);
        self.w.query_shape(&s, filter, u32::MAX, &mut out);
        out
    }
    pub fn in_rect(&mut self, x0: f32, y0: f32, x1: f32, y1: f32, filter: u32) -> Vec<u32> {
        let mut out = Vec::new();
        let s = collision::Shape::rect(x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1));
        self.w.query_shape(&s, filter, u32::MAX, &mut out);
        out
    }
    pub fn in_circle(&mut self, x: f32, y: f32, r: f32, filter: u32) -> Vec<u32> {
        let mut out = Vec::new();
        let s = collision::Shape::Circle(v2(x, y), r);
        self.w.query_shape(&s, filter, u32::MAX, &mut out);
        out
    }
    /// All visible instances under a css-pixel point, top-most first.
    pub fn pick(&self, css_x: f32, css_y: f32) -> Vec<u32> {
        let s = self.r.css_to_screen(css_x, css_y, self.w.view_w, self.w.view_h);
        let mut out = Vec::new();
        self.w.pick(s, &mut out);
        out
    }
    pub fn contains_point(&self, id: u32, x: f32, y: f32) -> bool {
        self.w.get(id).is_some_and(|i| i.shape_with(1.0, false).contains(v2(x, y)))
    }
    /// [hit, x, y, nx, ny, id, distance]
    pub fn raycast(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, filter: u32) -> Vec<f64> {
        let o = v2(x1, y1);
        let d = v2(x2 - x1, y2 - y1);
        match self.w.raycast(o, d, filter) {
            Some((t, n, slot)) => {
                let p = o + d * t;
                let id = self.w.insts[slot as usize].as_ref().map_or(0, |i| i.id);
                vec![1.0, p.x as f64, p.y as f64, n.x as f64, n.y as f64, id as f64, (d.len() * t) as f64]
            }
            None => vec![0.0, x2 as f64, y2 as f64, 0.0, 0.0, 0.0, d.len() as f64],
        }
    }
    pub fn find_path(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, cell: f32) -> Vec<f32> {
        self.w.find_path(v2(x1, y1), v2(x2, y2), cell)
    }
    pub fn find_path_for(&mut self, id: u32, x: f32, y: f32, cell: f32) -> Vec<f32> {
        self.w.find_path_for(id, v2(x, y), cell)
    }
    pub fn path_refresh(&mut self) {
        self.w.path_cache = None;
    }

    // ---------------- input ----------------
    pub fn set_mouse(&mut self, css_x: f32, css_y: f32) {
        self.w.mouse = self.r.css_to_screen(css_x, css_y, self.w.view_w, self.w.view_h);
    }
    pub fn mouse_btn(&mut self, btn: u32, down: bool) {
        let bit = 1 << btn.min(7);
        if down {
            if self.w.mouse_down & bit == 0 {
                self.w.mouse_pressed |= bit;
            }
            self.w.mouse_down |= bit;
        } else {
            self.w.mouse_down &= !bit;
        }
    }
    pub fn set_controls(&mut self, bits: u32) {
        self.w.controls = bits;
    }
    pub fn mouse_screen(&self) -> Vec<f32> {
        vec![self.w.mouse.x, self.w.mouse.y]
    }
    pub fn screen_to_world(&self, x: f32, y: f32, layer: u32) -> Vec<f32> {
        let p = self.w.screen_to_world(v2(x, y), layer);
        vec![p.x, p.y]
    }
    pub fn world_to_screen(&self, x: f32, y: f32, layer: u32) -> Vec<f32> {
        let p = self.w.world_to_screen(v2(x, y), layer);
        vec![p.x, p.y]
    }
    pub fn css_to_screen(&self, x: f32, y: f32) -> Vec<f32> {
        let p = self.r.css_to_screen(x, y, self.w.view_w, self.w.view_h);
        vec![p.x, p.y]
    }

    // ---------------- camera ----------------
    pub fn cam_get(&self, p: u32) -> f32 {
        let c = &self.w.cam;
        match p {
            0 => c.x,
            1 => c.y,
            2 => c.zoom,
            3 => c.angle,
            4 => c.clamp as i32 as f32,
            _ => 0.0,
        }
    }
    pub fn cam_set(&mut self, p: u32, v: f32) {
        let c = &mut self.w.cam;
        match p {
            0 => c.x = v,
            1 => c.y = v,
            2 => c.zoom = v.max(0.01),
            3 => c.angle = v,
            4 => c.clamp = v != 0.0,
            _ => {}
        }
    }
    pub fn cam_follow(&mut self, id: u32, lerp: f32) {
        self.w.cam.follow = id;
        self.w.cam.follow_lerp = lerp;
    }
    pub fn cam_shake(&mut self, mag: f32, dur: f32) {
        self.w.cam.shake_mag = mag;
        self.w.cam.shake_dur = dur;
        self.w.cam.shake_t = dur;
    }
    pub fn cam_update(&mut self, dt: f32) {
        self.w.update_camera(dt);
    }

    // ---------------- physics ----------------
    pub fn set_gravity(&mut self, x: f32, y: f32) {
        self.w.physics.gravity = v2(x / PPM, y / PPM);
    }
    pub fn joint_revolute(&mut self, a: u32, b2: u32, x: f32, y: f32) -> u32 {
        self.joint_revolute_anchors(a, b2, x, y, x, y)
    }
    /// Restore both local attachment points when the bodies have been moved in the editor.
    pub fn joint_revolute_anchors(&mut self, a: u32, b: u32, ax: f32, ay: f32, bx: f32, by: f32) -> u32 {
        let s = 1.0 / PPM;
        self.w.physics.add_joint(a as u64, b as u64, v2(ax, ay) * s, v2(bx, by) * s, JointKind::Revolute)
    }
    #[allow(clippy::too_many_arguments)]
    pub fn joint_distance(&mut self, a: u32, b2: u32, ax: f32, ay: f32, bx: f32, by: f32, len: f32, rope: bool) -> u32 {
        let s = 1.0 / PPM;
        self.w.physics.add_joint(a as u64, b2 as u64, v2(ax, ay) * s, v2(bx, by) * s, JointKind::Distance { len: len * s, rope })
    }
    pub fn joint_remove(&mut self, j: u32) {
        self.w.physics.remove_joint(j);
    }

    // ---------------- drawing ----------------
    #[allow(clippy::too_many_arguments)]
    pub fn draw(&mut self, kind: u8, layer: i32, x: f32, y: f32, w: f32, h: f32, angle: f32, color: u32, alpha: f32, thick: f32, tex: u32) {
        self.r.cmds.push(DrawCmd { layer, kind, x, y, w, h, angle, color, alpha, tex, thick });
    }
    pub fn set_debug(&mut self, on: bool) {
        self.r.debug = on;
    }

    // ---------------- frame ----------------
    pub fn update(&mut self, dt: f32) {
        self.w.update(dt);
    }
    pub fn render(&mut self) {
        self.r.render(&mut self.w);
    }
    pub fn events(&mut self) -> Vec<u32> {
        core::mem::take(&mut self.w.events)
    }
    pub fn stats(&self) -> Vec<f32> {
        let parts: usize = self.w.insts.iter().flatten().map(|i| i.em.as_ref().map_or(0, |e| e.parts.len())).sum();
        vec![self.w.count as f32, self.r.draw_calls as f32, parts as f32, self.w.physics.bodies.len() as f32]
    }
}

impl Engine {
    fn render_text(&mut self, inst: &mut Inst, scale: f32) {
        self.r.render_text_pub(inst, scale);
    }
}
