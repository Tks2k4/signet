/**
 * Records the refreshed knowledge-manager demo walkthrough as a video.
 *
 * Two acts, one continuous recording:
 * 1. Terminal segment — an operator shell drives the running local demo:
 *    service status, an authored W3C SHACL Turtle policy registration, a
 *    draft rejected by it, the machine-readable validation report
 *    (`validator: shacl-v1`), advancing an ontology package and declaring it
 *    operator-current (which auto-creates a planned ontology-impact job),
 *    draining that automatic revalidation job, and `registry-operator verify
 *    publication`.
 *    A hidden pre-recording fixture registers the baseline ontology, a policy
 *    bound to it, and one certified skill so the automatic job has a real
 *    drifted candidate to revalidate.
 * 2. Browser segment — login → dashboard → skills → skill detail → graph →
 *    agents → ontology governance (current + drift + impact) → automatic
 *    revalidation job detail → policy/ontology packages → transparency →
 *    governance log → verified artifact bytes → Swagger → closing card.
 *
 * Env: WEBAPP_ORIGIN (default http://localhost:3200),
 *      API_ORIGIN (default http://localhost:3100),
 *      DEMO_API_TOKEN (required for the terminal act; an agk_… key),
 *      VIDEO_DIR (default data/demo-video under the webapp package).
 *
 * Record from a fresh demo:
 *   scripts/demo-local.sh demo
 *   DEMO_API_TOKEN=<agk_…> npm run demo:video
 *
 * Convert with (see service/webapp/knowledge-manager/README.md):
 *   ffmpeg -y -i data/demo-video/signet-demo-raw.webm \
 *     -c:v libx264 -pix_fmt yuv420p -crf 23 -preset medium \
 *     -movflags +faststart ../../../docs/demo/signet-demo.mp4
 */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { chromium, type Page } from 'playwright';

const WEBAPP_ORIGIN = process.env.WEBAPP_ORIGIN ?? 'http://localhost:3200';
const API_ORIGIN = process.env.API_ORIGIN ?? 'http://localhost:3100';
const VIDEO_DIR = process.env.VIDEO_DIR ?? path.resolve(process.cwd(), 'data/demo-video');
const REPO_ROOT = path.resolve(process.cwd(), '../../..');

const VIEWPORT = { width: 1280, height: 720 };

const DEMO_POLICY_TURTLE = `@prefix sh: <http://www.w3.org/ns/shacl#> .
<urn:policy:description> a sh:NodeShape ;
    sh:targetClass <urn:sg:entity-type:SKILL_VERSION> ;
    sh:property [ sh:path <urn:sg:property:description> ; sh:minCount 1 ; sh:message "description_required_by_demo_shacl_policy" ] .`;

// Plain-string init script: Playwright serializes function arguments via
// fn.toString(), and tsx/esbuild rewrites nested functions with __name(...)
// helpers that do not exist in the page — a string sidesteps transpilation
// entirely.
const CAPTION_INIT_SCRIPT = `
(function () {
  function install() {
    if (!document.body || document.getElementById('demo-caption')) return;
    var style = document.createElement('style');
    style.textContent =
      '#demo-caption{position:fixed;left:24px;bottom:24px;z-index:2147483647;background:rgba(17,24,39,.94);color:#fff;font:600 21px/1.35 -apple-system,system-ui,sans-serif;padding:14px 22px;border-radius:14px;max-width:76%;box-shadow:0 10px 34px rgba(0,0,0,.4);opacity:0;transition:opacity .25s ease}' +
      '#demo-caption.on{opacity:1}' +
      '#demo-caption small{display:block;font-weight:400;font-size:14px;color:#9ca3af;margin-top:3px;letter-spacing:.01em}';
    document.head.appendChild(style);
    var el = document.createElement('div');
    el.id = 'demo-caption';
    document.body.appendChild(el);
  }
  document.addEventListener('DOMContentLoaded', install);
  install();
})();
`;

const TERMINAL_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; height: 100%; background: #0b1120; }
  .term {
    position: fixed; inset: 24px 44px 92px 44px; display: flex; flex-direction: column;
    background: #0f172a; border: 1px solid #1e293b; border-radius: 12px; overflow: hidden;
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
    font-family: "SF Mono", Menlo, Monaco, "Cascadia Code", monospace;
  }
  .term-bar {
    display: flex; align-items: center; gap: 8px; padding: 10px 14px;
    background: #111c33; border-bottom: 1px solid #1e293b;
  }
  .dot { width: 12px; height: 12px; border-radius: 50%; }
  .dot.r { background: #f87171; } .dot.y { background: #fbbf24; } .dot.g { background: #34d399; }
  .term-title { margin-left: 10px; color: #64748b; font-size: 13px; }
  .term-body {
    flex: 1; padding: 14px 18px; overflow-y: auto; scrollbar-width: none;
    font-size: 13.5px; line-height: 1.5;
  }
  .term-body::-webkit-scrollbar { display: none; }
  .line { white-space: pre-wrap; word-break: break-all; margin: 0 0 2px; }
  .line.cmd { color: #e2e8f0; }
  .line.cmd .prompt { color: #34d399; }
  .line.out { color: #94a3b8; }
  .line.out.ok { color: #4ade80; }
  .cursor { color: #e2e8f0; animation: blink 1s steps(2, start) infinite; }
  @keyframes blink { to { visibility: hidden; } }
</style>
</head>
<body>
<div class="term">
  <div class="term-bar">
    <span class="dot r"></span><span class="dot y"></span><span class="dot g"></span>
    <span class="term-title">signet — operator shell (local demo)</span>
  </div>
  <div id="term-body" class="term-body"></div>
</div>
<script>
${CAPTION_INIT_SCRIPT}
window.__demo = {
  typeCommand: function (cmd, lines) {
    var body = document.getElementById('term-body');
    var line = document.createElement('div');
    line.className = 'line cmd';
    var prompt = document.createElement('span');
    prompt.className = 'prompt';
    prompt.textContent = 'signet demo \\u279c ';
    var typed = document.createElement('span');
    var cursor = document.createElement('span');
    cursor.className = 'cursor';
    cursor.textContent = '\\u258c';
    line.appendChild(prompt); line.appendChild(typed); line.appendChild(cursor);
    body.appendChild(line);
    var i = 0;
    var delay = cmd.length > 120 ? 10 : 18;
    return new Promise(function (resolve) {
      function step() {
        i += 2;
        typed.textContent = cmd.slice(0, i);
        body.scrollTop = body.scrollHeight;
        if (i < cmd.length) { setTimeout(step, delay); return; }
        cursor.remove();
        setTimeout(function () {
          (lines || []).forEach(function (text) {
            var out = document.createElement('div');
            out.className = 'line out' + (/(verified|true|shacl-v1|passed|completed)/.test(text) ? ' ok' : '');
            out.textContent = text;
            body.appendChild(out);
            body.scrollTop = body.scrollHeight;
          });
          setTimeout(resolve, 700);
        }, 280);
      }
      step();
    });
  }
};
</script>
</body>
</html>`;

type TerminalCommand = { typed: string; lines: string[] };

type TerminalCapture = {
  commands: TerminalCommand[];
  jobId: string;
  artifactSha256: string;
};

function runCapture(command: string, extraEnv: Record<string, string>): string[] {
  const output = execSync(command, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...extraEnv },
    shell: '/bin/bash',
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return output.split('\n').filter((line) => line.trim().length > 0);
}

async function apiJson<T>(
  pathName: string,
  method: 'GET' | 'POST',
  token: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(new URL(pathName, API_ORIGIN), {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${pathName} failed (${response.status}): ${text.slice(0, 300)}`);
  }
  return JSON.parse(text) as T;
}

async function prepareImpactFixture(token: string): Promise<void> {
  // Hidden baseline fixture: a certified skill bound to demo-ontology/v1 so
  // declaring demo-ontology/v2 current yields a real drifted candidate that
  // the auto-created revalidation job can process.
  await apiJson('/v1/ontology-packages', 'POST', token, {
    ontology_version: 'demo-ontology/v1',
    author: 'demo',
    description: 'Baseline skill-area ontology for the governance demo.',
    ontology: {
      kind: 'skill_area',
      concepts: [
        { id: 'data-processing' },
        { id: 'pii-handling', parents: ['data-processing'] },
        { id: 'public-data', parents: ['data-processing'] },
      ],
      disjoint: [['pii-handling', 'public-data']],
    },
  });
  await apiJson('/v1/policy-packages', 'POST', token, {
    policy_version: 'demo-impact-policy/v1',
    author: 'demo',
    shapes: {
      required_ontology_version: 'demo-ontology/v1',
      shapes: [
        {
          id: 'policy/impact',
          target: { entity_type: 'SKILL_VERSION' },
          properties: [{ path: 'description', minCount: 1, message: 'description_required' }],
        },
      ],
    },
  });
  await apiJson('/v1/skills/skill%3Ademo-impact-candidate/drafts', 'POST', token, {
    author: 'demo',
    description: 'Certified baseline skill used to demonstrate ontology-impact revalidation.',
    artifact: {
      content: '# Demo Impact Candidate\n\nA certified skill bound to demo-ontology/v1.\n',
      original_path: 'skills/demo-impact-candidate.md',
    },
    governance: {
      policy_version: 'demo-impact-policy/v1',
      ontology_version: 'demo-ontology/v1',
    },
  });
  for (const action of ['validate', 'publish', 'certify']) {
    await apiJson(`/v1/skills/skill%3Ademo-impact-candidate/versions/1/${action}`, 'POST', token, {
      author: 'demo',
    });
  }
}

async function captureTerminalCommands(token: string): Promise<TerminalCapture> {
  const scratch = path.join(VIDEO_DIR, 'scratch');
  mkdirSync(scratch, { recursive: true });
  writeFileSync(
    path.join(scratch, 'demo-policy.json'),
    JSON.stringify({
      policy_version: 'demo-shacl/v1',
      author: 'demo',
      shapes_format: 'shacl-turtle',
      require_validation: true,
      shapes: DEMO_POLICY_TURTLE,
    }),
  );
  writeFileSync(
    path.join(scratch, 'demo-draft.json'),
    JSON.stringify({
      author: 'demo',
      artifact: { content: '# shacl demo', original_path: 'skills/shacl-demo.md' },
      governance: { policy_version: 'demo-shacl/v1' },
    }),
  );
  writeFileSync(
    path.join(scratch, 'demo-ontology-v2.json'),
    JSON.stringify({
      ontology_version: 'demo-ontology/v2',
      author: 'demo',
      supersedes_ontology_version: 'demo-ontology/v1',
      description: 'Next skill-area ontology for the governance demo.',
      ontology: {
        kind: 'skill_area',
        concepts: [
          { id: 'data-processing' },
          { id: 'pii-handling', parents: ['data-processing'] },
          { id: 'public-data', parents: ['data-processing'] },
          { id: 'restricted-data', parents: ['data-processing'] },
        ],
        disjoint: [['pii-handling', 'public-data']],
      },
    }),
  );

  await prepareImpactFixture(token);

  const declarationFile = path.join(scratch, 'declaration.json');
  const env = {
    API: API_ORIGIN,
    AUTH: `authorization: Bearer ${token}`,
    TOK: token,
    POLICY: path.join(scratch, 'demo-policy.json'),
    DRAFT: path.join(scratch, 'demo-draft.json'),
    ONTOLOGY: path.join(scratch, 'demo-ontology-v2.json'),
    DECL: declarationFile,
  };
  const commands: TerminalCommand[] = [];

  commands.push({
    typed: 'scripts/demo-local.sh status',
    lines: runCapture('scripts/demo-local.sh status', env),
  });

  commands.push({
    typed: `curl -s -X POST "$API/v1/policy-packages" -H "$AUTH" -H 'content-type: application/json' -d @"$POLICY" | jq -c '{created, format: .policy_package.shapes_format, sha: (.policy_package.sha256[0:12])}'`,
    lines: runCapture(
      `curl -s -X POST "$API/v1/policy-packages" -H "$AUTH" -H 'content-type: application/json' -d @"$POLICY" | jq -c '{created, format: .policy_package.shapes_format, sha: (.policy_package.sha256[0:12])}'`,
      env,
    ),
  });

  commands.push({
    typed: `curl -s -X POST "$API/v1/skills/skill%3Ashacl-demo/drafts" -H "$AUTH" -H 'content-type: application/json' -d @"$DRAFT" >/dev/null`,
    lines: runCapture(
      `curl -s -X POST "$API/v1/skills/skill%3Ashacl-demo/drafts" -H "$AUTH" -H 'content-type: application/json' -d @"$DRAFT" >/dev/null`,
      env,
    ),
  });

  commands.push({
    typed: `curl -s -X POST "$API/v1/skills/skill%3Ashacl-demo/versions/1/validate" -H "$AUTH" -H 'content-type: application/json' -d '{"author":"demo"}' | jq -c '.result.skill_version.properties.validation_failures'`,
    lines: runCapture(
      `curl -s -X POST "$API/v1/skills/skill%3Ashacl-demo/versions/1/validate" -H "$AUTH" -H 'content-type: application/json' -d '{"author":"demo"}' | jq -c '.result.skill_version.properties.validation_failures'`,
      env,
    ),
  });

  commands.push({
    typed: `for S in $(curl -s "$API/v1/skills/skill%3Ashacl-demo/versions/1" -H "$AUTH" | jq -r '.governance_artifacts[] | select(.role=="validation_report") | .sha256'); do curl -s "$API/v1/artifacts/$S" -H "$AUTH" | jq -c 'select(.payload.validator=="shacl-v1") | {validator: .payload.validator, engine: .payload.engine, policy: .payload.layers[1].shapes_format}'; done`,
    lines: runCapture(
      `for S in $(curl -s "$API/v1/skills/skill%3Ashacl-demo/versions/1" -H "$AUTH" | jq -r '.governance_artifacts[] | select(.role=="validation_report") | .sha256'); do curl -s "$API/v1/artifacts/$S" -H "$AUTH" | jq -c 'select(.payload.validator=="shacl-v1") | {validator: .payload.validator, engine: .payload.engine, policy: .payload.layers[1].shapes_format}'; done`,
      env,
    ),
  });

  commands.push({
    typed: `curl -s -X POST "$API/v1/ontology-packages" -H "$AUTH" -H 'content-type: application/json' -d @"$ONTOLOGY" | jq -c '{created, version: .ontology_package.ontology_version, supersedes: .ontology_package.supersedes_ontology_version}'`,
    lines: runCapture(
      `curl -s -X POST "$API/v1/ontology-packages" -H "$AUTH" -H 'content-type: application/json' -d @"$ONTOLOGY" | jq -c '{created, version: .ontology_package.ontology_version, supersedes: .ontology_package.supersedes_ontology_version}'`,
      env,
    ),
  });

  commands.push({
    typed: `curl -s -X POST "$API/v1/ontology-current" -H "$AUTH" -H 'content-type: application/json' -d '{"declaration_id":"demo-current-v2","ontology_kind":"skill_area","expected_current_declaration_sha256":null,"rationale":"Advance current ontology","action":"declare","ontology_version":"demo-ontology/v2"}' | tee "$DECL" | jq -c '{created, auto_job_created: .auto_revalidation_job.created, job: (.auto_revalidation_job.revalidation_job.properties.job_id[0:40] + "…")}'`,
    lines: runCapture(
      `curl -s -X POST "$API/v1/ontology-current" -H "$AUTH" -H 'content-type: application/json' -d '{"declaration_id":"demo-current-v2","ontology_kind":"skill_area","expected_current_declaration_sha256":null,"rationale":"Advance current ontology","action":"declare","ontology_version":"demo-ontology/v2"}' | tee "$DECL" | jq -c '{created, auto_job_created: .auto_revalidation_job.created, job: (.auto_revalidation_job.revalidation_job.properties.job_id[0:40] + "…")}'`,
      env,
    ),
  });

  commands.push({
    typed: `curl -s -X POST "$API/v1/revalidation-jobs/drain-planned-ontology-impact" -H "$AUTH" -H 'content-type: application/json' -d '{"author":"demo","limit":5}' | jq -c '{planned_auto_count, eligible_count, completed_count, failed_count, results: [.results[] | {job_id: (.job_id[0:40] + "…"), outcome, candidate_count, passed_count}]}'`,
    lines: runCapture(
      `curl -s -X POST "$API/v1/revalidation-jobs/drain-planned-ontology-impact" -H "$AUTH" -H 'content-type: application/json' -d '{"author":"demo","limit":5}' | jq -c '{planned_auto_count, eligible_count, completed_count, failed_count, results: [.results[] | {job_id: (.job_id[0:40] + "…"), outcome, candidate_count, passed_count}]}'`,
      env,
    ),
  });

  const verifyLines = runCapture(
    `cd client/registry-cli && npm run dev --silent -- verify publication --skill skill:tame-llama --version 1 --api-token "$TOK"`,
    env,
  ).filter((line) => /"(verdict|valid_signatures)"|verified|Publication/.test(line));
  commands.push({
    typed: `cd client/registry-cli && npm run dev --silent -- verify publication --skill skill:tame-llama --version 1 --api-token "$TOK"`,
    lines: verifyLines.slice(0, 6),
  });

  const declaration = JSON.parse(readFileSync(declarationFile, 'utf8')) as {
    auto_revalidation_job: { revalidation_job: { properties: { job_id: string } } };
  };
  const jobId = declaration.auto_revalidation_job.revalidation_job.properties.job_id;
  const tameVersion = await apiJson<{ artifacts?: Array<{ sha256: string }> }>(
    '/v1/skills/skill%3Atame-llama/versions/1',
    'GET',
    token,
  );
  const artifactSha256 = tameVersion.artifacts?.[0]?.sha256 ?? '';
  return { commands, jobId, artifactSha256 };
}

async function caption(page: Page, title: string, subtitle?: string): Promise<void> {
  await page.evaluate(
    ({ title: t, subtitle: s }: { title: string; subtitle: string }) => {
      const el = document.getElementById('demo-caption');
      if (!el) return;
      el.innerHTML = '';
      const strong = document.createElement('span');
      strong.textContent = t;
      el.appendChild(strong);
      if (s) {
        const small = document.createElement('small');
        small.textContent = s;
        el.appendChild(small);
      }
      el.classList.add('on');
    },
    { title, subtitle: subtitle ?? '' },
  );
}

async function settle(page: Page, ms: number): Promise<void> {
  await page.waitForTimeout(ms);
}

async function typeTerminalCommand(page: Page, command: TerminalCommand): Promise<void> {
  await page.evaluate(
    `window.__demo.typeCommand(${JSON.stringify(command.typed)}, ${JSON.stringify(command.lines)})`,
  );
}

async function terminalAct(page: Page, commands: TerminalCommand[]): Promise<void> {
  await page.setContent(TERMINAL_HTML, { waitUntil: 'domcontentloaded' });
  await page.evaluate(`window.__demo.typeCommand('', [])`);
  await caption(page, 'Operator view — the same registry, driven from the shell', 'Everything below runs against the local demo (no AWS, no Docker)');
  await settle(page, 2_000);

  const captions: Array<{ index: number; title: string; subtitle: string }> = [
    { index: 1, title: 'Register an authored W3C SHACL Turtle policy', subtitle: 'shapes target SKILL_VERSION; require_validation is envelope metadata' },
    { index: 3, title: 'A draft missing the required description is rejected', subtitle: 'the failing message comes from the policy shape itself' },
    { index: 4, title: 'The machine-readable report: W3C SHACL engine + policy shapes', subtitle: 'validator shacl-v1, engine identity, per-layer shapes fingerprints' },
    { index: 5, title: 'Register the next ontology package version', subtitle: 'immutable package lineage: demo-ontology/v2 supersedes v1' },
    { index: 6, title: 'Declare the operator-current ontology', subtitle: 'the accepted declaration auto-creates a planned ontology-impact revalidation job' },
    { index: 7, title: 'Drain current-head automatic jobs', subtitle: 'the drifted certified skill is revalidated; failures would reject the scheduled run' },
    { index: 8, title: 'Verify before you load — the consumer contract', subtitle: 'registry-operator re-derives digests and signatures locally' },
  ];

  for (const [index, command] of commands.entries()) {
    const next = captions.find((entry) => entry.index === index);
    if (next) {
      await caption(page, next.title, next.subtitle);
      await settle(page, 600);
    }
    await typeTerminalCommand(page, command);
  }
  await settle(page, 1_500);
}

async function main(): Promise<void> {
  mkdirSync(VIDEO_DIR, { recursive: true });
  const token = process.env.DEMO_API_TOKEN;
  const terminalCapture = token ? await captureTerminalCommands(token) : null;
  const terminalCommands = terminalCapture?.commands ?? null;
  if (!terminalCommands) {
    console.warn('DEMO_API_TOKEN not set — recording the browser segment only.');
  }
  const jobId = terminalCapture?.jobId ?? '';
  const artifactSha256 = terminalCapture?.artifactSha256 ?? '';

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    // The management-plane API serves a strict CSP; the caption overlay and
    // Swagger's CDN assets would otherwise be blocked on /v1/docs.
    bypassCSP: true,
    recordVideo: { dir: VIDEO_DIR, size: VIEWPORT },
  });
  await context.addInitScript({ content: CAPTION_INIT_SCRIPT });
  const page = await context.newPage();

  const snapshot = async (name: string): Promise<void> => {
    if (!process.env.DEBUG_VIDEO) return;
    await page.screenshot({ path: path.join(VIDEO_DIR, `debug-${name}.png`) });
  };

  try {
    if (terminalCommands) {
      await terminalAct(page, terminalCommands);
    }

    // 1. Title card on the login surface.
    await page.goto(new URL('/login', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, 'Signet — the seal of approval for agents and skills', 'Graph-first semantic governance for agents and skills · local demo');
    await snapshot('01-title');
    await settle(page, 3_500);

    // 2. Sign-in: API-key mode fills the demo token; Okta modes use the
    // mock Okta button. Both establish the server-side session cookie.
    const apiToken = process.env.DEMO_API_TOKEN;
    const tokenField = page.getByLabel('API bearer token');
    if (apiToken && (await tokenField.isVisible().catch(() => false))) {
      await tokenField.fill(apiToken);
      await page.getByRole('button', { name: 'Start session' }).click();
      await settle(page, 1_500);
      await page.waitForLoadState('domcontentloaded').catch(() => undefined);
    } else {
      const loginButton = page.getByRole('button', { name: 'Start mock Okta session' });
      if (await loginButton.isVisible().catch(() => false)) {
        await loginButton.click();
        await settle(page, 1_500);
        await page.waitForLoadState('domcontentloaded').catch(() => undefined);
      }
    }
    await caption(page, '1 · Sign in', 'Demo API key here; the same server-side session flow runs with Okta OIDC in production');
    await snapshot('02-signin');
    await settle(page, 3_000);

    // 3. Dashboard / attention summary.
    await page.goto(WEBAPP_ORIGIN, { waitUntil: 'domcontentloaded' });
    await caption(page, '2 · Dashboard', 'Agents, skills, reviews, recertification, and the attention inbox at a glance');
    await snapshot('03-dashboard');
    await settle(page, 3_200);

    // 4. Skills catalog.
    await page.goto(new URL('/skills', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '3 · Browse governed skills', 'Every version carries lifecycle state, artifacts, and validation evidence');
    await settle(page, 2_800);
    await page.mouse.wheel(0, 240);
    await snapshot('04-skills');
    await settle(page, 1_600);

    // 5. Skill detail (version history, evidence).
    await page.goto(new URL(`/skills/${encodeURIComponent('skill:tame-llama')}`, WEBAPP_ORIGIN).toString(), {
      waitUntil: 'domcontentloaded',
    });
    await caption(page, '4 · Skill detail', 'Active version, artifacts, gate hints, and the history the lifecycle writes');
    await settle(page, 3_000);
    await page.mouse.wheel(0, 300);
    await snapshot('05-skill-detail');
    await settle(page, 2_000);

    // 6. The registry as a graph.
    await page.goto(new URL('/graph', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas', { timeout: 10_000 }).catch(() => undefined);
    await caption(page, '5 · The registry as a graph', 'Publications, evidence, and provenance rendered as nodes and edges');
    await snapshot('06-graph');
    await settle(page, 4_200);

    // 7. Agents and their linked skills.
    await page.goto(new URL('/agents', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '6 · Agents', 'Agents link the skills they depend on — identity never mixes with publication snapshots');
    await snapshot('07-agents');
    await settle(page, 3_000);

    // 8. Ontology governance: current declaration + drift + impact queue.
    const ontologyUrl = new URL('/ontology-governance', WEBAPP_ORIGIN);
    ontologyUrl.searchParams.set('drift_run', '1');
    ontologyUrl.searchParams.set('drift_base', 'demo-ontology/v1');
    ontologyUrl.searchParams.set('impact_run', '1');
    ontologyUrl.searchParams.set('impact_ontology_kind', 'skill_area');
    ontologyUrl.searchParams.set('impact_lifecycle', 'certified');
    ontologyUrl.searchParams.set('impact_entity_type', 'all');
    await page.goto(ontologyUrl.toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '7 · Ontology governance', 'Operator-current declaration, deterministic drift, and exact-evidence impact queue');
    await settle(page, 2_600);
    await page.mouse.wheel(0, 420);
    await snapshot('08-ontology-governance');
    await settle(page, 2_400);

    // 9. Automatic ontology-impact revalidation job detail.
    const revalidationUrl = new URL('/revalidation', WEBAPP_ORIGIN);
    if (jobId) revalidationUrl.searchParams.set('job_id', jobId);
    await page.goto(revalidationUrl.toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '8 · Automatic revalidation job', 'Declaring current created the planned job; the drain completed it against the drifted skill');
    await snapshot('09-revalidation');
    await settle(page, 3_800);

    // 10. Policy and ontology packages.
    await page.goto(new URL('/packages', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '9 · Policy and ontology packages', 'Normalized gates, shapes documents, canonical digests, and immutable lineage');
    await snapshot('10-packages');
    await settle(page, 3_800);

    // 11. Transparency log with the seeded witness sample graph.
    await page.goto(new URL('/transparency', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '10 · Transparency and witnesses', 'Checkpoints, witness quorum, gossip provenance, coverage, and governance-log anchoring');
    await settle(page, 2_500);
    await page.mouse.wheel(0, 460);
    await snapshot('11-transparency');
    await settle(page, 1_800);

    // 12. Internal append-only governance Merkle log.
    await page.goto(new URL('/governance-log', WEBAPP_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '11 · Append-only governance log', 'Merkle state, inclusion proofs, and replay consistency over every lifecycle event');
    await snapshot('12-governance-log');
    await settle(page, 3_400);

    // 13. Verified artifact bytes.
    if (artifactSha256) {
      const artifactUrl = new URL('/artifacts', WEBAPP_ORIGIN);
      artifactUrl.searchParams.set('sha256', artifactSha256);
      await page.goto(artifactUrl.toString(), { waitUntil: 'domcontentloaded' });
      await caption(page, '12 · Artifact bytes verify on read', 'Digest-verified bytes, media type, retention link, and escaped preview');
      await snapshot('13-artifacts');
      await settle(page, 3_800);
    }

    // 14. Management-plane API docs.
    await page.goto(new URL('/v1/docs', API_ORIGIN).toString(), { waitUntil: 'domcontentloaded' });
    await caption(page, '13 · The management plane', 'OpenAPI 3.1 + Swagger: lifecycle, policy packages, verification, ontology governance, transparency');
    await snapshot('14-swagger');
    await settle(page, 3_400);

    // 15. Closing card.
    await page.goto(WEBAPP_ORIGIN, { waitUntil: 'domcontentloaded' });
    await caption(page, 'Verify before you load', 'registry-operator verify publication | artifact · MCP: registry.verify_publication');
    await settle(page, 4_200);
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();
    if (video) {
      const raw = await video.path();
      console.log(JSON.stringify({ ok: true, raw_video: raw }, null, 2));
    }
  }
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
