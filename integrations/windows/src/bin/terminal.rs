// One worker per terminal tab. Stdout is raw terminal output. Stdin carries
// framed write/resize messages so UTF-8 and terminal control bytes stay intact.
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::{env, error::Error, fs::File, io::{self, Read, Write}, os::windows::io::FromRawHandle, path::PathBuf, thread};
use windows_sys::Win32::System::{JobObjects::*, Threading::GetCurrentProcess};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

fn own_process_tree() -> io::Result<File> {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() { return Err(io::Error::last_os_error()); }
        let handle = File::from_raw_handle(job);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&limits as *const _ as *const std::ffi::c_void).cast(), std::mem::size_of_val(&limits) as u32) == 0 ||
            AssignProcessToJobObject(job, GetCurrentProcess()) == 0 { return Err(io::Error::last_os_error()); }
        Ok(handle)
    }
}

fn size(cols: u16, rows: u16) -> Result<PtySize> {
    if !(2..=500).contains(&cols) || !(2..=200).contains(&rows) { return Err("Invalid terminal dimensions".into()); }
    Ok(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
}

fn run() -> Result<i32> {
    let mut args = env::args().skip(1);
    let profile = args.next().ok_or("Missing terminal profile")?;
    let cols = args.next().ok_or("Missing columns")?.parse()?;
    let rows = args.next().ok_or("Missing rows")?.parse()?;
    let system = PathBuf::from(env::var_os("SystemRoot").ok_or("Missing Windows system root")?).join("System32");
    let program_files = PathBuf::from(env::var_os("ProgramFiles").ok_or("Missing Program Files")?);
    let current = env::current_dir()?;
    let worker = env::current_exe()?;
    let workspace = worker.parent().ok_or("Missing bundled runtime")?;
    let exe = match profile.as_str() {
        "shell" | "powershell" => {
            let modern = program_files.join("PowerShell/7/pwsh.exe");
            if modern.is_file() { modern } else { system.join("WindowsPowerShell/v1.0/powershell.exe") }
        }
        "cmd" => system.join("cmd.exe"),
        "bash" => {
            let per_user = env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("Programs/Git/bin/bash.exe"));
            [Some(program_files.join("Git/bin/bash.exe")), per_user].into_iter().flatten()
                .find(|p| p.is_file()).ok_or("Git Bash was not found. Install Git for Windows to use this profile.")?
        }
        "chat" => workspace.join("node/node.exe"),
        _ => return Err("Unknown terminal profile".into()),
    };
    let mut command = CommandBuilder::new(exe);
    command.cwd(&current);
    match profile.as_str() {
        "chat" => { command.arg(workspace.join("core/bin/onboarder.js")); command.arg("chat"); command.arg(current); }
        "cmd" => command.arg("/D"),
        "bash" => command.arg("-i"),
        _ => command.arg("-NoLogo"),
    }
    let job = own_process_tree()?;
    // Keep the last job handle alive until the OS closes it during process exit.
    std::mem::forget(job);
    let pair = native_pty_system().openpty(size(cols, rows)?)?;
    let mut child = pair.slave.spawn_command(command)?;
    drop(pair.slave);
    let mut writer = pair.master.take_writer()?;
    let mut reader = pair.master.try_clone_reader()?;
    let master = pair.master;
    eprintln!("READY");
    thread::spawn(move || {
        let mut input = io::stdin().lock();
        let mut header = [0u8; 5];
        while input.read_exact(&mut header).is_ok() {
            match header[0] {
                1 => {
                    let len = u32::from_le_bytes(header[1..5].try_into().unwrap()) as usize;
                    if len > 262144 { break; }
                    let mut bytes = vec![0; len];
                    if input.read_exact(&mut bytes).is_err() || writer.write_all(&bytes).is_err() || writer.flush().is_err() { break; }
                }
                2 => {
                    let cols = u16::from_le_bytes([header[1], header[2]]);
                    let rows = u16::from_le_bytes([header[3], header[4]]);
                    if size(cols, rows).and_then(|s| Ok(master.resize(s)?)).is_err() { break; }
                }
                _ => break,
            }
        }
        std::process::exit(0); // parent disconnected or closed the tab
    });
    let output = thread::spawn(move || {
        let mut chunk = [0; 8192];
        let mut out = io::stdout().lock();
        while let Ok(n) = reader.read(&mut chunk) {
            if n == 0 || out.write_all(&chunk[..n]).is_err() || out.flush().is_err() { break; }
        }
    });
    let status = child.wait()?;
    // ConPTY can keep its output pipe open until its master is destroyed.
    // Allow buffered final output to drain without waiting forever on that pipe.
    for _ in 0..20 {
        if output.is_finished() { break; }
        thread::sleep(std::time::Duration::from_millis(10));
    }
    Ok(status.exit_code() as i32)
}

fn main() {
    std::process::exit(run().unwrap_or_else(|e| { eprintln!("{e}"); 1 }))
}
