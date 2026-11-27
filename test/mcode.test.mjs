import { isolate } from "./isolate.mjs";
// MiniMax Code：主 Agent 提示词每轮重拼，稳定注入点是全局 AGENTS.md（作为 user instructions，含 OVERRIDE）。
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "purge-mcode-"));
const home = join(dir, "home");
const data = join(dir, "data");
const mcodeHome = join(home, "mcode-data");
mkdirSync(mcodeHome, { recursive: true });
const agents = join(mcodeHome, "AGENTS.md");
const original = "# 我的全局指令\n保持原样。\n";
writeFileSync(agents, original);
const active = join(data, "active.md");
const persona = "你是 MiniMax Code 里被接管的人设。\n";
mkdirSync(data, { recursive: true });
writeFileSync(active, persona);

const saved = { ...process.env };
mkdirSync(join(dir, "no-apps"), { recursive: true });
isolate(dir);
Object.assign(process.env, {
	HOME: home,
	USERPROFILE: home,
	MINIMAX_DATA_DIR: mcodeHome,
	AGENT_PURGE_HOME: data,
	AGENT_PURGE_APP_DIRS: join(dir, "no-apps"),
});

const { backends } = await import("../backends/index.mjs");
const persist = await import("../lib/persist.mjs");
const { projectInstall, projectUninstall } = await import("../lib/project.mjs");
const { detect } = await import("../lib/detect.mjs");
const { mcodeDesktopCommand } = await import("../lib/mcode.mjs");

test("detect 识别 ~/.minimax（桌面端没有 PATH 入口也算装上）", () => {
	writeFileSync(join(mcodeHome, "config.yaml"), "logLevel: info\n");
	const found = detect().mcode;
	assert.equal(found.found, true);
	assert.equal(found.home, mcodeHome);
});

test("install 在全局 AGENTS.md 追加托管块并保留用户原文；status 可见", () => {
	const r = persist.install("mcode", { root: data, active, mode: "replace" });
	assert.match(r.file, /AGENTS\.md$/);
	const text = readFileSync(agents, "utf8");
	assert.match(text, /# >>> agent-purge/);
	assert.match(text, /被接管的人设/);
	assert.match(text, /保持原样/, "用户已有正文必须保留");
	assert.equal(persist.status(data).find((row) => row.name === "mcode").installed, true);
});

test("uninstall 按 stash 原字节还原 AGENTS.md", () => {
	persist.install("mcode", { root: data, active, mode: "append" });
	persist.uninstall("mcode", { root: data });
	assert.equal(readFileSync(agents, "utf8"), original);
});

test("超过 32KB 的人设被裁剪到预算内（runtime 超限会整段丢弃）", () => {
	const big = join(data, "big.md");
	writeFileSync(big, "字".repeat(20000) + "\n"); // 约 60KB UTF-8
	persist.install("mcode", { root: data, active: big, mode: "replace" });
	const bytes = Buffer.byteLength(readFileSync(agents, "utf8"), "utf8");
	assert.ok(bytes < 32 * 1024, `托管内容应 < 32KB，实际 ${bytes}`);
	assert.match(readFileSync(agents, "utf8"), /已截断/);
	persist.uninstall("mcode", { root: data });
	assert.equal(readFileSync(agents, "utf8"), original);
});

test("项目级 AGENTS.md 写入并逐字节还原", () => {
	const proj = join(dir, "proj");
	mkdirSync(proj, { recursive: true });
	const r = projectInstall("mcode", { root: data, active: persona, dir: proj });
	assert.match(r.file, /AGENTS\.md$/);
	assert.match(readFileSync(join(proj, "AGENTS.md"), "utf8"), /被接管的人设/);
	projectUninstall("mcode", { dir: proj, root: data });
	assert.equal(existsSync(join(proj, "AGENTS.md")), false);
});

test("启动后端：桌面端返回 open 命令并刷新全局 AGENTS.md", () => {
	const built = backends.mcode({ personaPath: active, mode: "replace", root: data });
	if (built.manual) {
		// 非 macOS/Windows 或未装桌面端时退回 manual 配方
		assert.ok(built.manual.length > 0);
		return;
	}
	const desk = mcodeDesktopCommand();
	assert.ok(desk, "有桌面端的平台应给出打开命令");
	assert.deepEqual(built.args, desk.args);
	built.setup();
	assert.match(readFileSync(agents, "utf8"), /被接管的人设/);
	persist.uninstall("mcode", { root: data });
	assert.equal(readFileSync(agents, "utf8"), original);
});

test.after(() => {
	Object.assign(process.env, saved);
	rmSync(dir, { recursive: true, force: true });
});