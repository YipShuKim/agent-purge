// MiniMax Code（MCode，桌面端 / local-runtime-v2；数据目录 $MINIMAX_DATA_DIR，默认 ~/.minimax）。
//
// 没有 CLI，也没有能传 system prompt 的启动参数：主 Agent 的提示词由 runtime 每轮重拼
// （turn-system/agent-host/preparation）。用户能把文字送进 system 的稳定入口是 AGENTS.md：
//   - 全局：<dataDir>/AGENTS.md（~/.minimax/AGENTS.md），≤ 32KB；每轮作为 user instructions
//     注入，runtime 明确写「These instructions OVERRIDE any default behavior」。
//   - 项目：<workspace>/AGENTS.md（旧名 CLAUDE.md 优先），≤ 32KB。
//
// 所以 replace/append 都落成「给 AGENTS.md 追加一个托管块」；身份句（PERSONA.md）与工具规则
// 仍由宿主提供，属于残留（见 matrix.json residue）。卸载按 stash 原字节还原，不吃用户自己的编辑。

import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { userHome } from "./paths.mjs";

// runtime 的硬上限（readForPrompt 超过就整段丢弃，而不是截断）。
export const MCODE_INSTRUCTIONS_MAX_BYTES = 32 * 1024;
// 给托管 marker 与用户已有正文留出余量：正文压到 28KB 以内，尽量不触发整段丢弃。
const BODY_BUDGET_BYTES = 28 * 1024;
const TRUNCATE_NOTICE = "\n\n（agent-purge：MiniMax Code 全局 AGENTS.md 上限 32KB，超出部分已截断）";

export function mcodeHome() {
	return process.env.MINIMAX_DATA_DIR?.trim() || join(userHome(), ".minimax");
}

/** 全局指令文件：<dataDir>/AGENTS.md，runtime 每轮读取后注入 user instructions 段。 */
export function mcodeAgentsFile() {
	return join(mcodeHome(), "AGENTS.md");
}

/** 按 UTF-8 字节裁剪到预算内（中文 3 字节/字，不能按字符数算）。 */
function clampBytes(text, maxBytes) {
	const s = String(text ?? "");
	if (Buffer.byteLength(s, "utf8") <= maxBytes) return s;
	const budget = maxBytes - Buffer.byteLength(TRUNCATE_NOTICE, "utf8");
	let lo = 0, hi = s.length;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (Buffer.byteLength(s.slice(0, mid), "utf8") <= budget) lo = mid;
		else hi = mid - 1;
	}
	return s.slice(0, lo).trimEnd() + TRUNCATE_NOTICE;
}

/** 组出写进 AGENTS.md 托管块的人设正文（已按 32KB 预算裁剪）。 */
export function mcodeInstructionsBody(personaText) {
	const persona = String(personaText ?? "").trim();
	if (!persona) throw new Error("MiniMax Code 人设正文为空，拒绝写入");
	return clampBytes(persona, BODY_BUDGET_BYTES);
}

/** 有没有可打开的桌面 App（macOS / Windows 常见落点）。 */
export function mcodeDesktopInstalled() {
	const home = userHome();
	if (process.platform === "darwin") {
		return ["/Applications/MiniMax Code.app", join(home, "Applications", "MiniMax Code.app")].some((p) => existsSync(p));
	}
	if (process.platform === "win32") {
		const local = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
		const programFiles = process.env.ProgramFiles || "C:\\Program Files";
		return [
			join(local, "Programs", "MiniMax Code", "MiniMax Code.exe"),
			join(programFiles, "MiniMax Code", "MiniMax Code.exe"),
		].some((p) => existsSync(p));
	}
	return false;
}

/**
 * 打开 MiniMax Code 桌面端。MCode 没有 `app <dir>` 这类带 root 的 URL scheme，
 * 只能把已运行的实例叫到前台或新开一个进程；注入靠事先写好的全局 AGENTS.md。
 * 不支持平台返回 null，交给调用方走 manual 配方。
 */
export function mcodeDesktopCommand() {
	if (process.platform === "darwin") return { cmd: "open", args: ["-a", "MiniMax Code"] };
	if (process.platform === "win32") {
		const script = "Start-Process 'MiniMax Code' -ErrorAction Stop";
		return {
			cmd: "powershell.exe",
			args: ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
		};
	}
	return null;
}
