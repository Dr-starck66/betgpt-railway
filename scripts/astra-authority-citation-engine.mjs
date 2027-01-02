import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const SITE = "https://betgpt.live";
const OUTPUT_ROOT = path.resolve(process.env.ASTRA_AUTHORITY_OUT || "data/authority");
let OUT = OUTPUT_ROOT;
const PUBLISH_REQUESTED = process.argv.includes("--zenodo");
if (PUBLISH_REQUESTED && process.env.ASTRA_ZENODO_APPROVED !== "true") throw new Error("Zenodo requires explicit publication approval");
const RUN_AT = new Date().toISOString();
const ZENODO_TOKEN = String(process.env.ZENODO_TOKEN || "").trim();

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "user-agent": "ASTRA-AUTHORITY-CITATION-ENGINE/1.0 (+https://betgpt.live/press)" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return await res.text();
}

function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}

function normalizeRadar(items) {
  const seen = new Set();
  return items
    .map((x) => ({
      title: String(x.title || "").trim(),
      url: String(x.url || "").trim(),
      domain: domainOf(x.url),
      seenAt: String(x.seendate || x.date || RUN_AT),
      language: String(x.language || ""),
      sourceCountry: String(x.sourcecountry || ""),
    }))
    .filter((x) => x.title && /^https?:\/\//.test(x.url))
    .filter((x) => {
      const key = x.url.replace(/[?#].*$/, "");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .filter((x) => !/(betgpt\.live|pinterest\.|facebook\.|instagram\.|tiktok\.)/i.test(x.url))
    .slice(0, 80);
}

async function gdeltRadar() {
  const queries = [
    '("pronostics sportifs" OR "pronostics football" OR "site de pronostics")',
    '("football prediction" OR "sports betting prediction") AND (AI OR model OR data)',
  ];
  const all = [];
  let sourceFailures = 0;
  for (const query of queries) {
    const u = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
    u.searchParams.set("query", query);
    u.searchParams.set("mode", "artlist");
    u.searchParams.set("maxrecords", "25");
    u.searchParams.set("timespan", "7d");
    u.searchParams.set("sort", "datedesc");
    u.searchParams.set("format", "json");
    try {
      const raw = await fetchText(u.toString());
      const data = JSON.parse(raw);
      const rows = Array.isArray(data.articles) ? data.articles : Array.isArray(data.items) ? data.items : [];
      all.push(...rows.map((row) => ({ ...row, discoverySource: "GDELT DOC 2.0" })));
    } catch (error) {
      sourceFailures += 1;
      console.warn("ASTRA_AUTHORITY_RADAR_SOURCE_PARTIAL", query, String(error));
    }
  }

  const gdelt = normalizeRadar(all).map((x) => ({ ...x, discoverySource: "GDELT DOC 2.0" }));
  if (gdelt.length > 0) return gdelt;

  const rss = await rssRadar();
  if (rss.length > 0) {
    console.log("ASTRA_AUTHORITY_RADAR_FALLBACK_PASS", JSON.stringify({ sourceFailures, items: rss.length }));
    return rss;
  }

  console.warn("ASTRA_AUTHORITY_RADAR_EMPTY", JSON.stringify({ sourceFailures }));
  return [];
}


function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function rssTag(block, tag) {
  const m = block.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + tag + ">", "i"));
  return m ? decodeXml(m[1]) : "";
}

function googleNewsItems(xml) {
  return [...String(xml).matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((m) => {
    const block = m[1];
    const sourceMatch = block.match(/<source(?:\s+url="([^"]+)")?[^>]*>([\s\S]*?)<\/source>/i);
    const sourceUrl = sourceMatch?.[1] ? decodeXml(sourceMatch[1]) : "";
    const sourceName = sourceMatch?.[2] ? decodeXml(sourceMatch[2]) : "";
    return {
      title: rssTag(block, "title"),
      url: rssTag(block, "link"),
      date: rssTag(block, "pubDate"),
      sourceUrl,
      sourceName,
      language: "fr",
      sourcecountry: "FR",
    };
  });
}

async function rssRadar() {
  const queries = [
    "pronostics football",
    "site de pronostics football",
    "paris sportifs intelligence artificielle football",
    "football prediction AI data",
  ];
  const all = [];
  for (const query of queries) {
    const u = new URL("https://news.google.com/rss/search");
    u.searchParams.set("q", query);
    u.searchParams.set("hl", "fr");
    u.searchParams.set("gl", "FR");
    u.searchParams.set("ceid", "FR:fr");
    try {
      const xml = await fetchText(u.toString());
      all.push(...googleNewsItems(xml));
    } catch (error) {
      console.warn("ASTRA_AUTHORITY_RSS_SOURCE_PARTIAL", query, String(error));
    }
  }

  const normalized = normalizeRadar(
    all.map((x) => ({
      ...x,
      sourcecountry: x.sourcecountry,
      publisherDomain: domainOf(x.sourceUrl),
    })),
  );

  return normalized.map((x) => {
    const original = all.find((a) => String(a.url).trim() === x.url);
    return {
      ...x,
      sourceName: original?.sourceName || "",
      publisherDomain: domainOf(original?.sourceUrl || "") || x.domain,
      discoverySource: "Google News RSS",
    };
  });
}

function buildReadme(summary, hashes) {
  return `# BetGPT public prediction evidence pack

Generated: ${RUN_AT}

Evidence source: ${JSON.stringify(summary.source)}

Historical evidence is not current data.

Canonical site: ${SITE}

This package mirrors BetGPT's public evidence surfaces so journalists, analysts and independent reviewers can audit the same material without relying on marketing claims.

## Files

- \`evidence.json\` — machine-readable public prediction register
- \`evidence.csv\` — CSV export of the public register
- \`citation.json\` — canonical citation metadata and proof URLs
- \`radar.json\` — recent editorial opportunities discovered from public news coverage

## Snapshot

- Public register rows: ${summary.count}
- JSON SHA-256: \`${hashes.json}\`
- CSV SHA-256: \`${hashes.csv}\`

## Citation

Preferred short citation:

> BetGPT (betgpt.live), public football prediction register.

Use the methodology and ledger before quoting performance metrics. BetGPT does not claim to be a bookmaker and does not guarantee profit.

## Verification

Methodology: ${SITE}/methodology  
Ledger: ${SITE}/ledger  
Prediction history: ${SITE}/prediction-history  
Precision report: ${SITE}/rapports/precision  
Evidence JSON: ${summary.source.base}/evidence.json  
Evidence CSV: ${summary.source.base}/evidence.csv
`;
}

async function zenodoPublish(files, citation) {
  if (!ZENODO_TOKEN) {
    console.log("ASTRA_AUTHORITY_ZENODO_SKIPPED missing=ZENODO_TOKEN");
    return { status: "SKIPPED_NO_TOKEN" };
  }
  const headers = {
    authorization: `Bearer ${ZENODO_TOKEN}`,
    "content-type": "application/json",
  };
  const create = await fetch("https://zenodo.org/api/deposit/depositions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      metadata: {
        title: "BetGPT Public Football Prediction Evidence Dataset",
        upload_type: "dataset",
        description:
          "Public snapshot of BetGPT football predictions and audit metadata. Includes timestamped evidence exports and links to the public methodology, ledger and prediction history.",
        creators: [{ name: "BetGPT", affiliation: "betgpt.live" }],
        keywords: ["football", "sports predictions", "probability", "Brier score", "prediction audit"],
        related_identifiers: [{ identifier: SITE, relation: "isSupplementTo", scheme: "url" }],
      },
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (create.status !== 201) throw new Error(`ZENODO_CREATE_${create.status}: ${await create.text()}`);
  const dep = await create.json();
  for (const file of files) {
    const body = new FormData();
    body.set("name", path.basename(file));
    body.set("file", new Blob([await fs.readFile(file)]), path.basename(file));
    const upload = await fetch(`https://zenodo.org/api/deposit/depositions/${dep.id}/files`, {
      method: "POST",
      headers: { authorization: `Bearer ${ZENODO_TOKEN}` },
      body,
      signal: AbortSignal.timeout(60000),
    });
    if (upload.status !== 201) throw new Error(`ZENODO_UPLOAD_${upload.status}: ${await upload.text()}`);
  }
  const publish = await fetch(`https://zenodo.org/api/deposit/depositions/${dep.id}/actions/publish`, {
    method: "POST",
    headers: { authorization: `Bearer ${ZENODO_TOKEN}` },
    signal: AbortSignal.timeout(30000),
  });
  if (publish.status !== 202) throw new Error(`ZENODO_PUBLISH_${publish.status}: ${await publish.text()}`);
  const published = await publish.json();
  citation.zenodo = {
    doi: published.doi || null,
    doiUrl: published.doi_url || null,
    recordId: published.record_id || null,
  };
  console.log("ASTRA_AUTHORITY_ZENODO_PASS", JSON.stringify(citation.zenodo));
  return { status: "PUBLISHED", ...citation.zenodo };
}

const ARCHIVE_COMMIT = "7dd0f711aa64a6dce4e8307dbf6409ca00c8187a";
const ARCHIVE = "https://raw.githubusercontent.com/Dr-starck66/betgpt-railway/" + ARCHIVE_COMMIT + "/data/authority";
let source = { mode: "live", base: SITE };
async function loadEvidence() {
  try {
    if (process.argv.includes("--historical")) throw new Error("Historical audit requested");
    const pair = await Promise.all([fetchText(SITE + "/evidence.json"), fetchText(SITE + "/evidence.csv")]);
    if (!Array.isArray(JSON.parse(pair[0]).items) || !pair[1].startsWith("id,matchId,")) throw new Error("Invalid live evidence");
    return pair;
  } catch (error) {
    console.warn("ASTRA_AUTHORITY_LIVE_UNAVAILABLE", String(error));
    if (process.argv.includes("--zenodo")) throw new Error("Historical fallback cannot auto-publish to Zenodo");
    const expected = ["03afe8af03edcd224d709d1c66cc5f35746f8b59", "5d2619e42ca63a7ba372e64371a9a9dd0739d54d"];
    const expectedSha256 = ["55debf6096bb6f97796a3eafd9af78681dcb1726b062c62a64eebee81bd14132", "c6029054ad674975c395f5a9b7f734263c4f1d436ac5bbe68711f80578096087"];
    function verify(pair) {
      for (let i = 0; i < pair.length; i++) {
        const bytes = Buffer.from(pair[i], "utf8");
        const actual = crypto.createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
        if (actual !== expected[i] || sha256(bytes) !== expectedSha256[i]) throw new Error("Historical archive integrity mismatch: " + i);
      }
      const d = JSON.parse(pair[0]);
      if (d.count !== 992 || d.items?.length !== 80 || pair[1].trimEnd().split("\n").length !== 993) throw new Error("Historical archive structure mismatch");
      return pair;
    }
    const names = ["evidence.json", "evidence.csv"];
    const historyDirectory = path.join(OUTPUT_ROOT, "historical", "2026-10-28");
    let pair;
    let retrievedVia;
    try {
      pair = verify(await Promise.all(names.map(name => fetchText(ARCHIVE + "/" + name))));
      retrievedVia = "pinned-github";
    } catch (archiveError) {
      console.warn("ASTRA_AUTHORITY_REMOTE_ARCHIVE_UNAVAILABLE", String(archiveError));
      let found = false;
      for (const dir of [historyDirectory, OUTPUT_ROOT]) {
        try {
          pair = verify(await Promise.all(names.map(name => fs.readFile(path.join(dir,name), "utf8"))));
          retrievedVia = "verified-local-archive";
          found = true; break;
        } catch (localError) { console.warn("ASTRA_AUTHORITY_LOCAL_ARCHIVE_REJECTED", String(localError)); }
      }
      if (!found) throw new Error("No authentic historical archive available");
    }
    source = { mode: "historical", base: ARCHIVE, commit: ARCHIVE_COMMIT, snapshotAt: "2026-10-28T07:34:56.423Z", liveVerified: false, retrievedVia };
    OUT = historyDirectory;
    return pair;
  }
}
const [[jsonRaw, csvRaw], radar] = await Promise.all([loadEvidence(), gdeltRadar()]);
await fs.mkdir(OUT, { recursive: true });

const evidence = JSON.parse(jsonRaw);
const count = Number(evidence.count ?? (Array.isArray(evidence.items) ? evidence.items.length : 0));
const hashes = { json: sha256(jsonRaw), csv: sha256(csvRaw) };
const summary = { count, generatedAt: RUN_AT, source };

const citation = {
  schema: "astra-authority-citation/v1",
  name: "BetGPT",
  canonicalUrl: SITE,
  description: "Plateforme française d’analyse football et de pronostics sportifs assistés par modèle.",
  generatedAt: RUN_AT,
  preferredCitation: "BetGPT (betgpt.live), public football prediction register.",
  proof: {
    methodology: `${SITE}/methodology`,
    dataSources: `${SITE}/data-sources`,
    ledger: `${SITE}/ledger`,
    predictionHistory: `${SITE}/prediction-history`,
    precisionReport: `${SITE}/rapports/precision`,
    evidenceJson: `${source.base}/evidence.json`,
    evidenceCsv: `${source.base}/evidence.csv`,
  },
  hashes,
  source,
  rows: count,
  caveat:
    "Performance figures must be quoted with sample size, market definition and methodology. Historical simulations are not realized profits.",
};

const files = {
  evidenceJson: path.join(OUT, "evidence.json"),
  evidenceCsv: path.join(OUT, "evidence.csv"),
  citation: path.join(OUT, "citation.json"),
  radar: path.join(OUT, "radar.json"),
  readme: path.join(OUT, "README.md"),
  hfReadme: path.join(OUT, "HUGGINGFACE_README.md"),
  zenodoMeta: path.join(OUT, "zenodo-metadata.json"),
  outreachQueue: path.join(OUT, "outreach-queue.json"),
};

const outreach = radar.slice(0, 30).map((x) => ({
  ...x,
  status: "REVIEW",
  fitReason:
    "Article récent lié aux pronostics, à la prédiction football ou aux modèles de données. Vérifier l’auteur et l’angle avant tout contact.",
  suggestedAsset: `${SITE}/press`,
  prohibited: ["paid-placement", "fake-review", "bulk-spam"],
}));

await Promise.all([
  fs.writeFile(files.evidenceJson, jsonRaw),
  fs.writeFile(files.evidenceCsv, csvRaw),
  fs.writeFile(files.citation, JSON.stringify(citation, null, 2) + "\n"),
  fs.writeFile(files.radar, JSON.stringify({ generatedAt: RUN_AT, items: radar }, null, 2) + "\n"),
  fs.writeFile(files.readme, buildReadme(summary, hashes)),
  fs.writeFile(
    files.hfReadme,
    `---\npretty_name: BetGPT Public Football Prediction Evidence\nlanguage:\n- fr\ntags:\n- football\n- sports\n- predictions\n- probability\n---\n\n# BetGPT Public Football Prediction Evidence\n\nEvidence source: ${JSON.stringify(source)}

Historical archives are not current data.\n\nThis dataset mirror contains the public BetGPT prediction evidence export. Use ${SITE}/methodology and ${SITE}/prediction-history to interpret the fields. Losses remain visible; missing values are not fabricated.\n\nPreferred citation: **BetGPT (betgpt.live), public football prediction register.**\n`,
  ),
  fs.writeFile(
    files.zenodoMeta,
    JSON.stringify(
      {
        title: "BetGPT Public Football Prediction Evidence Dataset",
        upload_type: "dataset",
        description: `Evidence snapshot (${source.mode}); source: ${source.base}. Historical archives are not current data.`,
        creators: [{ name: "BetGPT", affiliation: "betgpt.live" }],
        keywords: ["football", "sports predictions", "probability", "prediction audit"],
      },
      null,
      2,
    ) + "\n",
  ),
  fs.writeFile(files.outreachQueue, JSON.stringify({ generatedAt: RUN_AT, items: outreach }, null, 2) + "\n"),
]);

if (process.argv.includes("--zenodo")) {
  await zenodoPublish([files.evidenceJson, files.evidenceCsv, files.citation, files.readme], citation);
  await fs.writeFile(files.citation, JSON.stringify(citation, null, 2) + "\n");
}

console.log(
  source.mode === "historical" ? "ASTRA_AUTHORITY_HISTORICAL_PARTIAL" : "ASTRA_AUTHORITY_CITATION_ENGINE_PASS",
  JSON.stringify({ generatedAt: RUN_AT, rows: count, radar: radar.length, hashes, source }),
);
