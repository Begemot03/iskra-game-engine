//! World: object types, instances, layers, camera, queries and the update loop.
use crate::behaviors::*;
use crate::collision::*;
use crate::math::*;
use crate::physics::*;

pub const K_SPRITE: u8 = 0;
pub const K_TEXT: u8 = 1;
pub const K_TILED: u8 = 2;
pub const K_TILEMAP: u8 = 3;
pub const K_PARTICLES: u8 = 4;
pub const K_SKELETON: u8 = 5;

/// Triangle mesh in the instance's local space (skeletal animation): [x, y, u, v] × 3 per triangle.
pub struct Mesh {
    pub tex: u32,
    pub tris: Vec<f32>,
    pub bounds: [f32; 4],
}

pub const F_SOLID: u8 = 1;
pub const F_JUMPTHRU: u8 = 2;

pub const ANY: u32 = 0xFFFF_FFFF;
pub const SOLIDS: u32 = 0xFFFF_FFFE;
pub const TAG_BIT: u32 = 0x8000_0000;

pub const EV_COLLIDE: u32 = 1;
pub const EV_ANIM_END: u32 = 2;
pub const EV_DESTROY: u32 = 3;
pub const EV_ARRIVED: u32 = 4;
pub const EV_LANDED: u32 = 5;
pub const EV_JUMPED: u32 = 6;
pub const EV_COLLISION_EXIT: u32 = 7;

// control bits (set by JS from keyboard/gamepad)
pub const C_LEFT: u32 = 1;
pub const C_RIGHT: u32 = 2;
pub const C_UP: u32 = 4;
pub const C_DOWN: u32 = 8;
pub const C_JUMP: u32 = 16;

pub const SLOT_BITS: u32 = 20;
pub const SLOT_MASK: u32 = (1 << SLOT_BITS) - 1;

#[derive(Clone, Copy, Default)]
pub struct Frame {
    pub tex: u32,
    pub uv: [f32; 4],
    pub w: f32,
    pub h: f32,
}

#[derive(Default)]
pub struct Anim {
    pub frames: Vec<Frame>,
    pub speed: f32,
    pub looping: bool,
}

pub struct ObjType {
    pub kind: u8,
    pub anims: Vec<Anim>,
    pub tex: i32,
    pub w: f32,
    pub h: f32,
    pub ox: f32,
    pub oy: f32,
    pub coll: u8,
    pub cs: f32,
    pub tags: u64,
    pub listen: bool,
    pub listen_exit: bool,
    pub behs: Vec<Beh>,
    pub tile_w: f32,
    pub tile_h: f32,
    pub tile_solid: Vec<bool>,
    /// isometric (diamond) tilemap
    pub tile_iso: bool,
    /// height of a tile image in the tileset (0 = tile_h); taller images stick up from the cell
    pub tile_ih: f32,
    pub part: [f32; 24],
    /// nine-slice borders in source pixels [left, top, right, bottom, scale]
    pub slice: [f32; 5],
    /// hitbox as fractions of the object's rect [left, top, right, bottom] (feet-only boxes for top-down / isometric)
    pub hb: [f32; 4],
}

impl ObjType {
    pub fn new(kind: u8) -> ObjType {
        ObjType {
            kind,
            anims: Vec::new(),
            tex: -1,
            w: 32.0,
            h: 32.0,
            ox: if kind == K_SPRITE || kind == K_SKELETON { 0.5 } else { 0.0 },
            oy: if kind == K_SPRITE { 0.5 } else if kind == K_SKELETON { 1.0 } else { 0.0 },
            coll: if kind == K_SPRITE || kind == K_TILED || kind == K_TILEMAP || kind == K_SKELETON { 1 } else { 0 },
            cs: 1.0,
            tags: 0,
            listen: false,
            listen_exit: false,
            behs: Vec::new(),
            tile_w: 32.0,
            tile_h: 32.0,
            tile_solid: Vec::new(),
            tile_iso: false,
            tile_ih: 0.0,
            part: crate::particles::default_params(),
            slice: [0.0, 0.0, 0.0, 0.0, 1.0],
            hb: [0.0, 0.0, 1.0, 1.0],
        }
    }
}

pub struct TextData {
    pub text: String,
    pub font: String,
    pub color: String,
    pub outline_color: String,
    pub size: f32,
    pub align: u8,
    pub valign: u8,
    pub bold: bool,
    pub italic: bool,
    pub outline: f32,
    pub line_h: f32,
    pub tex: Option<u32>,
    pub tex_w: f32,
    pub tex_h: f32,
    pub content_w: f32,
    pub content_h: f32,
    pub dirty: bool,
    pub drawn_w: f32,
    pub drawn_h: f32,
    pub drawn_scale: f32,
}

impl TextData {
    pub fn new() -> TextData {
        TextData {
            text: String::new(),
            font: "sans-serif".into(),
            color: "#ffffff".into(),
            outline_color: "#000000".into(),
            size: 24.0,
            align: 0,
            valign: 0,
            bold: false,
            italic: false,
            outline: 0.0,
            line_h: 1.2,
            tex: None,
            tex_w: 0.0,
            tex_h: 0.0,
            content_w: 0.0,
            content_h: 0.0,
            dirty: true,
            drawn_w: 0.0,
            drawn_h: 0.0,
            drawn_scale: 0.0,
        }
    }
}

impl Default for TextData {
    fn default() -> Self {
        Self::new()
    }
}

pub struct TileData {
    pub cols: u32,
    pub rows: u32,
    pub tw: f32,
    pub th: f32,
    pub data: Vec<i32>,
    pub solid: Vec<bool>,
    /// diamond grid: cell (c, r) top corner at origin + ((c - r) * tw/2, (c + r) * th/2)
    pub iso: bool,
    /// tile image height (>= th for tall tiles: walls, trees); images are bottom-aligned to the cell
    pub ih: f32,
}

impl TileData {
    #[inline]
    pub fn get(&self, c: i32, r: i32) -> i32 {
        if c < 0 || r < 0 || c >= self.cols as i32 || r >= self.rows as i32 {
            return -1;
        }
        self.data[(r as u32 * self.cols + c as u32) as usize]
    }
    /// Size of the map's bounding box (without tall images sticking up).
    pub fn size(&self) -> (f32, f32) {
        if self.iso {
            let n = (self.cols + self.rows) as f32 * 0.5;
            (n * self.tw, n * self.th)
        } else {
            (self.cols as f32 * self.tw, self.rows as f32 * self.th)
        }
    }
    /// World position of cell-grid point (0, 0) for a map placed at (x, y) (top-left of its box).
    #[inline]
    pub fn origin(&self, x: f32, y: f32) -> V2 {
        if self.iso {
            v2(x + self.rows as f32 * self.tw * 0.5, y)
        } else {
            v2(x, y)
        }
    }
    /// World point -> fractional cell coordinates (col, row).
    #[inline]
    pub fn to_cell(&self, x: f32, y: f32, p: V2) -> V2 {
        let d = p - self.origin(x, y);
        if self.iso {
            let (a, b) = (d.x / self.tw, d.y / self.th);
            v2(a + b, b - a)
        } else {
            v2(d.x / self.tw, d.y / self.th)
        }
    }
    /// Fractional cell coordinates -> world point (cell corners at integers).
    #[inline]
    pub fn to_world(&self, x: f32, y: f32, c: V2) -> V2 {
        let o = self.origin(x, y);
        if self.iso {
            o + v2((c.x - c.y) * self.tw * 0.5, (c.x + c.y) * self.th * 0.5)
        } else {
            o + v2(c.x * self.tw, c.y * self.th)
        }
    }
    /// Collision shape of a cell: rectangle or diamond.
    pub fn cell_shape(&self, x: f32, y: f32, c: i32, r: i32) -> Shape {
        let (cf, rf) = (c as f32, r as f32);
        if self.iso {
            Shape::Poly([
                self.to_world(x, y, v2(cf, rf)),
                self.to_world(x, y, v2(cf + 1.0, rf)),
                self.to_world(x, y, v2(cf + 1.0, rf + 1.0)),
                self.to_world(x, y, v2(cf, rf + 1.0)),
            ])
        } else {
            let o = self.origin(x, y);
            let (x0, y0) = (o.x + cf * self.tw, o.y + rf * self.th);
            Shape::rect(x0, y0, x0 + self.tw, y0 + self.th)
        }
    }
    /// Cells whose shapes may touch a world rect: (c0, r0, c1, r1), clamped to the map.
    pub fn cell_range(&self, x: f32, y: f32, a: &Aabb) -> (i32, i32, i32, i32) {
        let (mut c0, mut r0, mut c1, mut r1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for p in [v2(a.x0, a.y0), v2(a.x1, a.y0), v2(a.x1, a.y1), v2(a.x0, a.y1)] {
            let q = self.to_cell(x, y, p);
            c0 = c0.min(q.x);
            r0 = r0.min(q.y);
            c1 = c1.max(q.x);
            r1 = r1.max(q.y);
        }
        (
            (c0.floor() as i32).max(0),
            (r0.floor() as i32).max(0),
            (c1.floor() as i32).min(self.cols as i32 - 1),
            (r1.floor() as i32).min(self.rows as i32 - 1),
        )
    }
    /// Height of a tile image.
    #[inline]
    pub fn img_h(&self) -> f32 {
        if self.ih > 0.0 {
            self.ih
        } else {
            self.th
        }
    }
    /// Draw-order rows of the map: diagonals (c + r) for iso, rows otherwise.
    pub fn sort_rows(&self) -> i32 {
        if self.iso {
            (self.cols + self.rows) as i32 - 1
        } else {
            self.rows as i32
        }
    }
    /// Y of the sort line of draw row `k` (centre of its cells).
    pub fn sort_y(&self, x: f32, y: f32, k: i32) -> f32 {
        if self.iso {
            self.origin(x, y).y + (k as f32 + 1.0) * self.th * 0.5
        } else {
            y + (k as f32 + 0.5) * self.th
        }
    }
    /// Draw rows whose images may cross the world y range [y0, y1].
    pub fn rows_in(&self, x: f32, y: f32, y0: f32, y1: f32) -> (i32, i32) {
        let up = (self.img_h() - self.th).max(0.0);
        let n = self.sort_rows();
        let (a, b) = if self.iso {
            let h = self.th * 0.5;
            let oy = self.origin(x, y).y;
            (((y0 - oy - self.th) / h).floor() as i32, ((y1 + up - oy) / h).ceil() as i32)
        } else {
            (((y0 - y) / self.th).floor() as i32, ((y1 + up - y) / self.th).floor() as i32)
        };
        (a.max(0), b.min(n - 1))
    }
    #[inline]
    pub fn is_solid(&self, v: i32) -> bool {
        v >= 0 && (self.solid.is_empty() || self.solid.get(v as usize).copied().unwrap_or(true))
    }
}

#[derive(Clone, Copy)]
pub struct Pin {
    pub target: u32,
    pub off: V2,
    pub da: f32,
    pub rotate: bool,
    pub destroy_with: bool,
}

pub struct Inst {
    pub id: u32,
    pub ty: u32,
    pub kind: u8,
    pub layer: u32,
    pub z: f32,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub angle: f32,
    pub ox: f32,
    pub oy: f32,
    pub opacity: f32,
    pub visible: bool,
    pub tint: [f32; 3],
    pub blend: u8,
    pub flip_x: bool,
    pub flip_y: bool,
    pub coll: u8,
    pub cs: f32,
    pub collide: bool,
    pub flags: u8,
    pub anim: u32,
    pub frame: u32,
    pub ftime: f32,
    pub anim_speed: f32,
    pub playing: bool,
    pub off: V2,
    pub text: Option<Box<TextData>>,
    pub tiles: Option<Box<TileData>>,
    pub em: Option<Box<crate::particles::Emitter>>,
    pub mesh: Option<Box<Mesh>>,
    pub behs: Vec<Beh>,
    pub pin: Option<Pin>,
    pub body: i32,
    pub dying: bool,
    pub dirty: bool,
    pub flash: [f32; 3],
    /// clip rect in world coords of the instance's layer [x0, y0, x1, y1]; active when x1 > x0
    pub clip: [f32; 4],
    /// id of an instance whose shape masks this one (0 = none)
    pub mask: u32,
    /// nine-slice [left, top, right, bottom, scale] (sprites); active when any border > 0
    pub slice: [f32; 5],
    /// fades out while it covers an x-ray object (walls, roofs, trees)
    pub occluder: bool,
    /// occluders drawn over this object become see-through (the player)
    pub xray: bool,
    /// current fade of an occluder (1 = opaque), eased every frame
    pub fade: f32,
    /// shifts the y-sort point (pixels) in y-sorted layers
    pub sort_off: f32,
    /// hitbox fractions [left, top, right, bottom] of the unflipped rect
    pub hb: [f32; 4],
}

pub const NO_CLIP: [f32; 4] = [0.0, 0.0, -1.0, -1.0];

impl Inst {
    #[inline]
    pub fn has_clip(&self) -> bool {
        self.clip[2] >= self.clip[0]
    }
    #[inline]
    pub fn has_slice(&self) -> bool {
        self.slice[0] > 0.0 || self.slice[1] > 0.0 || self.slice[2] > 0.0 || self.slice[3] > 0.0
    }
    #[inline]
    pub fn slot(&self) -> u32 {
        self.id & SLOT_MASK
    }
    pub fn local_rect(&self) -> (f32, f32, f32, f32) {
        let x0 = if self.flip_x { -(1.0 - self.ox) * self.w } else { -self.ox * self.w };
        let y0 = if self.flip_y { -(1.0 - self.oy) * self.h } else { -self.oy * self.h };
        (x0, y0, x0 + self.w, y0 + self.h)
    }
    /// Local rect of the hitbox (the `hb` part of the object's rect, mirrored with flips).
    pub fn coll_rect(&self) -> (f32, f32, f32, f32) {
        let (x0, y0, x1, y1) = self.local_rect();
        let (w, h) = (x1 - x0, y1 - y0);
        let (a, b) = if self.flip_x { (1.0 - self.hb[2], 1.0 - self.hb[0]) } else { (self.hb[0], self.hb[2]) };
        let (c, d) = if self.flip_y { (1.0 - self.hb[3], 1.0 - self.hb[1]) } else { (self.hb[1], self.hb[3]) };
        (x0 + w * a, y0 + h * c, x0 + w * b, y0 + h * d)
    }
    pub fn shape_with(&self, cs: f32, circle: bool) -> Shape {
        self.shape_of(self.local_rect(), cs, circle)
    }
    fn shape_of(&self, r: (f32, f32, f32, f32), cs: f32, circle: bool) -> Shape {
        let (x0, y0, x1, y1) = r;
        let cx = (x0 + x1) * 0.5;
        let cy = (y0 + y1) * 0.5;
        let hw = (x1 - x0).abs() * 0.5 * cs;
        let hh = (y1 - y0).abs() * 0.5 * cs;
        let p = v2(self.x, self.y);
        if circle {
            let (s, c) = self.angle.sin_cos();
            return Shape::Circle(p + v2(cx, cy).rot(c, s), hw.min(hh));
        }
        if self.angle == 0.0 {
            return Shape::rect(p.x + cx - hw, p.y + cy - hh, p.x + cx + hw, p.y + cy + hh);
        }
        let (s, c) = self.angle.sin_cos();
        let pts = [v2(cx - hw, cy - hh), v2(cx + hw, cy - hh), v2(cx + hw, cy + hh), v2(cx - hw, cy + hh)];
        Shape::Poly([p + pts[0].rot(c, s), p + pts[1].rot(c, s), p + pts[2].rot(c, s), p + pts[3].rot(c, s)])
    }
    /// Bottom edge of the hitbox (feet), or of the image without collision.
    pub fn coll_bottom(&self) -> f32 {
        self.shape().map_or_else(|| self.bbox().y1, |s| s.aabb().y1)
    }
    pub fn shape(&self) -> Option<Shape> {
        if self.coll == 0 {
            None
        } else if self.tiles.is_some() {
            Some(self.shape_with(1.0, false))
        } else {
            Some(self.shape_of(self.coll_rect(), self.cs, self.coll == 2))
        }
    }
    pub fn bbox(&self) -> Aabb {
        self.shape_with(1.0, false).aabb()
    }
}

#[derive(Clone, Copy)]
pub struct Layer {
    pub px: f32,
    pub py: f32,
    pub zoom_rate: f32,
    pub visible: bool,
    pub opacity: f32,
    /// draw objects by their bottom edge (lower on screen = in front); tilemaps by row
    pub ysort: bool,
}

pub struct Camera {
    pub x: f32,
    pub y: f32,
    pub zoom: f32,
    pub angle: f32,
    pub shake_mag: f32,
    pub shake_dur: f32,
    pub shake_t: f32,
    pub clamp: bool,
    pub follow: u32,
    pub follow_lerp: f32,
    pub off: V2,
}

pub struct World {
    pub types: Vec<ObjType>,
    pub insts: Vec<Option<Inst>>,
    gens: Vec<u16>,
    free: Vec<u32>,
    pub count: u32,
    pub layers: Vec<Layer>,
    pub layout_w: f32,
    pub layout_h: f32,
    pub bg: [f32; 3],
    pub cam: Camera,
    pub view_w: f32,
    pub view_h: f32,
    pub grid: Grid,
    dirty_list: Vec<u32>,
    pub physics: Physics,
    pub events: Vec<u32>,
    solid_keys: std::collections::HashSet<u64>,
    prev_pairs: Vec<(u32, u32)>,
    pub controls: u32,
    pub controls_prev: u32,
    pub mouse: V2,
    pub mouse_down: u32,
    pub mouse_pressed: u32,
    pub rng: Rng,
    pub z_counter: f32,
    pub time: f32,
    pub dt: f32,
    pub tex_sizes: Vec<(f32, f32)>,
    pub dragging: u32,
    pub path_cache: Option<crate::pathfind::NavGrid>,
    pub scratch: Vec<u32>,
}

impl Default for World {
    fn default() -> Self {
        Self::new()
    }
}

impl World {
    pub fn new() -> World {
        World {
            types: Vec::new(),
            insts: Vec::new(),
            gens: Vec::new(),
            free: Vec::new(),
            count: 0,
            layers: vec![Layer { px: 1.0, py: 1.0, zoom_rate: 1.0, visible: true, opacity: 1.0, ysort: false }],
            layout_w: 1280.0,
            layout_h: 720.0,
            bg: [0.0, 0.0, 0.0],
            cam: Camera {
                x: 640.0,
                y: 360.0,
                zoom: 1.0,
                angle: 0.0,
                shake_mag: 0.0,
                shake_dur: 0.0,
                shake_t: 0.0,
                clamp: true,
                follow: 0,
                follow_lerp: 0.0,
                off: V2::ZERO,
            },
            view_w: 1280.0,
            view_h: 720.0,
            grid: Grid::new(128.0),
            dirty_list: Vec::new(),
            physics: Physics::new(),
            events: Vec::new(),
            solid_keys: Default::default(),
            prev_pairs: Vec::new(),
            controls: 0,
            controls_prev: 0,
            mouse: V2::ZERO,
            mouse_down: 0,
            mouse_pressed: 0,
            rng: Rng(0x9E37_79B9),
            z_counter: 0.0,
            time: 0.0,
            dt: 0.0,
            tex_sizes: Vec::new(),
            dragging: 0,
            path_cache: None,
            scratch: Vec::new(),
        }
    }

    // ---------- instances ----------
    #[inline]
    pub fn get(&self, id: u32) -> Option<&Inst> {
        match self.insts.get((id & SLOT_MASK) as usize) {
            Some(Some(i)) if i.id == id => Some(i),
            _ => None,
        }
    }
    #[inline]
    pub fn get_mut(&mut self, id: u32) -> Option<&mut Inst> {
        match self.insts.get_mut((id & SLOT_MASK) as usize) {
            Some(Some(i)) if i.id == id => Some(i),
            _ => None,
        }
    }

    pub fn mark(&mut self, slot: u32) {
        if let Some(Some(i)) = self.insts.get_mut(slot as usize) {
            if !i.dirty {
                i.dirty = true;
                self.dirty_list.push(slot);
            }
        }
    }

    pub fn flush_grid(&mut self) {
        if self.dirty_list.is_empty() {
            return;
        }
        let list = core::mem::take(&mut self.dirty_list);
        let mut keep = Vec::new();
        for &s in &list {
            match self.insts.get_mut(s as usize) {
                Some(Some(i)) => {
                    i.dirty = false;
                    if i.collide {
                        if let Some(sh) = i.shape() {
                            let a = sh.aabb();
                            self.grid.update(s, &a);
                            continue;
                        }
                    }
                    self.grid.remove(s);
                }
                // instance temporarily taken out (behavior tick): retry later
                Some(None) => keep.push(s),
                None => {}
            }
        }
        self.dirty_list = keep;
    }

    pub fn spawn(&mut self, ty: u32, x: f32, y: f32, layer: u32) -> u32 {
        let t = match self.types.get(ty as usize) {
            Some(t) => t,
            None => return 0,
        };
        let slot = match self.free.pop() {
            Some(s) => s,
            None => {
                self.insts.push(None);
                self.gens.push(0);
                (self.insts.len() - 1) as u32
            }
        };
        if slot > SLOT_MASK {
            return 0;
        }
        let g = &mut self.gens[slot as usize];
        *g = if *g >= 4095 { 1 } else { *g + 1 };
        let id = slot | ((*g as u32) << SLOT_BITS);
        self.z_counter += 1.0;
        let behs = t.behs.clone();
        let mut flags = 0;
        for b in &behs {
            if b.on && b.kind == B_SOLID {
                flags |= F_SOLID;
            }
            if b.on && b.kind == B_JUMPTHRU {
                flags |= F_JUMPTHRU;
            }
        }
        let (mut w, mut h) = (t.w, t.h);
        let tiles = if t.kind == K_TILEMAP {
            let cols = (w / t.tile_w).ceil().max(1.0) as u32;
            let rows = (h / t.tile_h).ceil().max(1.0) as u32;
            let td = TileData { cols, rows, tw: t.tile_w, th: t.tile_h, data: vec![-1; (cols * rows) as usize], solid: t.tile_solid.clone(), iso: t.tile_iso, ih: t.tile_ih };
            (w, h) = td.size();
            Some(Box::new(td))
        } else {
            None
        };
        let inst = Inst {
            id,
            ty,
            kind: t.kind,
            layer: layer.min(self.layers.len().saturating_sub(1) as u32),
            z: self.z_counter,
            x,
            y,
            w,
            h,
            angle: 0.0,
            ox: t.ox,
            oy: t.oy,
            opacity: 1.0,
            visible: true,
            tint: [1.0, 1.0, 1.0],
            blend: 0,
            flip_x: false,
            flip_y: false,
            coll: t.coll,
            cs: t.cs,
            collide: true,
            flags,
            anim: 0,
            frame: 0,
            ftime: 0.0,
            anim_speed: 1.0,
            playing: true,
            off: V2::ZERO,
            text: if t.kind == K_TEXT { Some(Box::new(TextData::new())) } else { None },
            tiles,
            em: if t.kind == K_PARTICLES { Some(Box::new(crate::particles::Emitter::new(t.part))) } else { None },
            mesh: None,
            behs,
            pin: None,
            body: -1,
            dying: false,
            dirty: false,
            flash: [0.0; 3],
            clip: NO_CLIP,
            mask: 0,
            slice: t.slice,
            occluder: t.kind == K_TILEMAP,
            xray: false,
            fade: 1.0,
            sort_off: 0.0,
            hb: t.hb,
        };
        self.insts[slot as usize] = Some(inst);
        self.count += 1;
        self.mark(slot);
        id
    }

    pub fn destroy(&mut self, id: u32) {
        let slot = id & SLOT_MASK;
        let body = match self.get(id) {
            Some(i) => i.body,
            None => return,
        };
        self.grid.remove(slot);
        if body >= 0 {
            self.remove_body(body as usize);
        }
        if self.dragging == id {
            self.dragging = 0;
        }
        if self.cam.follow == id {
            self.cam.follow = 0;
        }
        self.insts[slot as usize] = None;
        self.free.push(slot);
        self.count -= 1;
    }

    pub fn remove_body(&mut self, idx: usize) {
        if idx >= self.physics.bodies.len() {
            return;
        }
        if let Some(moved_slot) = self.physics.remove(idx) {
            if let Some(Some(m)) = self.insts.get_mut(moved_slot as usize) {
                m.body = idx as i32;
            }
        }
    }

    pub fn clear_all(&mut self) {
        let ids: Vec<u32> = self.insts.iter().flatten().map(|i| i.id).collect();
        for id in ids {
            self.destroy(id);
        }
        self.physics.clear();
        self.grid.clear();
        self.prev_pairs.clear();
        self.path_cache = None;
        self.events.clear();
    }

    pub fn kill(&mut self, slot: u32) {
        if let Some(Some(i)) = self.insts.get_mut(slot as usize) {
            if !i.dying {
                i.dying = true;
                let id = i.id;
                self.events.extend_from_slice(&[EV_DESTROY, id, 0]);
            }
        }
    }

    #[inline]
    pub fn matches(&self, ty: u32, f: u32) -> bool {
        if f == ANY {
            return true;
        }
        if f & TAG_BIT != 0 {
            return self.types.get(ty as usize).is_some_and(|t| t.tags & (1u64 << (f & 63)) != 0);
        }
        ty == f
    }

    pub fn refresh_flags(i: &mut Inst) {
        let mut flags = 0;
        for b in &i.behs {
            if b.on && b.kind == B_SOLID {
                flags |= F_SOLID;
            }
            if b.on && b.kind == B_JUMPTHRU {
                flags |= F_JUMPTHRU;
            }
        }
        i.flags = flags;
    }

    // ---------- collision queries ----------
    fn tiles_hit(b: &Inst, td: &TileData, s: &Shape, jt_bottom: Option<f32>) -> bool {
        let a = s.aabb();
        let (c0, r0, c1, r1) = td.cell_range(b.x, b.y, &a);
        for r in r0..=r1 {
            for c in c0..=c1 {
                let v = td.get(c, r);
                if !td.is_solid(v) {
                    continue;
                }
                let cell = td.cell_shape(b.x, b.y, c, r);
                if let Some(bot) = jt_bottom {
                    if cell.aabb().y0 < bot - 0.5 {
                        continue;
                    }
                }
                if overlap(s, &cell) {
                    return true;
                }
            }
        }
        false
    }

    pub fn shape_hits(s: &Shape, b: &Inst) -> bool {
        if !b.collide {
            return false;
        }
        if let Some(td) = &b.tiles {
            return Self::tiles_hit(b, td, s, None);
        }
        match b.shape() {
            Some(bs) => overlap(s, &bs),
            None => false,
        }
    }

    /// Finds a solid (or jump-thru when jt_bottom is given) overlapping the shape.
    pub fn obstacle(&mut self, s: &Shape, jt_bottom: Option<f32>, ignore: u32) -> Option<u32> {
        self.flush_grid();
        let mut cand = core::mem::take(&mut self.scratch);
        cand.clear();
        self.grid.query(&s.aabb(), &mut cand);
        let mut res = None;
        for &slot in &cand {
            if slot == ignore {
                continue;
            }
            let b = match &self.insts[slot as usize] {
                Some(b) => b,
                None => continue,
            };
            if !b.collide || b.flags == 0 {
                continue;
            }
            if b.flags & F_SOLID != 0 && Self::shape_hits(s, b) {
                res = Some(slot);
                break;
            }
            if let Some(bot) = jt_bottom {
                if b.flags & F_JUMPTHRU != 0 {
                    let hit = if let Some(td) = &b.tiles {
                        Self::tiles_hit(b, td, s, Some(bot))
                    } else {
                        b.shape().is_some_and(|bs| bs.aabb().y0 >= bot - 0.5) && Self::shape_hits(s, b)
                    };
                    if hit {
                        res = Some(slot);
                        break;
                    }
                }
            }
        }
        self.scratch = cand;
        res
    }

    pub fn overlapping(&mut self, id: u32, filter: u32, dx: f32, dy: f32, out: &mut Vec<u32>) {
        let s = match self.get(id).and_then(|i| i.shape()) {
            Some(s) => s.translate(v2(dx, dy)),
            None => return,
        };
        self.query_shape(&s, filter, id & SLOT_MASK, out);
    }

    pub fn query_shape(&mut self, s: &Shape, filter: u32, ignore: u32, out: &mut Vec<u32>) {
        self.flush_grid();
        let mut cand = core::mem::take(&mut self.scratch);
        cand.clear();
        self.grid.query(&s.aabb(), &mut cand);
        for &slot in &cand {
            if slot == ignore {
                continue;
            }
            if let Some(b) = &self.insts[slot as usize] {
                if b.dying {
                    continue;
                }
                let ok = if filter == SOLIDS { b.flags & F_SOLID != 0 } else { self.matches(b.ty, filter) };
                if ok && Self::shape_hits(s, b) {
                    out.push(b.id);
                }
            }
        }
        self.scratch = cand;
    }

    // ---------- camera / layers ----------
    pub fn layer_center(&self, l: &Layer) -> V2 {
        let c = v2(self.cam.x, self.cam.y) + self.cam.off;
        let hv = v2(self.view_w * 0.5, self.view_h * 0.5);
        v2(hv.x + (c.x - hv.x) * l.px, hv.y + (c.y - hv.y) * l.py)
    }
    pub fn layer_zoom(&self, l: &Layer) -> f32 {
        1.0 + (self.cam.zoom - 1.0) * l.zoom_rate
    }
    pub fn layer_angle(&self, l: &Layer) -> f32 {
        if l.zoom_rate > 0.0 {
            self.cam.angle
        } else {
            0.0
        }
    }
    pub fn screen_to_world(&self, s: V2, layer: u32) -> V2 {
        let l = self.layers.get(layer as usize).copied().unwrap_or(self.layers[0]);
        let z = self.layer_zoom(&l);
        let a = self.layer_angle(&l);
        let (sn, cs) = a.sin_cos();
        let d = (s - v2(self.view_w * 0.5, self.view_h * 0.5)) * (1.0 / z);
        d.rot(cs, sn) + self.layer_center(&l)
    }
    pub fn world_to_screen(&self, p: V2, layer: u32) -> V2 {
        let l = self.layers.get(layer as usize).copied().unwrap_or(self.layers[0]);
        let z = self.layer_zoom(&l);
        let a = self.layer_angle(&l);
        let (sn, cs) = a.sin_cos();
        (p - self.layer_center(&l)).inv_rot(cs, sn) * z + v2(self.view_w * 0.5, self.view_h * 0.5)
    }

    /// Camera follow / clamp / shake. Called once per frame before rendering.
    pub fn update_camera(&mut self, dt: f32) {
        if self.cam.follow != 0 {
            if let Some(t) = self.get(self.cam.follow) {
                let (tx, ty) = (t.x, t.y);
                if self.cam.follow_lerp <= 0.0 {
                    self.cam.x = tx;
                    self.cam.y = ty;
                } else {
                    let k = 1.0 - (-self.cam.follow_lerp * dt).exp();
                    self.cam.x += (tx - self.cam.x) * k;
                    self.cam.y += (ty - self.cam.y) * k;
                }
            }
        }
        if self.cam.clamp {
            let hw = self.view_w * 0.5 / self.cam.zoom;
            let hh = self.view_h * 0.5 / self.cam.zoom;
            self.cam.x = if self.layout_w <= hw * 2.0 { self.layout_w * 0.5 } else { self.cam.x.clamp(hw, self.layout_w - hw) };
            self.cam.y = if self.layout_h <= hh * 2.0 { self.layout_h * 0.5 } else { self.cam.y.clamp(hh, self.layout_h - hh) };
        }
        self.cam.off = V2::ZERO;
        if self.cam.shake_t > 0.0 {
            self.cam.shake_t -= dt;
            let k = if self.cam.shake_dur > 0.0 { (self.cam.shake_t / self.cam.shake_dur).max(0.0) } else { 0.0 };
            let m = self.cam.shake_mag * k;
            self.cam.off = v2(self.rng.range(-m, m), self.rng.range(-m, m));
        }
    }

    // ---------- clip & mask ----------
    /// Effective (clip, mask) of an instance: its own, or inherited from the instance it is pinned to.
    pub fn mask_key(&self, i: &Inst) -> ([f32; 4], u32) {
        let mut cur = i;
        for _ in 0..8 {
            if cur.has_clip() || cur.mask != 0 {
                return (cur.clip, if cur.mask == i.id { 0 } else { cur.mask });
            }
            match cur.pin.and_then(|p| self.get(p.target)) {
                Some(t) => cur = t,
                None => break,
            }
        }
        (NO_CLIP, 0)
    }
    /// Is world point `p` (screen point `s`) inside the instance's clip rect and mask shape?
    pub fn unmasked_at(&self, i: &Inst, s: V2, p: V2) -> bool {
        let (c, m) = self.mask_key(i);
        if c[2] >= c[0] && !(p.x >= c[0] && p.x <= c[2] && p.y >= c[1] && p.y <= c[3]) {
            return false;
        }
        if m != 0 {
            if let Some(mi) = self.get(m) {
                let mp = self.screen_to_world(s, mi.layer);
                if !mi.shape_with(1.0, false).contains(mp) {
                    return false;
                }
            }
        }
        true
    }

    /// Draw-order key of an object inside its layer (ties are broken by zIndex).
    /// Y-sorted layers: the bottom edge (feet) + sortOffset; pinned objects use the key of the object they are pinned to.
    pub fn sort_key(&self, i: &Inst) -> f32 {
        if !self.layers.get(i.layer as usize).is_some_and(|l| l.ysort) {
            return i.z;
        }
        let mut r = i;
        for _ in 0..8 {
            match r.pin.and_then(|p| self.get(p.target)) {
                Some(p) if p.layer == i.layer => r = p,
                _ => break,
            }
        }
        (if r.kind == K_PARTICLES || r.kind == K_TEXT { r.y } else { r.bbox().y1 }) + r.sort_off
    }

    // ---------- picking ----------
    pub fn pick(&self, s: V2, out: &mut Vec<u32>) {
        let mut hits: Vec<(u32, f32, f32, u32)> = Vec::new();
        for (li, l) in self.layers.iter().enumerate() {
            if !l.visible {
                continue;
            }
            let p = self.screen_to_world(s, li as u32);
            for i in self.insts.iter().flatten() {
                if i.layer as usize != li || !i.visible || i.dying || i.opacity <= 0.0 {
                    continue;
                }
                if i.shape_with(1.0, false).contains(p) && self.unmasked_at(i, s, p) {
                    hits.push((li as u32, self.sort_key(i), i.z, i.id));
                }
            }
        }
        let fc = |a: f32, b: f32| b.partial_cmp(&a).unwrap_or(core::cmp::Ordering::Equal);
        hits.sort_by(|a, b| b.0.cmp(&a.0).then(fc(a.1, b.1)).then(fc(a.2, b.2)));
        out.extend(hits.iter().map(|h| h.3));
    }

    // ---------- raycast ----------
    /// Returns (t, normal, slot)
    pub fn raycast(&mut self, o: V2, d: V2, filter: u32) -> Option<(f32, V2, u32)> {
        self.flush_grid();
        let e = o + d;
        let a = Aabb::new(o.x.min(e.x), o.y.min(e.y), o.x.max(e.x), o.y.max(e.y));
        let mut cand = core::mem::take(&mut self.scratch);
        cand.clear();
        self.grid.query(&a, &mut cand);
        let mut best: Option<(f32, V2, u32)> = None;
        for &slot in &cand {
            let b = match &self.insts[slot as usize] {
                Some(b) => b,
                None => continue,
            };
            if !b.collide || b.dying {
                continue;
            }
            let ok = if filter == SOLIDS { b.flags & F_SOLID != 0 } else { self.matches(b.ty, filter) };
            if !ok {
                continue;
            }
            let limit = best.map_or(1.0, |h| h.0);
            if let Some(td) = &b.tiles {
                if let Some((t, n)) = ray_tiles(b, td, o, d, limit) {
                    best = Some((t, n, slot));
                }
            } else if let Some(sh) = b.shape() {
                if let Some((t, n)) = ray_shape(o, d, &sh) {
                    if t < limit {
                        best = Some((t, n, slot));
                    }
                }
            }
        }
        self.scratch = cand;
        best
    }

    // ---------- update ----------
    pub fn update(&mut self, dt: f32) {
        self.dt = dt;
        self.time += dt;
        let n = self.insts.len();
        for s in 0..n {
            let has = match &self.insts[s] {
                Some(i) => !i.behs.is_empty() && !i.dying,
                None => false,
            };
            if has {
                let mut inst = self.insts[s].take().unwrap();
                let before = (inst.x, inst.y, inst.w, inst.h, inst.angle);
                let mut behs = core::mem::take(&mut inst.behs);
                for b in behs.iter_mut() {
                    if b.on && !inst.dying {
                        self.tick_beh(&mut inst, b, dt);
                    }
                }
                inst.behs = behs;
                let after = (inst.x, inst.y, inst.w, inst.h, inst.angle);
                let dying = inst.dying;
                let id = inst.id;
                self.insts[s] = Some(inst);
                if before != after {
                    self.mark(s as u32);
                }
                if dying {
                    let need = !self.events.chunks(3).any(|e| e[0] == EV_DESTROY && e[1] == id);
                    if need {
                        self.events.extend_from_slice(&[EV_DESTROY, id, 0]);
                    }
                }
            }
            // animation, particles, flash
            let mut ev = None;
            if let Some(i) = &mut self.insts[s] {
                if i.playing && i.kind == K_SPRITE {
                    if let Some(a) = self.types[i.ty as usize].anims.get(i.anim as usize) {
                        let nf = a.frames.len() as u32;
                        if nf > 1 && a.speed != 0.0 {
                            i.ftime += dt * a.speed * i.anim_speed;
                            while i.ftime >= 1.0 {
                                i.ftime -= 1.0;
                                if i.frame + 1 >= nf {
                                    if a.looping {
                                        i.frame = 0;
                                    } else {
                                        i.playing = false;
                                        i.ftime = 0.0;
                                        ev = Some((i.id, i.anim));
                                        break;
                                    }
                                } else {
                                    i.frame += 1;
                                }
                            }
                        } else if nf <= 1 && !a.looping && a.speed > 0.0 {
                            i.ftime += dt * a.speed * i.anim_speed;
                            if i.ftime >= 1.0 {
                                i.playing = false;
                                ev = Some((i.id, i.anim));
                            }
                        }
                    }
                }
                if i.flash[1] > 0.0 {
                    i.flash[1] -= dt;
                    i.flash[2] += dt;
                    if i.flash[1] <= 0.0 {
                        i.flash = [0.0; 3];
                    }
                }
            }
            if let Some((id, a)) = ev {
                self.events.extend_from_slice(&[EV_ANIM_END, id, a]);
            }
            let mut done = false;
            if let Some(i) = &mut self.insts[s] {
                if let Some(em) = &mut i.em {
                    let (ix, iy, ia) = (i.x, i.y, i.angle);
                    done = em.update(dt, ix, iy, ia, &mut self.rng);
                }
            }
            if done {
                self.kill(s as u32);
            }
        }
        self.step_physics(dt);
        self.update_pins();
        self.collision_events();
        self.controls_prev = self.controls;
        self.mouse_pressed = 0;
    }

    pub fn update_pins(&mut self) {
        let n = self.insts.len();
        for s in 0..n {
            let pin = match &self.insts[s] {
                Some(i) => match i.pin {
                    Some(p) => p,
                    None => continue,
                },
                None => continue,
            };
            let t = self.get(pin.target).map(|t| (t.x, t.y, t.angle));
            match t {
                Some((tx, ty, ta)) => {
                    let (sn, cs) = ta.sin_cos();
                    let p = v2(tx, ty) + pin.off.rot(cs, sn);
                    if let Some(i) = &mut self.insts[s] {
                        i.x = p.x;
                        i.y = p.y;
                        if pin.rotate {
                            i.angle = ta + pin.da;
                        }
                    }
                    self.mark(s as u32);
                }
                None => {
                    if let Some(i) = &mut self.insts[s] {
                        i.pin = None;
                    }
                    if pin.destroy_with {
                        self.kill(s as u32);
                    }
                }
            }
        }
    }

    fn collision_events(&mut self) {
        if !self.types.iter().any(|t| t.listen) {
            self.prev_pairs.clear();
            return;
        }
        self.flush_grid();
        let mut cur: Vec<(u32, u32)> = Vec::new();
        let mut cand = Vec::new();
        for s in 0..self.insts.len() {
            let (id, sh) = match &self.insts[s] {
                Some(i) if !i.dying && i.collide && self.types[i.ty as usize].listen => match i.shape() {
                    Some(sh) => (i.id, sh),
                    None => continue,
                },
                _ => continue,
            };
            cand.clear();
            self.grid.query(&sh.aabb(), &mut cand);
            for &o in &cand {
                if o as usize == s {
                    continue;
                }
                if let Some(b) = &self.insts[o as usize] {
                    if b.dying {
                        continue;
                    }
                    // tilemap vs shape: test tiles; shape vs tilemap shape test
                    let hit = if let Some(me) = &self.insts[s] {
                        if me.tiles.is_some() {
                            match b.shape() {
                                Some(bs) => Self::shape_hits(&bs, me),
                                None => false,
                            }
                        } else {
                            Self::shape_hits(&sh, b)
                        }
                    } else {
                        false
                    };
                    if hit {
                        cur.push((id, b.id));
                    }
                }
            }
        }
        cur.sort_unstable();
        for &(a, b) in &cur {
            if self.prev_pairs.binary_search(&(a, b)).is_err() {
                self.events.extend_from_slice(&[EV_COLLIDE, a, b]);
            }
        }
        if self.types.iter().any(|t| t.listen_exit) {
            for &(a, b) in &self.prev_pairs {
                if self.get(a).is_some_and(|i| self.types[i.ty as usize].listen_exit) && cur.binary_search(&(a, b)).is_err() {
                    self.events.extend_from_slice(&[EV_COLLISION_EXIT, a, b]);
                }
            }
        }
        self.prev_pairs = cur;
    }

    pub(crate) fn reset_contacts(&mut self) {
        self.prev_pairs.clear();
    }

    // ---------- physics sync ----------
    fn body_shape(i: &Inst) -> (PShape, V2) {
        let (x0, y0, x1, y1) = i.coll_rect();
        let c = v2((x0 + x1) * 0.5, (y0 + y1) * 0.5);
        let hw = ((x1 - x0).abs() * 0.5 * i.cs / PPM).max(0.01);
        let hh = ((y1 - y0).abs() * 0.5 * i.cs / PPM).max(0.01);
        let sh = if i.coll == 2 { PShape::Circle(hw.min(hh)) } else { PShape::Box(hw, hh) };
        (sh, c)
    }

    fn step_physics(&mut self, dt: f32) {
        let n = self.insts.len();
        let mut any = false;
        for s in 0..n {
            let i = match &mut self.insts[s] {
                Some(i) => i,
                None => continue,
            };
            let bi = match i.behs.iter().position(|b| b.kind == B_PHYSICS) {
                Some(b) => b,
                None => continue,
            };
            any = true;
            let (pshape, c) = Self::body_shape(i);
            let (sn, cs) = i.angle.sin_cos();
            let center = (v2(i.x, i.y) + c.rot(cs, sn)) * (1.0 / PPM);
            let b = &mut i.behs[bi];
            let kind = match b.p[0] as i32 {
                1 => BodyKind::Static,
                2 => BodyKind::Kinematic,
                _ => BodyKind::Dynamic,
            };
            if i.body < 0 {
                let mut body = Body::new(i.id as u64, s as u32, kind, pshape, center, i.angle);
                body.enabled = b.on;
                apply_phys_params(&mut body, &b.p);
                body.update_mass();
                body.vel = v2(b.p[12], b.p[13]) * (1.0 / PPM);
                body.w = b.p[14].to_radians();
                i.body = self.physics.bodies.len() as i32;
                self.physics.bodies.push(body);
                b.p[20] = i.x;
                b.p[21] = i.y;
                b.p[22] = i.angle;
                b.p[23] = i.w;
                b.p[24] = i.h;
                b.p[25] = 0.0;
                continue;
            }
            let body = &mut self.physics.bodies[i.body as usize];
            body.enabled = b.on;
            if b.p[25] != 0.0 || body.kind != kind || b.p[23] != i.w || b.p[24] != i.h {
                body.kind = kind;
                body.shape = pshape;
                apply_phys_params(body, &b.p);
                body.update_mass();
                b.p[23] = i.w;
                b.p[24] = i.h;
                b.p[25] = 0.0;
            }
            if b.p[20] != i.x || b.p[21] != i.y || b.p[22] != i.angle {
                body.pos = center;
                body.angle = i.angle;
            }
        }
        if !any {
            return;
        }
        // temporary static bodies: solid tiles and Solid-behavior objects near dynamic bodies
        let mut extra: Vec<Body> = Vec::new();
        self.solid_keys.clear();
        self.flush_grid();
        let mut cand = Vec::new();
        for bi in 0..self.physics.bodies.len() {
            let b = &self.physics.bodies[bi];
            if b.kind != BodyKind::Dynamic || !b.enabled {
                continue;
            }
            let a = b.aabb();
            let a = Aabb::new(a.x0 * PPM, a.y0 * PPM, a.x1 * PPM, a.y1 * PPM).expand(4.0);
            cand.clear();
            self.grid.query(&a, &mut cand);
            for &o in &cand {
                let inst = match &self.insts[o as usize] {
                    Some(x) => x,
                    None => continue,
                };
                if inst.flags & F_SOLID == 0 || inst.body >= 0 || !inst.collide {
                    continue;
                }
                if let Some(td) = &inst.tiles {
                    if td.iso {
                        continue; // physics bodies have no diamond shape: iso maps block only behaviors/queries
                    }
                    let (c0, r0, c1, r1) = td.cell_range(inst.x, inst.y, &a);
                    for r in r0..=r1 {
                        for c in c0..=c1 {
                            if !td.is_solid(td.get(c, r)) {
                                continue;
                            }
                            let key = (1u64 << 63) | ((o as u64) << 32) | (r as u64 * td.cols as u64 + c as u64);
                            if !self.solid_keys.insert(key) {
                                continue;
                            }
                            let center = v2(inst.x + (c as f32 + 0.5) * td.tw, inst.y + (r as f32 + 0.5) * td.th) * (1.0 / PPM);
                            let mut sb = Body::new(key, u32::MAX, BodyKind::Static, PShape::Box(td.tw * 0.5 / PPM, td.th * 0.5 / PPM), center, 0.0);
                            sb.friction = 0.6;
                            sb.restitution = 0.0;
                            extra.push(sb);
                        }
                    }
                } else {
                    let key = (1u64 << 62) | inst.id as u64;
                    if !self.solid_keys.insert(key) {
                        continue;
                    }
                    let (pshape, c) = Self::body_shape(inst);
                    let (sn, cs) = inst.angle.sin_cos();
                    let center = (v2(inst.x, inst.y) + c.rot(cs, sn)) * (1.0 / PPM);
                    let mut sb = Body::new(key, u32::MAX, BodyKind::Static, pshape, center, inst.angle);
                    sb.friction = 0.6;
                    sb.restitution = 0.0;
                    extra.push(sb);
                }
            }
        }
        self.physics.step(dt, extra);
        // write back
        for bi in 0..self.physics.bodies.len() {
            let (slot, pos, angle, vel, w) = {
                let b = &self.physics.bodies[bi];
                (b.slot as usize, b.pos, b.angle, b.vel, b.w)
            };
            if let Some(Some(i)) = self.insts.get_mut(slot) {
                let (_, c) = Self::body_shape(i);
                let (sn, cs) = angle.sin_cos();
                let p = pos * PPM - c.rot(cs, sn);
                i.x = p.x;
                i.y = p.y;
                i.angle = angle;
                if let Some(b) = i.behs.iter_mut().find(|b| b.kind == B_PHYSICS) {
                    b.p[20] = i.x;
                    b.p[21] = i.y;
                    b.p[22] = i.angle;
                    b.p[12] = vel.x * PPM;
                    b.p[13] = vel.y * PPM;
                    b.p[14] = w.to_degrees();
                }
                self.mark(slot as u32);
            }
        }
    }
}

pub fn apply_phys_params(body: &mut Body, p: &[f32; 28]) {
    body.density = p[1].max(0.0001);
    body.friction = p[2].max(0.0);
    body.restitution = p[3].clamp(0.0, 1.0);
    body.lin_damp = p[4].max(0.0);
    body.ang_damp = p[5].max(0.0);
    body.fixed_rot = p[6] != 0.0;
    body.gravity_scale = p[7];
}

fn ray_tiles(b: &Inst, td: &TileData, o: V2, d: V2, limit: f32) -> Option<(f32, V2)> {
    // march through cells (DDA) in tile space
    let lo = td.to_cell(b.x, b.y, o);
    let ld = td.to_cell(b.x, b.y, o + d) - lo;
    // world-space normals of cell edges (column and row boundaries)
    let (gc, gr) = if td.iso { (v2(1.0 / td.tw, 1.0 / td.th).norm(), v2(-1.0 / td.tw, 1.0 / td.th).norm()) } else { (v2(1.0, 0.0), v2(0.0, 1.0)) };
    let mut c = lo.x.floor() as i32;
    let mut r = lo.y.floor() as i32;
    let step_c = if ld.x > 0.0 { 1 } else { -1 };
    let step_r = if ld.y > 0.0 { 1 } else { -1 };
    let tdx = if ld.x != 0.0 { (1.0 / ld.x).abs() } else { f32::INFINITY };
    let tdy = if ld.y != 0.0 { (1.0 / ld.y).abs() } else { f32::INFINITY };
    let mut tmx = if ld.x > 0.0 { ((c + 1) as f32 - lo.x) * tdx } else if ld.x < 0.0 { (lo.x - c as f32) * tdx } else { f32::INFINITY };
    let mut tmy = if ld.y > 0.0 { ((r + 1) as f32 - lo.y) * tdy } else if ld.y < 0.0 { (lo.y - r as f32) * tdy } else { f32::INFINITY };
    let mut t = 0.0;
    let mut n = (-d).norm();
    for _ in 0..4096 {
        if t > limit {
            return None;
        }
        if td.is_solid(td.get(c, r)) {
            return Some((t, n));
        }
        if tmx < tmy {
            t = tmx;
            tmx += tdx;
            c += step_c;
            n = gc * -(step_c as f32);
        } else {
            t = tmy;
            tmy += tdy;
            r += step_r;
            n = gr * -(step_r as f32);
        }
        if t > 1.0 {
            return None;
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contact_ends_once_and_restarts_after_reentry_or_scene_change() {
        let mut world = World::new();
        let mut plate = ObjType::new(K_SPRITE);
        plate.listen = true;
        plate.listen_exit = true;
        world.types.push(plate);
        world.types.push(ObjType::new(K_SPRITE));
        let plate = world.spawn(0, 0.0, 0.0, 0);
        let player = world.spawn(1, 0.0, 0.0, 0);
        let events = |w: &mut World| {
            w.collision_events();
            core::mem::take(&mut w.events)
        };
        assert_eq!(events(&mut world), vec![EV_COLLIDE, plate, player]);
        assert!(events(&mut world).is_empty());
        world.get_mut(player).unwrap().collide = false;
        world.mark(player & SLOT_MASK);
        assert_eq!(events(&mut world), vec![EV_COLLISION_EXIT, plate, player]);
        assert!(events(&mut world).is_empty());
        world.get_mut(player).unwrap().collide = true;
        world.mark(player & SLOT_MASK);
        assert_eq!(events(&mut world), vec![EV_COLLIDE, plate, player]);
        world.reset_contacts();
        assert_eq!(events(&mut world), vec![EV_COLLIDE, plate, player]);
    }

    fn iso_map() -> TileData {
        TileData { cols: 4, rows: 3, tw: 64.0, th: 32.0, data: vec![-1; 12], solid: Vec::new(), iso: true, ih: 64.0 }
    }

    #[test]
    fn iso_cell_roundtrip() {
        let t = iso_map();
        assert_eq!(t.size(), (224.0, 112.0));
        // top corner of cell (0,0) sits rows*tw/2 to the right of the box
        let o = t.to_world(10.0, 20.0, v2(0.0, 0.0));
        assert_eq!((o.x, o.y), (10.0 + 96.0, 20.0));
        for (c, r) in [(0.5, 0.5), (3.2, 1.7), (2.0, 0.25)] {
            let p = t.to_world(10.0, 20.0, v2(c, r));
            let q = t.to_cell(10.0, 20.0, p);
            assert!((q.x - c).abs() < 1e-4 && (q.y - r).abs() < 1e-4);
        }
    }

    #[test]
    fn iso_diamond_hit() {
        let mut t = iso_map();
        t.data[4 + 2] = 0; // cell (2, 1)
        let mut w = World::new();
        w.types.push(ObjType::new(K_TILEMAP));
        let id = w.spawn(0, 0.0, 0.0, 0);
        let b = w.get(id).unwrap();
        let centre = t.to_world(0.0, 0.0, v2(2.5, 1.5));
        assert!(World::tiles_hit(&b, &t, &Shape::Circle(centre, 1.0), None));
        // just outside the diamond's left corner (inside its bounding box)
        let left = t.to_world(0.0, 0.0, v2(2.0, 2.0)) + v2(-2.0, -10.0);
        assert!(!World::tiles_hit(&b, &t, &Shape::Circle(left, 1.0), None));
        // draw rows are diagonals
        assert_eq!(t.sort_rows(), 6);
        assert!(t.sort_y(0.0, 0.0, 3) > t.sort_y(0.0, 0.0, 2));
    }
}
