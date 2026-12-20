use super::{Kind, Metrics, Route};
use crate::{
    config::{Config, write_json},
    crypto::hex,
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::File,
    io::Read,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_AGE: u64 = 24 * 60 * 60;
const MAX_ROUTES: usize = 128;

#[derive(Clone, Serialize, Deserialize)]
struct Hint {
    measured: u64,
    cost: u64,
}

#[derive(Default)]
pub(crate) struct History {
    hints: BTreeMap<String, Hint>,
    profile: [u8; 32],
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

impl History {
    pub(crate) fn empty(config: &Config) -> Result<Self> {
        let profile = Sha256::digest(serde_json::to_vec(&(
            config.no_secure,
            &config.dc_ip,
            config.worker_domains(),
        ))?)
        .into();
        Ok(Self {
            profile,
            hints: BTreeMap::new(),
        })
    }

    pub(crate) fn load(path: &Path, config: &Config) -> Result<Self> {
        let mut hints: BTreeMap<String, Hint> = match File::open(path) {
            Ok(file) => {
                let mut bytes = Vec::new();
                file.take(65537).read_to_end(&mut bytes)?;
                ensure!(bytes.len() <= 65536, "route history exceeds 64 KiB");
                serde_json::from_slice(&bytes)?
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(error) => return Err(error.into()),
        };
        ensure!(hints.len() <= MAX_ROUTES, "too many cached routes");
        let timestamp = now();
        hints.retain(|key, hint| {
            key.len() == 64
                && key.bytes().all(|byte| byte.is_ascii_hexdigit())
                && hint.cost <= 8000
                && hint.measured <= timestamp
                && timestamp - hint.measured < MAX_AGE
        });
        Ok(Self {
            hints,
            ..Self::empty(config)?
        })
    }

    fn key(&self, route: &Route) -> String {
        let mut digest = Sha256::new();
        digest.update(self.profile);
        digest.update(serde_json::to_vec(route).expect("route fields are JSON primitives"));
        hex(&digest.finalize())
    }

    pub(crate) fn cost(&self, route: &Route) -> Option<u64> {
        if self.hints.is_empty() || route.kind == Kind::Tcp {
            return None;
        }
        let hint = self.hints.get(&self.key(route))?;
        let age = now().saturating_sub(hint.measured);
        (age < MAX_AGE).then_some(hint.cost + age / 600)
    }

    pub(crate) fn save(&self, path: &Path, metrics: &Metrics) -> Result<()> {
        let mut hints = self.hints.clone();
        let timestamp = now();
        let entries = metrics
            .0
            .lock()
            .map_err(|_| anyhow::anyhow!("route metrics unavailable"))?;
        if entries.is_empty() {
            return Ok(());
        }
        for entry in entries.iter() {
            if entry.route.kind == Kind::Tcp {
                continue;
            }
            let key = self.key(&entry.route);
            if entry.first_ms == 0 || entry.failures > 0 {
                hints.remove(&key);
                continue;
            }
            hints.insert(
                key,
                Hint {
                    measured: timestamp.saturating_sub(entry.touched.elapsed().as_secs()),
                    cost: entry.cost().min(8000),
                },
            );
        }
        drop(entries);
        hints.retain(|_, hint| timestamp.saturating_sub(hint.measured) < MAX_AGE);
        if hints.len() > MAX_ROUTES {
            let mut recent: Vec<_> = hints.into_iter().collect();
            recent.sort_unstable_by_key(|(_, hint)| (std::cmp::Reverse(hint.measured), hint.cost));
            hints = recent.into_iter().take(MAX_ROUTES).collect();
        }
        write_json(path, &hints)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_cost_is_private_scoped_and_expires() {
        let mut config = Config::fresh().unwrap();
        let route = Route {
            dc: 2,
            test: false,
            media: false,
            kind: Kind::WebSocket,
            endpoint: "private.example".into(),
        };
        let path = std::env::temp_dir().join(format!(
            "tgws-{}.json",
            hex(&crate::crypto::random::<8>().unwrap())
        ));
        let metrics = Metrics::default();
        metrics.update(&route, |entry| {
            entry.connect_ms = 40;
            entry.first_ms = 80;
            entry.successes = 1;
        });
        History::load(&path, &config)
            .unwrap()
            .save(&path, &metrics)
            .unwrap();
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(!content.contains(&route.endpoint) && !content.contains(&config.secret));
        let mut history = History::load(&path, &config).unwrap();
        assert_eq!(history.cost(&route), Some(60));
        config.no_secure = !config.no_secure;
        assert_eq!(History::load(&path, &config).unwrap().cost(&route), None);
        history.hints.values_mut().next().unwrap().measured = now() - MAX_AGE;
        assert_eq!(history.cost(&route), None);
        std::fs::write(&path, b"invalid").unwrap();
        assert!(History::load(&path, &config).is_err());
        std::fs::remove_file(path).unwrap();
    }
}
