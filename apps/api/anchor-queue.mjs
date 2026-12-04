/**
 * Serial Concordium anchoring queue for lifecycle commitments (Issue #68).
 *
 * Transactions from one sender account must use consecutive nonces, so anchors are sent one at
 * a time. Each ledger entry ends as `anchored` (real tx hash), `unconfigured` (no signer, no
 * fake hash) or `failed` (network/node error, retryable). The commitment bytes themselves are
 * fixed at event time, so a delayed or retried anchor never changes the chain.
 */
export function createAnchorQueue({ ledger, anchorService, onChange = () => {} }) {
  let tail = Promise.resolve();

  async function anchorOne(key, payloadSha256) {
    const entry = ledger.find(key, item => item.payloadSha256 === payloadSha256);
    if (!entry || entry.status === "anchored") return entry;
    let updated;
    try {
      const result = await anchorService.anchorRegisterData(entry.encoded);
      updated = result?.anchored && /^[a-f0-9]{64}$/.test(result.txHash ?? "")
        ? ledger.update(key, payloadSha256, { status: "anchored", txHash: result.txHash, explorerUrl: result.explorerUrl,
          anchoredAt: result.anchoredAt ?? new Date().toISOString(), reason: null })
        : ledger.update(key, payloadSha256, { status: "unconfigured", reason: result?.reason ?? "Concordium signer is not configured" });
    } catch (error) {
      updated = ledger.update(key, payloadSha256, { status: "failed", reason: String(error?.message ?? error).slice(0, 200) });
    }
    onChange(key, updated);
    return updated;
  }

  function enqueue(key, payloadSha256) {
    const run = () => anchorOne(key, payloadSha256);
    const job = tail.then(run, run);
    tail = job.catch(() => {});
    return job;
  }

  /** Re-queue a failed/unconfigured/stale-pending entry. */
  function retry(key, payloadSha256) {
    const entry = ledger.find(key, item => item.payloadSha256 === payloadSha256);
    if (!entry || entry.status === "anchored") return Promise.resolve(entry);
    ledger.update(key, payloadSha256, { status: "pending", reason: null });
    return enqueue(key, payloadSha256);
  }

  return { enqueue, retry, idle: () => tail };
}
