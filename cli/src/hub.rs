//! Desktop app mode: project hub, app window (Edge/Chrome --app), native folder picker, recent projects.
use crate::{cmd_new, json_str, open_browser, respond, serve, write_types, App, VERSION};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};

pub const FAVICON: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1a1b1e"/><path d="M32 6l6 20 20 6-20 6-6 20-6-20-20-6 20-6z" fill="#ff8a3d"/></svg>"##;
const PORT: u16 = 47123;

// Chromium can hand an app window to another process and exit before it loads the URL.
// Keep the server alive while its pages are connected, including navigation between pages.
const WINDOW_STARTUP: Duration = Duration::from_secs(120);
const WINDOW_NAVIGATION: Duration = Duration::from_secs(8);

pub(crate) struct WindowSessions {
    state: Mutex<WindowState>,
    changed: Condvar,
}

struct WindowState {
    connections: usize,
    idle_until: Instant,
}

impl WindowSessions {
    fn new() -> Self {
        Self {
            state: Mutex::new(WindowState { connections: 0, idle_until: Instant::now() + WINDOW_STARTUP }),
            changed: Condvar::new(),
        }
    }

    fn opening(&self) {
        self.state.lock().unwrap().idle_until = Instant::now() + WINDOW_STARTUP;
        self.changed.notify_one();
    }

    fn connected(&self, stream: &mut TcpStream) -> std::io::Result<()> {
        self.state.lock().unwrap().connections += 1;
        self.changed.notify_one();
        // EventSource keeps this HTTP/1.1 request open until the owning page goes away.
        let result = (|| {
            stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n: connected\n\n")?;
            let mut end = [0; 1];
            stream.read(&mut end).map(|_| ())
        })();
        let mut state = self.state.lock().unwrap();
        state.connections -= 1;
        if state.connections == 0 { state.idle_until = Instant::now() + WINDOW_NAVIGATION; }
        self.changed.notify_one();
        result
    }

    fn wait_for_close(&self) {
        let mut state = self.state.lock().unwrap();
        loop {
            if state.connections > 0 {
                state = self.changed.wait(state).unwrap();
            } else {
                let remaining = state.idle_until.saturating_duration_since(Instant::now());
                if remaining.is_zero() { return; }
                state = self.changed.wait_timeout(state, remaining).unwrap().0;
            }
        }
    }
}

/// With windows_subsystem = "windows" there is no console; reattach to the parent's one (cmd/PowerShell) for CLI use.
pub fn attach_console() {
    #[cfg(windows)]
    unsafe {
        extern "system" {
            fn AttachConsole(pid: u32) -> i32;
        }
        AttachConsole(u32::MAX);
    }
}

#[cfg(windows)]
fn hidden(cmd: &mut Command) -> &mut Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000) // CREATE_NO_WINDOW
}
#[cfg(not(windows))]
fn hidden(cmd: &mut Command) -> &mut Command {
    cmd
}

fn home() -> PathBuf {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}
fn config_dir() -> PathBuf {
    let d = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(home).join("Iskra")
    } else {
        std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home().join(".config")).join("iskra")
    };
    let _ = fs::create_dir_all(&d);
    d
}
fn default_projects_dir() -> PathBuf {
    static DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
    DIR.get_or_init(|| {
        let dir = if cfg!(windows) {
            // "Documents" may be redirected (e.g. to OneDrive): ask Windows for the real folder
            let docs = hidden(Command::new("powershell").args(["-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; [Environment]::GetFolderPath('MyDocuments')"]))
                .output()
                .ok()
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
                .filter(|s| !s.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| home().join("Documents"));
            docs.join("Iskra")
        } else {
            home().join("Iskra")
        };
        let _ = fs::create_dir_all(&dir);
        dir
    })
    .clone()
}
fn recent() -> Vec<PathBuf> {
    fs::read_to_string(config_dir().join("recent.txt")).unwrap_or_default().lines().filter(|l| !l.trim().is_empty()).map(PathBuf::from).collect()
}
fn save_recent(list: &[PathBuf]) {
    let s: Vec<String> = list.iter().map(|p| p.display().to_string()).collect();
    let _ = fs::write(config_dir().join("recent.txt"), s.join("\n"));
}
fn remember(p: &Path) {
    let mut list = recent();
    list.retain(|x| x != p);
    list.insert(0, p.to_path_buf());
    list.truncate(40);
    save_recent(&list);
}
fn project_title(dir: &Path) -> String {
    let s = fs::read_to_string(dir.join("project.json")).unwrap_or_default();
    for key in ["\"title\"", "\"name\""] {
        if let Some(i) = s.find(key) {
            let rest = &s[i + key.len()..];
            if let Some(q1) = rest.find('"') {
                let rest = &rest[q1 + 1..];
                if let Some(q2) = rest.find('"') {
                    return rest[..q2].to_string();
                }
            }
        }
    }
    dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()
}

/// Open a project in the running app.
/// canonicalize() on Windows yields verbatim paths (\\?\C:\...) — strip the prefix for display & tools.
fn clean(p: PathBuf) -> PathBuf {
    let s = p.display().to_string();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => p,
    }
}

fn open_project(app: &App, dir: &Path) -> Result<PathBuf, String> {
    let dir = clean(dir.canonicalize().map_err(|e| e.to_string())?);
    if !dir.join("project.json").exists() {
        return Err("в папке нет project.json — это не проект Искры".into());
    }
    let _ = write_types(&dir);
    remember(&dir);
    let mut active = app.root.lock().unwrap();
    if active.as_ref() != Some(&dir) { app.preview.lock().unwrap().take(); }
    *active = Some(dir.clone());
    Ok(dir)
}

fn ok_json(stream: &mut TcpStream, body: &str) -> std::io::Result<()> {
    respond(stream, 200, "application/json; charset=utf-8", body.as_bytes())
}
fn err_json(stream: &mut TcpStream, e: &str) -> std::io::Result<()> {
    respond(stream, 400, "application/json; charset=utf-8", format!("{{\"error\":{}}}", json_str(e)).as_bytes())
}

pub fn api(stream: &mut TcpStream, app: &App, route: &str, q: &dyn Fn(&str) -> Option<String>, write: bool) -> std::io::Result<()> {
    match route {
        "window" if !write => match &app.windows {
            Some(windows) => windows.connected(stream),
            // HTTP 204 tells EventSource to stop reconnecting in CLI or headless mode.
            None => stream.write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n"),
        },
        "state" if q("opening").is_some() => {
            let os = std::env::consts::OS;
            if q("opening").as_deref() == Some(os) {
                if let Some(windows) = &app.windows { windows.opening(); }
            }
            ok_json(stream, &format!(r#"{{"app":"iskra","os":"{os}","hub":{}}}"#, app.hub))
        }
        "state" => {
            let cur = app.root.lock().unwrap().clone();
            let mut items = Vec::new();
            for p in recent().into_iter().map(clean) {
                let exists = p.join("project.json").exists();
                let modified = fs::metadata(p.join("project.json")).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
                items.push(format!("{{\"path\":{},\"title\":{},\"folder\":{},\"exists\":{},\"modified\":{}}}",
                    json_str(&p.display().to_string()), json_str(&if exists { project_title(&p) } else { String::new() }),
                    json_str(&p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()), exists, modified));
            }
            ok_json(stream, &format!("{{\"app\":\"iskra\",\"os\":\"{}\",\"version\":{},\"hub\":{},\"current\":{},\"defaultDir\":{},\"projects\":[{}]}}",
                std::env::consts::OS, json_str(VERSION), app.hub, cur.map_or("null".into(), |c| json_str(&c.display().to_string())), json_str(&default_projects_dir().display().to_string()), items.join(",")))
        }
        _ if !write => respond(stream, 405, "text/plain", b"method"),
        "open" => match q("path").map(PathBuf::from).map(|p| open_project(app, &p)) {
            Some(Ok(_)) => ok_json(stream, "{\"ok\":true}"),
            Some(Err(e)) => err_json(stream, &e),
            None => err_json(stream, "нет пути"),
        },
        "new" => {
            let name = q("name").unwrap_or_default();
            let name = name.trim();
            if name.is_empty() || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
                return err_json(stream, "недопустимое имя проекта");
            }
            let dir = q("dir").map(PathBuf::from).unwrap_or_else(default_projects_dir);
            let path = dir.join(name);
            if path.exists() && fs::read_dir(&path).map(|mut d| d.next().is_some()).unwrap_or(false) {
                return err_json(stream, "такая папка уже есть и она не пустая");
            }
            if let Err(e) = fs::create_dir_all(&dir) {
                return err_json(stream, &e.to_string());
            }
            match cmd_new(&path, q("template").as_deref().unwrap_or("demo")).and_then(|_| open_project(app, &path)) {
                Ok(_) => ok_json(stream, "{\"ok\":true}"),
                Err(e) => err_json(stream, &e),
            }
        }
        "forget" => {
            if let Some(p) = q("path") {
                let mut list = recent();
                list.retain(|x| x.display().to_string() != p);
                save_recent(&list);
            }
            ok_json(stream, "{\"ok\":true}")
        }
        "pick" => match pick_folder(q("title").as_deref().unwrap_or("Выберите папку")) {
            Some(p) => ok_json(stream, &format!("{{\"path\":{}}}", json_str(&p))),
            None => ok_json(stream, "{\"path\":null}"),
        },
        "reveal" => {
            if let Some(p) = q("path") {
                reveal(Path::new(&p));
            }
            ok_json(stream, "{\"ok\":true}")
        }
        _ => respond(stream, 404, "text/plain", b"not found"),
    }
}

fn pick_folder(title: &str) -> Option<String> {
    #[cfg(windows)]
    {
        return win_dialog::pick_folder(title);
    }
    #[cfg(not(windows))]
    {
        let out = Command::new("zenity").args(["--file-selection", "--directory", "--title", title]).output().ok()?;
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if s.is_empty() { None } else { Some(s) }
    }
}

/// Native Windows "pick folder" dialog (IFileOpenDialog), owned by the app window so it opens on top.
#[cfg(windows)]
mod win_dialog {
    use std::ffi::c_void;
    type HRESULT = i32;
    type HWND = *mut c_void;
    #[repr(C)]
    struct GUID(u32, u16, u16, [u8; 8]);
    const CLSID_FILE_OPEN_DIALOG: GUID = GUID(0xDC1C5A9C, 0xE88A, 0x4DDE, [0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7]);
    const IID_IFILE_OPEN_DIALOG: GUID = GUID(0xD57C7288, 0xD4AD, 0x4768, [0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60]);
    const FOS_PICKFOLDERS: u32 = 0x20;
    const FOS_FORCEFILESYSTEM: u32 = 0x40;
    const SIGDN_FILESYSPATH: u32 = 0x8005_8000;

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(reserved: *mut c_void, coinit: u32) -> HRESULT;
        fn CoUninitialize();
        fn CoCreateInstance(clsid: *const GUID, outer: *mut c_void, ctx: u32, iid: *const GUID, out: *mut *mut c_void) -> HRESULT;
        fn CoTaskMemFree(p: *mut c_void);
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> HWND;
        fn GetWindowThreadProcessId(hwnd: HWND, pid: *mut u32) -> u32;
        fn AttachThreadInput(a: u32, b: u32, attach: i32) -> i32;
        fn SetForegroundWindow(hwnd: HWND) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
    }

    // COM vtable access: obj -> *vtbl -> [fn ptrs]
    unsafe fn vfn(obj: *mut c_void, idx: usize) -> *const c_void {
        let vtbl = *(obj as *const *const *const c_void);
        *vtbl.add(idx)
    }
    unsafe fn release(obj: *mut c_void) {
        let f: extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(vfn(obj, 2));
        f(obj);
    }
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn pick_folder(title: &str) -> Option<String> {
        unsafe {
            let inited = CoInitializeEx(std::ptr::null_mut(), 0x2 /* APARTMENTTHREADED */) >= 0;
            let res = run(title);
            if inited {
                CoUninitialize();
            }
            res
        }
    }

    unsafe fn run(title: &str) -> Option<String> {
        let mut dlg: *mut c_void = std::ptr::null_mut();
        if CoCreateInstance(&CLSID_FILE_OPEN_DIALOG, std::ptr::null_mut(), 0x1 /* INPROC */, &IID_IFILE_OPEN_DIALOG, &mut dlg) < 0 || dlg.is_null() {
            return None;
        }
        // IFileDialog: 9 SetOptions, 10 GetOptions, 17 SetTitle, 20 GetResult; IModalWindow: 3 Show
        let get_opts: extern "system" fn(*mut c_void, *mut u32) -> HRESULT = std::mem::transmute(vfn(dlg, 10));
        let set_opts: extern "system" fn(*mut c_void, u32) -> HRESULT = std::mem::transmute(vfn(dlg, 9));
        let set_title: extern "system" fn(*mut c_void, *const u16) -> HRESULT = std::mem::transmute(vfn(dlg, 17));
        let show: extern "system" fn(*mut c_void, HWND) -> HRESULT = std::mem::transmute(vfn(dlg, 3));
        let get_result: extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT = std::mem::transmute(vfn(dlg, 20));
        let mut opts = 0u32;
        get_opts(dlg, &mut opts);
        set_opts(dlg, opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM);
        let t = wide(title);
        set_title(dlg, t.as_ptr());

        // The app window (Edge) is in the foreground: make it the owner and share its input queue,
        // so the dialog opens on top of it and gets focus.
        let owner = GetForegroundWindow();
        let me = GetCurrentThreadId();
        let fg_thread = if owner.is_null() { 0 } else { GetWindowThreadProcessId(owner, std::ptr::null_mut()) };
        let attached = fg_thread != 0 && fg_thread != me && AttachThreadInput(me, fg_thread, 1) != 0;
        let hr = show(dlg, owner);
        if attached {
            AttachThreadInput(me, fg_thread, 0);
        }
        if !owner.is_null() {
            SetForegroundWindow(owner);
        }
        let mut out = None;
        if hr >= 0 {
            let mut item: *mut c_void = std::ptr::null_mut();
            if get_result(dlg, &mut item) >= 0 && !item.is_null() {
                // IShellItem: 5 GetDisplayName
                let get_name: extern "system" fn(*mut c_void, u32, *mut *mut u16) -> HRESULT = std::mem::transmute(vfn(item, 5));
                let mut p: *mut u16 = std::ptr::null_mut();
                if get_name(item, SIGDN_FILESYSPATH, &mut p) >= 0 && !p.is_null() {
                    let mut n = 0;
                    while *p.add(n) != 0 {
                        n += 1;
                    }
                    out = Some(String::from_utf16_lossy(std::slice::from_raw_parts(p, n)));
                    CoTaskMemFree(p as *mut c_void);
                }
                release(item);
            }
        }
        release(dlg);
        out
    }
}

fn reveal(p: &Path) {
    if cfg!(windows) {
        let _ = Command::new("explorer").arg(p).spawn();
    } else if std::env::var("WSL_DISTRO_NAME").is_ok() {
        let _ = Command::new("explorer.exe").arg(".").current_dir(p).spawn();
    } else {
        let _ = Command::new("xdg-open").arg(p).spawn();
    }
}

/// Browser executable able to run in --app mode.
fn app_browser() -> Option<PathBuf> {
    let mut c = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(var) {
            let base = PathBuf::from(base);
            c.push(base.join("Microsoft/Edge/Application/msedge.exe"));
            c.push(base.join("Google/Chrome/Application/chrome.exe"));
        }
    }
    c.into_iter().find(|p| p.exists())
}

/// Return true for a managed app window. Its launcher can exit before the window opens.
fn open_window(url: &str) -> bool {
    if let Some(b) = app_browser() {
        let profile = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(config_dir).join("Iskra").join("Window");
        if Command::new(b)
            .arg(format!("--app={url}"))
            .arg(format!("--user-data-dir={}", profile.display()))
            .args(["--no-first-run", "--no-default-browser-check", "--window-size=1500,920", "--disable-features=Translate"])
            .spawn()
            .is_ok()
        {
            return true;
        }
    }
    if std::env::var("WSL_DISTRO_NAME").is_ok() {
        let edge = "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
        if Path::new(edge).exists() {
            let _ = Command::new(edge).arg(format!("--app={url}")).spawn();
            return false;
        }
    }
    open_browser(url);
    false
}

fn other_instance(port: u16) -> bool {
    let Ok(mut s) = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300)) else { return false };
    let _ = s.set_read_timeout(Some(Duration::from_millis(800)));
    let _ = write!(s, "GET /api/hub/state?opening={} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n", std::env::consts::OS);
    let mut buf = String::new();
    let _ = s.read_to_string(&mut buf);
    // only reuse an instance of the same platform (a WSL server on the same port must not hijack the Windows app)
    buf.contains(&format!("\"app\":\"iskra\",\"os\":\"{}\"", std::env::consts::OS)) && buf.contains("\"hub\":true")
}

pub fn run_app() -> Result<(), String> {
    let mut listener = None;
    let mut port = PORT;
    for _ in 0..10 {
        if other_instance(port) {
            // already running: just open another window of it
            let url = format!("http://127.0.0.1:{port}/");
            open_window(&url);
            return Ok(());
        }
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(l) => {
                listener = Some(l);
                break;
            }
            Err(_) => port += 1,
        }
    }
    let listener = listener.ok_or("не удалось занять порт")?;
    let no_window = std::env::args().any(|a| a == "--no-window");
    let app = Arc::new(App { root: Mutex::new(None), hub: true, preview: Mutex::new(None), windows: (!no_window).then(WindowSessions::new) });
    let url = format!("http://127.0.0.1:{port}/");
    println!("Iskra {VERSION} — {url}");
    let srv = app.clone();
    std::thread::spawn(move || serve(listener, srv));
    if let Some(windows) = &app.windows {
        if open_window(&url) {
            windows.wait_for_close();
            return Ok(());
        }
    }
    println!("Ctrl+C — закрыть");
    loop {
        std::thread::park();
    }
}
