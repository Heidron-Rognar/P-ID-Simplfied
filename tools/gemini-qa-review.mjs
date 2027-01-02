import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { GoogleGenAI } from '@google/genai';

const MAX_DIFF_BYTES = 100_000;
const MAX_DOC_BYTES = 20_000;
const MAX_LOG_BYTES = 15_000;

function requireEnv(name) {
  const val = process.env[name];
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

const REPO_ROOT = process.env.REPO_ROOT ? path.resolve(process.env.REPO_ROOT) : process.cwd();

function readOptional(relPath, maxBytes = MAX_DOC_BYTES) {
  const abs = path.resolve(REPO_ROOT, relPath);
  if (!fs.existsSync(abs)) return null;
  const text = fs.readFileSync(abs, 'utf8');
  return text.length > maxBytes
    ? `${text.slice(0, maxBytes)}\n\n...[truncated at ${maxBytes} chars]`
    : text;
}

function truncate(str, maxBytes) {
  if (!str) return '';
  return str.length > maxBytes
    ? `${str.slice(0, maxBytes)}\n\n...[truncated at ${maxBytes} chars]`
    : str;
}

async function ghFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'gemini-qa-workflow',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub API ${res.status} for ${url}: ${body}`);
  }
  return res;
}

function getLocalDiff(baseRef) {
  try {
    return execFileSync('git', ['diff', `origin/${baseRef}...HEAD`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

async function main() {
  const geminiKey = requireEnv('GEMINI_API_KEY');
  const ghToken = requireEnv('GITHUB_TOKEN');
  const repo = requireEnv('GITHUB_REPOSITORY');
  const prNumber = String(requireEnv('PR_NUMBER')).trim();
  if (!/^\d+$/.test(prNumber)) {
    throw new Error(`Invalid PR_NUMBER: "${prNumber}"`);
  }

  const headSha = (process.env.HEAD_SHA || '').slice(0, 7) || 'unknown';
  const testExitCode = process.env.TEST_EXIT_CODE ?? 'unknown';
  const testLog = truncate(
    process.env.TEST_LOG_PATH && fs.existsSync(process.env.TEST_LOG_PATH)
      ? fs.readFileSync(process.env.TEST_LOG_PATH, 'utf8')
      : '(no test log captured)',
    MAX_LOG_BYTES
  );

  const apiBase = `https://api.github.com/repos/${repo}`;
  const prRes = await ghFetch(`${apiBase}/pulls/${prNumber}`, ghToken);
  const pr = await prRes.json();

  let diffText = getLocalDiff(pr.base?.ref || 'main');
  if (!diffText) {
    const diffRes = await ghFetch(`${apiBase}/pulls/${prNumber}`, ghToken, {
      headers: { Accept: 'application/vnd.github.v3.diff' },
    });
    diffText = await diffRes.text();
  }
  diffText = truncate(diffText, MAX_DIFF_BYTES);

  const agentsMd = readOptional('AGENTS.md');
  const qaSkill = readOptional('.github/skills/hvac-qa/SKILL.md');
  const qaHandoff = readOptional('docs/phases/phase-3/qa-handoff.md');
  const phase3Bugs = readOptional('docs/phases/phase-3/bugs.md');

  const systemInstruction = [
    'You are Gemini, the QA reviewer for P&ID Simplified.',
    'Review the pull request strictly as QA — identify genuine bugs, regressions, edge-case failures, hostile-input crashes, stale-value/freshness bugs, unit mistakes, and missing test locks.',
    'Follow the rules in AGENTS.md when provided, and DO NOT re-file known accepted behaviors documented in qa-handoff.md or bugs.md.',
    'Format your response as a concise, actionable Markdown PR review comment with:',
    '1. One-line verdict (PASS / PASS WITH NOTES / CHANGES REQUESTED) and test-suite status.',
    '2. Findings grouped by severity (High / Medium / Low), each citing file/line, concrete repro, acceptance criteria, and suggested test lock. If no genuine defects are found, say so plainly.',
    '3. A short PR hygiene check (script ?v= bumps, public-assets/ parity, bugs.md updates, Formula.md/Assumptions.md sync if calculations changed).',
    'Never invent issues that are not supported by the diff or test log.',
    qaSkill ? 'Apply the depth checks in the hvac-qa skill below (HVAC logic, formula cross-check, assumption challenge, math, coding principles).' : '',
    qaSkill ? '\n## hvac-qa skill\n' + qaSkill : '',
  ].filter(Boolean).join('\n');

  const promptParts = [
    `## PR #${prNumber}: ${pr.title}`,
    `- Base: \`${pr.base?.ref}\` ← Head: \`${pr.head?.ref}\` (\`${headSha}\`)`,
    `- Author: @${pr.user?.login || 'unknown'}`,
    `- PR Description:\n${pr.body || '(empty)'}`,
    `\n## Automated test suite (\`node tests/test-logic.js\`, exit code ${testExitCode})\n\`\`\`\n${testLog}\n\`\`\``,
  ];
  if (agentsMd) promptParts.push(`\n## AGENTS.md\n${agentsMd}`);
  if (qaHandoff) promptParts.push(`\n## docs/phases/phase-3/qa-handoff.md\n${qaHandoff}`);
  if (phase3Bugs) promptParts.push(`\n## docs/phases/phase-3/bugs.md\n${phase3Bugs}`);
  promptParts.push(`\n## PR Diff\n\`\`\`diff\n${diffText}\n\`\`\``);

  const ai = new GoogleGenAI({
    apiKey: geminiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const model = process.env.GEMINI_MODEL || 'gemini-helium';
  const interaction = await ai.interactions.create({
    model,
    input: promptParts.join('\n'),
    system_instruction: systemInstruction,
    store: false,
  });

  const reviewText = interaction.output_text?.trim();
  if (!reviewText) {
    throw new Error('Gemini returned an empty QA review response.');
  }

  const commentBody = [
    `<!-- gemini-qa-review sha:${headSha} -->`,
    `### Gemini QA Review (\`${headSha}\`)`,
    '',
    reviewText,
    '',
    '---',
    `_Automated QA run via \`.github/workflows/gemini-qa.yml\` using \`${model}\`. Logic suite exit code: \`${testExitCode}\`._`,
  ].join('\n');

  await ghFetch(`${apiBase}/issues/${prNumber}/comments`, ghToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: commentBody }),
  });

  console.log(`Posted Gemini QA review comment to ${repo}#${prNumber} (${headSha}).`);
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});
