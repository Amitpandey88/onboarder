// Console subsystem preserves pipes, interactive stdin, Unicode argv and exit status.
use std::{env, io, process::Command};

fn run() -> io::Result<i32> {
    let executable = env::current_exe()?;
    let workspace = executable.parent().and_then(|p| p.parent())
        .ok_or_else(|| io::Error::other("Missing workspace directory"))?;
    Ok(Command::new(workspace.join("node/node.exe"))
        .arg(workspace.join("core/bin/onboarder.js"))
        .args(env::args_os().skip(1))
        .status()?.code().unwrap_or(1))
}

fn main() {
    std::process::exit(run().unwrap_or_else(|error| { eprintln!("Onboarder: {error}"); 1 }))
}
