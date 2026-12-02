use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShellProfile {
    pub id: String,
    pub label: String,
    pub badge: String,
    pub available: bool,
    pub path: Option<String>,
    pub detail: Option<String>,
    pub hint: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProfileCatalog {
    pub profiles: Vec<ShellProfile>,
    pub windows_terminal: Option<String>,
}

pub fn is_valid_wsl_distro(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name != "docker-desktop-data"
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub fn decode_wsl_list_output(raw: &[u8]) -> Vec<String> {
    let text = if raw.starts_with(&[0xff, 0xfe]) {
        let pairs: Vec<u16> = raw[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&pairs)
    } else if raw.len() >= 2 && raw.len() % 2 == 0 && raw[1] == 0 {
        let pairs: Vec<u16> = raw
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        String::from_utf16_lossy(&pairs)
    } else {
        String::from_utf8_lossy(raw).into_owned()
    };

    let mut out = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim().trim_matches('\u{feff}');
        if is_valid_wsl_distro(trimmed) && !out.iter().any(|existing| existing == trimmed) {
            out.push(trimmed.to_string());
            if out.len() >= 12 {
                break;
            }
        }
    }
    out
}

fn find_on_path(binary: &str) -> Option<PathBuf> {
    let path_var = env::var_os("PATH")?;
    env::split_paths(&path_var)
        .map(|dir| dir.join(binary))
        .find(|candidate| candidate.is_file())
}

#[cfg(windows)]
fn read_registry_sz(hkey_root: isize, subkey: &str, value_name: &str) -> Option<String> {
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt, ptr};
    use windows_sys::Win32::{
        Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS, HKEY},
        System::Registry::{
            RegCloseKey, RegOpenKeyExW, RegQueryValueExW, KEY_READ, REG_SZ, REG_VALUE_TYPE,
        },
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    struct KeyGuard(HKEY);
    impl Drop for KeyGuard {
        fn drop(&mut self) {
            unsafe {
                RegCloseKey(self.0);
            }
        }
    }

    unsafe {
        let subkey_w = to_wide(subkey);
        let value_w = to_wide(value_name);
        let mut hkey: HKEY = ptr::null_mut();
        if RegOpenKeyExW(
            hkey_root as HKEY,
            subkey_w.as_ptr(),
            0,
            KEY_READ,
            &mut hkey,
        ) != ERROR_SUCCESS
        {
            return None;
        }
        let _guard = KeyGuard(hkey);
        let mut kind: REG_VALUE_TYPE = 0;
        let mut byte_len: u32 = 0;
        let status = RegQueryValueExW(
            hkey,
            value_w.as_ptr(),
            ptr::null(),
            &mut kind,
            ptr::null_mut(),
            &mut byte_len,
        );
        if (status != ERROR_SUCCESS && status != ERROR_MORE_DATA) || kind != REG_SZ || byte_len == 0
        {
            return None;
        }
        let mut buf = vec![0u16; (byte_len as usize).div_ceil(2)];
        if RegQueryValueExW(
            hkey,
            value_w.as_ptr(),
            ptr::null(),
            ptr::null_mut(),
            buf.as_mut_ptr() as *mut u8,
            &mut byte_len,
        ) != ERROR_SUCCESS
        {
            return None;
        }
        while buf.last() == Some(&0) {
            buf.pop();
        }
        let text = String::from_utf16_lossy(&buf);
        if text.is_empty() {
            None
        } else {
            Some(text)
        }
    }
}

#[cfg(not(windows))]
fn read_registry_sz(_hkey_root: isize, _subkey: &str, _value_name: &str) -> Option<String> {
    None
}

fn find_pwsh() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(pf) = env::var_os("ProgramFiles") {
        let pf = PathBuf::from(pf);
        candidates.push(pf.join(r"PowerShell\7\pwsh.exe"));
        candidates.push(pf.join(r"PowerShell\7-preview\pwsh.exe"));
    }
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        let local = PathBuf::from(local);
        candidates.push(local.join(r"Microsoft\PowerShell\7\pwsh.exe"));
        candidates.push(local.join(r"Microsoft\WindowsApps\pwsh.exe"));
    }
    if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
        return Some(found);
    }
    // Only search PATH when ProgramFiles wasn't intentionally isolated in tests.
    if env::var_os("ONBOARDER_DISABLE_PATH_SHELL_LOOKUP").is_none() {
        return find_on_path("pwsh.exe");
    }
    None
}

fn find_windows_powershell(system_root: &Path) -> PathBuf {
    system_root.join(r"System32\WindowsPowerShell\v1.0\powershell.exe")
}

fn find_cmd(system_root: &Path) -> PathBuf {
    system_root.join(r"System32\cmd.exe")
}

pub fn find_git_bash() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(pf) = env::var_os("ProgramFiles") {
        candidates.push(PathBuf::from(pf).join(r"Git\bin\bash.exe"));
    }
    if let Some(pf86) = env::var_os("ProgramFiles(x86)") {
        candidates.push(PathBuf::from(pf86).join(r"Git\bin\bash.exe"));
    }
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local).join(r"Programs\Git\bin\bash.exe"));
    }
    if let Some(found) = candidates.into_iter().find(|p| p.is_file()) {
        return Some(found);
    }
    #[cfg(windows)]
    if env::var_os("ONBOARDER_DISABLE_PATH_SHELL_LOOKUP").is_none() {
        use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        for root in [HKEY_LOCAL_MACHINE as isize, HKEY_CURRENT_USER as isize] {
            if let Some(install) = read_registry_sz(root, r"SOFTWARE\GitForWindows", "InstallPath") {
                let candidate = PathBuf::from(install).join(r"bin\bash.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    let _ = read_registry_sz(0, "", "");
    None
}

pub fn find_vs_devshell() -> Option<PathBuf> {
    let pf86 = env::var_os("ProgramFiles(x86)")?;
    let vswhere = PathBuf::from(pf86).join(r"Microsoft Visual Studio\Installer\vswhere.exe");
    if !vswhere.is_file() {
        return None;
    }
    let output = Command::new(vswhere)
        .args(["-latest", "-products", "*", "-property", "installationPath"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let install = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if install.is_empty() {
        return None;
    }
    let script = PathBuf::from(install).join(r"Common7\Tools\Launch-VsDevShell.ps1");
    script.is_file().then_some(script)
}

pub fn find_windows_terminal() -> Option<PathBuf> {
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        let candidate = PathBuf::from(local).join(r"Microsoft\WindowsApps\wt.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    find_on_path("wt.exe")
}

fn discover_wsl_distros(system_root: &Path) -> Vec<String> {
    let wsl = system_root.join(r"System32\wsl.exe");
    if !wsl.is_file() {
        return Vec::new();
    }
    let output = match Command::new(wsl)
        .env("WSL_UTF8", "1")
        .args(["-l", "-q"])
        .output()
    {
        Ok(out) if out.status.success() => out,
        _ => return Vec::new(),
    };
    decode_wsl_list_output(&output.stdout)
}

pub fn discover_profiles() -> ProfileCatalog {
    let system_root = PathBuf::from(env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()));
    let pwsh = find_pwsh();
    let winps = find_windows_powershell(&system_root);
    let cmd = find_cmd(&system_root);
    let bash = find_git_bash();
    let devshell = find_vs_devshell();
    let wsl_distros = discover_wsl_distros(&system_root);
    let windows_terminal = find_windows_terminal().map(|p| p.to_string_lossy().into_owned());

    let mut profiles = Vec::new();

    if let Some(pwsh_path) = &pwsh {
        profiles.push(ShellProfile {
            id: "powershell".into(),
            label: "PowerShell".into(),
            badge: "PS".into(),
            available: true,
            path: Some(pwsh_path.to_string_lossy().into_owned()),
            detail: Some("PowerShell 7".into()),
            hint: None,
        });
        if winps.is_file() {
            profiles.push(ShellProfile {
                id: "winps".into(),
                label: "Windows PowerShell".into(),
                badge: "PS".into(),
                available: true,
                path: Some(winps.to_string_lossy().into_owned()),
                detail: Some("Windows PowerShell 5.1".into()),
                hint: None,
            });
        }
    } else {
        profiles.push(ShellProfile {
            id: "powershell".into(),
            label: "PowerShell".into(),
            badge: "PS".into(),
            available: winps.is_file(),
            path: winps.is_file().then(|| winps.to_string_lossy().into_owned()),
            detail: Some("Windows PowerShell 5.1".into()),
            hint: (!winps.is_file()).then(|| "Windows PowerShell was not found.".into()),
        });
    }

    profiles.push(ShellProfile {
        id: "cmd".into(),
        label: "Command Prompt".into(),
        badge: "CMD".into(),
        available: cmd.is_file(),
        path: cmd.is_file().then(|| cmd.to_string_lossy().into_owned()),
        detail: Some("cmd.exe".into()),
        hint: (!cmd.is_file()).then(|| "Command Prompt was not found.".into()),
    });

    profiles.push(ShellProfile {
        id: "bash".into(),
        label: "Git Bash".into(),
        badge: "Bash".into(),
        available: bash.is_some(),
        path: bash.as_ref().map(|p| p.to_string_lossy().into_owned()),
        detail: Some("Git for Windows".into()),
        hint: bash
            .is_none()
            .then(|| "Install Git for Windows (git-scm.com) to enable Git Bash.".into()),
    });

    if let Some(script) = devshell {
        let host = pwsh.as_ref().unwrap_or(&winps);
        if host.is_file() {
            profiles.push(ShellProfile {
                id: "devps".into(),
                label: "Developer PowerShell".into(),
                badge: "VS".into(),
                available: true,
                path: Some(script.to_string_lossy().into_owned()),
                detail: Some("Visual Studio Build Tools".into()),
                hint: None,
            });
        }
    }

    for distro in wsl_distros {
        profiles.push(ShellProfile {
            id: format!("wsl:{distro}"),
            label: format!("WSL · {distro}"),
            badge: "WSL".into(),
            available: true,
            path: Some(system_root.join(r"System32\wsl.exe").to_string_lossy().into_owned()),
            detail: Some(format!("Linux ({distro})")),
            hint: None,
        });
    }

    ProfileCatalog {
        profiles,
        windows_terminal,
    }
}

pub fn resolve_shell_executable(
    profile: &str,
    workspace: &Path,
) -> Result<(PathBuf, Vec<String>, bool), String> {
    let system_root = PathBuf::from(env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()));
    match profile {
        "shell" | "powershell" | "pwsh" => {
            if profile != "winps" {
                if let Some(pwsh) = find_pwsh() {
                    return Ok((pwsh, vec!["-NoLogo".into()], false));
                }
            }
            let winps = find_windows_powershell(&system_root);
            if winps.is_file() {
                return Ok((winps, vec!["-NoLogo".into()], false));
            }
            Err("PowerShell was not found on this machine.".into())
        }
        "winps" => {
            let winps = find_windows_powershell(&system_root);
            if winps.is_file() {
                Ok((winps, vec!["-NoLogo".into()], false))
            } else {
                Err("Windows PowerShell was not found.".into())
            }
        }
        "cmd" => {
            let cmd = find_cmd(&system_root);
            if cmd.is_file() {
                Ok((cmd, vec!["/D".into()], false))
            } else {
                Err("Command Prompt (cmd.exe) was not found.".into())
            }
        }
        "bash" => {
            let bash = find_git_bash().ok_or_else(|| {
                "Git Bash was not found. Install Git for Windows to use this profile.".to_string()
            })?;
            Ok((bash, vec!["--login".into(), "-i".into()], true))
        }
        "devps" => {
            let script = find_vs_devshell()
                .ok_or_else(|| "Visual Studio Developer PowerShell was not found.".to_string())?;
            let host = find_pwsh().unwrap_or_else(|| find_windows_powershell(&system_root));
            Ok((
                host,
                vec![
                    "-NoLogo".into(),
                    "-NoExit".into(),
                    "-File".into(),
                    script.to_string_lossy().into_owned(),
                    "-SkipAutomaticLocation".into(),
                ],
                false,
            ))
        }
        "chat" => {
            let current = env::current_dir().map_err(|e| e.to_string())?;
            Ok((
                workspace.join(r"node\node.exe"),
                vec![
                    workspace
                        .join(r"core\bin\onboarder.js")
                        .to_string_lossy()
                        .into_owned(),
                    "chat".into(),
                    current.to_string_lossy().into_owned(),
                ],
                false,
            ))
        }
        other if other.starts_with("wsl:") => {
            let distro = &other[4..];
            if !is_valid_wsl_distro(distro) {
                return Err("Invalid WSL distribution name.".into());
            }
            let wsl = system_root.join(r"System32\wsl.exe");
            if !wsl.is_file() {
                return Err("WSL is not installed on this machine.".into());
            }
            let current = env::current_dir().map_err(|e| e.to_string())?;
            Ok((
                wsl,
                vec![
                    "-d".into(),
                    distro.to_string(),
                    "--cd".into(),
                    current.to_string_lossy().into_owned(),
                ],
                false,
            ))
        }
        _ => Err("Unknown terminal profile.".into()),
    }
}

fn escape_json(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn opt_json(value: &Option<String>) -> String {
    match value {
        Some(v) => escape_json(v),
        None => "null".into(),
    }
}

pub fn catalog_to_json(catalog: &ProfileCatalog) -> String {
    let mut items = Vec::with_capacity(catalog.profiles.len());
    for p in &catalog.profiles {
        items.push(format!(
            "{{\"id\":{},\"label\":{},\"badge\":{},\"available\":{},\"path\":{},\"detail\":{},\"hint\":{}}}",
            escape_json(&p.id),
            escape_json(&p.label),
            escape_json(&p.badge),
            p.available,
            opt_json(&p.path),
            opt_json(&p.detail),
            opt_json(&p.hint),
        ));
    }
    format!(
        "{{\"windowsTerminal\":{},\"profiles\":[{}]}}",
        opt_json(&catalog.windows_terminal),
        items.join(",")
    )
}

#[cfg(test)]
mod tests {
    use super::{
        catalog_to_json, decode_wsl_list_output, is_valid_wsl_distro, ProfileCatalog, ShellProfile,
    };

    #[test]
    fn decodes_utf16_and_utf8_wsl_lists() {
        let mut utf16 = vec![0xffu8, 0xfe];
        for ch in "Ubuntu-24.04\r\ndocker-desktop-data\r\nDebian\r\nUbuntu-24.04\r\n".encode_utf16()
        {
            utf16.extend_from_slice(&ch.to_le_bytes());
        }
        assert_eq!(
            decode_wsl_list_output(&utf16),
            vec!["Ubuntu-24.04", "Debian"]
        );

        let utf8 = b"\xef\xbb\xbfUbuntu\nArch\r\nbad distro name\n";
        assert_eq!(decode_wsl_list_output(utf8), vec!["Ubuntu", "Arch"]);
    }

    #[test]
    fn validates_wsl_distro_names_and_json_escaping() {
        assert!(is_valid_wsl_distro("Ubuntu-24.04"));
        assert!(!is_valid_wsl_distro(""));
        assert!(!is_valid_wsl_distro("Ubuntu; calc.exe"));
        assert!(!is_valid_wsl_distro("docker-desktop-data"));

        let catalog = ProfileCatalog {
            windows_terminal: Some(r"C:\Users\A\wt.exe".into()),
            profiles: vec![ShellProfile {
                id: "cmd".into(),
                label: "Command Prompt".into(),
                badge: "CMD".into(),
                available: true,
                path: Some(r#"C:\Windows\System32\cmd.exe"#.into()),
                detail: Some("cmd.exe".into()),
                hint: None,
            }],
        };
        let json = catalog_to_json(&catalog);
        assert!(json.contains(r#""windowsTerminal":"C:\\Users\\A\\wt.exe""#));
        assert!(json.contains(r#""id":"cmd""#));
        assert!(json.contains(r#""hint":null"#));
    }
}
