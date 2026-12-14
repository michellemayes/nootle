//! Stopping an Ask Nootle answer while the model is still writing it.
//!
//! A command runs its work inside [`ChatRuns::run`]; the model call inside it
//! goes through [`until_stopped`]. Only the model call can be stopped, so a
//! stop never lands halfway through the changes a reply asked for.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Mutex, MutexGuard};

use tokio_util::sync::CancellationToken;

/// The error a stopped answer fails with. The app matches this exact text.
#[derive(Debug)]
pub struct Stopped;

impl std::fmt::Display for Stopped {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Answer stopped")
    }
}

impl std::error::Error for Stopped {}

tokio::task_local! {
    static STOP: CancellationToken;
}

/// Answers in progress, by the run id the app sent with the question.
#[derive(Default)]
pub struct ChatRuns(Mutex<HashMap<String, CancellationToken>>);

impl ChatRuns {
    fn runs(&self) -> MutexGuard<'_, HashMap<String, CancellationToken>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Runs `work` so that [`ChatRuns::stop`] with `run_id` can stop its model call.
    pub async fn run<F: Future>(&self, run_id: Option<String>, work: F) -> F::Output {
        let Some(id) = run_id else {
            return work.await;
        };
        // A stop that arrives before the run starts has already left a cancelled token.
        let token = self.runs().entry(id.clone()).or_default().clone();
        let out = STOP.scope(token, work).await;
        self.runs().remove(&id);
        out
    }

    pub fn stop(&self, run_id: &str) {
        self.runs()
            .entry(run_id.to_string())
            .or_default()
            .cancel();
    }
}

/// Awaits a model call, failing with [`Stopped`] if its run is stopped first.
pub async fn until_stopped<T>(
    call: impl Future<Output = anyhow::Result<T>>,
) -> anyhow::Result<T> {
    let Ok(token) = STOP.try_with(CancellationToken::clone) else {
        return call.await;
    };
    tokio::select! {
        biased;
        _ = token.cancelled() => Err(Stopped.into()),
        out = call => out,
    }
}

pub fn is_stopped(e: &anyhow::Error) -> bool {
    e.downcast_ref::<Stopped>().is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_stop_ends_the_model_call() {
        let runs = std::sync::Arc::new(ChatRuns::default());
        let stopper = runs.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            stopper.stop("r1");
        });
        let out = runs
            .run(
                Some("r1".into()),
                until_stopped(std::future::pending::<anyhow::Result<()>>()),
            )
            .await;
        assert!(is_stopped(&out.unwrap_err()));
        assert!(runs.runs().is_empty());
    }

    #[tokio::test]
    async fn a_stop_sent_before_the_run_starts_still_counts() {
        let runs = ChatRuns::default();
        runs.stop("early");
        let out = runs
            .run(Some("early".into()), until_stopped(async { Ok(1) }))
            .await;
        assert!(is_stopped(&out.unwrap_err()));
    }

    #[tokio::test]
    async fn without_a_run_the_call_just_runs() {
        assert_eq!(until_stopped(async { Ok(7) }).await.unwrap(), 7);
        let runs = ChatRuns::default();
        let out = runs
            .run(Some("other".into()), until_stopped(async { Ok(2) }))
            .await;
        assert_eq!(out.unwrap(), 2);
    }
}
