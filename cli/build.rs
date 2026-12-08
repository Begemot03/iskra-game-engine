// Embeds the runtime, editor and project templates into the binary.
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let mut entries: Vec<_> = match fs::read_dir(dir) {
        Ok(r) => r.flatten().collect(),
        Err(_) => return,
    };
    entries.sort_by_key(|e| e.path());
    for e in entries {
        let p = e.path();
        let name = p.file_name().unwrap().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" || name == "package.json" || name == "dist" {
            continue;
        }
        if p.is_dir() {
            walk(root, &p, out);
        } else {
            let rel = p.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            out.push((rel, p.canonicalize().unwrap()));
        }
    }
}

/// Windows: embed the exe icon via windres (llvm-mingw) when cross-compiling.
fn windows_icon() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let ico = dir.join("iskra.ico");
    println!("cargo:rerun-if-changed={}", ico.display());
    let rc = out.join("iskra.rc");
    fs::write(&rc, format!("1 ICON \"{}\"\n", ico.display().to_string().replace('\\', "/"))).unwrap();
    let res = out.join("iskra_res.o");
    let windres = std::env::var("WINDRES").unwrap_or_else(|_| "x86_64-w64-mingw32-windres".into());
    let ok = std::process::Command::new(&windres).arg(&rc).arg("-O").arg("coff").arg("-o").arg(&res).status().map(|s| s.success()).unwrap_or(false);
    if ok {
        println!("cargo:rustc-link-arg={}", res.display());
    } else {
        println!("cargo:warning=windres не найден — exe будет без иконки");
    }
}

fn main() {
    windows_icon();
    let base = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("..");
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("embed.rs");
    let mut f = fs::File::create(&out).unwrap();
    for (name, dir) in [
        ("RUNTIME", "runtime"), ("EDITOR", "editor"), ("TEMPLATE", "template"),
        ("SLINGSHOT", "examples/slingshot"), ("RACING", "examples/racing"), ("SHOOTER", "examples/shooter"),
        ("ARENA", "examples/arena"), ("DUEL", "examples/duel"),
        ("BLACKOUT", "examples/blackout"), ("RESCUE", "examples/rescue"),
    ] {
        let root = base.join(dir);
        println!("cargo:rerun-if-changed={}", root.display());
        let mut files = Vec::new();
        walk(&root, &root, &mut files);
        writeln!(f, "pub static {}: &[(&str, &[u8])] = &[", name).unwrap();
        for (rel, abs) in &files {
            println!("cargo:rerun-if-changed={}", abs.display());
            writeln!(f, "    ({:?}, include_bytes!({:?})),", rel, abs.display().to_string()).unwrap();
        }
        writeln!(f, "];").unwrap();
    }
}
