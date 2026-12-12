use std::env;
use std::path::{Path, PathBuf};

use serde_json::Value;

/// The address the suite published after binding its HTTP server.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Runtime {
    pub url: String,
    pub host: String,
    pub port: u16,
    pub pid: u32,
}

/// Candidate runtime files, most specific first. `YUNMAI_RUNTIME_FILE` selects
/// one exact file; otherwise a user-run suite writes under `$XDG_RUNTIME_DIR`
/// and the system service writes under `/run`.
pub fn runtime_files_from(mut env: impl FnMut(&str) -> Option<String>) -> Vec<PathBuf> {
    if let Some(explicit) = env("YUNMAI_RUNTIME_FILE")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
    {
        return vec![PathBuf::from(explicit)];
    }

    let mut files = Vec::new();
    if let Some(runtime_dir) = env("XDG_RUNTIME_DIR")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
    {
        files.push(Path::new(&runtime_dir).join("yunmai-noble/historian.json"));
    }

    files.push(PathBuf::from("/run/yunmai-noble/historian.json"));
    files.dedup();
    files
}

pub fn runtime_files() -> Vec<PathBuf> {
    runtime_files_from(|key| env::var(key).ok())
}

pub fn parse_runtime(text: &str) -> Option<Runtime> {
    let value: Value = serde_json::from_str(text).ok()?;
    let url = value.get("url")?.as_str()?.trim().to_string();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return None;
    }

    let port = value
        .get("port")
        .and_then(Value::as_u64)
        .and_then(|port| u16::try_from(port).ok())?;

    Some(Runtime {
        url,
        host: value
            .get("host")
            .and_then(Value::as_str)
            .unwrap_or("127.0.0.1")
            .to_string(),
        port,
        pid: value
            .get("pid")
            .and_then(Value::as_u64)
            .and_then(|pid| u32::try_from(pid).ok())
            .unwrap_or(0),
    })
}

pub fn read_runtime(path: &Path) -> Option<Runtime> {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|text| parse_runtime(&text))
}

/// URLs advertised by existing runtime files, in discovery order. The caller
/// should probe each URL because a file can outlive a crashed server.
pub fn runtime_urls() -> Vec<String> {
    let mut urls = Vec::new();

    for path in runtime_files() {
        if let Some(runtime) = read_runtime(&path) {
            if !urls.contains(&runtime.url) {
                urls.push(runtime.url);
            }
        }
    }

    urls
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::{parse_runtime, read_runtime, runtime_files_from};

    #[test]
    fn an_explicit_runtime_file_wins() {
        let files = runtime_files_from(|key| match key {
            "YUNMAI_RUNTIME_FILE" => Some("/tmp/simulator.json".into()),
            "XDG_RUNTIME_DIR" => Some("/run/user/1000".into()),
            _ => None,
        });

        assert_eq!(files, vec![PathBuf::from("/tmp/simulator.json")]);
    }

    #[test]
    fn orders_user_then_system_candidates() {
        let files = runtime_files_from(|key| match key {
            "XDG_RUNTIME_DIR" => Some("/run/user/1000".into()),
            _ => None,
        });

        assert_eq!(
            files,
            vec![
                PathBuf::from("/run/user/1000/yunmai-noble/historian.json"),
                PathBuf::from("/run/yunmai-noble/historian.json"),
            ]
        );
    }

    #[test]
    fn falls_back_to_the_system_runtime_file() {
        let files = runtime_files_from(|_| None);
        assert_eq!(
            files,
            vec![PathBuf::from("/run/yunmai-noble/historian.json")]
        );
    }

    #[test]
    fn parses_a_published_url() {
        let runtime = parse_runtime(
            r#"{"url":"http://127.0.0.1:34567","host":"127.0.0.1","port":34567,"pid":42}"#,
        )
        .expect("valid runtime");
        assert_eq!(runtime.url, "http://127.0.0.1:34567");
        assert_eq!(runtime.port, 34567);
        assert_eq!(runtime.pid, 42);
    }

    #[test]
    fn rejects_missing_or_invalid_urls() {
        assert!(parse_runtime("{}").is_none());
        assert!(parse_runtime(r#"{"url":"file:///tmp/socket","port":1}"#).is_none());
        assert!(parse_runtime(r#"{"url":"http://127.0.0.1:1"}"#).is_none());
        assert!(parse_runtime("not json").is_none());
    }

    #[test]
    fn reads_a_runtime_file() {
        let path = std::env::temp_dir().join(format!(
            "yunmai-runtime-{}-{}.json",
            std::process::id(),
            std::thread::current().name().unwrap_or("test")
        ));
        std::fs::write(
            &path,
            r#"{"url":"http://127.0.0.1:45678","port":45678,"pid":7}"#,
        )
        .expect("write runtime");
        let runtime = read_runtime(&path).expect("read runtime");
        assert_eq!(runtime.port, 45678);
        let _ = std::fs::remove_file(path);
    }
}
