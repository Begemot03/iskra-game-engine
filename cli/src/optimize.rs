//! Build optimizations: JS/JSON minification, lossless PNG recompression (incl. palette conversion),
//! WAV cleanup, and a size report. Everything is conservative: if an optimization fails or doesn't
//! make the file smaller, the original is kept.

// ------------------------------------------------------------------ JSON
/// Removes insignificant whitespace (strings are kept verbatim).
pub fn minify_json(src: &str) -> String {
    let mut out = String::with_capacity(src.len());
    let mut in_str = false;
    let mut esc = false;
    for c in src.chars() {
        if in_str {
            out.push(c);
            if esc {
                esc = false;
            } else if c == '\\' {
                esc = true;
            } else if c == '"' {
                in_str = false;
            }
        } else if c == '"' {
            in_str = true;
            out.push(c);
        } else if !c.is_whitespace() {
            out.push(c);
        }
    }
    out
}

// ------------------------------------------------------------------ JS
fn is_ident(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_' || c == '$' || c as u32 > 127 || c == '\\'
}
const REGEX_KEYWORDS: &[&str] = &["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await", "instanceof"];

/// Conservative JS minifier: strips comments and redundant whitespace, keeps line breaks (ASI-safe),
/// understands strings, template literals (with nested `${}`), and regex literals.
pub fn minify_js(src: &str) -> String {
    let s: Vec<char> = src.chars().collect();
    let n = s.len();
    let mut out = String::with_capacity(n);
    let mut i = 0;
    // last significant emitted char and last word (for regex detection)
    let mut last: char = '\n';
    let mut last_word = String::new();
    let mut pending_space = false;
    let mut pending_nl = false;
    // template literal nesting: each entry = brace depth inside `${ … }`
    let mut tpl: Vec<i32> = Vec::new();

    macro_rules! flush_ws {
        ($next:expr) => {{
            let next: char = $next;
            if pending_nl && !out.is_empty() {
                out.push('\n');
            } else if pending_space && !out.is_empty() {
                let need = (is_ident(last) && is_ident(next)) || (last == '+' && next == '+') || (last == '-' && next == '-') || (last == '/' && next == '/');
                if need {
                    out.push(' ');
                }
            }
            pending_space = false;
            pending_nl = false;
        }};
    }

    while i < n {
        let c = s[i];
        // inside template literal text
        if tpl.last() == Some(&-1) {
            // -1 marks "in template text" (pushed when a backtick opens)
            out.push(c);
            if c == '\\' && i + 1 < n {
                out.push(s[i + 1]);
                i += 2;
                continue;
            }
            if c == '`' {
                tpl.pop();
                last = '`';
                last_word.clear();
            } else if c == '$' && i + 1 < n && s[i + 1] == '{' {
                out.push('{');
                i += 2;
                tpl.pop();
                tpl.push(0); // now in code inside ${, depth 0
                last = '{';
                continue;
            }
            i += 1;
            continue;
        }
        // whitespace
        if c.is_whitespace() {
            if c == '\n' || c == '\r' || c == '\u{2028}' || c == '\u{2029}' {
                pending_nl = true;
            } else {
                pending_space = true;
            }
            i += 1;
            continue;
        }
        // comments
        if c == '/' && i + 1 < n && s[i + 1] == '/' {
            while i < n && s[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if c == '/' && i + 1 < n && s[i + 1] == '*' {
            i += 2;
            let mut nl = false;
            while i + 1 < n && !(s[i] == '*' && s[i + 1] == '/') {
                if s[i] == '\n' {
                    nl = true;
                }
                i += 1;
            }
            i += 2;
            if nl {
                pending_nl = true;
            } else {
                pending_space = true;
            }
            continue;
        }
        flush_ws!(c);
        // strings
        if c == '"' || c == '\'' {
            out.push(c);
            i += 1;
            while i < n {
                let d = s[i];
                out.push(d);
                i += 1;
                if d == '\\' && i < n {
                    out.push(s[i]);
                    i += 1;
                } else if d == c || d == '\n' {
                    break;
                }
            }
            last = c;
            last_word.clear();
            continue;
        }
        if c == '`' {
            out.push(c);
            tpl.push(-1);
            i += 1;
            continue;
        }
        // braces inside ${ … }
        if let Some(depth) = tpl.last_mut() {
            if c == '{' {
                *depth += 1;
            } else if c == '}' {
                if *depth == 0 {
                    // back to template text
                    out.push('}');
                    *tpl.last_mut().unwrap() = -1;
                    i += 1;
                    continue;
                }
                *depth -= 1;
            }
        }
        // regex literal
        if c == '/' {
            let regex_ok = "(,=:[!&|?{};+-*%<>~^}\n".contains(last) || REGEX_KEYWORDS.contains(&last_word.as_str());
            if regex_ok {
                out.push('/');
                i += 1;
                let mut class = false;
                while i < n {
                    let d = s[i];
                    out.push(d);
                    i += 1;
                    if d == '\\' && i < n {
                        out.push(s[i]);
                        i += 1;
                    } else if d == '[' {
                        class = true;
                    } else if d == ']' {
                        class = false;
                    } else if d == '/' && !class {
                        break;
                    } else if d == '\n' {
                        break;
                    }
                }
                while i < n && s[i].is_ascii_alphabetic() {
                    out.push(s[i]);
                    i += 1;
                }
                last = 'a'; // a regex behaves like an operand
                last_word.clear();
                continue;
            }
        }
        // identifiers / keywords / numbers
        if is_ident(c) {
            let start = i;
            while i < n && is_ident(s[i]) {
                if s[i] == '\\' && i + 1 < n {
                    i += 1;
                }
                i += 1;
            }
            let w: String = s[start..i].iter().collect();
            out.push_str(&w);
            last = w.chars().last().unwrap_or('a');
            last_word = w;
            continue;
        }
        out.push(c);
        last = c;
        last_word.clear();
        i += 1;
    }
    out
}

// ------------------------------------------------------------------ PNG
/// Lossless PNG recompression. Converts to palette when ≤256 colors, drops alpha when opaque.
pub fn optimize_png(data: &[u8]) -> Option<Vec<u8>> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(data));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = dec.read_info().ok()?;
    if reader.info().is_animated() {
        return None; // APNG: keep as is
    }
    let mut buf = vec![0; reader.output_buffer_size()?];
    let frame = reader.next_frame(&mut buf).ok()?;
    let (w, h) = (frame.width, frame.height);
    let px = &buf[..frame.buffer_size()];
    // normalize to RGBA8
    let rgba: Vec<u8> = match frame.color_type {
        png::ColorType::Rgba => px.to_vec(),
        png::ColorType::Rgb => px.chunks(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect(),
        png::ColorType::GrayscaleAlpha => px.chunks(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        png::ColorType::Grayscale => px.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        _ => return None,
    };
    let mut rgba = rgba;
    // fully transparent pixels: make their color uniform (helps compression, invisible)
    for p in rgba.chunks_mut(4) {
        if p[3] == 0 {
            p[0] = 0;
            p[1] = 0;
            p[2] = 0;
        }
    }
    let opaque = rgba.chunks(4).all(|p| p[3] == 255);
    // palette?
    let mut palette: Vec<[u8; 4]> = Vec::new();
    let mut map = std::collections::HashMap::new();
    let mut indices = Vec::with_capacity((w * h) as usize);
    for p in rgba.chunks(4) {
        let k = [p[0], p[1], p[2], p[3]];
        let idx = match map.get(&k) {
            Some(&i) => i,
            None => {
                if palette.len() >= 256 {
                    palette.clear();
                    break;
                }
                let i = palette.len() as u8;
                palette.push(k);
                map.insert(k, i);
                i
            }
        };
        indices.push(idx);
    }
    let candidates: Vec<Vec<u8>> = if !palette.is_empty() && indices.len() == (w * h) as usize {
        // sort translucent entries first so tRNS can be short
        let mut order: Vec<usize> = (0..palette.len()).collect();
        order.sort_by_key(|&i| (palette[i][3] == 255) as u8);
        let mut remap = vec![0u8; palette.len()];
        for (new, &old) in order.iter().enumerate() {
            remap[old] = new as u8;
        }
        let pal: Vec<[u8; 4]> = order.iter().map(|&i| palette[i]).collect();
        let idx: Vec<u8> = indices.iter().map(|&i| remap[i as usize]).collect();
        let depth = match pal.len() {
            0..=2 => 1,
            3..=4 => 2,
            5..=16 => 4,
            _ => 8,
        };
        let packed = pack_bits(&idx, w as usize, h as usize, depth);
        vec![encode(w, h, png::ColorType::Indexed, depth, &packed, Some(&pal)).unwrap_or_default()]
    } else if opaque {
        let rgb: Vec<u8> = rgba.chunks(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
        vec![encode(w, h, png::ColorType::Rgb, 8, &rgb, None).unwrap_or_default()]
    } else {
        vec![encode(w, h, png::ColorType::Rgba, 8, &rgba, None).unwrap_or_default()]
    };
    let best = candidates.into_iter().filter(|c| !c.is_empty()).min_by_key(|c| c.len())?;
    if best.len() < data.len() {
        Some(best)
    } else {
        None
    }
}

fn pack_bits(idx: &[u8], w: usize, h: usize, depth: u8) -> Vec<u8> {
    if depth == 8 {
        return idx.to_vec();
    }
    let per = 8 / depth as usize;
    let row_bytes = w.div_ceil(per);
    let mut out = vec![0u8; row_bytes * h];
    for y in 0..h {
        for x in 0..w {
            let v = idx[y * w + x];
            let byte = y * row_bytes + x / per;
            let shift = 8 - depth as usize * (x % per + 1);
            out[byte] |= v << shift;
        }
    }
    out
}

fn encode(w: u32, h: u32, ct: png::ColorType, depth: u8, data: &[u8], pal: Option<&[[u8; 4]]>) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut e = png::Encoder::new(&mut out, w, h);
        e.set_color(ct);
        e.set_depth(match depth {
            1 => png::BitDepth::One,
            2 => png::BitDepth::Two,
            4 => png::BitDepth::Four,
            _ => png::BitDepth::Eight,
        });
        e.set_compression(png::Compression::High);
        e.set_filter(if ct == png::ColorType::Indexed { png::Filter::NoFilter } else { png::Filter::Adaptive });
        if let Some(pal) = pal {
            e.set_palette(pal.iter().flat_map(|c| [c[0], c[1], c[2]]).collect::<Vec<u8>>());
            let trns: Vec<u8> = pal.iter().take_while(|c| c[3] != 255).map(|c| c[3]).collect();
            if !trns.is_empty() {
                e.set_trns(trns);
            }
        }
        let mut wr = e.write_header().ok()?;
        wr.write_image_data(data).ok()?;
    }
    Some(out)
}

// ------------------------------------------------------------------ WAV
/// Lossless-ish WAV cleanup: keeps only fmt+data, identical stereo → mono, 24/32-bit & float → 16-bit PCM.
pub fn optimize_wav(data: &[u8]) -> Option<Vec<u8>> {
    if data.len() < 12 || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return None;
    }
    let mut pos = 12;
    let (mut fmt, mut pcm): (Option<&[u8]>, Option<&[u8]>) = (None, None);
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let len = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().ok()?) as usize;
        let body = data.get(pos + 8..(pos + 8 + len).min(data.len()))?;
        if id == b"fmt " {
            fmt = Some(body);
        } else if id == b"data" {
            pcm = Some(body);
        }
        pos += 8 + len + (len & 1);
    }
    let (fmt, pcm) = (fmt?, pcm?);
    if fmt.len() < 16 {
        return None;
    }
    let mut format = u16::from_le_bytes([fmt[0], fmt[1]]);
    let channels = u16::from_le_bytes([fmt[2], fmt[3]]) as usize;
    let rate = u32::from_le_bytes(fmt[4..8].try_into().ok()?);
    let bits = u16::from_le_bytes([fmt[14], fmt[15]]) as usize;
    if format == 0xFFFE && fmt.len() >= 26 {
        format = u16::from_le_bytes([fmt[24], fmt[25]]); // WAVE_FORMAT_EXTENSIBLE sub-format
    }
    if channels == 0 || channels > 2 {
        return None;
    }
    // decode to i16 samples
    let bps = bits / 8;
    if bps == 0 {
        return None;
    }
    let frames = pcm.len() / (bps * channels);
    let mut samples: Vec<i16> = Vec::with_capacity(frames * channels);
    for k in 0..frames * channels {
        let b = &pcm[k * bps..k * bps + bps];
        let v: i16 = match (format, bits) {
            (1, 8) => ((b[0] as i16) - 128) << 8,
            (1, 16) => i16::from_le_bytes([b[0], b[1]]),
            (1, 24) => i16::from_le_bytes([b[1], b[2]]),
            (1, 32) => i16::from_le_bytes([b[2], b[3]]),
            (3, 32) => (f32::from_le_bytes([b[0], b[1], b[2], b[3]]).clamp(-1.0, 1.0) * 32767.0) as i16,
            _ => return None,
        };
        samples.push(v);
    }
    let mono = channels == 2 && samples.chunks(2).all(|p| (p[0] as i32 - p[1] as i32).abs() <= 1);
    let out_ch: u16 = if mono { 1 } else { channels as u16 };
    let out: Vec<i16> = if mono { samples.chunks(2).map(|p| p[0]).collect() } else { samples };
    let data_len = out.len() * 2;
    let mut w = Vec::with_capacity(44 + data_len);
    w.extend_from_slice(b"RIFF");
    w.extend_from_slice(&((36 + data_len) as u32).to_le_bytes());
    w.extend_from_slice(b"WAVEfmt ");
    w.extend_from_slice(&16u32.to_le_bytes());
    w.extend_from_slice(&1u16.to_le_bytes());
    w.extend_from_slice(&out_ch.to_le_bytes());
    w.extend_from_slice(&rate.to_le_bytes());
    w.extend_from_slice(&(rate * out_ch as u32 * 2).to_le_bytes());
    w.extend_from_slice(&(out_ch * 2).to_le_bytes());
    w.extend_from_slice(&16u16.to_le_bytes());
    w.extend_from_slice(b"data");
    w.extend_from_slice(&(data_len as u32).to_le_bytes());
    for s in out {
        w.extend_from_slice(&s.to_le_bytes());
    }
    if w.len() < data.len() {
        Some(w)
    } else {
        None
    }
}

// ------------------------------------------------------------------ report
#[derive(Default)]
pub struct Report {
    pub rows: Vec<(String, u64, u64)>, // category, before, after
    pub skipped: Vec<String>,
    pub hints: Vec<String>,
    /// Canonical target game portal ID.
    pub platform: String,
}
impl Report {
    pub fn add(&mut self, cat: &str, before: usize, after: usize) {
        match self.rows.iter_mut().find(|r| r.0 == cat) {
            Some(r) => {
                r.1 += before as u64;
                r.2 += after as u64;
            }
            None => self.rows.push((cat.to_string(), before as u64, after as u64)),
        }
    }
    pub fn totals(&self) -> (u64, u64) {
        self.rows.iter().fold((0, 0), |a, r| (a.0 + r.1, a.1 + r.2))
    }
}
pub fn human(b: u64) -> String {
    if b >= 1 << 20 {
        format!("{:.1} МБ", b as f64 / 1048576.0)
    } else if b >= 1024 {
        format!("{:.1} КБ", b as f64 / 1024.0)
    } else {
        format!("{b} Б")
    }
}

/// Simple content hash for the optimization cache (FNV-1a 64).
pub fn hash(data: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in data {
        h ^= b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn js_basic() {
        let src = "// c\nconst a = 1; /* x */ let b = a / 2 / 3;\nconst r = /ab+c\\/d/g.test(s);\nconst t = `x ${ a + `y${b}` } // not comment`;\nreturn  x\n++y;";
        let m = minify_js(src);
        assert!(m.contains("a/2/3"), "{m}");
        assert!(m.contains("/ab+c\\/d/g.test"), "{m}");
        assert!(m.contains("`x ${a+`y${b}`} // not comment`"), "{m}");
        assert!(!m.contains("// c"));
        assert!(m.contains("return x\n++y"), "{m}");
    }
    #[test]
    fn json_min() {
        assert_eq!(minify_json("{ \"a b\": [1, 2],\n \"c\": \"x y\" }"), "{\"a b\":[1,2],\"c\":\"x y\"}");
    }
}
