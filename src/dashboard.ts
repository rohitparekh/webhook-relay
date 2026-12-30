// Dashboard styled as a dispatch desk: each request is a routing slip with a visible route.
import type { Status, StoredRequest } from "./store.ts";

function escapeHtml(text: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return text.replace(/[&<>"']/g, (c) => entities[c]);
}

const LABELS: Record<Status, string> = {
  triaging: "Drafting",
  review: "Needs your review",
  sending: "Sending",
  delivered: "Delivered",
  failed: "Delivery failed",
  rejected: "Rejected",
};

const STOPS = ["Received", "Drafted", "Approved", "Delivered"];
// How many stops of the route each status has completed.
const REACHED: Record<Status, number> = { triaging: 1, review: 2, rejected: 2, sending: 3, failed: 3, delivered: 4 };

function route(status: Status): string {
  const stopped = status === "failed" || status === "rejected";
  return `<ol class="route">${STOPS.map((name, i) => {
    const state = i < REACHED[status] ? "done" : i === REACHED[status] ? (stopped ? "stopped" : "next") : "";
    return `<li class="${state}">${name}</li>`;
  }).join("")}</ol>`;
}

function slip(r: StoredRequest, index: number): string {
  const t = r.triage;
  const id = encodeURIComponent(r.id);
  const form =
    r.status === "review" || r.status === "failed"
      ? `<form method="post" action="/requests/${id}/approve">
<label for="reply-${index}">Reply to ${escapeHtml(r.requester)}</label>
<textarea id="reply-${index}" name="reply" rows="3" required>${escapeHtml(r.reply ?? t?.reply ?? "")}</textarea>
<div class="actions"><button class="send">Approve and send</button>
<button class="reject" formaction="/requests/${id}/reject" formnovalidate>Reject</button></div></form>`
      : r.reply
        ? `<blockquote><span>Reply</span>${escapeHtml(r.reply)}</blockquote>`
        : "";
  const time = r.receivedAt ? r.receivedAt.slice(0, 16).replace("T", " ") + " UTC" : "";

  return `<article class="${r.status}" style="--i:${index}">
<header><p class="status">${LABELS[r.status]}</p>
${t ? `<p class="tags"><span>${t.category}</span><span class="${t.priority}">${t.priority} priority</span></p>` : ""}</header>
<h2>${escapeHtml(r.title)}</h2>
<p class="from">${escapeHtml(r.requester)} <time>${time}</time></p>
${r.description ? `<p class="description">${escapeHtml(r.description)}</p>` : ""}
${route(r.status)}
${t ? `<p class="next-steps"><b>Next steps</b> ${escapeHtml(t.nextSteps)}</p>` : ""}
${r.triageError ? `<p class="warning">AI triage unavailable: ${escapeHtml(r.triageError)}. Write the reply yourself.</p>` : ""}
${form}</article>`;
}

const STYLE = `
:root{--paper:#e9ede6;--slip:#fbfcf8;--ink:#14231f;--muted:#5b6b65;--line:#c5cec6;--signal:#ff5a1f;--go:#0f7a58;--stop:#b3261e}
*{box-sizing:border-box}
body{margin:0;color:var(--ink);font:16px/1.55 "IBM Plex Sans",sans-serif;background:var(--paper) radial-gradient(var(--line) 1px,transparent 1px) 0 0/22px 22px}
main{max-width:52rem;margin:0 auto;padding:3rem 1.25rem}
.top{display:flex;flex-wrap:wrap;gap:1.5rem;justify-content:space-between;align-items:flex-end;border-bottom:3px solid var(--ink);padding-bottom:1.25rem;margin-bottom:2rem}
h1{font:800 clamp(2.4rem,7vw,4rem)/.95 "Bricolage Grotesque",sans-serif;letter-spacing:-.03em;margin:0}
h1 em{font-style:normal;color:var(--signal)}
dl{display:flex;gap:1.75rem;margin:0}
dt{font-size:.8rem;color:var(--muted)}
dd{margin:0;font:500 2rem/1.1 "IBM Plex Mono",monospace}
a{color:var(--ink);font-weight:600;text-underline-offset:4px}
article{background:var(--slip);border:1px solid var(--line);border-left:8px solid var(--muted);padding:1.5rem 1.75rem;margin-bottom:1.5rem;box-shadow:0 14px 30px -24px var(--ink);animation:in .45s ease-out both;animation-delay:calc(var(--i)*70ms)}
@keyframes in{from{opacity:0;transform:translateY(14px)}}
article.review{border-left-color:var(--signal)}
article.delivered{border-left-color:var(--go)}
article.failed,article.rejected{border-left-color:var(--stop)}
header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.5rem}
header p{margin:0}
.status{font-weight:600;font-size:.9rem}
.tags{display:flex;gap:.4rem}
.tags span{font:.78rem "IBM Plex Mono",monospace;border:1px solid var(--line);border-radius:99px;padding:.1rem .65rem}
.tags .high{background:var(--ink);border-color:var(--ink);color:var(--slip)}
h2{font:700 1.55rem/1.2 "Bricolage Grotesque",sans-serif;margin:.75rem 0 0;overflow-wrap:anywhere}
.from{margin:.15rem 0;color:var(--muted);font-size:.9rem}
time{font-family:"IBM Plex Mono",monospace;margin-left:.6rem;font-size:.8rem}
.description{overflow-wrap:anywhere}
.route{display:grid;grid-template-columns:repeat(4,1fr);list-style:none;padding:0;margin:1.5rem 0}
.route li{position:relative;padding-top:1.5rem;font-size:.8rem;color:var(--muted)}
.route li::before{content:"";position:absolute;top:0;left:0;width:14px;height:14px;border:2px solid var(--line);border-radius:50%;background:var(--slip);z-index:1}
.route li:not(:last-child)::after{content:"";position:absolute;top:6px;left:14px;right:0;height:2px;background:var(--line)}
.route .done{color:var(--ink);font-weight:600}
.route .done::before{background:var(--ink);border-color:var(--ink)}
.route .done:not(:last-child)::after{background:var(--ink)}
.route .next::before{border-color:var(--signal);box-shadow:0 0 0 5px #ff5a1f33}
.route .stopped::before{background:var(--stop);border-color:var(--stop)}
.next-steps{border-top:1px dashed var(--line);padding-top:1rem}
.next-steps b{margin-right:.5rem}
.warning{background:#fff0d6;border-left:3px solid #c77700;padding:.6rem .9rem}
label,blockquote span{display:block;font-weight:600;font-size:.85rem;margin-bottom:.35rem}
textarea{width:100%;font:inherit;color:inherit;background:#fff;border:1px solid var(--line);border-radius:4px;padding:.75rem .9rem;resize:vertical}
blockquote{margin:1rem 0 0;background:var(--paper);padding:.9rem 1rem;border-radius:4px}
.actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:.75rem}
button{font:600 .95rem "IBM Plex Sans",sans-serif;border-radius:4px;padding:.65rem 1.25rem;cursor:pointer;border:2px solid var(--ink)}
.send{background:var(--ink);color:var(--slip)}
.send:hover{background:var(--go);border-color:var(--go)}
.reject{background:transparent;color:var(--ink)}
.reject:hover{color:var(--stop);border-color:var(--stop)}
:focus-visible{outline:3px solid var(--signal);outline-offset:2px}
.empty{border:2px dashed var(--line);padding:3rem 1.5rem;text-align:center;color:var(--muted)}
@media(max-width:520px){article{padding:1.25rem 1rem}.route li{font-size:.7rem}}
@media(prefers-reduced-motion:reduce){article{animation:none}}
`;

export function renderDashboard(items: StoredRequest[]): string {
  const count = (status: Status) => items.filter((r) => r.status === status).length;
  // Reload by itself only while work is in progress and there is no draft to lose edits on.
  const busy = items.some((r) => r.status === "triaging" || r.status === "sending");
  const editing = items.some((r) => r.status === "review" || r.status === "failed");

  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${busy && !editing ? '<meta http-equiv="refresh" content="3">' : ""}<title>Request desk</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@700;800&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;600&display=swap">
<style>${STYLE}</style>
<main><div class="top"><div><h1>Request<br><em>desk</em></h1></div>
<dl><div><dt>To review</dt><dd>${count("review")}</dd></div><div><dt>Delivered</dt><dd>${count("delivered")}</dd></div><div><dt>Failed</dt><dd>${count("failed")}</dd></div></dl></div>
<p><a href="/">Refresh</a></p>
${items.map(slip).join("") || '<p class="empty">No requests yet. Send one with <code>npm run send</code>.</p>'}</main>`;
}
