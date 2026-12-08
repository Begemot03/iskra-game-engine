// Project declarations shared by Monaco and the JavaScript language service in VS Code.
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::{fs, io, path::Path};

type Fields = BTreeMap<String, BTreeSet<String>>;

fn rows(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn name(value: &Value) -> Option<&str> {
    value.as_str().filter(|s| !s.is_empty())
}

fn entry(fields: &mut Fields, key: &str, ty: &str) {
    fields.entry(key.into()).or_default().insert(ty.into());
}

fn quoted(value: &str) -> String {
    Value::String(value.into()).to_string()
}

// Recognize a named default class without executing game code on the desktop.
// A dynamic default export can still declare the component name using "prop".
fn exported_class(source: &str) -> Option<String> {
    let mut chars = source.chars().peekable();
    let mut last = [String::new(), String::new(), String::new()];
    let mut classes = BTreeSet::new();
    let mut exported = None;
    while let Some(c) = chars.next() {
        if c.is_whitespace() { continue; }
        if c == '/' && chars.next_if_eq(&'/').is_some() {
            for ch in chars.by_ref() { if ch == '\n' { break; } }
            continue;
        }
        if c == '/' && chars.next_if_eq(&'*').is_some() {
            while let Some(ch) = chars.next() {
                if ch == '*' && chars.next_if_eq(&'/').is_some() { break; }
            }
            continue;
        }
        let word = c.is_alphabetic() || matches!(c, '_' | '$');
        let mut token = c.to_string();
        if word {
            while let Some(ch) = chars.next_if(|ch| ch.is_alphanumeric() || matches!(ch, '_' | '$')) { token.push(ch); }
        } else if matches!(c, '\'' | '"' | '`') {
            while let Some(ch) = chars.next() {
                if ch == '\\' { chars.next(); } else if ch == c { break; }
            }
        }
        if last == ["export", "default", "class"] {
            if token == "extends" || token == "{" { return Some("default".to_owned()); }
            return word.then_some(token);
        }
        if last[2] == "class" && word && token != "extends" { classes.insert(token.clone()); }
        if last[1] == "export" && last[2] == "default" && word { exported = Some(token.clone()); }
        last.rotate_left(1);
        last[2] = token;
    }
    exported.filter(|key| classes.contains(key))
}

fn object_type(object: &Value, root: &Path, class_names: &mut BTreeMap<String, Option<String>>, reserved: &Value) -> String {
    let base = match object["kind"].as_str() {
        Some("sprite") => "Sprite",
        Some("text") => "Text",
        Some("tiled") => "TiledBackground",
        Some("tilemap") => "Tilemap",
        Some("particles") => "Particles",
        Some("skeleton") => "Skeleton",
        _ => "Instance",
    };
    let mut ty: String = match name(&object["script"]) {
        Some(path) => format!(
            "IskraScriptType<typeof import({}), {base}>",
            quoted(&format!("../{path}"))
        ),
        None => base.into(),
    };
    let mut components = BTreeMap::new();
    for b in rows(&object["behaviors"]).iter().filter(|b| b["type"] == "script") {
        let Some(path) = name(&b["script"]) else { continue };
        let Some(file) = super::safe_path(root, path) else { continue };
        let prop = match name(&b["prop"]) {
            Some(key) => key.to_owned(),
            None => {
                let class = class_names.entry(path.to_owned()).or_insert_with(|| {
                    let source = fs::read_to_string(file).ok()?;
                    exported_class(&source)
                });
                let Some(class) = class.as_ref() else { continue };
                let mut chars = class.chars();
                let first = chars.next().unwrap();
                format!("{}{}", first.to_lowercase(), chars.as_str())
            }
        };
        let conflict = ["base", object["kind"].as_str().unwrap_or("sprite")].iter()
            .any(|key| rows(&reserved[*key]).iter().any(|v| v.as_str() == Some(&prop)));
        components.insert(if conflict { prop + "_" } else { prop }, path);
    }
    if !components.is_empty() {
        ty.push_str(" & { ");
        for (prop, path) in components {
            ty.push_str(&format!("{}: IskraScriptBehavior<typeof import({})>; ", quoted(&prop), quoted(&format!("../{path}"))));
        }
        ty.push('}');
    }
    ty
}

fn generate(project: &Value, root: &Path) -> String {
    let mut objects = Fields::new();
    let reserved: Value = serde_json::from_str(include_str!("../../editor/behavior-prototypes.json")).expect("behavior prototypes");
    let mut class_names = BTreeMap::new();
    let mut tags = Fields::new();
    let mut scenes = Fields::new();
    let mut sounds = Fields::new();
    let mut actions = Fields::new();
    for action in rows(&project["settings"]["inputActions"]) {
        if let Some(key) = name(&action["name"]) {
            entry(&mut actions, key, "true");
        }
    }
    let mut named = Fields::new();
    let mut refs = Fields::new();
    let mut messages = Fields::new();
    for object in rows(&project["objects"]) {
        let Some(key) = name(&object["name"]) else {
            continue;
        };
        entry(&mut objects, key, &object_type(object, root, &mut class_names, &reserved));
        let ty = format!("IskraObjects[{}]", quoted(key));
        for tag in rows(&object["tags"]).iter().filter_map(name) {
            entry(&mut tags, tag, &ty);
        }
        for slot in rows(&object["refSlots"]).iter().filter_map(name) {
            refs.entry(slot.into()).or_default();
        }
    }
    for scene in rows(&project["scenes"]) {
        if let Some(key) = name(&scene["name"]) {
            entry(&mut scenes, key, "true");
        }
        let instances = rows(&scene["instances"]);
        let mut targets = BTreeMap::new();
        for inst in instances {
            let Some(kind) = name(&inst["type"]).filter(|k| objects.contains_key(*k)) else {
                continue;
            };
            let ty = format!("IskraObjects[{}]", quoted(kind));
            if let Some(key) = name(&inst["name"]) {
                entry(&mut named, key, &ty);
            }
            if let Some(id) = name(&inst["refId"]) {
                targets.insert(id, ty);
            }
        }
        for inst in instances {
            if let Some(bindings) = inst["refs"].as_object() {
                for (slot, id) in bindings {
                    if let Some(ty) = name(id).and_then(|id| targets.get(id)) {
                        entry(&mut refs, slot, ty);
                    }
                }
            }
        }
    }
    for types in refs.values_mut() {
        if types.is_empty() {
            types.insert("Instance".into());
        }
        types.insert("null".into());
    }
    for sound in rows(&project["assets"]["sounds"]) {
        if let Some(key) = name(&sound["name"]) {
            entry(&mut sounds, key, "true");
        }
    }
    let catalog = &project["localization"];
    for dict in catalog["translations"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
    {
        for key in dict.as_object().into_iter().flat_map(|m| m.keys()) {
            entry(&mut messages, key, "string");
            if let Some((base, "zero" | "one" | "two" | "few" | "many" | "other")) =
                key.rsplit_once('.')
            {
                entry(&mut messages, base, "string");
            }
        }
    }
    for key in catalog["pluralKeys"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.keys())
    {
        entry(&mut messages, key, "string");
    }
    let mut templates = Fields::new();
    for template in rows(&project["templates"]) {
        if let Some(key) = name(&template["name"]) { entry(&mut templates, key, "true"); }
    }
    let mut out = String::from("// Искра — создано автоматически из проекта.\n");
    for (interface, fields) in [
        ("IskraObjects", objects),
        ("IskraTags", tags),
        ("IskraScenes", scenes),
        ("IskraTemplates", templates),
        ("IskraSounds", sounds),
        ("IskraInputActions", actions),
        ("IskraNamed", named),
        ("IskraRefs", refs),
        ("IskraTranslationKeys", messages),
    ] {
        out.push_str(&format!("interface {interface} {{\n"));
        for (key, types) in fields {
            let ty = types.into_iter().collect::<Vec<_>>().join(" | ");
            out.push_str(&format!("  {}: {ty};\n", quoted(&key)));
        }
        out.push_str("}\n");
    }
    out
}

pub fn update(root: &Path) -> io::Result<()> {
    // Always derive from the latest saved project when requests overlap.
    static WRITER: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _writer = WRITER.lock().unwrap_or_else(|e| e.into_inner());
    let project = serde_json::from_slice(&fs::read(root.join("project.json"))?)?;
    let text = generate(&project, root);
    let path = root.join("types/iskra-project.d.ts");
    if fs::read(&path).ok().as_deref() != Some(text.as_bytes()) {
        fs::create_dir_all(path.parent().unwrap())?;
        super::atomic_write(&path, text.as_bytes())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn renaming_a_behavior_class_updates_the_object_type() {
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("iskra-typings-{}-{stamp}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::create_dir(root.join("scripts")).unwrap();
        fs::write(root.join("project.json"), r#"{
          "objects": [{"name":"Enemy","kind":"sprite","behaviors":[{"type":"script","script":"scripts/component.js"}]}]
        }"#).unwrap();
        let script = root.join("scripts/component.js");
        let declarations = root.join("types/iskra-project.d.ts");
        let source = "export default class Health extends Behavior { damage(amount) {} }";
        let component_type = r#"IskraScriptBehavior<typeof import("../scripts/component.js")>"#;

        fs::write(&script, source).unwrap();
        update(&root).unwrap();
        let before = fs::read_to_string(&declarations).unwrap();
        assert!(before.contains(&format!(r#""Enemy": Sprite & {{ "health": {component_type};"#)), "{before}");

        fs::write(&script, source.replace("class Health", "class Vitality")).unwrap();
        update(&root).unwrap();
        let after = fs::read_to_string(&declarations).unwrap();
        assert!(after.contains(&format!(r#""Enemy": Sprite & {{ "vitality": {component_type};"#)), "{after}");
        assert!(!after.contains(r#""health":"#), "{after}");
        fs::remove_dir_all(root).unwrap();
    }
}
