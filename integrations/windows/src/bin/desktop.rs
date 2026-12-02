#![windows_subsystem = "windows"]

use std::{env, io, process::Command};
use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};

fn launch() -> io::Result<i32> {
    let executable = env::current_exe()?;
    let renderer = executable.with_file_name("runtime").join("Onboarder.exe");
    let mut command = Command::new(renderer);
    if let Some(project) = env::args_os().nth(1) {
        // A path supplied by Explorer is data, including when it starts with a dash.
        let path = std::fs::canonicalize(project)?;
        if !path.is_dir() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "Choose a project folder."));
        }
        let mut argument = std::ffi::OsString::from("--project=");
        // Keep ordinary drive and UNC paths in the renderer and its recent-project list.
        let visible = path.to_string_lossy();
        if let Some(network) = visible.strip_prefix(r"\\?\UNC\") {
            argument.push(format!(r"\\{network}"));
        } else {
            argument.push(visible.strip_prefix(r"\\?\").unwrap_or(&visible));
        }
        command.arg(argument);
    }
    for key in ["ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "NODE_PATH"] {
        command.env_remove(key);
    }
    Ok(command.status()?.code().unwrap_or(1))
}

fn main() {
    let code = launch().unwrap_or_else(|error| {
        let message: Vec<u16> = format!("Onboarder could not open. {error}\0").encode_utf16().collect();
        let title: Vec<u16> = "Onboarder\0".encode_utf16().collect();
        unsafe { MessageBoxW(std::ptr::null_mut(), message.as_ptr(), title.as_ptr(), MB_ICONERROR); }
        1
    });
    std::process::exit(code);
}
