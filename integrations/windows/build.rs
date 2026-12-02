use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

fn read_version_json(manifest_dir: &Path) -> String {
    let raw = fs::read_to_string(manifest_dir.join("version.json"))
        .expect("Failed to read integrations/windows/version.json");
    let key = "\"version\":";
    let idx = raw.find(key).expect("version.json missing version field");
    let rest = raw[idx + key.len()..].trim_start();
    let quote = rest.strip_prefix('"').expect("version must be a string");
    let end = quote.find('"').expect("unterminated version string");
    quote[..end].to_string()
}

fn parse_rc_version(version: &str) -> (u16, u16, u16, u16) {
    let core = version.split('-').next().unwrap_or(version);
    let mut parts = core.split('.').map(|s| s.parse::<u16>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        0,
    )
}

fn find_rc_exe() -> Option<PathBuf> {
    if let Ok(path) = env::var("PATH") {
        for dir in env::split_paths(&path) {
            let candidate = dir.join("rc.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    let host_arch = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x64"
    };
    for var in ["WindowsSdkVerBinPath", "WindowsSdkDir"] {
        if let Ok(root) = env::var(var) {
            for candidate in [
                PathBuf::from(&root).join(host_arch).join("rc.exe"),
                PathBuf::from(&root)
                    .join("bin")
                    .join(host_arch)
                    .join("rc.exe"),
            ] {
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    let pf86 = env::var_os("ProgramFiles(x86)")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)"));
    let bin_root = pf86.join(r"Windows Kits\10\bin");
    let mut versions: Vec<PathBuf> = fs::read_dir(bin_root)
        .ok()?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| p.join(host_arch).join("rc.exe").is_file())
        .collect();
    versions.sort();
    versions.pop().map(|p| p.join(host_arch).join("rc.exe"))
}

fn escape_rc_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "\\\\")
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    println!("cargo:rerun-if-changed=version.json");
    println!("cargo:rerun-if-changed=onboarder.ico");
    println!("cargo:rerun-if-changed=resources/app.manifest");

    let json_version = read_version_json(&manifest_dir);
    let cargo_version = env::var("CARGO_PKG_VERSION").unwrap();
    assert_eq!(
        json_version, cargo_version,
        "Cargo.toml version ({cargo_version}) must match version.json ({json_version})"
    );

    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let target_env = env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if target_os != "windows" || target_env != "msvc" {
        return;
    }

    let rc = find_rc_exe().expect("Windows SDK rc.exe was not found on PATH or in Windows Kits");
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());
    let (maj, min, pat, rev) = parse_rc_version(&cargo_version);
    let ico = escape_rc_path(&manifest_dir.join("onboarder.ico"));
    let manifest = escape_rc_path(&manifest_dir.join("resources/app.manifest"));

    let binaries = [
        ("desktop", "Onboarder", "Onboarder.exe"),
        ("onboarder", "Onboarder Command Line", "onboarder.exe"),
        ("terminal", "Onboarder Terminal Worker", "terminal.exe"),
        ("onboarder-web", "Onboarder Web Server", "onboarder-web.exe"),
    ];

    for (bin, desc, orig) in binaries {
        let rc_path = out_dir.join(format!("{bin}.rc"));
        let res_path = out_dir.join(format!("{bin}.res"));
        let content = format!(
            concat!(
                "1 ICON \"{ico}\"\n",
                "1 24 \"{manifest}\"\n",
                "1 VERSIONINFO\n",
                "FILEVERSION {maj},{min},{pat},{rev}\n",
                "PRODUCTVERSION {maj},{min},{pat},{rev}\n",
                "FILEFLAGSMASK 0x3fL\n",
                "FILEFLAGS 0x0L\n",
                "FILEOS 0x40004L\n",
                "FILETYPE 0x1L\n",
                "FILESUBTYPE 0x0L\n",
                "BEGIN\n",
                "  BLOCK \"StringFileInfo\"\n",
                "  BEGIN\n",
                "    BLOCK \"040904B0\"\n",
                "    BEGIN\n",
                "      VALUE \"CompanyName\", \"Amit Pandey\\0\"\n",
                "      VALUE \"FileDescription\", \"{desc}\\0\"\n",
                "      VALUE \"FileVersion\", \"{cargo_version}\\0\"\n",
                "      VALUE \"InternalName\", \"{bin}\\0\"\n",
                "      VALUE \"LegalCopyright\", \"MIT License - Amit Pandey\\0\"\n",
                "      VALUE \"OriginalFilename\", \"{orig}\\0\"\n",
                "      VALUE \"ProductName\", \"Onboarder\\0\"\n",
                "      VALUE \"ProductVersion\", \"{cargo_version}\\0\"\n",
                "    END\n",
                "  END\n",
                "  BLOCK \"VarFileInfo\"\n",
                "  BEGIN\n",
                "    VALUE \"Translation\", 0x0409, 1200\n",
                "  END\n",
                "END\n"
            ),
            ico = ico,
            manifest = manifest,
            maj = maj,
            min = min,
            pat = pat,
            rev = rev,
            desc = desc,
            cargo_version = cargo_version,
            bin = bin,
            orig = orig,
        );
        fs::write(&rc_path, content).expect("Failed to write .rc resource script");
        let status = Command::new(&rc)
            .args(["/nologo", "/fo"])
            .arg(&res_path)
            .arg(&rc_path)
            .status()
            .expect("Failed to execute rc.exe");
        assert!(status.success(), "rc.exe failed for {bin}");
        println!("cargo:rustc-link-arg-bin={bin}={}", res_path.display());
    }
}
