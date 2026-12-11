import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { scannerAvailable, scannerRequest } from "./api/documentScannerApi.js";
import "./ScanUsagePage.css";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const costFormat = new Intl.NumberFormat(undefined, {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 8,
});
const statuses = { SCANNING: "Started", READY: "Completed", FAILED: "Failed", VALIDATION_BLOCKED: "Blocked" };

export default function ScanUsagePage() {
  const [page, setPage] = useState({ records: [], nextCursor: null });
  const [cursor, setCursor] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(null);

  useEffect(() => {
    if (!scannerAvailable) {
      setError("The scanner API is not configured for this environment.");
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const query = cursor ? "?" + new URLSearchParams({ cursor }) : "";
    scannerRequest("/admin-usage" + query, { signal: controller.signal })
      .then(({ records, nextCursor }) => {
        if (!Array.isArray(records)) throw new Error("Scan usage is unavailable.");
        if (!controller.signal.aborted) {
          setPage((previous) => ({ records: cursor ? [...previous.records, ...records] : records, nextCursor }));
        }
      })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cursor, loadAttempt]);

  async function remove(record) {
    if (!window.confirm(`Delete the scan usage record for "${record.fileName}"?`)) return;
    setDeleting(record.id);
    setError("");
    try {
      await scannerRequest(`/admin-usage/${encodeURIComponent(record.id)}`, { method: "DELETE" });
      setPage((previous) => ({
        ...previous, records: previous.records.filter((entry) => entry.id !== record.id),
      }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setDeleting(null);
    }
  }

  return <main className="fk-scan-usage">
    <Link to="/my-family">Back to FamilyKit</Link>
    <h1>Scan Usage &amp; Cost</h1>
    <p>Model costs are estimates in USD. Partial token counts include the usage the provider reported.</p>
    {error && <p role="alert">{error}</p>}
    {error && !page.records.length && scannerAvailable &&
      <Link to="/login" state={{ forScanUsage: true }}>Sign in with an admin account</Link>}
    {page.records.length > 0 && <div className="fk-scan-usage-table" role="region" aria-label="Scan usage records" tabIndex={0}>
      <table>
        <thead><tr>{["File name", "Scan time", "Status", "Model used", "Input tokens", "Output tokens",
          "Estimated cost", "Actions"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{page.records.map((record) => {
          const models = record.models;
          const totals = (key) => {
            if (!models.length) return "Unavailable";
            const total = models.reduce((sum, model) => sum + model[key], 0);
            return models.some((model) => model.missingUsage)
              ? (total ? `${total.toLocaleString()} (partial)` : "Unavailable")
              : total.toLocaleString();
          };
          return <tr key={record.id}>
            <th scope="row">{record.fileName}</th>
            <td>{dateFormat.format(new Date(record.startedAt))}</td>
            <td>{statuses[record.status] || record.status}</td>
            <td>{models.map(({ model, provider }) => <div key={provider + "/" + model}>{model}</div>)}
              {!models.length && "Unavailable"}</td>
            <td>{totals("inputTokens")}</td>
            <td>{totals("outputTokens")}</td>
            <td>{record.estimatedCostUsd == null ? "Unavailable" : costFormat.format(record.estimatedCostUsd)}</td>
            <td><button type="button" disabled={Boolean(deleting) || loading} onClick={() => remove(record)}
              aria-label={`Delete usage record for ${record.fileName}`}>Delete</button></td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    {loading && <p role="status">Loading scan usage…</p>}
    {!loading && !error && !page.records.length && <p>No scan usage records yet.</p>}
    {page.nextCursor && <button type="button" disabled={loading || Boolean(deleting)} onClick={() => {
      setError("");
      setLoading(true);
      setCursor(page.nextCursor);
      setLoadAttempt((attempt) => attempt + 1);
    }}>Load more</button>}
  </main>;
}
