// Console subsystem preserves pipes, interactive stdin, Unicode argv and exit status.
use std::{env, io, process::Command};

fn run() -> io::Result<i32> {
    let executable = env::current_exe()?;
    let workspace = executable
        .parent()
        .and_then(|p| p.parent())
        .ok_or_else(|| io::Error::other("Missing workspace directory"))?;
    let mut command = Command::new(workspace.join("node/node.exe"));
    command
        .arg(workspace.join("core/bin/onboarder.js"))
        .args(env::args_os().skip(1));
    for key in ["ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "NODE_PATH"] {
        command.env_remove(key);
    }
    Ok(command.status()?.code().unwrap_or(1))
}

fn main() {
    std::process::exit(run().unwrap_or_else(|error| {
        eprintln!("Onboarder: {error}");
        1
    }))
}
