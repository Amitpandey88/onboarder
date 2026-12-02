// One worker per terminal tab. Stdout is raw terminal output. Stdin carries
// framed write/resize messages so UTF-8 and terminal control bytes stay intact.
use onboarder_windows::{
    frames::{read_frame, validate_pty_size, Frame},
    profiles::{catalog_to_json, discover_profiles, resolve_shell_executable},
};
use portable_pty::{native_pty_system, CommandBuilder};
use std::{
    env,
    error::Error,
    fs::File,
    io::{self, Read, Write},
    os::windows::io::FromRawHandle,
    thread,
    time::Duration,
};
use windows_sys::Win32::System::{JobObjects::*, Threading::GetCurrentProcess};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;

fn own_process_tree() -> io::Result<File> {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        let handle = File::from_raw_handle(job);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&limits as *const _ as *const std::ffi::c_void).cast(),
            std::mem::size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(job, GetCurrentProcess()) == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(handle)
    }
}

fn run() -> Result<i32> {
    let mut args = env::args().skip(1);
    let first = args.next().ok_or("Missing terminal profile")?;
    if first == "--list-profiles" {
        let catalog = discover_profiles();
        println!("{}", catalog_to_json(&catalog));
        return Ok(0);
    }

    let cols = args.next().ok_or("Missing columns")?.parse()?;
    let rows = args.next().ok_or("Missing rows")?.parse()?;
    let current = env::current_dir()?;
    let worker = env::current_exe()?;
    let workspace = worker.parent().ok_or("Missing bundled runtime")?;
    let (exe, shell_args, is_git_bash) = resolve_shell_executable(&first, workspace)?;

    let mut command = CommandBuilder::new(exe);
    command.cwd(&current);
    command.env("ONBOARDER_PROJECT_ROOT", &current);
    if is_git_bash {
        command.env("CHERE_INVOKING", "1");
    }
    for arg in shell_args {
        command.arg(arg);
    }

    let job = own_process_tree()?;
    // Keep the last job handle alive until the OS closes it during process exit.
    std::mem::forget(job);

    let pair = native_pty_system().openpty(validate_pty_size(cols, rows)?)?;
    let mut child = pair.slave.spawn_command(command)?;
    drop(pair.slave);
    let mut writer = pair.master.take_writer()?;
    let mut reader = pair.master.try_clone_reader()?;
    let master = pair.master;
    eprintln!("READY");

    thread::spawn(move || {
        let mut input = io::stdin().lock();
        while let Ok(Some(frame)) = read_frame(&mut input) {
            match frame {
                Frame::Write(bytes) => {
                    if writer.write_all(&bytes).is_err() || writer.flush().is_err() {
                        break;
                    }
                }
                Frame::Resize { cols, rows } => {
                    if validate_pty_size(cols, rows)
                        .and_then(|s| master.resize(s).map_err(|_| "Resize failed"))
                        .is_err()
                    {
                        break;
                    }
                }
            }
        }
        // Parent disconnected or closed the tab; exiting triggers job object cleanup.
        std::process::exit(0);
    });

    let output = thread::spawn(move || {
        let mut chunk = vec![0u8; 65536];
        let mut out = io::stdout().lock();
        while let Ok(n) = reader.read(&mut chunk) {
            if n == 0 || out.write_all(&chunk[..n]).is_err() || out.flush().is_err() {
                break;
            }
        }
    });

    let status = child.wait()?;
    // ConPTY can keep its output pipe open until its master is destroyed.
    // Allow buffered final output to drain without waiting forever on that pipe.
    for _ in 0..20 {
        if output.is_finished() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    Ok(status.exit_code() as i32)
}

fn main() {
    std::process::exit(run().unwrap_or_else(|e| {
        eprintln!("{e}");
        1
    }))
}
