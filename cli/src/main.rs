//! iskra — CLI for the Iskra 2D engine: project scaffolding, dev server with editor, web build.
//! Without arguments it starts the desktop app: a project hub opened in an Edge/Chrome app window.
#![cfg_attr(windows, windows_subsystem = "windows")]
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

mod hub;
mod typings;
mod network;
mod optimize;
use std::time::UNIX_EPOCH;

mod embed {
    include!(concat!(env!("OUT_DIR"), "/embed.rs"));
}

pub(crate) const VERSION: &str = env!("CARGO_PKG_VERSION");

fn usage() {
    println!(
        "Iskra {VERSION} — 2D движок для веба

Использование:
  iskra                          открыть приложение: хаб проектов и редактор в отдельном окне
  iskra new <папка>              создать проект (демо-платформер)
  iskra new <папка> --empty      создать пустой проект
  iskra new <папка> --slingshot  создать игру «Рогатка»
  iskra new <папка> --racing     создать игру «Гонка»
  iskra new <папка> --shooter    создать игру «Космический шутер»
  iskra new <папка> --blackout   создать игру «Аварийный свет»
  iskra new <папка> --arena      создать сетевую арену
  iskra new <папка> --duel       создать пошаговую сетевую дуэль
  iskra new <папка> --rescue     создать игру «Точно на борт»
  iskra dev [папка] [--port N]   открыть редактор и превью (по умолчанию: текущая папка)
  iskra build [папка]            собрать игру в <папка>/dist со сжатием (--no-optimize — без)
  iskra zip [папка]              собрать и упаковать в <папка>/dist.zip (для itch.io и т.п.)

  --platform web|poki|crazygames|yandex  для какой площадки собрать (подключит её SDK);
                                        по умолчанию — из настроек проекта
"
    );
}

fn main() {
    hub::attach_console();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("");
    let positional: Vec<&String> = args.iter().skip(1).filter(|a| !a.starts_with("--")).collect();
    let flag = |name: &str| args.iter().any(|a| a == name);
    let opt = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let result = match cmd {
        "new" => match positional.first() {
            Some(dir) => {
                let mut templates = ["--empty", "--slingshot", "--racing", "--shooter", "--blackout", "--rescue", "--arena", "--duel"].into_iter().filter(|f| flag(f));
                let template = templates.next().map(|f| &f[2..]).unwrap_or("demo");
                if templates.next().is_some() {
                    Err("выберите один шаблон проекта".into())
                } else {
                    cmd_new(Path::new(dir.as_str()), template)
                }
            }
            None => Err("укажите папку: iskra new mygame".into()),
        },
        "" | "hub" | "app" => hub::run_app(),
        "dev" => dev_args(&args[1..]).and_then(|(dir, port, open)| cmd_dev(&dir, port, open)),
        "build" => {
            let dir = positional.iter().find(|p| Some(**p) != opt("--platform").as_ref()).map(|s| PathBuf::from(s.as_str())).unwrap_or_else(|| PathBuf::from("."));
            let opt_flag = if flag("--no-optimize") { Some(false) } else { None };
            build_opt(&dir, opt_flag, opt("--platform").as_deref()).map(|(p, r)| {
                print_report(&r, None);
                println!("\nГотово: {}", p.display())
            })
        }
        "zip" => {
            let dir = positional.iter().find(|p| Some(**p) != opt("--platform").as_ref()).map(|s| PathBuf::from(s.as_str())).unwrap_or_else(|| PathBuf::from("."));
            let opt_flag = if flag("--no-optimize") { Some(false) } else { None };
            build_opt(&dir, opt_flag, opt("--platform").as_deref()).and_then(|(p, r)| {
                let z = zip_dir(&p)?;
                let out = dir.join(if r.platform == "web" { "dist.zip".to_string() } else { format!("dist-{}.zip", r.platform) });
                fs::write(&out, &z).map_err(|e| e.to_string())?;
                print_report(&r, Some(z.len()));
                println!("\nГотово: {}", out.display());
                Ok(())
            })
        }
        "-h" | "--help" | "help" => {
            usage();
            Ok(())
        }
        "-v" | "--version" => {
            println!("iskra {VERSION}");
            Ok(())
        }
        _ => {
            usage();
            Err(format!("неизвестная команда: {cmd}"))
        }
    };
    if let Err(e) = result {
        eprintln!("Ошибка: {e}");
        std::process::exit(1);
    }
}

// ------------------------------------------------------------------ new
pub(crate) fn write_types(dir: &Path) -> Result<(), String> {
    let dts = embed::RUNTIME.iter().find(|f| f.0 == "iskra.d.ts").map(|f| f.1).unwrap_or(b"");
    let tdir = dir.join("types");
    fs::create_dir_all(&tdir).map_err(|e| e.to_string())?;
    let p = tdir.join("iskra.d.ts");
    if fs::read(&p).ok().as_deref() != Some(dts) {
        fs::write(&p, dts).map_err(|e| e.to_string())?;
    }
    typings::update(dir).map_err(|e| e.to_string())?;
    let jsc = dir.join("jsconfig.json");
    if !jsc.exists() {
        fs::write(&jsc, "{\n  \"compilerOptions\": { \"target\": \"ES2022\", \"module\": \"ES2022\", \"lib\": [\"ES2022\"], \"checkJs\": false },\n  \"include\": [\"scripts/**/*.js\", \"server/*.mjs\", \"types/*.d.ts\"]\n}\n").map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub(crate) fn cmd_new(dir: &Path, template: &str) -> Result<(), String> {
    let files = match template {
        "empty" => None,
        "demo" => Some(embed::TEMPLATE),
        "slingshot" => Some(embed::SLINGSHOT),
        "racing" => Some(embed::RACING),
        "shooter" => Some(embed::SHOOTER),
        "blackout" => Some(embed::BLACKOUT),
        "rescue" => Some(embed::RESCUE),
        "arena" => Some(embed::ARENA),
        "duel" => Some(embed::DUEL),
        _ => return Err(format!("неизвестный шаблон: {template}")),
    };
    if dir.exists() && fs::read_dir(dir).map(|mut d| d.next().is_some()).unwrap_or(false) {
        return Err(format!("папка {} уже существует и не пуста", dir.display()));
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let name = dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "game".into());
    if let Some(files) = files {
        for (rel, data) in files {
            let p = dir.join(rel);
            if let Some(par) = p.parent() {
                fs::create_dir_all(par).map_err(|e| e.to_string())?;
            }
            let data: Vec<u8> = if *rel == "project.json" {
                let mut project: serde_json::Value = serde_json::from_slice(data).map_err(|e| e.to_string())?;
                project["name"] = name.clone().into();
                project["settings"]["title"] = name.clone().into();
                serde_json::to_vec_pretty(&project).map_err(|e| e.to_string())?
            } else {
                data.to_vec()
            };
            fs::write(&p, data).map_err(|e| e.to_string())?;
        }
    } else {
        let pj = format!(
            r##"{{
 "name": {name:?},
 "version": 1,
 "settings": {{ "title": {name:?}, "width": 1280, "height": 720, "scaleMode": "letterbox", "pixelArt": false, "background": "#000000", "startScene": "Main", "mainScript": "scripts/main.js", "gravity": 1000 }},
 "assets": {{ "images": [], "sounds": [], "fonts": [] }},
 "objects": [],
 "scenes": [ {{ "name": "Main", "width": 1280, "height": 720, "background": "#22252e", "layers": [ {{ "name": "Background" }}, {{ "name": "Main" }}, {{ "name": "UI", "parallax": [0, 0], "zoomRate": 0 }} ], "instances": [] }} ]
}}
"##
        );
        fs::write(dir.join("project.json"), pj).map_err(|e| e.to_string())?;
        fs::create_dir_all(dir.join("scripts")).map_err(|e| e.to_string())?;
        fs::create_dir_all(dir.join("assets")).map_err(|e| e.to_string())?;
        fs::write(dir.join("scripts/main.js"), "// Главный скрипт игры. Работает во всех сценах.\nexport default {\n  onStart() {\n    game.vars.score = 0;\n  },\n  onUpdate(dt) {},\n};\n").map_err(|e| e.to_string())?;
    }
    fs::write(dir.join(".gitignore"), "dist/\ndist-server/\ndist.zip\ndist-poki.zip\ndist-crazygames.zip\ndist-yandex.zip\n.iskra-cache/\n").map_err(|e| e.to_string())?;
    write_types(dir)?;
    println!("Проект создан: {}\n\nДальше:\n  cd {}\n  iskra dev", dir.display(), dir.display());
    Ok(())
}

// ------------------------------------------------------------------ build
fn list_files(root: &Path) -> Vec<String> {
    fn rec(root: &Path, dir: &Path, out: &mut Vec<String>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = rd.flatten().collect();
        entries.sort_by_key(|e| e.path());
        for e in entries {
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "node_modules" {
                continue;
            }
            let rel = p.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            if matches!(rel.as_str(), "dist" | "dist-server" | "dist.zip" | "dist-poki.zip" | "dist-crazygames.zip" | "dist-yandex.zip") {
                continue;
            }
            if p.is_dir() {
                rec(root, &p, out);
            } else {
                out.push(rel);
            }
        }
    }
    let mut out = Vec::new();
    rec(root, root, &mut out);
    out
}

/// SDK script of a game portal (loaded before the game, as the portals require).
fn sdk_script(platform: &str) -> &'static str {
    match platform {
        "poki" => "<script src=\"https://game-cdn.poki.com/scripts/v2/poki-sdk.js\"></script>\n",
        "crazygames" => "<script src=\"https://sdk.crazygames.com/crazygames-sdk-v3.js\"></script>\n",
        "yandex" => "<script src=\"/sdk.js\"></script>\n",
        _ => "",
    }
}

/// Canonical game portal ID from a user-supplied name.
pub(crate) fn norm_platform(s: &str) -> Result<String, String> {
    match s.trim().to_ascii_lowercase().as_str() {
        "" | "web" | "none" | "itch" | "html5" => Ok("web".into()),
        "poki" => Ok("poki".into()),
        "crazygames" | "crazy" | "cg" | "crazy-games" | "crazy_games" => Ok("crazygames".into()),
        "yandex" => Ok("yandex".into()),
        other => Err(format!("неизвестная площадка \"{other}\" (есть: web, poki, crazygames, yandex)")),
    }
}

/// The "settings" object of project.json as a substring (tiny brace matcher).
fn settings_block(pj: &str) -> &str {
    let Some(k) = pj.find("\"settings\"") else { return "" };
    let Some(open) = pj[k..].find('{').map(|i| k + i) else { return "" };
    let (mut depth, mut in_str, mut esc) = (0, false, false);
    for (i, c) in pj[open..].char_indices() {
        if in_str {
            match (esc, c) {
                (true, _) => esc = false,
                (false, '\\') => esc = true,
                (false, '"') => in_str = false,
                _ => {}
            }
            continue;
        }
        match c {
            '"' => in_str = true,
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return &pj[open..=open + i];
                }
            }
            _ => {}
        }
    }
    ""
}

fn game_html(title: &str, runtime: &str, base: &str, dev: bool, platform: &str) -> String {
    let sdk = sdk_script(platform);
    let window_session = if dev { r#"<script defer src="/editor/window-session.js"></script>"# } else { "" };
    let devjs = if dev {
        r#"
let ver = null;
setInterval(async () => {
  try { const v = (await (await fetch("VERSION_URL")).json()).v; if (ver !== null && v !== ver) location.reload(); ver = v; } catch {}
}, 700);"#
    } else {
        ""
    };
    let devjs = devjs.replace("VERSION_URL", &format!("{}api/version", base.trim_end_matches("project/")));
    format!(
        r##"<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>{title}</title>
{window_session}
{sdk}<style>
html,body{{margin:0;height:100%;background:#000;overflow:hidden;overscroll-behavior:none}}
canvas{{display:block;width:100vw;height:100vh;outline:none;touch-action:none}}
#loading{{position:fixed;left:50%;top:50%;width:240px;height:6px;margin:-3px 0 0 -120px;background:#26262e;border-radius:3px;overflow:hidden}}
#loading::after{{content:"";display:block;height:100%;width:var(--p,0%);background:#ff8a3d;transition:width .15s}}
</style>
</head>
<body>
<canvas id="game" tabindex="0"></canvas>
<div id="loading"></div>
<script type="module">
import {{ boot }} from "{runtime}iskra.js";
boot({{ canvas: document.getElementById("game"), project: "project.json", base: "{base}", dev: {dev}, platform: "{platform}" }})
  .catch((e) => {{ console.error(e); document.body.insertAdjacentHTML("beforeend", "<pre style='position:fixed;inset:0;margin:0;padding:24px;color:#ffb4b4;background:#200;font:13px monospace;white-space:pre-wrap'>" + (e && e.stack || e) + "</pre>"); }});
document.getElementById("game").focus();{devjs}
</script>
</body>
</html>
"##
    )
}

fn read_title(dir: &Path) -> String {
    let s = fs::read_to_string(dir.join("project.json")).unwrap_or_default();
    // tiny extraction of "title": "..."
    if let Some(i) = s.find("\"title\"") {
        let rest = &s[i + 7..];
        if let Some(q1) = rest.find('"') {
            let rest = &rest[q1 + 1..];
            if let Some(q2) = rest.find('"') {
                return html_escape(&rest[..q2]);
            }
        }
    }
    "Game".into()
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn build(dir: &Path, platform: Option<&str>) -> Result<(PathBuf, String), String> {
    build_opt(dir, None, platform).map(|(p, r)| (p, r.platform))
}

/// JSON string values of a given key (tiny scanner; enough for project.json / skeleton json).
fn json_values(src: &str, key: &str) -> Vec<String> {
    let pat = format!("\"{key}\"");
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(k) = src[from..].find(&pat) {
        let mut i = from + k + pat.len();
        from = i;
        let b = src.as_bytes();
        while i < b.len() && (b[i] == b' ' || b[i] == b'\n' || b[i] == b'\r' || b[i] == b'\t') {
            i += 1;
        }
        if i >= b.len() || b[i] != b':' {
            continue;
        }
        i += 1;
        while i < b.len() && (b[i] as char).is_whitespace() {
            i += 1;
        }
        if i >= b.len() || b[i] != b'"' {
            continue;
        }
        i += 1;
        let mut v = String::new();
        let mut chars = src[i..].chars();
        while let Some(c) = chars.next() {
            match c {
                '"' => break,
                '\\' => match chars.next() {
                    Some('n') => v.push('\n'),
                    Some('t') => v.push('\t'),
                    Some('u') => {
                        let h: String = chars.by_ref().take(4).collect();
                        if let Some(ch) = u32::from_str_radix(&h, 16).ok().and_then(char::from_u32) {
                            v.push(ch);
                        }
                    }
                    Some(x) => v.push(x),
                    None => break,
                },
                c => v.push(c),
            }
        }
        out.push(v);
    }
    out
}

const MEDIA: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg", "wav", "mp3", "ogg", "m4a", "ttf", "otf", "woff", "woff2"];
const SOURCE_EXT: &[&str] = &["psd", "ase", "aseprite", "kra", "xcf", "blend", "pdn", "sai", "clip", "afphoto", "flp", "als", "aup3"];

/// Build the game into dir/dist. optimize: None = from project settings (default on).
/// platform: game portal to build for; None = from project settings ("web" by default).
pub(crate) fn build_opt(dir: &Path, optimize: Option<bool>, platform: Option<&str>) -> Result<(PathBuf, optimize::Report), String> {
    use optimize::*;
    let pj_path = dir.join("project.json");
    let pj = fs::read_to_string(&pj_path).map_err(|_| format!("в {} нет project.json", dir.display()))?;
    let optimize = optimize.unwrap_or(!pj.replace(' ', "").contains("\"optimize\":false"));
    let platform = norm_platform(&match platform {
        Some(p) => p.to_string(),
        None => json_values(settings_block(&pj), "platform").into_iter().next().unwrap_or_default(),
    })?;
    let network = network::Package::read(dir, &pj)?;
    let dist = dir.join("dist");
    if dist.exists() {
        fs::remove_dir_all(&dist).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(dist.join("runtime")).map_err(|e| e.to_string())?;
    let cache = dir.join(".iskra-cache");
    let _ = fs::create_dir_all(&cache);
    let mut rep = Report { platform: platform.clone(), ..Default::default() };

    // files referenced by the project (+ atlases of skeletons)
    let mut used: std::collections::HashSet<String> = json_values(&pj, "file").into_iter().map(|f| f.replace('\\', "/")).collect();
    for f in used.clone() {
        if f.ends_with(".json") {
            if let Ok(sj) = fs::read_to_string(dir.join(&f)) {
                if let (Some(img), Some(parent)) = (json_values(&sj, "image").into_iter().next(), Path::new(&f).parent()) {
                    used.insert(parent.join(img).to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
    let has_skeletons = pj.contains("\"skeletons\"") && json_values(&pj, "file").iter().any(|f| f.ends_with(".json"));

    let has_server_sources = network.is_some() || dir.join("server/rules.mjs").is_file();
    for rel in list_files(dir) {
        if (has_server_sources && rel.starts_with("server/")) || rel.starts_with("types/") || rel == "jsconfig.json" || rel.ends_with(".md") || rel == ".gitignore" {
            continue;
        }
        let ext = rel.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        if SOURCE_EXT.contains(&ext.as_str()) || (MEDIA.contains(&ext.as_str()) && !used.contains(&rel)) {
            rep.skipped.push(rel);
            continue;
        }
        let data = fs::read(dir.join(&rel)).map_err(|e| format!("{rel}: {e}"))?;
        let (cat, out): (&str, Vec<u8>) = if !optimize {
            ("Файлы", data.clone())
        } else {
            match ext.as_str() {
                "js" | "mjs" => ("Скрипты", minify_js(&String::from_utf8_lossy(&data)).into_bytes()),
                "json" => ("JSON", minify_json(&String::from_utf8_lossy(&data)).into_bytes()),
                "png" => ("Картинки", cached(&cache, &data, "png", optimize_png)),
                "wav" => ("Звуки", cached(&cache, &data, "wav", optimize_wav)),
                "jpg" | "jpeg" | "gif" | "webp" | "svg" => ("Картинки", data.clone()),
                "mp3" | "ogg" | "m4a" => ("Звуки", data.clone()),
                "ttf" | "otf" | "woff" | "woff2" => ("Шрифты", data.clone()),
                _ => ("Другое", data.clone()),
            }
        };
        if (ext == "wav" && out.len() > 400 * 1024) || ((ext == "mp3" || ext == "ogg") && out.len() > 3 * 1024 * 1024) {
            rep.hints.push(format!("{rel} — {}: длинные звуки и музыку лучше хранить в OGG/MP3 (в 5–10 раз меньше WAV)", human(out.len() as u64)));
        }
        rep.add(cat, data.len(), out.len());
        let to = dist.join(&rel);
        if let Some(p) = to.parent() {
            fs::create_dir_all(p).map_err(|e| e.to_string())?;
        }
        fs::write(&to, &out).map_err(|e| format!("{rel}: {e}"))?;
    }
    for (rel, data) in embed::RUNTIME {
        let sdk = rel.starts_with("colyseus-sdk.js");
        if (sdk || *rel == "network.js") && network.is_none() { continue; }
        if matches!(*rel, "yandex.js" | "yandex-storage.js") && platform != "yandex" { continue; }
        if *rel == "yandex-preview.js" || !(sdk || rel.ends_with(".js") || rel.ends_with(".wasm")) {
            continue;
        }
        if *rel == "spine-animator.js" && !has_skeletons {
            continue;
        }
        let out = if optimize && !sdk && rel.ends_with(".js") { minify_js(&String::from_utf8_lossy(data)).into_bytes() } else { data.to_vec() };
        rep.add("Движок", data.len(), out.len());
        fs::write(dist.join("runtime").join(rel), out).map_err(|e| e.to_string())?;
    }
    fs::write(dist.join("index.html"), game_html(&read_title(dir), "./runtime/", "./", false, &platform)).map_err(|e| e.to_string())?;
    if platform == "yandex" {
        validate_yandex_export(&dist)?;
    }
    if let Some(package) = network {
        package.write(&dir.join("dist-server")).map_err(|e| format!("Сборка сервера: {e}"))?;
        println!("Сервер игры: {}", dir.join("dist-server").display());
    }
    Ok((dist, rep))
}

/// Validate the exact paths and uncompressed sizes that will go into the portal ZIP.
fn validate_yandex_export(dist: &Path) -> Result<(), String> {
    if !dist.join("index.html").is_file() {
        return Err("Яндекс Игры: в корне архива требуется index.html.".to_string());
    }
    let mut bytes = 0;
    for rel in list_files(dist) {
        if rel.chars().any(|c| c.is_whitespace() || matches!(c,
            '\u{0400}'..='\u{052f}' | '\u{1c80}'..='\u{1c8f}' | '\u{2de0}'..='\u{2dff}' |
            '\u{a640}'..='\u{a69f}' | '\u{fe2e}'..='\u{fe2f}' | '\u{1e030}'..='\u{1e08f}'
        )) {
            return Err(format!("Яндекс Игры: в пути «{rel}» есть пробел или кириллица. Переименуйте файл или папку и обновите ссылки в проекте."));
        }
        bytes += fs::metadata(dist.join(&rel)).map_err(|e| format!("{rel}: {e}"))?.len();
    }
    if bytes > 100 * 1024 * 1024 {
        return Err(format!("Яндекс Игры: файлы игры занимают {bytes} байт до упаковки. Максимум — 100 МБ."));
    }
    Ok(())
}

/// Run an optimizer with an on-disk cache keyed by content hash.
fn cached(cache: &Path, data: &[u8], ext: &str, f: fn(&[u8]) -> Option<Vec<u8>>) -> Vec<u8> {
    let key = cache.join(format!("{:016x}.{ext}", optimize::hash(data)));
    let same = cache.join(format!("{:016x}.same", optimize::hash(data)));
    if let Ok(d) = fs::read(&key) {
        return d;
    }
    if same.exists() {
        return data.to_vec();
    }
    match f(data) {
        Some(o) => {
            let _ = fs::write(&key, &o);
            o
        }
        None => {
            let _ = fs::write(&same, b"");
            data.to_vec()
        }
    }
}

fn print_report(rep: &optimize::Report, zip: Option<usize>) {
    use optimize::human;
    println!("Площадка: {}", match rep.platform.as_str() { "poki" => "Poki (SDK подключён)", "crazygames" => "CrazyGames (SDK подключён)", "yandex" => "Яндекс Игры (SDK подключён)", _ => "веб, без SDK" });
    if !rep.rows.is_empty() {
        println!("\n  {:<10} {:>10} {:>10} {:>8}", "", "было", "стало", "");
        for (c, a, b) in &rep.rows {
            let pct = if *a > 0 { 100.0 - *b as f64 * 100.0 / *a as f64 } else { 0.0 };
            println!("  {:<10} {:>10} {:>10} {:>7.0}%", c, human(*a), human(*b), -pct);
        }
        let (a, b) = rep.totals();
        println!("  {:<10} {:>10} {:>10} {:>7.0}%", "Итого", human(a), human(b), -(100.0 - b as f64 * 100.0 / a.max(1) as f64));
        if let Some(z) = zip {
            println!("  ZIP-архив: {}", human(z as u64));
        }
    }
    if !rep.skipped.is_empty() {
        println!("\n  Не вошли в сборку (не используются в проекте): {}", rep.skipped.join(", "));
    }
    for h in &rep.hints {
        println!("  Совет: {h}");
    }
}

fn report_json(rep: &optimize::Report, path: &Path, zip: Option<usize>) -> String {
    let rows: Vec<String> = rep.rows.iter().map(|(c, a, b)| format!("{{\"cat\":{},\"before\":{a},\"after\":{b}}}", json_str(c))).collect();
    let sk: Vec<String> = rep.skipped.iter().map(|s| json_str(s)).collect();
    let hi: Vec<String> = rep.hints.iter().map(|s| json_str(s)).collect();
    format!("{{\"ok\":true,\"path\":{},\"platform\":{},\"rows\":[{}],\"skipped\":[{}],\"hints\":[{}],\"zip\":{}}}", json_str(&path.display().to_string()), json_str(&rep.platform), rows.join(","), sk.join(","), hi.join(","), zip.map_or("null".into(), |z| z.to_string()))
}

// ------------------------------------------------------------------ zip (deflate)
fn crc32(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for i in 0..256u32 {
        let mut c = i;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
        }
        table[i as usize] = c;
    }
    let mut c = 0xFFFF_FFFFu32;
    for &b in data {
        c = table[((c ^ b as u32) & 0xFF) as usize] ^ (c >> 8);
    }
    c ^ 0xFFFF_FFFF
}

fn zip_dir(dir: &Path) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut central = Vec::new();
    let files = list_files(dir);
    for rel in &files {
        let data = fs::read(dir.join(rel)).map_err(|e| e.to_string())?;
        let crc = crc32(&data);
        let off = out.len() as u32;
        // deflate everything except already-compressed formats
        let ext = rel.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        let packed = if ["png", "jpg", "jpeg", "gif", "webp", "mp3", "ogg", "m4a", "woff", "woff2", "zip"].contains(&ext.as_str()) {
            None
        } else {
            use std::io::Write as _;
            let mut e = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::best());
            e.write_all(&data).ok().and_then(|_| e.finish().ok()).filter(|c| c.len() < data.len())
        };
        let method: u16 = if packed.is_some() { 8 } else { 0 };
        let stored = packed.as_deref().unwrap_or(&data);
        let name = rel.as_bytes();
        let le16 = |v: &mut Vec<u8>, x: u16| v.extend_from_slice(&x.to_le_bytes());
        let le32 = |v: &mut Vec<u8>, x: u32| v.extend_from_slice(&x.to_le_bytes());
        le32(&mut out, 0x0403_4b50);
        le16(&mut out, 20);
        le16(&mut out, 0x0800);
        le16(&mut out, method);
        le16(&mut out, 0);
        le16(&mut out, 0x21);
        le32(&mut out, crc);
        le32(&mut out, stored.len() as u32);
        le32(&mut out, data.len() as u32);
        le16(&mut out, name.len() as u16);
        le16(&mut out, 0);
        out.extend_from_slice(name);
        out.extend_from_slice(stored);
        le32(&mut central, 0x0201_4b50);
        le16(&mut central, 20);
        le16(&mut central, 20);
        le16(&mut central, 0x0800);
        le16(&mut central, method);
        le16(&mut central, 0);
        le16(&mut central, 0x21);
        le32(&mut central, crc);
        le32(&mut central, stored.len() as u32);
        le32(&mut central, data.len() as u32);
        le16(&mut central, name.len() as u16);
        le16(&mut central, 0);
        le16(&mut central, 0);
        le16(&mut central, 0);
        le16(&mut central, 0);
        le32(&mut central, 0);
        le32(&mut central, off);
        central.extend_from_slice(name);
    }
    let cd_off = out.len() as u32;
    let cd_len = central.len() as u32;
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&[0, 0, 0, 0]);
    out.extend_from_slice(&(files.len() as u16).to_le_bytes());
    out.extend_from_slice(&(files.len() as u16).to_le_bytes());
    out.extend_from_slice(&cd_len.to_le_bytes());
    out.extend_from_slice(&cd_off.to_le_bytes());
    out.extend_from_slice(&[0, 0]);
    Ok(out)
}

// ------------------------------------------------------------------ dev server
fn dev_args(args: &[String]) -> Result<(PathBuf, u16, bool), String> {
    let mut dir = None;
    let mut port = 5173;
    let mut open = true;
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--port" => port = args.next().and_then(|v| v.parse::<u16>().ok()).filter(|&v| v > 0)
                .ok_or("после --port укажите число от 1 до 65535")?,
            "--no-open" => open = false,
            path if !path.starts_with("--") && dir.is_none() => dir = Some(PathBuf::from(path)),
            _ => return Err(format!("неожиданный аргумент dev: {arg}")),
        }
    }
    Ok((dir.unwrap_or_else(|| PathBuf::from(".")), port, open))
}

fn cmd_dev(dir: &Path, port: u16, open: bool) -> Result<(), String> {
    if !dir.join("project.json").exists() {
        return Err(format!("в {} нет project.json. Создайте проект: iskra new mygame", dir.display()));
    }
    let dir = dir.canonicalize().map_err(|e| e.to_string())?;
    write_types(&dir)?;
    let mut listener = None;
    let mut port = port;
    for _ in 0..20 {
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(l) => {
                listener = Some(l);
                break;
            }
            Err(_) if port < u16::MAX => port += 1,
            Err(_) => break,
        }
    }
    let listener = listener.ok_or("не удалось занять порт")?;
    let url = format!("http://127.0.0.1:{port}/");
    println!("Iskra {VERSION}\n  Проект:   {}\n  Редактор: {url}\n  Игра:     {url}play/\n\nCtrl+C — остановить", dir.display());
    if open {
        open_browser(&url);
    }
    serve(listener, Arc::new(App { root: Mutex::new(Some(dir)), hub: false, preview: Mutex::new(None), windows: None }));
    Ok(())
}

pub struct App {
    pub root: Mutex<Option<PathBuf>>,
    pub hub: bool,
    preview: Mutex<Option<network::Preview>>,
    windows: Option<hub::WindowSessions>,
}

pub fn serve(listener: TcpListener, app: Arc<App>) {
    for stream in listener.incoming().flatten() {
        let app = app.clone();
        std::thread::spawn(move || {
            let _ = handle(stream, &app);
        });
    }
}

pub(crate) fn open_browser(url: &str) {
    let r = if std::env::var("WSL_DISTRO_NAME").is_ok() {
        std::process::Command::new("cmd.exe").args(["/c", "start", url]).stderr(std::process::Stdio::null()).spawn()
    } else if cfg!(target_os = "windows") {
        std::process::Command::new("cmd").args(["/c", "start", url]).spawn()
    } else if cfg!(target_os = "macos") {
        std::process::Command::new("open").arg(url).spawn()
    } else {
        std::process::Command::new("xdg-open").arg(url).stderr(std::process::Stdio::null()).spawn()
    };
    let _ = r;
}

fn mime(path: &str) -> &'static str {
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "wasm" => "application/wasm",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "wav" => "audio/wav",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "zip" => "application/zip",
        _ => "text/plain; charset=utf-8",
    }
}

fn pct_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn is_game_script(path: &Path) -> bool {
    matches!(path.extension().and_then(|s| s.to_str()), Some("js" | "mjs"))
}

/// Resolve a project-relative path safely (no `..`, no absolute paths).
fn safe_path(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = rel.trim_start_matches('/');
    if rel.is_empty() {
        return None;
    }
    let p = Path::new(rel);
    for c in p.components() {
        match c {
            Component::Normal(_) => {}
            _ => return None,
        }
    }
    Some(root.join(p))
}

pub(crate) fn json_str(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' => o.push_str("\\\""),
            '\\' => o.push_str("\\\\"),
            '\n' => o.push_str("\\n"),
            '\r' => o.push_str("\\r"),
            '\t' => o.push_str("\\t"),
            c if (c as u32) < 0x20 => o.push_str(&format!("\\u{:04x}", c as u32)),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

pub(crate) fn respond(s: &mut TcpStream, code: u16, ctype: &str, body: &[u8]) -> std::io::Result<()> {
    let status = match code {
        200 => "OK",
        201 => "Created",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        409 => "Conflict",
        _ => "Internal Server Error",
    };
    write!(s, "HTTP/1.1 {code} {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", body.len())?;
    s.write_all(body)?;
    s.flush()
}

fn atomic_write(path: &Path, body: &[u8]) -> std::io::Result<()> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    loop {
        let tmp = path.with_file_name(format!(".iskra-{}-{}.tmp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        let mut file = match fs::OpenOptions::new().write(true).create_new(true).open(&tmp) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            other => other?,
        };
        let write = file.write_all(body);
        drop(file);
        let result = write.and_then(|_| fs::rename(&tmp, path));
        if result.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        return result;
    }
}

static BUILD_LOCK: Mutex<()> = Mutex::new(());

fn send_export(stream: &mut TcpStream, report: &str, zip: &[u8]) -> std::io::Result<()> {
    // FormData lets the browser read the report and ZIP from the same build.
    let mut boundary = "iskra-export".to_string();
    while zip.windows(boundary.len()).any(|s| s == boundary.as_bytes()) || report.contains(&boundary) {
        boundary.push('x');
    }
    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: multipart/form-data; boundary={boundary}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n")?;
    write!(stream, "--{boundary}\r\nContent-Disposition: form-data; name=\"report\"\r\n\r\n{report}\r\n")?;
    write!(stream, "--{boundary}\r\nContent-Disposition: form-data; name=\"archive\"; filename=\"game.zip\"\r\nContent-Type: application/zip\r\n\r\n")?;
    stream.write_all(zip)?;
    write!(stream, "\r\n--{boundary}--\r\n")
}

fn project_scope(root: &Path) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hash = DefaultHasher::new();
    root.hash(&mut hash);
    format!("/p/{:016x}", hash.finish())
}

fn handle(mut stream: TcpStream, app: &App) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/").to_string();
    let mut len = 0usize;
    let mut origin = None;
    let mut host = String::new();
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h)? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
        let lower = h.to_ascii_lowercase();
        if let Some(v) = lower.strip_prefix("content-length:") {
            len = v.trim().parse().unwrap_or(0);
        }
        if let Some(v) = lower.strip_prefix("host:") { host = v.trim().to_owned(); }
        // reject cross-site writes (only allow same-origin requests from the editor)
        if let Some(v) = lower.strip_prefix("origin:") {
            origin = Some(v.trim().to_owned());
        }
    }
    let mut body = vec![0u8; len];
    reader.read_exact(&mut body)?;
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target.clone(), String::new()),
    };
    let path = pct_decode(&path);
    let q = |k: &str| query.split('&').find_map(|kv| kv.split_once('=').filter(|(a, _)| *a == k).map(|(_, v)| pct_decode(v)));
    let write_method = method != "GET" && method != "HEAD";
    let local_host = matches!(host.split(':').next(), Some("127.0.0.1" | "localhost"));
    if !local_host || (write_method && origin.as_ref().is_some_and(|s| s != &format!("http://{host}"))) {
        return respond(&mut stream, 403, "text/plain", b"forbidden");
    }

    if path == "/favicon.svg" {
        return respond(&mut stream, 200, "image/svg+xml", hub::FAVICON.as_bytes());
    }
    if let Some(r) = path.strip_prefix("/api/hub/") {
        return hub::api(&mut stream, app, r, &q, write_method);
    }
    // Resolve and check the scope under the same lock as hub open/close.
    let mut active = app.root.lock().unwrap();
    let scope = active.as_deref().map(project_scope).unwrap_or_default();
    let scoped = !scope.is_empty() && path.strip_prefix(&scope).is_some_and(|p| p.starts_with('/'));
    let path = if scoped {
        path[scope.len()..].to_owned()
    } else if path.starts_with("/p/") || (app.hub && write_method) {
        let message = active.as_ref().map_or_else(|| "Проект закрыт".to_string(), |p| format!("Сейчас открыт другой проект: {}", p.display()));
        return respond(&mut stream, 409, "text/plain; charset=utf-8", message.as_bytes());
    } else {
        path
    };
    if app.hub && scoped && path == "/api/close" && write_method {
        *active = None;
        app.preview.lock().unwrap().take();
        return respond(&mut stream, 200, "application/json", b"{}");
    }
    if path == "/api/rooms" && method == "POST" && scoped {
        let root = active.as_deref().unwrap();
        return match network::endpoint(&mut app.preview.lock().unwrap(), root) {
            Ok(url) => respond(&mut stream, 200, "application/json", json_str(&url).as_bytes()),
            Err(e) => respond(&mut stream, 400, "text/plain; charset=utf-8", e.as_bytes()),
        };
    }
    let root_opt = active.clone();
    drop(active);
    // editor (or the project hub when no project is open)
    if path == "/" || path == "/index.html" || path == "/hub" {
        if root_opt.is_none() || path == "/hub" {
            return serve_embed(&mut stream, embed::EDITOR, "hub.html");
        }
        if !scoped {
            return write!(stream, "HTTP/1.1 302 Found\r\nLocation: {scope}/\r\nCache-Control: no-store\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        }
        return serve_embed(&mut stream, embed::EDITOR, "index.html");
    }
    if let Some(rel) = path.strip_prefix("/editor/") {
        return serve_embed(&mut stream, embed::EDITOR, rel);
    }
    if let Some(rel) = path.strip_prefix("/runtime/") {
        return serve_embed(&mut stream, embed::RUNTIME, rel);
    }
    let Some(root_buf) = root_opt else {
        return respond(&mut stream, 404, "text/plain", b"no project open");
    };
    let root: &Path = &root_buf;
    if path == "/play" || path == "/play/" {
        let html = game_html(&read_title(root), "/runtime/", &format!("{scope}/project/"), true, "web");
        return respond(&mut stream, 200, "text/html; charset=utf-8", html.as_bytes());
    }
    if let Some(rel) = path.strip_prefix("/project/") {
        let Some(p) = safe_path(root, rel) else {
            return respond(&mut stream, 400, "text/plain", b"bad path");
        };
        if method == "GET" && rel == "types/iskra-project.d.ts" { typings::update(root)?; }
        return match method.as_str() {
            "GET" | "HEAD" => match fs::read(&p) {
                Ok(d) => respond(&mut stream, 200, mime(rel), &d),
                Err(_) => respond(&mut stream, 404, "text/plain", b"not found"),
            },
            "PUT" | "POST" => {
                if let Some(par) = p.parent() {
                    fs::create_dir_all(par)?;
                }
                if q("new").as_deref() == Some("1") {
                    let mut file = match fs::OpenOptions::new().write(true).create_new(true).open(&p) {
                        Ok(file) => file,
                        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists =>
                            return respond(&mut stream, 409, "text/plain", "Файл уже существует".as_bytes()),
                        Err(e) => return Err(e),
                    };
                    if let Err(e) = file.write_all(&body) {
                        drop(file);
                        fs::remove_file(&p)?;
                        return Err(e);
                    }
                } else {
                    atomic_write(&p, &body)?;
                }
                if p == root.join("project.json") || is_game_script(&p) { typings::update(root)?; }
                respond(&mut stream, 200, "application/json", b"{\"ok\":true}")
            }
            "DELETE" => {
                let r = if p.is_dir() { fs::remove_dir_all(&p) } else { fs::remove_file(&p) };
                match r {
                    Ok(_) => {
                        if is_game_script(&p) { typings::update(root)?; }
                        respond(&mut stream, 200, "application/json", b"{\"ok\":true}")
                    }
                    Err(e) => respond(&mut stream, 404, "text/plain", e.to_string().as_bytes()),
                }
            }
            _ => respond(&mut stream, 405, "text/plain", b"method"),
        };
    }
    match path.as_str() {
        "/api/files" => {
            let files = list_files(root);
            let mut s = String::from("[");
            for (i, f) in files.iter().enumerate() {
                if i > 0 {
                    s.push(',');
                }
                let size = fs::metadata(root.join(f)).map(|m| m.len()).unwrap_or(0);
                s.push_str(&format!("{{\"path\":{},\"size\":{}}}", json_str(f), size));
            }
            s.push(']');
            respond(&mut stream, 200, "application/json", s.as_bytes())
        }
        "/api/version" => {
            let mut v: u128 = 0;
            let mut n: u128 = 0;
            for f in list_files(root) {
                if f.starts_with("types/") {
                    continue;
                }
                n += 1;
                if let Ok(t) = fs::metadata(root.join(&f)).and_then(|m| m.modified()) {
                    v = v.max(t.duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
                }
            }
            respond(&mut stream, 200, "application/json", format!("{{\"v\":\"{v}-{n}\"}}").as_bytes())
        }
        "/api/info" => {
            let s = format!("{{\"version\":{},\"root\":{},\"hub\":{}}}", json_str(VERSION), json_str(&root.display().to_string()), app.hub);
            respond(&mut stream, 200, "application/json", s.as_bytes())
        }
        "/api/rename" if write_method => {
            let (Some(from), Some(to)) = (q("from").and_then(|f| safe_path(root, &f)), q("to").and_then(|t| safe_path(root, &t))) else {
                return respond(&mut stream, 400, "text/plain", b"bad path");
            };
            if let Some(par) = to.parent() {
                fs::create_dir_all(par)?;
            }
            match fs::rename(&from, &to) {
                Ok(_) => {
                    if is_game_script(&from) || is_game_script(&to) { typings::update(root)?; }
                    respond(&mut stream, 200, "application/json", b"{\"ok\":true}")
                }
                Err(e) => respond(&mut stream, 400, "text/plain", e.to_string().as_bytes()),
            }
        }
        "/api/build" if write_method => {
            let guard = BUILD_LOCK.lock().unwrap();
            let build = build_opt(root, None, q("platform").as_deref()).and_then(|(path, report)| {
                let zip = zip_dir(&path)?;
                Ok((report_json(&report, &path, Some(zip.len())), zip))
            });
            drop(guard);
            match build {
                Ok((report, zip)) if q("archive").as_deref() == Some("1") => send_export(&mut stream, &report, &zip),
                Ok((report, _)) => respond(&mut stream, 200, "application/json", report.as_bytes()),
                Err(e) => respond(&mut stream, 500, "application/json", format!("{{\"ok\":false,\"error\":{}}}", json_str(&e)).as_bytes()),
            }
        }
        "/api/export.zip" => {
            let guard = BUILD_LOCK.lock().unwrap();
            let archive = build(root, q("platform").as_deref()).and_then(|(p, plat)| zip_dir(&p).map(|z| (z, plat)));
            drop(guard);
            match archive {
                Ok((z, plat)) => {
                    let mut name = root.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "game".into());
                    if plat != "web" {
                        name = format!("{name}-{plat}");
                    }
                    write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Disposition: attachment; filename=\"{}.zip\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", name.replace('"', ""), z.len())?;
                    stream.write_all(&z)
                }
                Err(e) => respond(&mut stream, 500, "text/plain", e.as_bytes()),
            }
        }
        _ => respond(&mut stream, 404, "text/plain", b"not found"),
    }
}

pub(crate) fn serve_embed(stream: &mut TcpStream, set: &[(&str, &[u8])], rel: &str) -> std::io::Result<()> {
    // dev override: serve from disk when ISKRA_DEV_ROOT is set (engine development)
    if let Ok(dev) = std::env::var("ISKRA_DEV_ROOT") {
        let sub = if std::ptr::eq(set, embed::EDITOR) { "editor" } else { "runtime" };
        if let Some(p) = safe_path(&Path::new(&dev).join(sub), rel) {
            if let Ok(d) = fs::read(&p) {
                return respond(stream, 200, mime(rel), &d);
            }
        }
    }
    match set.iter().find(|f| f.0 == rel) {
        Some((_, d)) => respond(stream, 200, mime(rel), d),
        None => respond(stream, 404, "text/plain", b"not found"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn yandex_archive_requirements() {
        let stamp = std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("iskra-yandex-{}-{stamp}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        fs::create_dir(dir.join("assets")).unwrap();
        fs::write(dir.join("assets/index.html"), b"").unwrap();
        assert!(validate_yandex_export(&dir).unwrap_err().contains("index.html"));

        fs::write(dir.join("index.html"), b"x").unwrap();
        for rel in ["assets/my sound.ogg", "assets/ёлка.png"] {
            fs::write(dir.join(rel), b"").unwrap();
            assert!(validate_yandex_export(&dir).unwrap_err().contains(rel));
            fs::remove_file(dir.join(rel)).unwrap();
        }
        let asset = fs::File::create(dir.join("assets/large.bin")).unwrap();
        let limit = 100 * 1024 * 1024;
        asset.set_len(limit - 1).unwrap();
        validate_yandex_export(&dir).unwrap();
        asset.set_len(limit).unwrap();
        assert!(validate_yandex_export(&dir).unwrap_err().contains("100 МБ"));
        drop(asset);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn dev_port_does_not_consume_the_project_directory() {
        let args = |args: &[&str]| args.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(dev_args(&args(&["--port", "8000"])).unwrap(), (PathBuf::from("."), 8000, true));
        assert_eq!(dev_args(&args(&["--port", "8000", "game", "--no-open"])).unwrap(), (PathBuf::from("game"), 8000, false));
        for value in ["0", "65536", "game"] {
            assert!(dev_args(&args(&["--port", value])).is_err());
        }
        assert!(dev_args(&args(&["--port"])).is_err());
    }
}
