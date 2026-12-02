#![windows_subsystem = "windows"]

use std::{
    env,
    ffi::OsStr,
    fs::File,
    io::{self, BufRead, BufReader},
    mem,
    os::windows::{ffi::OsStrExt, io::FromRawHandle, process::CommandExt},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{Mutex, OnceLock},
    thread,
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
    System::{
        JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
        LibraryLoader::GetModuleHandleW,
        Threading::GetCurrentProcess,
    },
    UI::{
        Shell::{
            ShellExecuteW, Shell_NotifyIconW, NIF_ICON, NIF_MESSAGE, NIF_TIP, NIM_ADD, NIM_DELETE,
            NOTIFYICONDATAW,
        },
        WindowsAndMessaging::{
            AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyMenu,
            DestroyWindow, DispatchMessageW, FindWindowW, GetCursorPos, GetMessageW, LoadImageW,
            PostMessageW, PostQuitMessage, RegisterClassW, SetForegroundWindow, TrackPopupMenu,
            TranslateMessage, IMAGE_ICON, LR_DEFAULTSIZE, LR_SHARED, MF_SEPARATOR, MF_STRING, MSG,
            SW_SHOWNORMAL, TPM_BOTTOMALIGN, TPM_LEFTALIGN, WM_APP, WM_CLOSE, WM_COMMAND,
            WM_DESTROY, WM_ENDSESSION, WM_LBUTTONDBLCLK, WM_LBUTTONUP, WM_RBUTTONUP, WNDCLASSW,
        },
    },
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const WM_TRAY: u32 = WM_APP + 1;
const WM_OPEN_BROWSER: u32 = WM_APP + 2;
const WM_CHILD_EXITED: u32 = WM_APP + 3;
const CMD_OPEN: usize = 1001;
const CMD_SETTINGS: usize = 1002;
const CMD_STOP: usize = 1003;
const TRAY_ID: u32 = 1;
const CLASS_NAME: &str = "OnboarderWebTrayWindow";

static WEB_URL: OnceLock<Mutex<String>> = OnceLock::new();
static CHILD: OnceLock<Mutex<Option<Child>>> = OnceLock::new();

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn own_process_tree() -> io::Result<File> {
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        let handle = File::from_raw_handle(job);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            mem::size_of_val(&limits) as u32,
        ) == 0
            || AssignProcessToJobObject(job, GetCurrentProcess()) == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(handle)
    }
}

fn open_url(url: &str) {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return;
    }
    let verb = to_wide("open");
    let target = to_wide(url);
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        );
    }
}

fn current_url() -> String {
    WEB_URL
        .get()
        .and_then(|m| m.lock().ok().map(|s| s.clone()))
        .unwrap_or_default()
}

fn stop_child() {
    if let Some(lock) = CHILD.get() {
        if let Ok(mut guard) = lock.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

unsafe fn remove_tray(hwnd: HWND) {
    let mut nid: NOTIFYICONDATAW = mem::zeroed();
    nid.cbSize = mem::size_of::<NOTIFYICONDATAW>() as u32;
    nid.hWnd = hwnd;
    nid.uID = TRAY_ID;
    Shell_NotifyIconW(NIM_DELETE, &nid);
}

unsafe fn show_tray_menu(hwnd: HWND) {
    let menu = CreatePopupMenu();
    if menu.is_null() {
        return;
    }
    let open_lbl = to_wide("Open Onboarder Web");
    let settings_lbl = to_wide("Web Server Settings");
    let stop_lbl = to_wide("Stop Onboarder Web");
    AppendMenuW(menu, MF_STRING, CMD_OPEN, open_lbl.as_ptr());
    AppendMenuW(menu, MF_STRING, CMD_SETTINGS, settings_lbl.as_ptr());
    AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
    AppendMenuW(menu, MF_STRING, CMD_STOP, stop_lbl.as_ptr());

    let mut pt: POINT = mem::zeroed();
    GetCursorPos(&mut pt);
    SetForegroundWindow(hwnd);
    TrackPopupMenu(
        menu,
        TPM_LEFTALIGN | TPM_BOTTOMALIGN,
        pt.x,
        pt.y,
        0,
        hwnd,
        std::ptr::null(),
    );
    DestroyMenu(menu);
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    match msg {
        WM_OPEN_BROWSER => {
            open_url(&current_url());
            0
        }
        WM_TRAY => {
            let event = (lparam & 0xffff) as u32;
            match event {
                WM_LBUTTONUP | WM_LBUTTONDBLCLK => open_url(&current_url()),
                WM_RBUTTONUP => show_tray_menu(hwnd),
                _ => {}
            }
            0
        }
        WM_COMMAND => {
            match wparam & 0xffff {
                CMD_OPEN => open_url(&current_url()),
                CMD_SETTINGS => {
                    let url = current_url();
                    if !url.is_empty() {
                        open_url(&format!("{url}#server"));
                    }
                }
                CMD_STOP => {
                    DestroyWindow(hwnd);
                }
                _ => {}
            }
            0
        }
        WM_CHILD_EXITED | WM_CLOSE => {
            DestroyWindow(hwnd);
            0
        }
        WM_ENDSESSION => {
            remove_tray(hwnd);
            stop_child();
            0
        }
        WM_DESTROY => {
            remove_tray(hwnd);
            stop_child();
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn resolve_paths() -> io::Result<(PathBuf, PathBuf)> {
    let exe = env::current_exe()?;
    let workspace = exe.with_file_name("runtime").join(r"resources\workspace");
    if workspace.is_dir() {
        return Ok((
            workspace.join(r"node\node.exe"),
            workspace.join("browser.mjs"),
        ));
    }
    Err(io::Error::new(
        io::ErrorKind::NotFound,
        "Onboarder Web workspace was not found.",
    ))
}

fn run() -> io::Result<i32> {
    let no_tray = env::args().any(|a| a == "--no-tray");
    let class_w = to_wide(CLASS_NAME);
    unsafe {
        let existing = FindWindowW(class_w.as_ptr(), std::ptr::null());
        if !existing.is_null() {
            PostMessageW(existing, WM_OPEN_BROWSER, 0, 0);
            return Ok(0);
        }
    }

    let (node, script) = resolve_paths()?;
    let job = own_process_tree()?;
    mem::forget(job);

    let mut command = Command::new(node);
    command.arg(script);
    for arg in env::args_os().skip(1) {
        if arg.to_string_lossy() != "--no-tray" {
            command.arg(arg);
        }
    }
    for key in ["ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "NODE_PATH"] {
        command.env_remove(key);
    }
    command
        .env("ONBOARDER_WEB_TRAY", "1")
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    let mut child = command.spawn()?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| io::Error::other("Missing stdout"))?;
    let mut reader = BufReader::new(stdout);
    let mut url = String::new();
    let mut line = String::new();
    while reader.read_line(&mut line).unwrap_or(0) > 0 {
        let trimmed = line.trim();
        if let Some(found) = trimmed.strip_prefix("ONBOARDER_WEB_READY ") {
            url = found.to_string();
            break;
        }
        if trimmed.starts_with("ONBOARDER_WEB_EXTERNAL ") {
            let code = child.wait()?.code().unwrap_or(0);
            return Ok(code);
        }
        line.clear();
    }

    if url.is_empty() {
        let code = child.wait()?.code().unwrap_or(0);
        return Ok(code);
    }

    let _ = WEB_URL.set(Mutex::new(url.clone()));
    let _ = CHILD.set(Mutex::new(Some(child)));

    if no_tray {
        let drain = thread::spawn(move || {
            let mut sink = String::new();
            while reader.read_line(&mut sink).unwrap_or(0) > 0 {
                sink.clear();
            }
        });
        let code = CHILD
            .get()
            .and_then(|m| m.lock().ok())
            .and_then(|mut g| g.take())
            .map(|mut c| c.wait().map(|s| s.code().unwrap_or(0)))
            .transpose()?
            .unwrap_or(0);
        let _ = drain.join();
        return Ok(code);
    }

    unsafe {
        let instance = GetModuleHandleW(std::ptr::null());
        #[allow(clippy::manual_dangling_ptr)]
        let icon = LoadImageW(
            instance,
            1usize as *const u16, // MAKEINTRESOURCEW(1)
            IMAGE_ICON,
            0,
            0,
            LR_DEFAULTSIZE | LR_SHARED,
        );
        let wc = WNDCLASSW {
            style: 0,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: instance,
            hIcon: icon,
            hCursor: std::ptr::null_mut(),
            hbrBackground: std::ptr::null_mut(),
            lpszMenuName: std::ptr::null(),
            lpszClassName: class_w.as_ptr(),
        };
        if RegisterClassW(&wc) == 0 {
            stop_child();
            return Err(io::Error::last_os_error());
        }
        let hwnd = CreateWindowExW(
            0,
            class_w.as_ptr(),
            class_w.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            instance,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            stop_child();
            return Err(io::Error::last_os_error());
        }

        let mut nid: NOTIFYICONDATAW = mem::zeroed();
        nid.cbSize = mem::size_of::<NOTIFYICONDATAW>() as u32;
        nid.hWnd = hwnd;
        nid.uID = TRAY_ID;
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        nid.uCallbackMessage = WM_TRAY;
        nid.hIcon = icon;
        let tip = to_wide(&format!("Onboarder Web — {url}"));
        let copy_len = tip.len().min(nid.szTip.len());
        nid.szTip[..copy_len].copy_from_slice(&tip[..copy_len]);
        if copy_len == nid.szTip.len() {
            nid.szTip[nid.szTip.len() - 1] = 0;
        }
        // Best effort: headless server sessions may have no Explorer notification tray.
        let _ = Shell_NotifyIconW(NIM_ADD, &nid);

        let hwnd_raw = hwnd as isize;
        thread::spawn(move || {
            let mut sink = String::new();
            while reader.read_line(&mut sink).unwrap_or(0) > 0 {
                sink.clear();
            }
            PostMessageW(hwnd_raw as HWND, WM_CHILD_EXITED, 0, 0);
        });

        let mut msg: MSG = mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }

    Ok(0)
}

fn main() {
    std::process::exit(run().unwrap_or(1));
}
