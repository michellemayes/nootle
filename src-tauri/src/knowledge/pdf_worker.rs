//! Reads PDFs in a child process. The PDF parser inflates every stream in
//! full, so a small crafted file can grow into gigabytes; in a child that has
//! a memory cap and a time limit, that ends the child, not the app and the
//! recording it may be running.

use anyhow::{anyhow, bail, Context, Result};
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// The argument that starts this binary as a PDF reader.
pub const ARG: &str = "--extract-pdf";

const MEMORY_CAP_BYTES: u64 = 1 << 30;
const TIME_LIMIT: Duration = Duration::from_secs(120);
const EXIT_OVER_MEMORY: i32 = 70;

/// The text of each page of `bytes`, read by a child copy of this binary.
pub fn pages(bytes: &[u8]) -> Result<Vec<String>> {
    let exe = std::env::current_exe().context("Couldn't find Nootle's own path")?;
    let mut child = Command::new(exe)
        .arg(ARG)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("Couldn't start the PDF reader")?;
    let mut stdin = child.stdin.take().expect("piped stdin");
    let input = bytes.to_vec();
    let writer = std::thread::spawn(move || stdin.write_all(&input));
    let stdout = child.stdout.take().expect("piped stdout");
    let reader = std::thread::spawn(move || {
        let mut out = Vec::new();
        let limit = 2 * super::extract::MAX_FILE_BYTES;
        stdout.take(limit + 1).read_to_end(&mut out).map(|_| out)
    });

    let deadline = Instant::now() + TIME_LIMIT;
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            bail!("Couldn't read this PDF: it took too long");
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let _ = writer.join();
    let out = reader
        .join()
        .map_err(|_| anyhow!("Couldn't read this PDF"))??;
    match status.code() {
        Some(0) => {}
        Some(EXIT_OVER_MEMORY) => bail!("Couldn't read this PDF: it needs too much memory"),
        _ => bail!("Couldn't read this PDF"),
    }
    if out.len() as u64 > 2 * super::extract::MAX_FILE_BYTES {
        bail!("Couldn't read this PDF: too much text");
    }
    serde_json::from_slice(&out).context("Couldn't read this PDF")
}

/// The child's side: a PDF on stdin, its pages as JSON on stdout.
pub fn main() -> ! {
    std::thread::spawn(|| loop {
        if over_memory_cap() {
            std::process::exit(EXIT_OVER_MEMORY);
        }
        std::thread::sleep(Duration::from_millis(20));
    });
    let mut bytes = Vec::new();
    let limit = super::extract::MAX_FILE_BYTES;
    if std::io::stdin()
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .is_err()
        || bytes.len() as u64 > limit
    {
        std::process::exit(1);
    }
    let Ok(pages) = super::extract::pdf_pages_in_process(&bytes) else {
        std::process::exit(1);
    };
    let mut stdout = std::io::stdout().lock();
    let written = serde_json::to_writer(&mut stdout, &pages).is_ok() && stdout.flush().is_ok();
    std::process::exit(if written { 0 } else { 1 });
}

fn over_memory_cap() -> bool {
    peak_resident_bytes() > MEMORY_CAP_BYTES
}

/// The most memory this process has had resident.
fn peak_resident_bytes() -> u64 {
    let mut usage = std::mem::MaybeUninit::<libc::rusage>::zeroed();
    // SAFETY: getrusage only writes the struct it is given.
    let usage = unsafe {
        if libc::getrusage(libc::RUSAGE_SELF, usage.as_mut_ptr()) != 0 {
            return 0;
        }
        usage.assume_init()
    };
    let max = usage.ru_maxrss.max(0) as u64;
    // macOS reports bytes, Linux kilobytes.
    if cfg!(target_os = "macos") {
        max
    } else {
        max * 1024
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_its_own_memory() {
        let before = peak_resident_bytes();
        assert!(before > 0);
        let block = vec![1u8; 64 * 1024 * 1024];
        assert!(peak_resident_bytes() >= before.max(block.len() as u64));
        assert!(!over_memory_cap());
    }
}
