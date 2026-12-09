#!/usr/bin/env node
// Stop hook — Claude가 답을 마치려 할 때, 이번 작업에서 바뀐 코드를 두 단계로 정리시킨다.
//   1) 린터 (기계 판정): 바뀐 파일만 모아 린터를 한 번 돌린다 — 안 쓰는 변수·import 등
//   2) 정리 리뷰 (LLM 판단): 바뀐 코드가 MIN_REVIEW_LINES 이상이면 새 서브에이전트로 과한 주석·과설계를 걷어내게 한다
// 왜 Stop 시점인가: LWC ESLint는 한 번 실행에 20~70초가 걸려, 편집마다 돌리면 작업이 멈춘다.
//                  끝날 때 바뀐 파일을 묶어 한 번 돌리면 실행 비용을 한 번만 낸다.
// 왜 새 서브에이전트인가: 방금 코드를 짠 에이전트는 자기 코드를 "필요해서 넣었다"고 보고 잘 지우지 못한다.
// 같은 변경을 두 번 검사하지 않도록, 검사를 마친 작업 트리를 git tree 객체로 기억해 두고 그 이후 바뀐 것만 본다.
// 원칙: 어떤 오류든 조용히 통과(fail-open) — hook 오류로 Claude가 멈추지 못하면 안 된다.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const MIN_REVIEW_LINES = 30;
const LINT_TIMEOUT_MS = 90000;
const MAX_LINT_LINES = 40;
const MAX_LISTED_FILES = 15;
// ~/.claude 는 화이트리스트로 동기화되므로, 목록 밖인 이 파일은 PC마다 따로 남는다
const STATE_FILE = path.join(os.homedir(), ".claude", "cleanup-on-stop-state.json");

const JS_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"]);
const PY_EXTENSIONS = new Set([".py"]);
const APEX_EXTENSIONS = new Set([".cls", ".trigger"]);
// 정리 리뷰 줄 수에 셀 코드 파일 — 문서·데이터·설정은 정리 대상이 아니다
const CODE_EXTENSIONS = new Set([
  ...JS_EXTENSIONS, ...PY_EXTENSIONS, ...APEX_EXTENSIONS,
  ".html", ".css", ".scss", ".vue", ".svelte", ".java", ".go", ".rs", ".cs", ".ps1", ".sh", ".gs",
]);
const IGNORED_PATH_PATTERN = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.venv)\/|\.min\.(js|css)$/;

const ESLINT_CONFIG_NAMES = [
  "eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts",
  ".eslintrc", ".eslintrc.js", ".eslintrc.cjs", ".eslintrc.json", ".eslintrc.yml", ".eslintrc.yaml",
];
const RUFF_CONFIG_NAMES = ["ruff.toml", ".ruff.toml"];
// 레포에 ruff 설정이 없으면 "안 쓰는 코드"만 본다 — 스타일 규칙을 강요하지 않기 위해
const RUFF_FALLBACK_RULES = "F401,F811,F841";
const PMD_RULESET_PATTERN = /pmd.*\.xml$/i;
// 레포에 PMD ruleset이 없으면 Apex는 안 쓰는 지역 변수만 본다
const PMD_FALLBACK_RULES = "category/apex/bestpractices.xml/UnusedLocalVariable";
const PMD_EXIT_VIOLATIONS = 4;
const LINTER_EXIT_VIOLATIONS = 1;

const IS_WINDOWS = process.platform === "win32";

function readStdin() {
  try { return JSON.parse(fs.readFileSync(0, "utf8")); } catch { return null; }
}

function git(repoRoot, args, env) {
  const result = spawnSync("git", ["-C", repoRoot, ...args], {
    encoding: "utf8", env: env ? { ...process.env, ...env } : process.env, maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`git ${args[0]} 실패: ${result.stderr}`);
  return result.stdout.trim();
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return {}; }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// 진짜 index를 건드리지 않고, 추적되지 않은 새 파일까지 포함한 현재 작업 트리를 tree 객체로 만든다
function snapshotWorkingTree(repoRoot) {
  const realIndex = path.resolve(repoRoot, git(repoRoot, ["rev-parse", "--git-path", "index"]));
  const tempIndex = path.join(os.tmpdir(), `cleanup-on-stop-${process.pid}.index`);
  try {
    if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, tempIndex);
    const env = { GIT_INDEX_FILE: tempIndex };
    git(repoRoot, ["add", "-A"], env);
    return git(repoRoot, ["write-tree"], env);
  } finally {
    fs.rmSync(tempIndex, { force: true });
  }
}

function changedCodeFiles(repoRoot, fromTree, toTree) {
  if (fromTree === toTree) return [];
  const numstat = git(repoRoot, ["diff", "--numstat", "--no-renames", fromTree, toTree]);
  return numstat.split(/\r?\n/).filter(Boolean).map((line) => {
    const [added, deleted, relativePath] = line.split("\t");
    return {
      relativePath,
      absolutePath: path.join(repoRoot, relativePath),
      lines: (Number(added) || 0) + (Number(deleted) || 0),
    };
  }).filter((file) => CODE_EXTENSIONS.has(path.extname(file.relativePath).toLowerCase())
    && !IGNORED_PATH_PATTERN.test(file.relativePath));
}

// ---------- 린터 ----------

function findUp(startDir, stopDir, predicate) {
  let dir = startDir;
  while (true) {
    if (predicate(dir)) return dir;
    if (path.resolve(dir) === path.resolve(stopDir)) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function hasAny(dir, names) {
  return names.some((name) => fs.existsSync(path.join(dir, name)));
}

function onPath(command) {
  const probe = spawnSync(IS_WINDOWS ? "where" : "which", [command], { encoding: "utf8" });
  return probe.status === 0 ? probe.stdout.split(/\r?\n/)[0].trim() : null;
}

function quote(arg) {
  return IS_WINDOWS ? `"${arg}"` : arg;
}

function runLinter(command, args, cwd) {
  return spawnSync(quote(command), args.map(quote), {
    cwd, encoding: "utf8", timeout: LINT_TIMEOUT_MS, shell: IS_WINDOWS,
  });
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key === null) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

// 설정 파일이 있는 폴더마다 한 번씩 실행 — 레포에 eslint가 설치돼 있을 때만 (npx 자동 다운로드 금지)
function lintJs(files, repoRoot) {
  const findings = [];
  const byConfigDir = groupBy(files, (file) => findUp(path.dirname(file), repoRoot, (dir) => hasAny(dir, ESLINT_CONFIG_NAMES)));
  for (const [configDir, groupFiles] of byConfigDir) {
    const binDir = findUp(configDir, repoRoot, (dir) => fs.existsSync(path.join(dir, "node_modules", ".bin", "eslint")));
    if (!binDir) continue;
    const eslint = path.join(binDir, "node_modules", ".bin", IS_WINDOWS ? "eslint.cmd" : "eslint");
    const result = runLinter(eslint, ["--quiet", "--no-warn-ignored", ...groupFiles], configDir);
    if (result.status === LINTER_EXIT_VIOLATIONS) findings.push({ tool: "ESLint", output: result.stdout });
  }
  return findings;
}

function hasRuffConfig(dir) {
  if (hasAny(dir, RUFF_CONFIG_NAMES)) return true;
  const pyproject = path.join(dir, "pyproject.toml");
  return fs.existsSync(pyproject) && fs.readFileSync(pyproject, "utf8").includes("[tool.ruff");
}

function lintPython(files, repoRoot) {
  const venvRuff = path.join(repoRoot, ".venv", IS_WINDOWS ? "Scripts/ruff.exe" : "bin/ruff");
  const ruff = fs.existsSync(venvRuff) ? venvRuff : onPath("ruff");
  if (!ruff) return [];
  const args = ["check", "--quiet", "--output-format", "concise"];
  if (!hasRuffConfig(repoRoot)) args.push("--isolated", "--select", RUFF_FALLBACK_RULES);
  const result = runLinter(ruff, [...args, ...files], repoRoot);
  return result.status === LINTER_EXIT_VIOLATIONS ? [{ tool: "Ruff", output: result.stdout }] : [];
}

function findPmdRuleset(repoRoot) {
  for (const sub of ["", "config", ".pmd", "pmd"]) {
    const dir = path.join(repoRoot, sub);
    if (!fs.existsSync(dir)) continue;
    const match = fs.readdirSync(dir).find((name) => PMD_RULESET_PATTERN.test(name));
    if (match) return path.join(dir, match);
  }
  return null;
}

function lintApex(files, repoRoot) {
  const pmd = onPath(IS_WINDOWS ? "pmd.bat" : "pmd");
  if (!pmd) return [];
  const ruleset = findPmdRuleset(repoRoot) || PMD_FALLBACK_RULES;
  const result = runLinter(pmd, ["-d", files.join(","), "-R", ruleset, "-f", "text", "--no-cache"], repoRoot);
  return result.status === PMD_EXIT_VIOLATIONS ? [{ tool: "PMD", output: result.stdout }] : [];
}

function lintFiles(files, repoRoot) {
  const existing = files.map((file) => file.absolutePath).filter((file) => fs.existsSync(file));
  const byExtension = (set) => existing.filter((file) => set.has(path.extname(file).toLowerCase()));
  const jsFiles = byExtension(JS_EXTENSIONS);
  const pyFiles = byExtension(PY_EXTENSIONS);
  const apexFiles = byExtension(APEX_EXTENSIONS);
  return [
    ...(jsFiles.length ? lintJs(jsFiles, repoRoot) : []),
    ...(pyFiles.length ? lintPython(pyFiles, repoRoot) : []),
    ...(apexFiles.length ? lintApex(apexFiles, repoRoot) : []),
  ].filter((finding) => finding.output.trim());
}

// ---------- 안내 문구 ----------

function formatLintSection(findings) {
  const body = findings.map((finding) => {
    const lines = finding.output.trim().split(/\r?\n/);
    const more = lines.length > MAX_LINT_LINES ? `\n…외 ${lines.length - MAX_LINT_LINES}줄` : "";
    return `[${finding.tool}]\n${lines.slice(0, MAX_LINT_LINES).join("\n")}${more}`;
  }).join("\n\n");
  return "■ 린터 위반 — 이번 작업에서 생긴 위반만 고치세요. 원래 있던 코드의 위반은 건드리지 마세요.\n" + body;
}

function formatReviewSection(repoRoot, baseTree, currentTree, files, totalLines) {
  const listed = files.slice(0, MAX_LISTED_FILES).map((file) => `  - ${file.relativePath} (${file.lines}줄)`).join("\n");
  const more = files.length > MAX_LISTED_FILES ? `\n  …외 ${files.length - MAX_LISTED_FILES}개 파일` : "";
  return [
    `■ 정리 리뷰 — 코드 ${totalLines}줄(${files.length}개 파일)이 바뀌었습니다.`,
    listed + more,
    "Agent 도구로 새 서브에이전트(general-purpose)를 하나 띄워 정리를 맡기세요. 서브에이전트에게 전달할 내용:",
    `  - 변경 확인 명령: git -C "${repoRoot}" diff ${baseTree} ${currentTree}`,
    "  - 원칙: 동작은 바꾸지 않는다. 이 diff에 들어 있는 줄만 고친다. 정리하면서 '개선'하지 않는다.",
    "  - 지울 것: 코드가 하는 일을 되풀이하는 주석, 안 쓰는 코드, 일어날 수 없는 경우를 막는 방어 코드, 한 곳에서만 쓰는 추상화·불필요한 설정값.",
    "  - 남길 것: '왜'를 설명하는 주석(업무 규칙·예외·우회 이유·티켓 링크), 프로젝트 규칙이 요구하는 주석.",
    "  - 확신이 없으면 지우지 않는다. 바꾼 내용을 파일별 목록으로 보고한다.",
    "서브에이전트가 끝나면 바뀐 내용을 직접 검토하고, 관련 테스트가 있으면 돌린 뒤, 사용자에게 정리한 내용을 한두 줄로 알리세요.",
  ].join("\n");
}

// ---------- 본체 ----------

function main() {
  const input = readStdin();
  if (!input || !input.cwd) return;

  let repoRoot;
  try { repoRoot = path.resolve(git(input.cwd, ["rev-parse", "--show-toplevel"])); } catch { return; }
  const head = git(repoRoot, ["rev-parse", "HEAD"]);
  const headTree = git(repoRoot, ["rev-parse", "HEAD^{tree}"]);
  const currentTree = snapshotWorkingTree(repoRoot);

  const state = loadState();
  const previous = state[repoRoot] && state[repoRoot].head === head ? state[repoRoot] : { head };
  const repoState = { head, lintTree: previous.lintTree || headTree, reviewTree: previous.reviewTree || headTree };

  // 직전에 이 hook이 멈춤을 막아 정리를 시킨 뒤 돌아온 경우: 맡겼던 단계를 끝난 것으로 기록하고 통과
  if (input.stop_hook_active) {
    const pending = previous.pending || {};
    if (pending.lint) repoState.lintTree = currentTree;
    if (pending.review) repoState.reviewTree = currentTree;
    state[repoRoot] = repoState;
    saveState(state);
    return;
  }

  const lintFindings = lintFiles(changedCodeFiles(repoRoot, repoState.lintTree, currentTree), repoRoot);
  if (!lintFindings.length) repoState.lintTree = currentTree;

  const reviewFiles = changedCodeFiles(repoRoot, repoState.reviewTree, currentTree);
  const reviewLines = reviewFiles.reduce((sum, file) => sum + file.lines, 0);
  const needsReview = reviewLines >= MIN_REVIEW_LINES;

  repoState.pending = { lint: lintFindings.length > 0, review: needsReview };
  state[repoRoot] = repoState;
  saveState(state);
  if (!lintFindings.length && !needsReview) return;

  const sections = [];
  if (lintFindings.length) sections.push(formatLintSection(lintFindings));
  if (needsReview) sections.push(formatReviewSection(repoRoot, repoState.reviewTree, currentTree, reviewFiles, reviewLines));
  const reason = [
    "[cleanup-on-stop] 답을 마치기 전에 이번 작업의 코드를 정리하세요.",
    ...sections,
    "이 변경이 이번 세션에서 만든 것이 아니라면(사용자가 직접 고친 코드 등) 정리하지 말고 그 사실만 알린 뒤 끝내세요.",
  ].join("\n\n");
  process.stdout.write(JSON.stringify({ decision: "block", reason }));
}

try { main(); } catch { /* fail-open */ }
process.exit(0);
