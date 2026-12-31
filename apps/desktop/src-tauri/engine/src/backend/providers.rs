//! Who offers models, how the user gets access to them, and which models there are.

use super::{ModelCatalogItem, ProviderAuthStatus, ProviderPlace};
use anyhow::{bail, ensure, Context, Result};
use kestrel::config::NO_MODEL;
use kestrel::credentials;
use kestrel::llm::capabilities::{
    builtin_model_catalog, ModelCapabilities, ModelSpec, ProviderKind,
};
use kestrel::llm::transport::{DefaultHttpTransport, HttpTransport};
use kestrel::llm::{
    check_api_key, effective_base_url, get_env_var, key_source, list_provider_models,
    load_dotenv_path, ClientOptions, KeyCheck, RemoteModelInfo,
};
use kestrel::mcp::oauth;
use kestrel_sdk::CatalogItem;
use serde_json::{json, Value};
use std::net::{TcpListener, TcpStream, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// In this order, the best known first.
const OFFERED: &[ProviderKind] = &[
    ProviderKind::Anthropic,
    ProviderKind::OpenAi,
    ProviderKind::Gemini,
    ProviderKind::Xai,
    ProviderKind::DeepSeek,
    ProviderKind::Meta,
    ProviderKind::Nvidia,
    ProviderKind::OpenRouter,
    ProviderKind::Bedrock,
    ProviderKind::Vertex,
    ProviderKind::Azure,
    ProviderKind::Ollama,
];

const OPENROUTER_PAGE: &str = "https://openrouter.ai/auth";
const OPENROUTER_KEYS: &str = "https://openrouter.ai/api/v1/auth/keys";
/// Default coding model automatically chosen when a user connects OpenRouter.
pub const OPENROUTER_DEFAULT_MODEL: &str = "openrouter/nvidia/nemotron-3.5-super-vl:free";
const SIGN_IN_TIME: Duration = Duration::from_secs(300);

/// Returns the recommended starter model for a provider when the user connects it.
pub fn default_model_for(provider: ProviderKind) -> Option<String> {
    if provider == ProviderKind::OpenRouter {
        return Some(OPENROUTER_DEFAULT_MODEL.to_string());
    }
    if let Some(entry) = builtin_model_catalog()
        .into_iter()
        .find(|entry| entry.provider == provider)
    {
        return Some(entry.spec.to_string());
    }
    if provider == ProviderKind::Ollama {
        return list_provider_models(provider, &ClientOptions::default())
            .ok()
            .and_then(|models| {
                models
                    .into_iter()
                    .find(|m| m.coding_suitable)
                    .map(|m| m.spec)
            });
    }
    None
}

/// Picks a default model from the first connected provider so new sessions never stall on `NO_MODEL`.
pub fn first_ready_default_model() -> Option<String> {
    OFFERED
        .iter()
        .copied()
        .filter(|provider| is_ready(*provider))
        .find_map(default_model_for)
}

pub fn parse(name: &str) -> Result<ProviderKind> {
    ProviderKind::from_prefix(name).with_context(|| format!("unknown provider '{name}'"))
}

/// The variable that says where the models are, for those where that differs between users.
fn place_variable(provider: ProviderKind) -> Option<&'static str> {
    match provider {
        ProviderKind::Bedrock => Some("AWS_REGION"),
        ProviderKind::Vertex => Some("GOOGLE_CLOUD_PROJECT"),
        ProviderKind::Azure => Some("AZURE_OPENAI_ENDPOINT"),
        ProviderKind::Ollama => Some("OLLAMA_HOST"),
        _ => None,
    }
}

pub fn all() -> Vec<ProviderAuthStatus> {
    OFFERED.iter().map(|provider| status(*provider)).collect()
}

fn status(provider: ProviderKind) -> ProviderAuthStatus {
    let address = effective_base_url(provider, None);
    let place = place_variable(provider).map(|variable| ProviderPlace {
        value: get_env_var(variable),
        is_fixed: std::env::var_os(variable).is_some(),
        variable,
    });
    let source = key_source(provider, &address).map(|source| source.replace('`', ""));
    let has_oauth = matches!(
        provider,
        ProviderKind::OpenAi | ProviderKind::OpenAiResponses
    ) && kestrel::openai_oauth::find(&address).is_some();
    ProviderAuthStatus {
        provider: provider.as_str().into(),
        has_credentials: source.is_some() || is_ready(provider),
        source,
        is_saved: credentials::find(provider, &address).is_some() || has_oauth,
        place,
    }
}

/// Whether requests to it can work.
pub fn is_ready(provider: ProviderKind) -> bool {
    match provider {
        ProviderKind::Ollama => answers(&effective_base_url(provider, None)),
        // These often take no key, and are models that the user added.
        ProviderKind::OpenAiCompatible | ProviderKind::Command => true,
        _ => kestrel::llm::has_provider_credentials(provider),
    }
}

/// Whether a program listens there. Quick, as this is asked often.
fn answers(address: &str) -> bool {
    let rest = address.split_once("://").map_or(address, |(_, rest)| rest);
    let host = rest.split('/').next().unwrap_or(rest);
    let has_port = host
        .rsplit_once(':')
        .is_some_and(|(_, port)| !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()));
    let host = match has_port {
        true => host.to_string(),
        false => format!("{host}:11434"),
    };
    let found = host.to_socket_addrs().into_iter().flatten().take(3);
    let mut found = found.collect::<Vec<_>>().into_iter();
    found.any(|address| TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok())
}

/// The models that Kestrel knows, and those that the user has added.
pub fn known(models: Vec<CatalogItem>) -> Vec<ModelCatalogItem> {
    let mut ready = Vec::new();
    let mut is_ready = |provider| match ready.iter().find(|(known, _)| *known == provider) {
        Some((_, is_ready)) => *is_ready,
        None => {
            let answer = is_ready(provider);
            ready.push((provider, answer));
            answer
        }
    };
    let models = models.into_iter().filter(|item| item.spec != NO_MODEL);
    let models = models.map(|model| {
        let spec = ModelSpec::parse(&model.spec);
        let caps = ModelCapabilities::infer(&spec);
        ModelCatalogItem {
            provider: spec.provider.as_str().into(),
            context_window: model.context_window,
            supports_vision: caps.supports_vision,
            supports_thinking: caps.supports_thinking,
            has_credentials: model.is_custom || is_ready(spec.provider),
            notes: model.notes,
            choice: model.alias.unwrap_or_else(|| model.spec.clone()),
            spec: model.spec,
        }
    });
    models.collect()
}

/// Asks the provider for all models that it has for this user.
pub fn models(provider: &str) -> Result<Vec<ModelCatalogItem>> {
    let provider = parse(provider)?;
    let models = list_provider_models(provider, &ClientOptions::default())?;
    let models = models.into_iter().filter(|model| model.coding_suitable);
    Ok(models.map(item).collect())
}

fn item(model: RemoteModelInfo) -> ModelCatalogItem {
    let spec = ModelSpec::parse(&model.spec);
    let caps = ModelCapabilities::infer(&spec);
    ModelCatalogItem {
        provider: spec.provider.as_str().into(),
        context_window: model.context_window.unwrap_or(caps.context_window),
        supports_vision: caps.supports_vision,
        supports_thinking: caps.supports_thinking,
        has_credentials: true,
        notes: model.display_name.unwrap_or_default(),
        choice: model.spec.clone(),
        spec: model.spec,
    }
}

/// Saves a key, once the provider has accepted it. `check` is off if the user wants it saved anyway.
pub fn save_key(provider: &str, key: &str, address: Option<&str>, check: bool) -> Result<()> {
    let provider = parse(provider)?;
    let key = credentials::clean_key(key)?;
    let address = effective_base_url(provider, address);
    ensure!(!address.is_empty(), "say where your models are first");
    if check {
        match check_api_key(provider, &address, &key, None) {
            KeyCheck::Rejected(why) => bail!("This key was not accepted: {why}"),
            KeyCheck::Failed(why) => bail!("This key could not be checked: {why}"),
            _ => {}
        }
    }
    credentials::save(provider, &address, &key)?;
    Ok(())
}

pub fn remove_key(provider: &str) -> Result<()> {
    let provider = parse(provider)?;
    let address = effective_base_url(provider, None);
    credentials::remove(provider, Some(&address))?;
    if matches!(
        provider,
        ProviderKind::OpenAi | ProviderKind::OpenAiResponses
    ) {
        let _ = kestrel::openai_oauth::logout(Some(&address));
    }
    Ok(())
}

/// The variables of the user that Kestrel reads for all projects.
fn variables_file() -> Result<PathBuf> {
    let folder = dirs::config_dir().context("there is no folder for settings")?;
    Ok(folder.join("kestrel").join(".env"))
}

/// Says where the user's models are, such as in which region.
pub fn set_place(provider: &str, value: &str) -> Result<()> {
    let provider = parse(provider)?;
    let variable = place_variable(provider).context("this provider has one address for all")?;
    ensure!(
        std::env::var_os(variable).is_none(),
        "{variable} is set in your environment, which counts first"
    );
    let value = value.trim();
    let is_plain = |c: char| c.is_ascii_alphanumeric() || "-_.:/@[]".contains(c);
    ensure!(
        !value.is_empty() && value.chars().all(is_plain),
        "this has characters that do not belong there"
    );
    if provider == ProviderKind::Azure {
        ensure!(
            value.starts_with("https://"),
            "the address starts with https://"
        );
    }
    let file = variables_file()?;
    set_variable(&file, variable, value)?;
    load_dotenv_path(&file);
    Ok(())
}

/// Changes one variable, and keeps the others as they are.
fn set_variable(file: &Path, name: &str, value: &str) -> Result<()> {
    let old = match std::fs::read_to_string(file) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e).with_context(|| format!("{} cannot be read", file.display())),
    };
    let is_it = |line: &str| {
        let line = line.trim_start();
        let line = line.strip_prefix("export ").unwrap_or(line);
        line.split_once('=').is_some_and(|(k, _)| k.trim() == name)
    };
    let mut lines: Vec<&str> = old.lines().filter(|line| !is_it(line)).collect();
    let new = format!("{name}={value}");
    lines.push(&new);
    super::settings::write_file(file, &(lines.join("\n") + "\n"), true)
}

/// Lets the user sign in with their browser instead of a key (OpenAI ChatGPT OAuth or OpenRouter).
pub fn sign_in(provider: &str) -> Result<()> {
    let provider = parse(provider)?;
    match provider {
        ProviderKind::OpenAi | ProviderKind::OpenAiResponses => {
            let address = effective_base_url(ProviderKind::OpenAi, None);
            let cfg = kestrel::openai_oauth::OpenAiOAuthConfig {
                callback_timeout: SIGN_IN_TIME,
                ..Default::default()
            };
            kestrel::openai_oauth::login_pkce(&address, &cfg)?;
            Ok(())
        }
        ProviderKind::OpenRouter => {
            let key = openrouter_key(
                OPENROUTER_KEYS,
                &DefaultHttpTransport,
                oauth::open_browser,
                SIGN_IN_TIME,
            )?;
            save_key(provider.as_str(), &key, None, false)
        }
        other => bail!("{other} has no browser sign-in. Use an API key."),
    }
}

fn openrouter_key(
    exchange: &str,
    transport: &dyn HttpTransport,
    open: impl FnOnce(&str) -> Result<()>,
    limit: Duration,
) -> Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    // OpenRouter only takes this name for the computer itself.
    let back = format!(
        "http://localhost:{}/callback",
        listener.local_addr()?.port()
    );
    let (verifier, challenge) = oauth::generate_pkce_s256()?;
    let state = oauth::generate_state()?;
    open(&format!(
        "{OPENROUTER_PAGE}?callback_url={}&code_challenge={challenge}&code_challenge_method=S256\
         &state={state}&key_label=Kestrel",
        oauth::percent_encode(&back)
    ))?;
    let code = oauth::wait_for_loopback_callback(listener, &state, None, limit)?;
    let body = json!({
        "code": code, "code_verifier": verifier, "code_challenge_method": "S256",
    });
    let headers = [("Content-Type", "application/json")];
    let body = body.to_string();
    let answer = transport.send("POST", exchange, &headers, Some(body.as_bytes()), 30)?;
    let answer: Value = serde_json::from_slice(&answer.body).unwrap_or_default();
    let key = answer["key"].as_str();
    Ok(key.context("OpenRouter sent no key")?.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn a_variable_changes_and_the_others_stay() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("kestrel").join(".env");
        set_variable(&file, "AWS_REGION", "us-east-1").unwrap();
        std::fs::write(
            &file,
            "# mine\nA=1\nexport AWS_REGION = old\nMY_AWS_REGION=x\n",
        )
        .unwrap();
        set_variable(&file, "AWS_REGION", "eu-west-1").unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert_eq!(text, "# mine\nA=1\nMY_AWS_REGION=x\nAWS_REGION=eu-west-1\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::remove_file(&file).unwrap();
            set_variable(&file, "A", "b").unwrap();
            let mode = std::fs::metadata(&file).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }

    #[test]
    fn every_provider_that_is_offered_is_known_by_its_name() {
        for provider in OFFERED {
            assert_eq!(parse(provider.as_str()).unwrap(), *provider);
        }
        assert!(parse("nobody").is_err());
    }

    #[test]
    fn openrouter_and_other_providers_have_default_models() {
        assert_eq!(
            default_model_for(ProviderKind::OpenRouter).as_deref(),
            Some(OPENROUTER_DEFAULT_MODEL)
        );
        for provider in [
            ProviderKind::Anthropic,
            ProviderKind::OpenAi,
            ProviderKind::Gemini,
            ProviderKind::Xai,
            ProviderKind::DeepSeek,
        ] {
            assert!(
                default_model_for(provider).is_some(),
                "expected a default model for {provider}"
            );
        }
    }

    #[test]
    fn knows_whether_a_program_listens() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        assert!(answers(&format!("http://{address}/v1")) && answers(&address.to_string()));
        // Not the port from above: programs that other tests start can hold it open for a moment.
        assert!(!answers("http://127.0.0.1:1"));
    }

    #[test]
    fn signing_in_to_openrouter_gives_a_key() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let exchange = format!("http://{}/keys", server.local_addr().unwrap());
        let asked = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let (mut got, mut part) = (String::new(), [0; 4096]);
            let body = loop {
                let count = stream.read(&mut part).unwrap();
                got.push_str(std::str::from_utf8(&part[..count]).unwrap());
                let body = got.split_once("\r\n\r\n").map(|(_, body)| body);
                if let Some(Ok(body)) = body.map(serde_json::from_str::<Value>) {
                    break body;
                }
            };
            let answer = r#"{"key":"made-up"}"#;
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                answer.len()
            )
            .unwrap();
            body
        });
        // Stands in for the browser and the user.
        let browser = |page: &str| {
            let value = |name: &str| {
                let at = page.find(&format!("{name}=")).unwrap() + name.len() + 1;
                page[at..].split('&').next().unwrap().to_string()
            };
            let port = value("callback_url");
            let port = port.trim_start_matches("http%3A%2F%2Flocalhost%3A");
            let port: u16 = port.trim_end_matches("%2Fcallback").parse().unwrap();
            let state = value("state");
            std::thread::spawn(move || {
                let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
                write!(
                    stream,
                    "GET /callback?code=abc&state={state} HTTP/1.1\r\n\r\n"
                )
                .unwrap();
                let _ = stream.read_to_end(&mut Vec::new());
            });
            Ok(())
        };
        let limit = Duration::from_secs(20);
        let key = openrouter_key(&exchange, &DefaultHttpTransport, browser, limit).unwrap();
        assert_eq!(key, "made-up");
        let asked = asked.join().unwrap();
        assert_eq!(asked["code"], "abc");
        assert_eq!(asked["code_verifier"].as_str().unwrap().len(), 43);
    }
}
