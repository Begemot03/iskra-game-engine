// The same self-contained Node package runs in preview and on the game host.
use serde_json::{json, Value};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

#[derive(PartialEq)]
pub struct Package {
    config: Value,
    rules: Vec<u8>,
}

impl Package {
    pub fn read(root: &Path, project: &str) -> Result<Option<Self>, String> {
        let project: Value = serde_json::from_str(project).map_err(|e| e.to_string())?;
        let settings = &project["settings"];
        let mode = match settings["networkMode"].as_str() {
            None | Some("off") => return Ok(None),
            Some(mode @ ("host" | "server")) => mode,
            _ => return Err("Неизвестный режим сети".into()),
        };
        let capacity = settings
            .get("networkCapacity")
            .map_or(Some(4), Value::as_u64)
            .filter(|n| (1..=256).contains(n))
            .ok_or("Вместимость комнаты должна быть от 1 до 256")?;
        let rules = if mode == "server" {
            fs::read(root.join("server/rules.mjs")).map_err(|e| format!("server/rules.mjs: {e}"))?
        } else {
            Vec::new()
        };
        Ok(Some(Self {
            config: json!({ "mode": mode, "capacity": capacity }),
            rules,
        }))
    }

    pub fn write(&self, dir: &Path) -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        for (name, data) in [
            ("server.mjs", include_bytes!("../../multiplayer/server.mjs").as_slice()),
            ("colyseus.cjs", include_bytes!("../../multiplayer/vendor/colyseus.cjs").as_slice()),
            ("colyseus.cjs.LICENSE.txt", include_bytes!("../../multiplayer/vendor/colyseus.cjs.LICENSE.txt").as_slice()),
            ("package.json", br#"{"name":"iskra-rooms","private":true,"scripts":{"start":"node server.mjs"},"engines":{"node":">=18"}}"#),
        ] { fs::write(dir.join(name), data)?; }
        fs::write(dir.join("room.json"), self.config.to_string())?;
        // Always replace the module, including when switching back to host mode.
        fs::write(dir.join("rules.mjs"), &self.rules)
    }
}

pub struct Preview {
    root: PathBuf,
    package: Package,
    child: Child,
    port: u16,
}

impl Drop for Preview {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub fn endpoint(slot: &mut Option<Preview>, root: &Path) -> Result<String, String> {
    let project = fs::read_to_string(root.join("project.json")).map_err(|e| e.to_string())?;
    let package = Package::read(root, &project)?.ok_or("Мультиплеер выключен")?;
    if let Some(prev) = slot {
        if prev.root == root
            && prev.package == package
            && prev.child.try_wait().map_err(|e| e.to_string())?.is_none()
        {
            return Ok(format!("ws://127.0.0.1:{}", prev.port));
        }
    }
    slot.take();
    let dir = root.join(".iskra-cache").join("rooms");
    package.write(&dir).map_err(|e| e.to_string())?;
    let mut command = Command::new("node");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.env_clear();
    for key in ["PATH", "SystemRoot", "WINDIR", "LANG", "TZ"] {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
    let mut child = command
        .args([
            "--permission",
            "--allow-fs-read=.",
            "server.mjs",
            "--preview",
        ])
        .current_dir(dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Для сетевого предпросмотра установите Node.js 22.13+: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    let (ready, port) = mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(n) = line
                .strip_prefix("ISKRA_PORT=")
                .and_then(|s| s.parse::<u16>().ok())
            {
                let _ = ready.send(n);
            } else {
                eprintln!("{line}");
            }
        }
    });
    let mut preview = Preview {
        child,
        root: root.into(),
        package,
        port: 0,
    };
    preview.port = port
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "Сервер комнат не запустился. Проверьте Node.js 22.13+ и server/rules.mjs.")?;
    let url = format!("ws://127.0.0.1:{}", preview.port);
    *slot = Some(preview);
    Ok(url)
}
