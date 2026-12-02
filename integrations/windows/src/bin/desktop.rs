#![windows_subsystem = "windows"]

use onboarder_windows::{paths::normalize_visible_path, sha256::sha256_file};
use std::{
    env,
    ffi::OsString,
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::CloseHandle,
    System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
    UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR},
};

struct UpdateArgs {
    installer: PathBuf,
    expected_sha256: String,
    install_dir: PathBuf,
    wait_pid: Option<u32>,
}

fn strip_node_env(command: &mut Command) {
    for key in ["ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "NODE_PATH"] {
        command.env_remove(key);
    }
}

fn parse_update_args() -> io::Result<Option<UpdateArgs>> {
    let mut installer: Option<PathBuf> = None;
    let mut expected_sha256: Option<String> = None;
    let mut install_dir: Option<PathBuf> = None;
    let mut wait_pid: Option<u32> = None;

    for arg in env::args_os().skip(1) {
        let s = arg.to_string_lossy();
        if let Some(v) = s.strip_prefix("--apply-update=") {
            installer = Some(PathBuf::from(v));
        } else if let Some(v) = s.strip_prefix("--expected-sha256=") {
            expected_sha256 = Some(v.to_string());
        } else if let Some(v) = s.strip_prefix("--install-dir=") {
            install_dir = Some(PathBuf::from(v));
        } else if let Some(v) = s.strip_prefix("--wait-pid=") {
            wait_pid = Some(
                v.parse::<u32>()
                    .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "Invalid wait PID"))?,
            );
        }
    }

    let Some(installer_path) = installer else {
        return Ok(None);
    };
    let sha = expected_sha256
        .filter(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                "Missing or invalid expected SHA-256 digest.",
            )
        })?;
    let dir = install_dir.ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "Missing target directory.")
    })?;
    Ok(Some(UpdateArgs {
        installer: installer_path,
        expected_sha256: sha.to_ascii_lowercase(),
        install_dir: dir,
        wait_pid,
    }))
}

fn wait_for_parent(pid: u32) {
    unsafe {
        let handle = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        if !handle.is_null() {
            WaitForSingleObject(handle, 25_000);
            CloseHandle(handle);
        }
    }
    thread::sleep(Duration::from_millis(300));
}

fn verify_pe_header(path: &Path) -> io::Result<()> {
    let mut file = File::open(path)?;
    let mut magic = [0u8; 2];
    file.read_exact(&mut magic)?;
    if &magic != b"MZ" {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Installer is not a valid Windows executable.",
        ));
    }
    Ok(())
}

fn apply_update(args: UpdateArgs) -> io::Result<i32> {
    if let Some(pid) = args.wait_pid {
        wait_for_parent(pid);
    }
    if !args.installer.is_file() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "Staged update installer was not found.",
        ));
    }
    verify_pe_header(&args.installer)?;
    let actual_sha = sha256_file(&args.installer)?;
    if actual_sha != args.expected_sha256 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Staged update failed integrity verification.",
        ));
    }

    let mut dir_arg = OsString::from("/DIR=");
    dir_arg.push(&args.install_dir);

    let status = Command::new(&args.installer)
        .args([
            OsString::from("/VERYSILENT"),
            OsString::from("/SUPPRESSMSGBOXES"),
            OsString::from("/NORESTART"),
            OsString::from("/CLOSEAPPLICATIONS"),
            OsString::from("/SP-"),
            dir_arg,
        ])
        .status()?;

    if !status.success() {
        let code = status.code().unwrap_or(1);
        return Err(io::Error::other(format!(
            "Installer exited with status {code}. Your previous version remains intact; run {} manually if needed.",
            args.installer.display()
        )));
    }

    let _ = fs::remove_file(&args.installer);
    let relaunch_exe = args.install_dir.join("Onboarder.exe");
    if relaunch_exe.is_file() {
        let mut relaunch = Command::new(relaunch_exe);
        strip_node_env(&mut relaunch);
        relaunch.stdin(Stdio::null());
        relaunch.stdout(Stdio::null());
        relaunch.stderr(Stdio::null());
        let _ = relaunch.spawn();
    }
    Ok(0)
}

fn launch_desktop() -> io::Result<i32> {
    let executable = env::current_exe()?;
    let renderer = executable.with_file_name("runtime").join("Onboarder.exe");
    let mut command = Command::new(renderer);
    if let Some(project) = env::args_os().nth(1) {
        let s = project.to_string_lossy();
        if !s.starts_with("--") {
            // A path supplied by Explorer is data, including when it starts with a dash.
            let path = fs::canonicalize(project)?;
            if !path.is_dir() {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    "Choose a project folder.",
                ));
            }
            let mut argument = OsString::from("--project=");
            argument.push(normalize_visible_path(&path));
            command.arg(argument);
        } else if s.starts_with("--project=") {
            command.arg(project);
        }
    }
    strip_node_env(&mut command);

    let mut child = command.spawn()?;
    // Stay alive briefly only to catch immediate launch failures or single-instance
    // handoffs; once the Electron UI is running, exit so zero idle launcher remains.
    let deadline = Instant::now() + Duration::from_millis(1200);
    while Instant::now() < deadline {
        if let Some(status) = child.try_wait()? {
            return Ok(status.code().unwrap_or(1));
        }
        thread::sleep(Duration::from_millis(25));
    }
    Ok(0)
}

fn main() {
    let result = match parse_update_args() {
        Ok(Some(args)) => apply_update(args),
        Ok(None) => launch_desktop(),
        Err(err) => Err(err),
    };
    let code = result.unwrap_or_else(|error| {
        let message: Vec<u16> = format!("Onboarder could not open. {error}\0")
            .encode_utf16()
            .collect();
        let title: Vec<u16> = "Onboarder\0".encode_utf16().collect();
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                message.as_ptr(),
                title.as_ptr(),
                MB_ICONERROR,
            );
        }
        1
    });
    std::process::exit(code);
}
