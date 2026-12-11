use std::fs;

use zed_extension_api::{
    self as zed, settings::LspSettings, Architecture, DownloadedFileType, GithubRelease,
    GithubReleaseOptions, LanguageServerId, LanguageServerInstallationStatus, Os, Worktree,
};

const REPO: &str = "SirCoolness/tsp";
const SERVER_ID: &str = "tsp";
const DOWNLOAD_DIR_PREFIX: &str = "tsp-";

struct TspExtension {
    downloaded_binary: Option<String>,
}

/// Where the server binary comes from, in the order they are tried. Zed handles
/// `lsp.tsp.binary.path` itself and never asks the extension when it is set.
enum Server {
    /// `tsp` on the worktree's PATH, once `--help` shows it is TSP's.
    OnPath(String),
    /// The release asset for this platform, downloaded into the extension's dir.
    Downloaded(String),
}

struct Platform {
    os: &'static str,
    arch: &'static str,
    archive: DownloadedFileType,
    extension: &'static str,
    binary: &'static str,
}

impl Platform {
    fn current() -> zed::Result<Self> {
        let (os, arch) = zed::current_platform();
        let arch = match arch {
            Architecture::Aarch64 => "arm64",
            Architecture::X8664 => "amd64",
            Architecture::X86 => return Err("tsp has no 32-bit x86 release".into()),
        };
        Ok(match os {
            Os::Mac => Self::tar("darwin", arch),
            Os::Linux => Self::tar("linux", arch),
            Os::Windows => Self {
                os: "windows",
                arch,
                archive: DownloadedFileType::Zip,
                extension: "zip",
                binary: "tsp.exe",
            },
        })
    }

    fn tar(os: &'static str, arch: &'static str) -> Self {
        Self {
            os,
            arch,
            archive: DownloadedFileType::GzipTar,
            extension: "tar.gz",
            binary: "tsp",
        }
    }

    /// Release assets are named `tsp_<version>_<os>_<arch>.<ext>`.
    fn matches_asset(&self, name: &str) -> bool {
        name.starts_with("tsp_")
            && name.ends_with(&format!("_{}_{}.{}", self.os, self.arch, self.extension))
    }
}

impl TspExtension {
    fn server(&mut self, id: &LanguageServerId, worktree: &Worktree) -> zed::Result<Server> {
        if let Some(path) = worktree.which("tsp").filter(|path| is_ours(path, worktree)) {
            return Ok(Server::OnPath(path));
        }
        if let Some(path) = self.downloaded_binary.as_ref().filter(|path| is_file(path)) {
            return Ok(Server::Downloaded(path.clone()));
        }
        let path = self.install(id).map_err(|err| {
            format!(
                "no TSP `tsp` on PATH, and no release could be downloaded ({err}). \
                 Put `tsp` on PATH, or set lsp.tsp.binary.path with \"arguments\": [\"lsp\"]."
            )
        })?;
        self.downloaded_binary = Some(path.clone());
        Ok(Server::Downloaded(path))
    }

    /// The latest release's binary, or, when GitHub can't be reached, the one downloaded last time.
    fn install(&self, id: &LanguageServerId) -> zed::Result<String> {
        let platform = Platform::current()?;
        let result = download_latest(id, &platform)
            .or_else(|err| installed_binary(&platform).ok_or(err));
        let status = match &result {
            Ok(_) => LanguageServerInstallationStatus::None,
            Err(err) => LanguageServerInstallationStatus::Failed(err.clone()),
        };
        zed::set_language_server_installation_status(id, &status);
        result
    }
}

fn download_latest(id: &LanguageServerId, platform: &Platform) -> zed::Result<String> {
    zed::set_language_server_installation_status(
        id,
        &LanguageServerInstallationStatus::CheckingForUpdate,
    );
    let release = latest_release()?;
    let asset = release
        .assets
        .iter()
        .find(|asset| platform.matches_asset(&asset.name))
        .ok_or_else(|| {
            format!(
                "release {} has no asset for {}_{}",
                release.version, platform.os, platform.arch
            )
        })?;

    let version_dir = format!("{DOWNLOAD_DIR_PREFIX}{}", release.version);
    let binary_path = format!("{version_dir}/{}", platform.binary);
    if !is_file(&binary_path) {
        zed::set_language_server_installation_status(
            id,
            &LanguageServerInstallationStatus::Downloading,
        );
        zed::download_file(&asset.download_url, &version_dir, platform.archive)
            .map_err(|err| format!("downloading {}: {err}", asset.name))?;
        zed::make_file_executable(&binary_path)?;
        remove_other_versions(&version_dir);
    }
    Ok(binary_path)
}

/// Only one version is kept on disk, so the newest name is the last install.
fn installed_binary(platform: &Platform) -> Option<String> {
    fs::read_dir(".")
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            let binary = format!("{name}/{}", platform.binary);
            (name.starts_with(DOWNLOAD_DIR_PREFIX) && is_file(&binary)).then_some(binary)
        })
        .max()
}

/// 0.0.x releases may be marked as pre-releases, so fall back to those.
fn latest_release() -> zed::Result<GithubRelease> {
    let options = |pre_release| GithubReleaseOptions {
        require_assets: true,
        pre_release,
    };
    zed::latest_github_release(REPO, options(false))
        .or_else(|_| zed::latest_github_release(REPO, options(true)))
}

/// `tsp` on PATH may be another tool (TypeSpec's CLI, task-spooler). Ours says its name in `--help`.
fn is_ours(path: &str, worktree: &Worktree) -> bool {
    zed::process::Command::new(path)
        .arg("--help")
        .envs(worktree.shell_env())
        .output()
        .is_ok_and(|output| {
            let says_tsp =
                |stream: &[u8]| String::from_utf8_lossy(stream).contains("Type-Safe Prototyping");
            output.status == Some(0) && (says_tsp(&output.stdout) || says_tsp(&output.stderr))
        })
}

fn is_file(path: &str) -> bool {
    fs::metadata(path).is_ok_and(|metadata| metadata.is_file())
}

fn remove_other_versions(keep: &str) {
    let Ok(entries) = fs::read_dir(".") else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(DOWNLOAD_DIR_PREFIX) && name != keep {
            fs::remove_dir_all(entry.path()).ok();
        }
    }
}

impl zed::Extension for TspExtension {
    fn new() -> Self {
        Self {
            downloaded_binary: None,
        }
    }

    fn language_server_command(
        &mut self,
        id: &LanguageServerId,
        worktree: &Worktree,
    ) -> zed::Result<zed::Command> {
        let configured_args = LspSettings::for_worktree(SERVER_ID, worktree)
            .ok()
            .and_then(|settings| settings.binary)
            .and_then(|binary| binary.arguments);
        let (command, env) = match self.server(id, worktree)? {
            Server::OnPath(path) => (path, worktree.shell_env()),
            Server::Downloaded(path) => (path, Vec::new()),
        };
        Ok(zed::Command {
            command,
            args: configured_args.unwrap_or_else(|| vec!["lsp".into()]),
            env,
        })
    }
}

zed::register_extension!(TspExtension);
