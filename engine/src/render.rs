//! WebGL2 batched quad renderer.
use crate::collision::Shape;
use crate::math::*;
use crate::world::*;
use wasm_bindgen::{JsCast, JsValue};
use web_sys::{CanvasRenderingContext2d, HtmlCanvasElement, HtmlImageElement, WebGl2RenderingContext as GL, WebGlBuffer, WebGlProgram, WebGlTexture, WebGlUniformLocation};

const MAX_QUADS: usize = 8000;
const VS: &str = r#"#version 300 es
layout(location=0) in vec2 a_pos;
layout(location=1) in vec2 a_uv;
layout(location=2) in vec4 a_col;
uniform mat3 u_mat;
out vec2 v_uv;
out vec4 v_col;
void main(){ vec3 p = u_mat * vec3(a_pos,1.0); gl_Position = vec4(p.xy,0.0,1.0); v_uv=a_uv; v_col=a_col; }"#;
const FS: &str = r#"#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_col;
uniform sampler2D u_tex;
uniform float u_at;
out vec4 o;
void main(){ o = texture(u_tex, v_uv) * v_col; if (o.a <= u_at) discard; }"#;

pub struct Tex {
    pub gl: WebGlTexture,
    pub w: f32,
    pub h: f32,
}

#[derive(Clone, Copy)]
pub struct DrawCmd {
    pub layer: i32,
    pub kind: u8,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub angle: f32,
    pub color: u32,
    pub alpha: f32,
    pub tex: u32,
    pub thick: f32,
}

/// One entry of the draw order: an object, or one row of a tilemap in a y-sorted layer (`sub` >= 0).
#[derive(Clone, Copy)]
struct Item {
    layer: u32,
    key: f32,
    z: f32,
    slot: u32,
    sub: i32,
}

pub struct Renderer {
    gl: GL,
    canvas: HtmlCanvasElement,
    u_mat: WebGlUniformLocation,
    vbo: WebGlBuffer,
    verts: Vec<u32>,
    quads: usize,
    cur_tex: u32,
    cur_blend: u8,
    pub texs: Vec<Option<Tex>>,
    free_texs: Vec<u32>,
    pub white: u32,
    pub soft: u32,
    pub disc: u32,
    pub pixel_art: bool,
    tcanvas: HtmlCanvasElement,
    tctx: CanvasRenderingContext2d,
    pub css_w: f32,
    pub css_h: f32,
    pub dpr: f32,
    pub vp: [f32; 4],
    pub scale_mode: u32,
    pub base_w: f32,
    pub base_h: f32,
    pub draw_calls: u32,
    pub cmds: Vec<DrawCmd>,
    pub debug: bool,
    order: Vec<Item>,
    /// x-ray objects this frame: (position in draw order, layer, bounds)
    targets: Vec<(usize, u32, Aabb)>,
    views: Vec<Aabb>,
    /// opacity of occluders covering an x-ray object
    pub xray_alpha: f32,
    mat: [f32; 9],
    u_at: Option<WebGlUniformLocation>,
    /// current stencil setup: (layer, clip, mask); None = stencil test off
    mask_state: Option<(usize, [f32; 4], u32)>,
    text_scale: f32,
}

fn compile(gl: &GL, kind: u32, src: &str) -> Result<web_sys::WebGlShader, JsValue> {
    let s = gl.create_shader(kind).ok_or("shader")?;
    gl.shader_source(&s, src);
    gl.compile_shader(&s);
    if !gl.get_shader_parameter(&s, GL::COMPILE_STATUS).as_bool().unwrap_or(false) {
        return Err(gl.get_shader_info_log(&s).unwrap_or_default().into());
    }
    Ok(s)
}

fn link(gl: &GL) -> Result<WebGlProgram, JsValue> {
    let p = gl.create_program().ok_or("program")?;
    gl.attach_shader(&p, &compile(gl, GL::VERTEX_SHADER, VS)?);
    gl.attach_shader(&p, &compile(gl, GL::FRAGMENT_SHADER, FS)?);
    gl.link_program(&p);
    if !gl.get_program_parameter(&p, GL::LINK_STATUS).as_bool().unwrap_or(false) {
        return Err(gl.get_program_info_log(&p).unwrap_or_default().into());
    }
    Ok(p)
}

#[inline]
pub fn pack(r: f32, g: f32, b: f32, a: f32) -> u32 {
    let a = a.clamp(0.0, 1.0);
    let c = |v: f32| (v.clamp(0.0, 1.0) * a * 255.0 + 0.5) as u32;
    c(r) | (c(g) << 8) | (c(b) << 16) | (((a * 255.0 + 0.5) as u32) << 24)
}

#[inline]
fn hex_rgb(c: u32) -> (f32, f32, f32) {
    (((c >> 16) & 255) as f32 / 255.0, ((c >> 8) & 255) as f32 / 255.0, (c & 255) as f32 / 255.0)
}

impl Renderer {
    pub fn new(canvas: HtmlCanvasElement, pixel_art: bool) -> Result<Renderer, JsValue> {
        let opts = js_sys::Object::new();
        js_sys::Reflect::set(&opts, &"alpha".into(), &false.into())?;
        js_sys::Reflect::set(&opts, &"antialias".into(), &false.into())?;
        js_sys::Reflect::set(&opts, &"premultipliedAlpha".into(), &true.into())?;
        js_sys::Reflect::set(&opts, &"stencil".into(), &true.into())?;
        let gl: GL = canvas.get_context_with_context_options("webgl2", &opts)?.ok_or("WebGL2 not supported")?.dyn_into()?;
        let prog = link(&gl)?;
        gl.use_program(Some(&prog));
        let u_mat = gl.get_uniform_location(&prog, "u_mat").ok_or("u_mat")?;
        if let Some(t) = gl.get_uniform_location(&prog, "u_tex") {
            gl.uniform1i(Some(&t), 0);
        }
        let u_at = gl.get_uniform_location(&prog, "u_at");
        gl.uniform1f(u_at.as_ref(), -1.0);
        let vao = gl.create_vertex_array().ok_or("vao")?;
        gl.bind_vertex_array(Some(&vao));
        let vbo = gl.create_buffer().ok_or("vbo")?;
        gl.bind_buffer(GL::ARRAY_BUFFER, Some(&vbo));
        gl.buffer_data_with_i32(GL::ARRAY_BUFFER, (MAX_QUADS * 4 * 20) as i32, GL::DYNAMIC_DRAW);
        gl.enable_vertex_attrib_array(0);
        gl.vertex_attrib_pointer_with_i32(0, 2, GL::FLOAT, false, 20, 0);
        gl.enable_vertex_attrib_array(1);
        gl.vertex_attrib_pointer_with_i32(1, 2, GL::FLOAT, false, 20, 8);
        gl.enable_vertex_attrib_array(2);
        gl.vertex_attrib_pointer_with_i32(2, 4, GL::UNSIGNED_BYTE, true, 20, 16);
        let ibo = gl.create_buffer().ok_or("ibo")?;
        gl.bind_buffer(GL::ELEMENT_ARRAY_BUFFER, Some(&ibo));
        let mut idx: Vec<u16> = Vec::with_capacity(MAX_QUADS * 6);
        for q in 0..MAX_QUADS as u16 {
            let b = q * 4;
            idx.extend_from_slice(&[b, b + 1, b + 2, b, b + 2, b + 3]);
        }
        unsafe {
            let view = js_sys::Uint16Array::view(&idx);
            gl.buffer_data_with_array_buffer_view(GL::ELEMENT_ARRAY_BUFFER, &view, GL::STATIC_DRAW);
        }
        gl.enable(GL::BLEND);
        gl.blend_func(GL::ONE, GL::ONE_MINUS_SRC_ALPHA);
        gl.pixel_storei(GL::UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);

        let doc = web_sys::window().ok_or("window")?.document().ok_or("document")?;
        let tcanvas: HtmlCanvasElement = doc.create_element("canvas")?.dyn_into()?;
        let tctx: CanvasRenderingContext2d = tcanvas.get_context("2d")?.ok_or("2d")?.dyn_into()?;

        let mut r = Renderer {
            gl,
            canvas,
            u_mat,
            vbo,
            verts: Vec::with_capacity(MAX_QUADS * 20),
            quads: 0,
            cur_tex: u32::MAX,
            cur_blend: 0,
            texs: Vec::new(),
            free_texs: Vec::new(),
            white: 0,
            soft: 0,
            disc: 0,
            pixel_art,
            tcanvas,
            tctx,
            css_w: 1280.0,
            css_h: 720.0,
            dpr: 1.0,
            vp: [0.0, 0.0, 1280.0, 720.0],
            scale_mode: 0,
            base_w: 1280.0,
            base_h: 720.0,
            draw_calls: 0,
            cmds: Vec::new(),
            debug: false,
            order: Vec::new(),
            targets: Vec::new(),
            views: Vec::new(),
            xray_alpha: 0.35,
            mat: [0.0; 9],
            u_at,
            mask_state: None,
            text_scale: 1.0,
        };
        r.white = r.tex_from_pixels(1, 1, &[255, 255, 255, 255], false);
        let mut soft = vec![0u8; 64 * 64 * 4];
        let mut disc = vec![0u8; 64 * 64 * 4];
        for y in 0..64 {
            for x in 0..64 {
                let dx = (x as f32 + 0.5 - 32.0) / 32.0;
                let dy = (y as f32 + 0.5 - 32.0) / 32.0;
                let d = (dx * dx + dy * dy).sqrt();
                let a = (1.0 - d).clamp(0.0, 1.0);
                let a = a * a;
                let i = (y * 64 + x) * 4;
                let v = (a * 255.0) as u8;
                soft[i..i + 4].copy_from_slice(&[v, v, v, v]);
                let e = ((1.0 - d) * 32.0).clamp(0.0, 1.0);
                let v = (e * 255.0) as u8;
                disc[i..i + 4].copy_from_slice(&[v, v, v, v]);
            }
        }
        r.soft = r.tex_from_pixels(64, 64, &soft, true);
        r.disc = r.tex_from_pixels(64, 64, &disc, true);
        Ok(r)
    }

    fn alloc_tex(&mut self, t: Tex) -> u32 {
        if let Some(id) = self.free_texs.pop() {
            self.texs[id as usize] = Some(t);
            id
        } else {
            self.texs.push(Some(t));
            (self.texs.len() - 1) as u32
        }
    }

    fn setup_tex(&self, linear: bool) -> WebGlTexture {
        let gl = &self.gl;
        let t = gl.create_texture().unwrap();
        gl.bind_texture(GL::TEXTURE_2D, Some(&t));
        let f = if linear { GL::LINEAR } else { GL::NEAREST } as i32;
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_MIN_FILTER, f);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_MAG_FILTER, f);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_WRAP_S, GL::REPEAT as i32);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_WRAP_T, GL::REPEAT as i32);
        t
    }

    fn tex_from_pixels(&mut self, w: i32, h: i32, px: &[u8], linear: bool) -> u32 {
        let t = self.setup_tex(linear);
        self.gl.pixel_storei(GL::UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        let _ = self.gl.tex_image_2d_with_i32_and_i32_and_i32_and_format_and_type_and_opt_u8_array(GL::TEXTURE_2D, 0, GL::RGBA as i32, w, h, 0, GL::RGBA, GL::UNSIGNED_BYTE, Some(px));
        self.gl.pixel_storei(GL::UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        self.cur_tex = u32::MAX;
        self.alloc_tex(Tex { gl: t, w: w as f32, h: h as f32 })
    }

    pub fn load_image(&mut self, img: &HtmlImageElement) -> Result<u32, JsValue> {
        self.flush();
        let t = self.setup_tex(!self.pixel_art);
        self.gl.tex_image_2d_with_u32_and_u32_and_html_image_element(GL::TEXTURE_2D, 0, GL::RGBA as i32, GL::RGBA, GL::UNSIGNED_BYTE, img)?;
        self.cur_tex = u32::MAX;
        Ok(self.alloc_tex(Tex { gl: t, w: img.natural_width() as f32, h: img.natural_height() as f32 }))
    }

    pub fn delete_tex(&mut self, id: u32) {
        if let Some(Some(t)) = self.texs.get(id as usize) {
            self.gl.delete_texture(Some(&t.gl));
            self.texs[id as usize] = None;
            self.free_texs.push(id);
        }
    }

    pub fn tex_size(&self, id: u32) -> (f32, f32) {
        match self.texs.get(id as usize) {
            Some(Some(t)) => (t.w, t.h),
            _ => (1.0, 1.0),
        }
    }

    pub fn resize(&mut self, css_w: f32, css_h: f32, dpr: f32) -> (f32, f32) {
        self.css_w = css_w.max(1.0);
        self.css_h = css_h.max(1.0);
        self.dpr = dpr.max(0.5);
        let cw = (self.css_w * self.dpr).round();
        let ch = (self.css_h * self.dpr).round();
        self.canvas.set_width(cw as u32);
        self.canvas.set_height(ch as u32);
        let (bw, bh) = (self.base_w.max(1.0), self.base_h.max(1.0));
        let (view, vp) = match self.scale_mode {
            1 => {
                let s = (cw / bw).min(ch / bh);
                ((cw / s, ch / s), [0.0, 0.0, cw, ch])
            }
            2 => ((bw, bh), [0.0, 0.0, cw, ch]),
            3 => ((self.css_w, self.css_h), [0.0, 0.0, cw, ch]),
            m => {
                let mut s = (cw / bw).min(ch / bh);
                if m == 4 && s >= 1.0 {
                    s = s.floor();
                }
                let (vw, vh) = ((bw * s).round(), (bh * s).round());
                ((bw, bh), [((cw - vw) * 0.5).floor(), ((ch - vh) * 0.5).floor(), vw, vh])
            }
        };
        self.vp = vp;
        view
    }

    /// css px (relative to canvas) -> logical screen coords
    pub fn css_to_screen(&self, x: f32, y: f32, view_w: f32, view_h: f32) -> V2 {
        let dx = x * self.dpr;
        let dy = y * self.dpr;
        v2((dx - self.vp[0]) / self.vp[2] * view_w, (dy - self.vp[1]) / self.vp[3] * view_h)
    }

    fn flush(&mut self) {
        if self.quads == 0 {
            return;
        }
        let gl = &self.gl;
        gl.bind_buffer(GL::ARRAY_BUFFER, Some(&self.vbo));
        unsafe {
            let view = js_sys::Uint32Array::view(&self.verts);
            gl.buffer_sub_data_with_i32_and_array_buffer_view(GL::ARRAY_BUFFER, 0, &view);
        }
        gl.draw_elements_with_i32(GL::TRIANGLES, (self.quads * 6) as i32, GL::UNSIGNED_SHORT, 0);
        self.draw_calls += 1;
        self.verts.clear();
        self.quads = 0;
    }

    fn set_state(&mut self, tex: u32, blend: u8) {
        if tex != self.cur_tex || blend != self.cur_blend || self.quads >= MAX_QUADS {
            self.flush();
            if tex != self.cur_tex {
                if let Some(Some(t)) = self.texs.get(tex as usize) {
                    self.gl.bind_texture(GL::TEXTURE_2D, Some(&t.gl));
                }
                self.cur_tex = tex;
            }
            if blend != self.cur_blend {
                match blend {
                    1 => self.gl.blend_func(GL::ONE, GL::ONE),
                    2 => self.gl.blend_func(GL::DST_COLOR, GL::ONE_MINUS_SRC_ALPHA),
                    _ => self.gl.blend_func(GL::ONE, GL::ONE_MINUS_SRC_ALPHA),
                }
                self.cur_blend = blend;
            }
        }
    }

    #[inline]
    pub fn quad(&mut self, tex: u32, blend: u8, c: &[V2; 4], uv: [f32; 4], col: u32) {
        self.set_state(tex, blend);
        let (u0, v0, u1, v1) = (uv[0], uv[1], uv[2], uv[3]);
        let uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)];
        for i in 0..4 {
            self.verts.extend_from_slice(&[c[i].x.to_bits(), c[i].y.to_bits(), uvs[i].0.to_bits(), uvs[i].1.to_bits(), col]);
        }
        self.quads += 1;
    }

    #[inline]
    fn tri(&mut self, tex: u32, blend: u8, p: [V2; 3], uv: [f32; 6], col: u32) {
        self.set_state(tex, blend);
        for k in [0usize, 1, 2, 2] {
            self.verts.extend_from_slice(&[p[k].x.to_bits(), p[k].y.to_bits(), uv[k * 2].to_bits(), uv[k * 2 + 1].to_bits(), col]);
        }
        self.quads += 1;
    }

    fn rect_corners(x: f32, y: f32, lx0: f32, ly0: f32, lx1: f32, ly1: f32, angle: f32) -> [V2; 4] {
        if angle == 0.0 {
            return [v2(x + lx0, y + ly0), v2(x + lx1, y + ly0), v2(x + lx1, y + ly1), v2(x + lx0, y + ly1)];
        }
        let (s, c) = angle.sin_cos();
        let p = v2(x, y);
        [p + v2(lx0, ly0).rot(c, s), p + v2(lx1, ly0).rot(c, s), p + v2(lx1, ly1).rot(c, s), p + v2(lx0, ly1).rot(c, s)]
    }

    fn line(&mut self, a: V2, b: V2, thick: f32, col: u32) {
        let d = b - a;
        let n = d.perp().norm() * (thick * 0.5);
        let c = [a + n, b + n, b - n, a - n];
        let w = self.white;
        self.quad(w, 0, &c, [0.0, 0.0, 1.0, 1.0], col);
    }

    fn set_matrix(&mut self, center: V2, zoom: f32, angle: f32, vw: f32, vh: f32) {
        self.flush();
        let (s, c) = angle.sin_cos();
        let a = 2.0 * zoom * c / vw;
        let b = 2.0 * zoom * s / vw;
        let c2 = 2.0 * zoom * s / vh;
        let d = -2.0 * zoom * c / vh;
        let tx = -(a * center.x + b * center.y);
        let ty = -(c2 * center.x + d * center.y);
        self.mat = [a, c2, 0.0, b, d, 0.0, tx, ty, 1.0];
        self.gl.uniform_matrix3fv_with_f32_array(Some(&self.u_mat), false, &self.mat);
    }

    pub fn render_text_pub(&mut self, i: &mut Inst, scale: f32) {
        self.render_text(i, scale)
    }

    fn render_text(&mut self, i: &mut Inst, scale: f32) {
        let td = match &mut i.text {
            Some(t) => t,
            None => return,
        };
        let w = i.w.abs().max(1.0);
        let h = i.h.abs().max(1.0);
        if !td.dirty && td.drawn_w == w && td.drawn_h == h && td.drawn_scale == scale && td.tex.is_some() {
            return;
        }
        td.dirty = false;
        td.drawn_w = w;
        td.drawn_h = h;
        td.drawn_scale = scale;
        let ctx = &self.tctx;
        let font = format!("{}{}{}px {}", if td.italic { "italic " } else { "" }, if td.bold { "bold " } else { "" }, td.size, td.font);
        ctx.set_font(&font);
        // word wrap
        let mut lines: Vec<String> = Vec::new();
        let measure = |s: &str| ctx.measure_text(s).map(|m| m.width() as f32).unwrap_or(0.0);
        for para in td.text.split('\n') {
            let mut line = String::new();
            for word in para.split(' ') {
                let cand = if line.is_empty() { word.to_string() } else { format!("{} {}", line, word) };
                if !line.is_empty() && measure(&cand) > w {
                    lines.push(core::mem::take(&mut line));
                    line = word.to_string();
                } else {
                    line = cand;
                }
            }
            lines.push(line);
        }
        let lh = td.size * td.line_h;
        let content_h = lines.len() as f32 * lh;
        let mut cw = 0.0f32;
        for l in &lines {
            cw = cw.max(measure(l));
        }
        td.content_w = cw;
        td.content_h = content_h;
        let box_h = h.max(content_h);
        let tw = (w * scale).ceil().clamp(1.0, 4096.0);
        let th = (box_h * scale).ceil().clamp(1.0, 4096.0);
        self.tcanvas.set_width(tw as u32);
        self.tcanvas.set_height(th as u32);
        let _ = ctx.set_transform(scale as f64, 0.0, 0.0, scale as f64, 0.0, 0.0);
        ctx.set_font(&font);
        ctx.set_text_baseline("middle");
        ctx.set_text_align(match td.align {
            1 => "center",
            2 => "right",
            _ => "left",
        });
        let x = match td.align {
            1 => w * 0.5,
            2 => w,
            _ => 0.0,
        };
        let y0 = match td.valign {
            1 => ((h - content_h) * 0.5).max(0.0),
            2 => (h - content_h).max(0.0),
            _ => 0.0,
        };
        if td.outline > 0.0 {
            ctx.set_line_width((td.outline * 2.0) as f64);
            ctx.set_line_join("round");
            ctx.set_stroke_style_str(&td.outline_color);
            for (k, l) in lines.iter().enumerate() {
                let _ = ctx.stroke_text(l, x as f64, (y0 + (k as f32 + 0.5) * lh) as f64);
            }
        }
        ctx.set_fill_style_str(&td.color);
        for (k, l) in lines.iter().enumerate() {
            let _ = ctx.fill_text(l, x as f64, (y0 + (k as f32 + 0.5) * lh) as f64);
        }
        self.flush();
        let gl_tex = match td.tex {
            Some(id) => match self.texs.get(id as usize) {
                Some(Some(t)) => t.gl.clone(),
                _ => return,
            },
            None => {
                let t = self.setup_tex(true);
                let id = self.alloc_tex(Tex { gl: t.clone(), w: 1.0, h: 1.0 });
                td.tex = Some(id);
                t
            }
        };
        self.gl.bind_texture(GL::TEXTURE_2D, Some(&gl_tex));
        let _ = self.gl.tex_image_2d_with_u32_and_u32_and_html_canvas_element(GL::TEXTURE_2D, 0, GL::RGBA as i32, GL::RGBA, GL::UNSIGNED_BYTE, &self.tcanvas);
        self.cur_tex = u32::MAX;
        let id = td.tex.unwrap();
        if let Some(Some(t)) = self.texs.get_mut(id as usize) {
            t.w = tw;
            t.h = th;
        }
        td.tex_w = w;
        td.tex_h = box_h;
    }

    pub fn render(&mut self, world: &mut World) {
        self.draw_calls = 0;
        let gl = self.gl.clone();
        let cw = self.canvas.width() as i32;
        let ch = self.canvas.height() as i32;
        gl.disable(GL::SCISSOR_TEST);
        gl.viewport(0, 0, cw, ch);
        gl.clear_color(0.0, 0.0, 0.0, 1.0);
        gl.clear(GL::COLOR_BUFFER_BIT);
        let vp = self.vp;
        let gy = ch - (vp[1] + vp[3]) as i32;
        gl.enable(GL::SCISSOR_TEST);
        gl.scissor(vp[0] as i32, gy, vp[2] as i32, vp[3] as i32);
        gl.viewport(vp[0] as i32, gy, vp[2] as i32, vp[3] as i32);
        gl.clear_color(world.bg[0], world.bg[1], world.bg[2], 1.0);
        gl.clear(GL::COLOR_BUFFER_BIT);
        self.cur_tex = u32::MAX;

        let (vw, vh) = (world.view_w, world.view_h);
        let text_scale = ((vp[2] / vw).max(1.0) * 2.0).round() / 2.0;
        self.text_scale = text_scale;
        self.mask_state = None;
        gl.disable(GL::STENCIL_TEST);

        // view rect of every layer (world coords): culling and visible tilemap rows
        let mut views = core::mem::take(&mut self.views);
        views.clear();
        for li in 0..world.layers.len() {
            let corners = [v2(0.0, 0.0), v2(vw, 0.0), v2(vw, vh), v2(0.0, vh)].map(|c| world.screen_to_world(c, li as u32));
            let mut view = Aabb::new(f32::MAX, f32::MAX, f32::MIN, f32::MIN);
            for c in corners {
                view.x0 = view.x0.min(c.x);
                view.y0 = view.y0.min(c.y);
                view.x1 = view.x1.max(c.x);
                view.y1 = view.y1.max(c.y);
            }
            views.push(view.expand(2.0));
        }

        // draw order: layer, then zIndex — or, in y-sorted layers, the bottom edge (tilemaps row by row)
        self.order.clear();
        for (s, i) in world.insts.iter().enumerate() {
            let i = match i {
                Some(i) if i.visible && i.opacity > 0.0 => i,
                _ => continue,
            };
            let li = i.layer as usize;
            if let (Some(td), true) = (&i.tiles, world.layers.get(li).is_some_and(|l| l.ysort)) {
                if let Some(v) = views.get(li) {
                    let (a, b) = td.rows_in(i.x, i.y, v.y0, v.y1);
                    for k in a..=b {
                        self.order.push(Item { layer: i.layer, key: td.sort_y(i.x, i.y, k), z: i.z, slot: s as u32, sub: k });
                    }
                }
                continue;
            }
            self.order.push(Item { layer: i.layer, key: world.sort_key(i), z: i.z, slot: s as u32, sub: -1 });
        }
        let fc = |a: f32, b: f32| a.partial_cmp(&b).unwrap_or(core::cmp::Ordering::Equal);
        self.order.sort_unstable_by(|a, b| a.layer.cmp(&b.layer).then(fc(a.key, b.key)).then(fc(a.z, b.z)).then(a.slot.cmp(&b.slot)).then(a.sub.cmp(&b.sub)));
        let order = core::mem::take(&mut self.order);
        // x-ray objects: occluders drawn after them and overlapping them get see-through
        self.targets.clear();
        for (k, it) in order.iter().enumerate() {
            if let (Some(i), true) = (&world.insts[it.slot as usize], it.sub < 0) {
                if i.xray {
                    self.targets.push((k, i.layer, i.bbox()));
                }
            }
        }
        let mut oi = 0;
        let nlayers = world.layers.len();
        for li in 0..nlayers {
            let l = world.layers[li];
            // skip instances of this layer if hidden
            let start = oi;
            while oi < order.len() && order[oi].layer as usize == li {
                oi += 1;
            }
            if !l.visible {
                continue;
            }
            self.layer_matrix(world, li);
            let view = views[li];
            for (k, it) in order.iter().enumerate().take(oi).skip(start) {
                let s = it.slot;
                let (clip, mask, skip) = match &world.insts[s as usize] {
                    Some(i) => {
                        let (c, m) = world.mask_key(i);
                        // cull sprites fully outside their clip rect (long scroll lists)
                        let skip = c[2] >= c[0] && (i.kind == K_SPRITE || i.kind == K_TILED) && {
                            let b = i.bbox();
                            b.x1 < c[0] || b.x0 > c[2] || b.y1 < c[1] || b.y0 > c[3]
                        };
                        (c, m, skip)
                    }
                    None => continue,
                };
                if skip {
                    continue;
                }
                self.use_mask(world, li, clip, mask);
                let mut inst = match world.insts[s as usize].take() {
                    Some(i) => i,
                    None => continue,
                };
                // occluders ease towards see-through while they cover an x-ray object
                let fade = if inst.occluder && inst.tiles.is_none() && inst.kind != K_PARTICLES {
                    let target = if self.covers(world, k, inst.layer, &inst.bbox()) { self.xray_alpha } else { 1.0 };
                    inst.fade += (target - inst.fade) * 0.2;
                    if (target - inst.fade).abs() < 0.01 {
                        inst.fade = target;
                    }
                    inst.fade
                } else {
                    1.0
                };
                self.draw_inst(world, &mut inst, &l, &view, text_scale, k, it.sub, fade);
                world.insts[s as usize] = Some(inst);
            }
            self.use_mask(world, li, NO_CLIP, 0);
            self.draw_cmds(li as i32);
            if self.debug {
                self.draw_debug(world, li as u32, &view);
            }
        }
        self.views = views;
        self.order = order;
        // screen-space commands
        if self.cmds.iter().any(|c| c.layer < 0) {
            self.set_matrix(v2(vw * 0.5, vh * 0.5), 1.0, 0.0, vw, vh);
            self.draw_cmds(-1);
        }
        self.flush();
        self.cmds.clear();
    }

    fn layer_matrix(&mut self, world: &World, li: usize) {
        let l = world.layers[li];
        let (vw, vh) = (world.view_w, world.view_h);
        let mut center = world.layer_center(&l);
        let zoom = world.layer_zoom(&l);
        let angle = world.layer_angle(&l);
        if self.pixel_art && angle == 0.0 {
            let k = zoom * self.vp[2] / vw;
            center = v2((center.x * k).round() / k, (center.y * k).round() / k);
        }
        self.set_matrix(center, zoom, angle, vw, vh);
    }

    /// Sets up the stencil buffer so that following draws only appear inside `clip` (world rect of
    /// layer `li`) and inside the opaque pixels of instance `mask`. Each shape is drawn with
    /// "pass if stencil == level, then increment", so the final level means "inside all shapes".
    fn use_mask(&mut self, world: &mut World, li: usize, clip: [f32; 4], mask: u32) {
        let has_clip = clip[2] >= clip[0];
        let mask = if mask != 0 && world.get(mask).is_some() { mask } else { 0 };
        let want = if has_clip || mask != 0 { Some((li, clip, mask)) } else { None };
        if want == self.mask_state {
            return;
        }
        self.flush();
        let gl = self.gl.clone();
        self.mask_state = want;
        if want.is_none() {
            gl.disable(GL::STENCIL_TEST);
            return;
        }
        gl.enable(GL::STENCIL_TEST);
        gl.stencil_mask(0xff);
        gl.clear_stencil(0);
        gl.clear(GL::STENCIL_BUFFER_BIT);
        gl.color_mask(false, false, false, false);
        gl.uniform1f(self.u_at.as_ref(), 0.01);
        gl.stencil_op(GL::KEEP, GL::KEEP, GL::INCR);
        let mut level = 0;
        if has_clip {
            gl.stencil_func(GL::EQUAL, level, 0xff);
            let q = [v2(clip[0], clip[1]), v2(clip[2], clip[1]), v2(clip[2], clip[3]), v2(clip[0], clip[3])];
            let w = self.white;
            self.quad(w, 0, &q, [0.0, 0.0, 1.0, 1.0], pack(1.0, 1.0, 1.0, 1.0));
            self.flush();
            level += 1;
        }
        if mask != 0 {
            let slot = (mask & SLOT_MASK) as usize;
            if let Some(mut m) = world.insts[slot].take() {
                gl.stencil_func(GL::EQUAL, level, 0xff);
                let ml = m.layer as usize;
                if ml != li && ml < world.layers.len() {
                    self.layer_matrix(world, ml);
                }
                // draw the mask shape even if the mask object itself is hidden
                let saved = (m.opacity, m.visible, m.flash);
                m.opacity = 1.0;
                m.visible = true;
                m.flash = [0.0; 3];
                let mut lay = world.layers[ml.min(world.layers.len() - 1)];
                lay.opacity = 1.0;
                let all = Aabb::new(f32::MIN, f32::MIN, f32::MAX, f32::MAX);
                let ts = self.text_scale;
                self.draw_inst(world, &mut m, &lay, &all, ts, 0, -1, 1.0);
                self.flush();
                (m.opacity, m.visible, m.flash) = saved;
                world.insts[slot] = Some(m);
                if ml != li {
                    self.layer_matrix(world, li);
                }
                level += 1;
            }
        }
        gl.color_mask(true, true, true, true);
        gl.uniform1f(self.u_at.as_ref(), -1.0);
        gl.stencil_func(GL::EQUAL, level, 0xff);
        gl.stencil_op(GL::KEEP, GL::KEEP, GL::KEEP);
    }

    fn draw_cmds(&mut self, layer: i32) {
        if self.cmds.is_empty() {
            return;
        }
        let cmds = core::mem::take(&mut self.cmds);
        for c in cmds.iter().filter(|c| c.layer == layer) {
            let (r, g, b) = hex_rgb(c.color);
            let col = pack(r, g, b, c.alpha);
            match c.kind {
                0 => {
                    let q = Self::rect_corners(c.x, c.y, 0.0, 0.0, c.w, c.h, c.angle);
                    let w = self.white;
                    self.quad(w, 0, &q, [0.0, 0.0, 1.0, 1.0], col);
                }
                1 => {
                    let q = Self::rect_corners(c.x, c.y, 0.0, 0.0, c.w, c.h, c.angle);
                    for k in 0..4 {
                        self.line(q[k], q[(k + 1) & 3], c.thick, col);
                    }
                }
                2 => {
                    let q = Self::rect_corners(c.x, c.y, -c.w, -c.w, c.w, c.w, 0.0);
                    let d = self.disc;
                    self.quad(d, 0, &q, [0.0, 0.0, 1.0, 1.0], col);
                }
                3 => {
                    let n = 32;
                    for k in 0..n {
                        let a0 = k as f32 / n as f32 * core::f32::consts::TAU;
                        let a1 = (k + 1) as f32 / n as f32 * core::f32::consts::TAU;
                        self.line(v2(c.x + a0.cos() * c.w, c.y + a0.sin() * c.w), v2(c.x + a1.cos() * c.w, c.y + a1.sin() * c.w), c.thick, col);
                    }
                }
                4 => self.line(v2(c.x, c.y), v2(c.w, c.h), c.thick, col),
                5 => {
                    let q = Self::rect_corners(c.x, c.y, -c.w * 0.5, -c.h * 0.5, c.w * 0.5, c.h * 0.5, c.angle);
                    let col = pack(1.0, 1.0, 1.0, c.alpha);
                    self.quad(c.tex, 0, &q, [0.0, 0.0, 1.0, 1.0], col);
                }
                _ => {}
            }
        }
        self.cmds = cmds;
    }

    /// Sprite drawn as 3x3 cells: corners keep their size, edges and center stretch.
    #[allow(clippy::too_many_arguments)]
    fn nine_slice(&mut self, i: &Inst, tex: u32, uv: [f32; 4], fw: f32, fh: f32, r: (f32, f32, f32, f32), col: u32) {
        let (lx0, ly0, lx1, ly1) = r;
        let sc = i.slice[4];
        let (w, h) = ((lx1 - lx0).abs(), (ly1 - ly0).abs());
        let (l, t, rr, b) = (i.slice[0], i.slice[1], i.slice[2], i.slice[3]);
        // borders on screen, shrunk proportionally when the sprite is smaller than its borders
        let kx = if (l + rr) * sc > w && l + rr > 0.0 { w / ((l + rr) * sc) } else { 1.0 };
        let ky = if (t + b) * sc > h && t + b > 0.0 { h / ((t + b) * sc) } else { 1.0 };
        let du = (uv[2] - uv[0]) / fw.max(1.0);
        let dv = (uv[3] - uv[1]) / fh.max(1.0);
        let mut us = [uv[0], uv[0] + l * du, uv[2] - rr * du, uv[2]];
        let mut vs = [uv[1], uv[1] + t * dv, uv[3] - b * dv, uv[3]];
        let (mut gl_, mut gr) = (l * sc * kx, rr * sc * kx);
        let (mut gt, mut gb) = (t * sc * ky, b * sc * ky);
        if i.flip_x {
            us.reverse();
            core::mem::swap(&mut gl_, &mut gr);
        }
        if i.flip_y {
            vs.reverse();
            core::mem::swap(&mut gt, &mut gb);
        }
        let xs = [lx0, lx0 + gl_, lx1 - gr, lx1];
        let ys = [ly0, ly0 + gt, ly1 - gb, ly1];
        for ry in 0..3 {
            if ys[ry + 1] <= ys[ry] {
                continue;
            }
            for cx in 0..3 {
                if xs[cx + 1] <= xs[cx] {
                    continue;
                }
                let c = Self::rect_corners(i.x, i.y, xs[cx], ys[ry], xs[cx + 1], ys[ry + 1], i.angle);
                self.quad(tex, i.blend, &c, [us[cx], vs[ry], us[cx + 1], vs[ry + 1]], col);
            }
        }
    }

    fn draw_debug(&mut self, world: &World, layer: u32, view: &Aabb) {
        for i in world.insts.iter().flatten() {
            if i.layer != layer || !i.collide {
                continue;
            }
            let sh = match i.shape() {
                Some(s) => s,
                None => continue,
            };
            if !sh.aabb().overlaps(view) {
                continue;
            }
            let col = if i.flags & F_SOLID != 0 { pack(0.3, 0.6, 1.0, 0.9) } else { pack(0.2, 1.0, 0.3, 0.9) };
            match sh {
                Shape::Poly(p) => {
                    for k in 0..4 {
                        self.line(p[k], p[(k + 1) & 3], 1.5, col);
                    }
                }
                Shape::Circle(c, r) => {
                    for k in 0..24 {
                        let a0 = k as f32 / 24.0 * core::f32::consts::TAU;
                        let a1 = (k + 1) as f32 / 24.0 * core::f32::consts::TAU;
                        self.line(c + v2(a0.cos(), a0.sin()) * r, c + v2(a1.cos(), a1.sin()) * r, 1.5, col);
                    }
                }
            }
        }
    }

    /// Does an x-ray object drawn before position `k` overlap `r` (same camera space)?
    fn covers(&self, world: &World, k: usize, layer: u32, r: &Aabb) -> bool {
        let la = world.layers[layer as usize];
        self.targets.iter().any(|&(tk, tl, ref tb)| {
            tk < k && {
                let lb = world.layers[tl as usize];
                la.px == lb.px && la.py == lb.py && la.zoom_rate == lb.zoom_rate
            } && tb.overlaps(r)
        })
    }

    /// Tilemap cells: all visible rows, or only draw row `sub` (y-sorted layers).
    /// Rows go back to front, tile images are bottom-aligned to their cell (tall walls stick up).
    #[allow(clippy::too_many_arguments)]
    fn draw_tiles(&mut self, world: &World, i: &Inst, view: &Aabb, k: usize, sub: i32, alpha: f32) {
        let ty = &world.types[i.ty as usize];
        if ty.tex < 0 {
            return;
        }
        let tex = ty.tex as u32;
        let (tw, th) = self.tex_size(tex);
        let td = match &i.tiles {
            Some(t) => t,
            None => return,
        };
        let ih = td.img_h();
        let tcols = (tw / td.tw).floor().max(1.0) as i32;
        let inset = if self.pixel_art { 0.01 } else { 0.5 };
        let (k0, k1) = if sub >= 0 { (sub, sub) } else { td.rows_in(i.x, i.y, view.y0, view.y1) };
        let o = td.origin(i.x, i.y);
        let can_fade = i.occluder && self.targets.iter().any(|t| t.0 < k);
        let col = pack(i.tint[0], i.tint[1], i.tint[2], alpha);
        let col_fade = pack(i.tint[0], i.tint[1], i.tint[2], alpha * self.xray_alpha);
        for d in k0..=k1 {
            let (c0, c1) = if td.iso {
                // cells of diagonal d: c + r = d; centre x = o.x + (2c - d) * tw/2
                let h = td.tw * 0.5;
                let a = (((view.x0 - o.x) / h + d as f32 - 1.0) * 0.5).floor() as i32;
                let b = (((view.x1 - o.x) / h + d as f32 + 1.0) * 0.5).ceil() as i32;
                ((d - td.rows as i32 + 1).max(0).max(a), d.min(td.cols as i32 - 1).min(b))
            } else {
                (((view.x0 - o.x) / td.tw).floor().max(0.0) as i32, (((view.x1 - o.x) / td.tw).floor() as i32).min(td.cols as i32 - 1))
            };
            for c in c0..=c1 {
                let r = if td.iso { d - c } else { d };
                let v = td.get(c, r);
                if v < 0 {
                    continue;
                }
                let (x0, bot) = if td.iso {
                    let t = td.to_world(i.x, i.y, v2(c as f32, r as f32));
                    (t.x - td.tw * 0.5, t.y + td.th)
                } else {
                    (o.x + c as f32 * td.tw, o.y + (r + 1) as f32 * td.th)
                };
                let y0 = bot - ih;
                let sx = (v % tcols) as f32 * td.tw;
                let sy = (v / tcols) as f32 * ih;
                let uv = [(sx + inset) / tw, (sy + inset) / th, (sx + td.tw - inset) / tw, (sy + ih - inset) / th];
                let q = [v2(x0, y0), v2(x0 + td.tw, y0), v2(x0 + td.tw, bot), v2(x0, bot)];
                let cc = if can_fade && self.covers(world, k, i.layer, &Aabb::new(x0, y0, x0 + td.tw, bot)) { col_fade } else { col };
                self.quad(tex, i.blend, &q, uv, cc);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_inst(&mut self, world: &World, i: &mut Inst, l: &Layer, view: &Aabb, text_scale: f32, k: usize, sub: i32, fade: f32) {
        if i.flash[1] > 0.0 && i.flash[0] > 0.0 && ((i.flash[2] / i.flash[0]) as i32) % 2 == 1 {
            return;
        }
        let alpha = i.opacity * l.opacity * fade;
        if i.kind == K_TILEMAP {
            self.draw_tiles(world, i, view, k, sub, alpha);
            return;
        }
        let col = pack(i.tint[0], i.tint[1], i.tint[2], alpha);
        match i.kind {
            K_SKELETON => {
                let m = match &i.mesh {
                    Some(m) => m,
                    None => return,
                };
                let ty = &world.types[i.ty as usize];
                let sx = if ty.w != 0.0 { i.w / ty.w } else { 1.0 } * if i.flip_x { -1.0 } else { 1.0 };
                let sy = if ty.h != 0.0 { i.h / ty.h } else { 1.0 } * if i.flip_y { -1.0 } else { 1.0 };
                let (s, c) = i.angle.sin_cos();
                let tf = |x: f32, y: f32| -> V2 {
                    let (lx, ly) = (x * sx, y * sy);
                    v2(i.x + lx * c - ly * s, i.y + lx * s + ly * c)
                };
                // cull by transformed bounds
                let b = m.bounds;
                let corners = [tf(b[0], b[1]), tf(b[2], b[1]), tf(b[2], b[3]), tf(b[0], b[3])];
                let mut bb = Aabb::new(f32::MAX, f32::MAX, f32::MIN, f32::MIN);
                for p in corners {
                    bb.x0 = bb.x0.min(p.x);
                    bb.y0 = bb.y0.min(p.y);
                    bb.x1 = bb.x1.max(p.x);
                    bb.y1 = bb.y1.max(p.y);
                }
                if !bb.overlaps(view) {
                    return;
                }
                for t in m.tris.chunks_exact(12) {
                    let p = [tf(t[0], t[1]), tf(t[4], t[5]), tf(t[8], t[9])];
                    self.tri(m.tex, i.blend, p, [t[2], t[3], t[6], t[7], t[10], t[11]], col);
                }
                return;
            }
            K_PARTICLES => {
                let em = match &i.em {
                    Some(e) => e,
                    None => return,
                };
                let ty = &world.types[i.ty as usize];
                let tex = if ty.tex >= 0 { ty.tex as u32 } else { self.soft };
                let blend = if em.p[crate::particles::P_ADDITIVE] != 0.0 { 1 } else { i.blend };
                let p = &em.p;
                for q in &em.parts {
                    if !view.contains(q.pos.x, q.pos.y) {
                        continue;
                    }
                    let t = q.life / q.max_life;
                    let s = lerp(p[8], p[9], t) * 0.5;
                    let a = lerp(p[10], p[11], t) * alpha;
                    let r = lerp(p[12], p[15], t) * i.tint[0];
                    let g = lerp(p[13], p[16], t) * i.tint[1];
                    let b = lerp(p[14], p[17], t) * i.tint[2];
                    let c = Self::rect_corners(q.pos.x, q.pos.y, -s, -s, s, s, q.rot);
                    self.quad(tex, blend, &c, [0.0, 0.0, 1.0, 1.0], pack(r, g, b, a));
                }
                return;
            }
            _ => {}
        }
        let bb = i.bbox();
        if i.kind != K_TEXT && !bb.overlaps(view) {
            return;
        }
        let (lx0, ly0, lx1, ly1) = i.local_rect();
        match i.kind {
            K_SPRITE => {
                let ty = &world.types[i.ty as usize];
                let frame = ty.anims.get(i.anim as usize).and_then(|a| a.frames.get(i.frame as usize));
                if let (true, Some(f)) = (i.has_slice(), frame) {
                    self.nine_slice(i, f.tex, f.uv, f.w, f.h, (lx0, ly0, lx1, ly1), col);
                    return;
                }
                let (tex, mut uv) = match frame {
                    Some(f) => (f.tex, f.uv),
                    None => (self.white, [0.0, 0.0, 1.0, 1.0]),
                };
                if i.flip_x {
                    uv.swap(0, 2);
                }
                if i.flip_y {
                    uv.swap(1, 3);
                }
                let c = Self::rect_corners(i.x, i.y, lx0, ly0, lx1, ly1, i.angle);
                self.quad(tex, i.blend, &c, uv, col);
            }
            K_TEXT => {
                self.render_text(i, text_scale);
                let td = i.text.as_ref().unwrap();
                if let Some(tex) = td.tex {
                    let ly1b = ly0 + td.tex_h;
                    let c = Self::rect_corners(i.x, i.y, lx0, ly0, lx0 + td.tex_w, ly1b, i.angle);
                    let tc = pack(i.tint[0], i.tint[1], i.tint[2], alpha);
                    self.quad(tex, i.blend, &c, [0.0, 0.0, 1.0, 1.0], tc);
                }
                let _ = lx1;
                let _ = ly1;
            }
            K_TILED => {
                let ty = &world.types[i.ty as usize];
                let tex = if ty.tex >= 0 { ty.tex as u32 } else { self.white };
                let (tw, th) = self.tex_size(tex);
                let u0 = i.off.x / tw;
                let v0 = i.off.y / th;
                let mut uv = [u0, v0, u0 + i.w / tw, v0 + i.h / th];
                if i.flip_x {
                    uv.swap(0, 2);
                }
                if i.flip_y {
                    uv.swap(1, 3);
                }
                let c = Self::rect_corners(i.x, i.y, lx0, ly0, lx1, ly1, i.angle);
                self.quad(tex, i.blend, &c, uv, col);
            }
            _ => {}
        }
    }
}

#[allow(dead_code)]
pub fn unused(_: &HtmlImageElement) {}
