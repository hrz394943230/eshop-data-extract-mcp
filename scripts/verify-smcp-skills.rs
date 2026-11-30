// Compile as an example in the pinned A2C-SMCP Rust SDK workspace.
#[allow(dead_code)]
#[path = "../tests/e2e/test_server.rs"]
mod test_server;

use serde_json::json;
use smcp_agent::{AsyncSmcpAgent, DefaultAuthProvider, SmcpAgentConfig};
use smcp_computer::computer::{Computer, ConnectOptions, SilentSession};
use smcp_computer::mcp_clients::model::{
    MCPServerConfig, StdioServerConfig, StdioServerParameters,
};
use smcp_computer::skills::{parse_skill_frontmatter, strip_skill_frontmatter};
use std::{collections::HashMap, env, error::Error, fs, path::PathBuf, time::Duration};

const BUNDLE: &str = "eshop-mcp";
const NAMESPACE: &str = "io.github.hrz394943230.eshop-mcp";
const COMPUTER: &str = "eshop-skill-computer";
const OFFICE: &str = "eshop-skill-office";
const SKILLS: &[(&str, &[&str])] = &[
    ("ad-performance-diagnosis", &[]),
    ("audience-analysis", &[]),
    ("business-anomaly-diagnosis", &[]),
    ("business-review", &[]),
    ("competitor-analysis", &["references/taobao-comparison.md"]),
    ("creative-content-evaluation", &[]),
    ("keyword-analysis", &[]),
    ("market-opportunity-analysis", &[]),
    ("pre-sales-inquiry-diagnosis", &[]),
    ("product-diagnosis", &["references/taobao-product.md"]),
    ("product-operations-risk", &[]),
];

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    tracing_subscriber::fmt()
        .with_max_level(tracing::Level::WARN)
        .init();
    let mut args = env::args().skip(1);
    let command = args
        .next()
        .ok_or("expected absolute Node.js executable path")?;
    let entry = PathBuf::from(args.next().ok_or("expected installed MCP entry path")?);
    tokio::time::timeout(Duration::from_secs(60), verify(command, entry)).await?
}

async fn verify(command: String, entry: PathBuf) -> Result<(), Box<dyn Error>> {
    let installation = entry
        .parent()
        .and_then(|dir| dir.parent())
        .ok_or("invalid entry path")?;
    let installed_skills = installation.join("skills");
    let storage = tempfile::tempdir()?;
    let server = test_server::TestServer::start().await?;

    let mcp = MCPServerConfig::Stdio(StdioServerConfig::new(
        BUNDLE,
        StdioServerParameters {
            command,
            args: vec![entry.to_str().ok_or("entry path must be UTF-8")?.into()],
            env: HashMap::new(),
            cwd: Some(storage.path().display().to_string()),
        },
    ));
    let computer = Computer::new(
        COMPUTER,
        SilentSession::new("eshop-skills"),
        None,
        Some(HashMap::from([(BUNDLE.into(), mcp)])),
        true,
        false,
    )
    .with_config_dir(storage.path())
    .with_config_env(HashMap::from([(
        "XDG_CONFIG_HOME".to_string(),
        storage.path().join("config").display().to_string(),
    )]))
    .with_skill_home(storage.path().join("skills"))
    .with_blob_cache_root(storage.path().join("blobs"));

    computer.boot_up().await?;
    computer.start_all_mcp_clients().await?;
    // Run discovery after the MCP stdio client is online.
    computer.restage_mcp_skills(Some(BUNDLE)).await;
    computer
        .connect_socketio(
            server.url(),
            ConnectOptions {
                auth_payload: Some(json!({ "token": "test_secret" })),
                ..Default::default()
            },
        )
        .await?;
    computer.join_office(OFFICE, COMPUTER).await?;

    let auth = DefaultAuthProvider::new("eshop-skill-agent".to_string(), OFFICE.to_string())
        .with_api_key("test_secret".to_string());
    let mut agent = AsyncSmcpAgent::new(auth, SmcpAgentConfig::default().with_default_timeout(10));
    agent.connect(server.url()).await?;
    agent.join_office("eshop-skill-agent").await?;

    let references = agent.get_skills(COMPUTER).await?;
    assert_eq!(
        references.len(),
        SKILLS.len(),
        "registered skills: {references:?}"
    );
    let source = format!("mcp:{BUNDLE}");
    let mut reference_count = 0;
    for &(name, files) in SKILLS {
        let uri = format!("skill://{NAMESPACE}/{name}");
        let skill = references
            .iter()
            .find(|skill| skill.uri.as_deref() == Some(&uri))
            .unwrap_or_else(|| panic!("missing {uri}"));
        assert_eq!(skill.source, source);
        assert_eq!(skill.name, format!("{source}:{name}"));
        let expected_entry = fs::read_to_string(installed_skills.join(name).join("SKILL.md"))?;
        let metadata = parse_skill_frontmatter(&expected_entry);
        assert_eq!(
            metadata["description"].as_str(),
            Some(skill.description.as_str())
        );
        let expected_body = strip_skill_frontmatter(&expected_entry);
        assert!(expected_body.starts_with("# "));
        let entry_response = agent.get_skill(COMPUTER, &skill.name, None).await?;
        assert_eq!(
            entry_response.body.as_deref(),
            Some(expected_body.as_str()),
            "{name}"
        );

        for &path in files {
            let expected_ref = fs::read_to_string(installed_skills.join(name).join(path))?;
            let response = agent.get_skill(COMPUTER, &skill.name, Some(path)).await?;
            assert_eq!(
                response.body.as_deref(),
                Some(expected_ref.as_str()),
                "{name}/{path}"
            );
            reference_count += 1;
        }
    }
    agent.leave_office().await?;
    computer.shutdown().await?;
    println!(
        "PASS Rust SDK: {} MCP skill entries and {reference_count} reference files",
        SKILLS.len()
    );
    Ok(())
}
