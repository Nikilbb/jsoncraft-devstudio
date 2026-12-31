// JsonCraft — Private Client-Side JSON Formatter, Tree Viewer, TS/CSV Converter & Diff Workbench

const SAMPLE = {
  service: "gtm-signal-engine",
  version: "2.4.0",
  active: true,
  leads: [
    { company: "Northbeam Labs", stage: "Series B", score: 95, qualified: true },
    { company: "Kestrel Cloud", stage: "Series A", score: 88, qualified: true },
    { company: "TinyBakery", stage: "Bootstrapped", score: 20, qualified: false },
  ],
  routing: {
    slaHoursHot: 4,
    slaHoursWarm: 24,
    ownerRegions: ["US-East", "US-West", "EU"],
  },
};

const COMPARE_SAMPLE = {
  service: "gtm-signal-engine",
  version: "2.5.0",
  active: true,
  routing: {
    slaHoursHot: 2,
    slaHoursWarm: 24,
    ownerRegions: ["US-East", "US-West", "EU", "APAC"],
  },
};

const $ = (id) => document.getElementById(id);
let activeTab = "tree";
let currentTs = "";
let currentCsv = "";

function countKeys(val) {
  if (!val || typeof val !== "object") return 0;
  if (Array.isArray(val)) return val.reduce((s, x) => s + countKeys(x), 0);
  return Object.keys(val).length + Object.values(val).reduce((s, x) => s + countKeys(x), 0);
}

function sortKeysDeep(val) {
  if (Array.isArray(val)) return val.map(sortKeysDeep);
  if (val && typeof val === "object") {
    return Object.keys(val)
      .sort()
      .reduce((acc, k) => {
        acc[k] = sortKeysDeep(val[k]);
        return acc;
      }, {});
  }
  return val;
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderTree(val, key = null, isRoot = false) {
  const prefix = key !== null ? `<span class="k">"${esc(key)}"</span>: ` : "";
  if (val === null) return `<div class="${isRoot ? "node-root" : "node"}">${prefix}<span class="null">null</span></div>`;
  if (typeof val === "string") return `<div class="${isRoot ? "node-root" : "node"}">${prefix}<span class="s">"${esc(val)}"</span></div>`;
  if (typeof val === "number") return `<div class="${isRoot ? "node-root" : "node"}">${prefix}<span class="n">${val}</span></div>`;
  if (typeof val === "boolean") return `<div class="${isRoot ? "node-root" : "node"}">${prefix}<span class="b">${val}</span></div>`;

  const isArr = Array.isArray(val);
  const entries = isArr ? val.map((v, i) => [i, v]) : Object.entries(val);
  const open = isArr ? `[${entries.length}]` : `{${entries.length}}`;
  const inner = entries.map(([k, v]) => renderTree(v, isArr ? null : k)).join("");
  return `<div class="${isRoot ? "node-root" : "node"}"><details open><summary>${prefix}<span class="null">${open}</span></summary>${inner}</details></div>`;
}

function cap(s) {
  const clean = s.replace(/[^a-zA-Z0-9_]/g, "_");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function jsonToTs(data) {
  const defs = [];
  function infer(val, name) {
    if (val === null) return "null";
    if (typeof val !== "object") return typeof val;
    if (Array.isArray(val)) {
      if (val.length === 0) return "unknown[]";
      return `${infer(val[0], name + "Item")}[]`;
    }
    const iface = cap(name);
    const fields = Object.entries(val).map(([k, v]) => `  ${/^[a-zA-Z_$][\w$]*$/.test(k) ? k : `"${k}"`}: ${infer(v, k)};`);
    defs.push(`export interface ${iface} {\n${fields.join("\n")}\n}`);
    return iface;
  }
  const rootType = infer(data, "Root");
  if (Array.isArray(data)) defs.push(`export type Root = ${rootType};`);
  return defs.reverse().join("\n\n");
}

function jsonToCsv(data) {
  let rows = Array.isArray(data) ? data : null;
  if (!rows && data && typeof data === "object") {
    const firstArr = Object.values(data).find((v) => Array.isArray(v) && v.length && typeof v[0] === "object");
    if (firstArr) rows = firstArr;
  }
  if (!rows || !rows.length || typeof rows[0] !== "object") {
    return "// Tip: Provide a JSON array of objects (or an object containing one) to export CSV.";
  }
  const cols = Array.from(new Set(rows.flatMap((r) => Object.keys(r || {}))));
  const cell = (v) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r?.[c])).join(","))].join("\n");
}

function computeDiff(a, b, path = "") {
  const out = [];
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b)) {
    out.push({ t: "chg", msg: `~ ${path || "root"}: ${JSON.stringify(a)} → ${JSON.stringify(b)}` });
    return out;
  }
  if (!a || typeof a !== "object") {
    if (a !== b) out.push({ t: "chg", msg: `~ ${path || "root"}: ${JSON.stringify(a)} → ${JSON.stringify(b)}` });
    return out;
  }
  const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
  for (const k of keys) {
    const p = path ? `${path}.${k}` : k;
    if (!(k in a)) out.push({ t: "add", msg: `+ ${p}: ${JSON.stringify(b[k])}` });
    else if (!(k in b)) out.push({ t: "rem", msg: `- ${p}: ${JSON.stringify(a[k])}` });
    else out.push(...computeDiff(a[k], b[k], p));
  }
  return out;
}

function update() {
  const raw = $("inputJson").value;
  const badge = $("statusBadge");
  try {
    const parsed = JSON.parse(raw);
    badge.textContent = "Valid JSON";
    badge.className = "status ok";
    $("statsBar").textContent = `${new Blob([raw]).size} bytes · ${countKeys(parsed)} keys`;
    $("tab-tree").innerHTML = renderTree(parsed, null, true);
    currentTs = jsonToTs(parsed);
    $("tab-ts").textContent = currentTs;
    currentCsv = jsonToCsv(parsed);
    $("tab-csv").textContent = currentCsv;

    const cmpRaw = $("compareJson").value.trim();
    if (cmpRaw) {
      try {
        const cmp = JSON.parse(cmpRaw);
        const diffs = computeDiff(parsed, cmp);
        $("diffOut").innerHTML = diffs.length
          ? diffs.map((d) => `<div class="diff-row ${d.t}">${esc(d.msg)}</div>`).join("")
          : `<div class="diff-row add">Identical — zero differences found.</div>`;
      } catch (e) {
        $("diffOut").innerHTML = `<div class="diff-row rem">Invalid JSON B: ${esc(e.message)}</div>`;
      }
    }
  } catch (err) {
    badge.textContent = `Error: ${err.message}`;
    badge.className = "status err";
  }
}

function init() {
  $("inputJson").value = JSON.stringify(SAMPLE, null, 2);
  $("compareJson").value = JSON.stringify(COMPARE_SAMPLE, null, 2);
  update();

  $("inputJson").addEventListener("input", update);
  $("compareJson").addEventListener("input", update);

  $("formatBtn").addEventListener("click", () => {
    try { $("inputJson").value = JSON.stringify(JSON.parse($("inputJson").value), null, 2); update(); } catch {}
  });
  $("minifyBtn").addEventListener("click", () => {
    try { $("inputJson").value = JSON.stringify(JSON.parse($("inputJson").value)); update(); } catch {}
  });
  $("sortBtn").addEventListener("click", () => {
    try { $("inputJson").value = JSON.stringify(sortKeysDeep(JSON.parse($("inputJson").value)), null, 2); update(); } catch {}
  });
  $("sampleBtn").addEventListener("click", () => { $("inputJson").value = JSON.stringify(SAMPLE, null, 2); update(); });
  $("clearBtn").addEventListener("click", () => { $("inputJson").value = ""; update(); });

  $("outTabs").addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    activeTab = btn.dataset.tab;
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === btn));
    document.querySelectorAll(".out-body").forEach((b) => b.classList.toggle("active", b.id === `tab-${activeTab}`));
  });

  $("copyBtn").addEventListener("click", async () => {
    const text = activeTab === "ts" ? currentTs : activeTab === "csv" ? currentCsv : $("inputJson").value;
    await navigator.clipboard.writeText(text);
    $("copyBtn").textContent = "Copied!";
    setTimeout(() => ($("copyBtn").textContent = "Copy"), 1200);
  });

  $("dlBtn").addEventListener("click", () => {
    const ext = activeTab === "ts" ? "types.ts" : activeTab === "csv" ? "data.csv" : "data.json";
    const text = activeTab === "ts" ? currentTs : activeTab === "csv" ? currentCsv : $("inputJson").value;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = ext;
    a.click();
  });

  $("themeBtn").addEventListener("click", () => {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    if (dark) { document.documentElement.removeAttribute("data-theme"); $("themeBtn").textContent = "Dark"; }
    else { document.documentElement.setAttribute("data-theme", "dark"); $("themeBtn").textContent = "Light"; }
  });
}

document.addEventListener("DOMContentLoaded", init);
