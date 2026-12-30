import type { StoredRequest } from "./store.ts";

function escapeHtml(text: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, (c) => entities[c]);
}

function card(r: StoredRequest): string {
  const t = r.triage;
  const id = encodeURIComponent(r.id);
  const canDecide = r.status === "review" || r.status === "failed";
  const form = canDecide
    ? `<form method="post" action="/requests/${id}/approve">
<textarea name="reply" rows="4" required>${escapeHtml(r.reply ?? t?.reply ?? "")}</textarea>
<button>Approve and send</button>
<button formaction="/requests/${id}/reject" formnovalidate>Reject</button></form>`
    : r.reply
      ? `<p><b>Reply:</b> ${escapeHtml(r.reply)}</p>`
      : "";
  return `<article><h2>${escapeHtml(r.title)}</h2>
<small>${escapeHtml(r.requester)} · ${r.status} · ${t ? `${t.category} · ${t.priority} priority` : "not triaged"}</small>
<p>${escapeHtml(r.description)}</p>
${t ? `<p><b>Next steps:</b> ${escapeHtml(t.nextSteps)}</p>` : ""}
${r.triageError ? `<p><b>AI triage unavailable:</b> ${escapeHtml(r.triageError)}. Write the reply yourself.</p>` : ""}
${form}</article>`;
}

export function renderDashboard(items: StoredRequest[]): string {
  return `<!doctype html><meta charset="utf-8"><title>Request assistant</title>
<style>body{font-family:system-ui;max-width:46rem;margin:2rem auto;padding:0 1rem}article{border:1px solid #ccc;border-radius:8px;padding:1rem;margin-bottom:1rem}h2{margin:0;font-size:1.1rem}textarea{width:100%;font:inherit;margin-bottom:.5rem}</style>
<h1>Requests</h1><p><a href="/">Refresh</a></p>${items.map(card).join("") || "<p>No requests yet.</p>"}`;
}
