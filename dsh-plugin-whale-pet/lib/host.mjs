import { createRequire } from "node:module";
import { constants, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { access, chmod, copyFile, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as setTimeout$1 } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { homedir } from "node:os";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";
import { watch } from "chokidar";
import { EventEmitter } from "node:events";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { createServer } from "node:http";

//#region src/core/image-providers.ts
const imageProviders = {
	openai: {
		endpoint: "https://api.openai.com/v1",
		name: "OpenAI · GPT Image",
		model: "gpt-image-1.5",
		env: "OPENAI_API_KEY",
		keys: "https://platform.openai.com/api-keys",
		docs: "https://developers.openai.com/api/docs/guides/image-generation"
	},
	gemini: {
		endpoint: "https://generativelanguage.googleapis.com/v1beta/models/",
		name: "Google · Nano Banana",
		model: "gemini-3.1-flash-image",
		env: "GEMINI_API_KEY",
		keys: "https://aistudio.google.com/apikey",
		docs: "https://ai.google.dev/gemini-api/docs/image-generation"
	},
	doubao: {
		endpoint: "https://ark.cn-beijing.volces.com/api/v3/images/generations",
		name: "豆包 · Seedream",
		model: "doubao-seedream-5-0-lite-260128",
		env: "ARK_API_KEY",
		keys: "https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey",
		docs: "https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh"
	},
	qwen: {
		endpoint: "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
		name: "千问 · Qwen Image（北京）",
		model: "qwen-image-2.0-pro",
		env: "DASHSCOPE_API_KEY",
		keys: "https://bailian.console.aliyun.com/?tab=model#/api-key",
		docs: "https://help.aliyun.com/zh/model-studio/qwen-image-edit-api"
	}
};
function isImageProvider(id) {
	return typeof id === "string" && Object.hasOwn(imageProviders, id);
}

//#endregion
//#region src/forge/image-service.ts
var ImageServiceError = class extends Error {
	constructor(message, transient = false, retryAfterMs = 0) {
		super(message);
		this.transient = transient;
		this.retryAfterMs = retryAfterMs;
	}
};
var ImageCircuit = class {
	failures = 0;
	until = 0;
	busy = false;
	assertAvailable() {
		const remaining = this.until - Date.now();
		if (remaining > 0) throw new ImageServiceError("生图服务暂时停用，请在 " + Math.ceil(remaining / 1e3) + " 秒后重试。");
		if (this.busy) throw new ImageServiceError("已有生图任务在进行，请等待结果。");
	}
	async run(generate) {
		this.assertAvailable();
		this.busy = true;
		try {
			const result = await generate();
			this.failures = this.until = 0;
			return result;
		} catch (error$1) {
			if (error$1 instanceof ImageServiceError && error$1.transient) {
				this.failures++;
				const cooldown = Math.max(error$1.retryAfterMs, this.failures >= 3 || this.until ? 6e4 : 0);
				if (cooldown) {
					this.until = Date.now() + cooldown;
					throw new ImageServiceError(error$1.message + " 已暂停请求，" + Math.ceil(cooldown / 1e3) + " 秒后可重试。");
				}
			} else this.failures = this.until = 0;
			throw error$1;
		} finally {
			this.busy = false;
		}
	}
};
function retryDelay(header) {
	if (!header) return 0;
	const delay = /^\d+$/.test(header) ? Number(header) * 1e3 : Date.parse(header) - Date.now();
	return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}
async function imageResponse(url, init, signal, limit) {
	try {
		const response = await fetch(url, {
			...init,
			redirect: "error",
			signal
		});
		if (!response.ok) {
			await response.body?.cancel().catch(() => {});
			const status = response.status;
			const hint = status === 401 || status === 403 ? "请检查密钥、地域和模型权限。" : status === 429 ? "请检查额度，或稍后再试。" : status >= 500 ? "服务暂时不可用。" : "请检查模型和参考图要求。";
			throw new ImageServiceError("图像服务返回 HTTP " + status + "。" + hint, status === 408 || status === 429 || status >= 500, retryDelay(response.headers.get("Retry-After")));
		}
		const reader = response.body?.getReader();
		if (!reader) throw new ImageServiceError("图像服务返回了空响应。", true);
		const chunks = [];
		let size = 0;
		try {
			while (true) {
				const { value, done } = await reader.read();
				if (done) break;
				size += value.length;
				if (size > limit) {
					await reader.cancel();
					throw new ImageServiceError("图像服务返回的数据过大。");
				}
				chunks.push(value);
			}
		} finally {
			reader.releaseLock();
		}
		return Buffer.concat(chunks, size);
	} catch (error$1) {
		if (error$1 instanceof ImageServiceError) throw error$1;
		if (signal.aborted && signal.reason?.name !== "TimeoutError") throw new ImageServiceError("生图请求已取消。");
		throw new ImageServiceError(signal.aborted ? "生图请求超时。" : "图像服务连接中断。", true);
	}
}
async function imageJson(url, init, signal) {
	const bytes = await imageResponse(url, init, signal, 24 * 1024 * 1024);
	try {
		return JSON.parse(bytes.toString());
	} catch {
		throw new ImageServiceError("图像服务返回了无效的 JSON。", true);
	}
}
async function downloadImage(url, signal) {
	const get = () => imageResponse(url, {}, signal, 16 * 1024 * 1024);
	try {
		return await get();
	} catch (error$1) {
		if (!(error$1 instanceof ImageServiceError) || !error$1.transient || signal.aborted || error$1.retryAfterMs > 1500) throw error$1;
		const wait = Math.max(error$1.retryAfterMs, 200 + Math.random() * 200);
		try {
			await setTimeout$1(wait, void 0, { signal });
		} catch {
			if (signal.reason?.name === "TimeoutError") throw new ImageServiceError("生图请求超时。", true);
			throw new ImageServiceError("生图请求已取消。");
		}
		return get();
	}
}

//#endregion
//#region assets/actions.json
var actions_default = [
	{
		"id": "idle",
		"view": "front",
		"frames": 4,
		"fps": 4,
		"loops": 0,
		"story": "微呼吸、头顶弯曲呆毛轻颤、双侧鲸鳍微扇、背后大鲸尾左右慢摆、第 3 帧自然眨眼。",
		"bubble": "待机"
	},
	{
		"id": "sleep",
		"view": "side",
		"frames": 4,
		"fps": 2,
		"loops": 0,
		"story": "蜷身趴在浅蓝鲸鱼抱枕上闭眼轻鼾，鲸尾轻轻搭在身侧，头顶循环飘起像素 `Zzz`。",
		"bubble": "休息"
	},
	{
		"id": "thinking",
		"view": "front",
		"frames": 4,
		"fps": 5,
		"loops": 0,
		"story": "歪头右手托腮、大眼向上看，呆毛轻微打转，头顶浮现半透明像素气泡与小蓝鲸/省略号。",
		"bubble": "思考"
	},
	{
		"id": "search_files",
		"view": "front",
		"frames": 4,
		"fps": 7,
		"loops": 0,
		"story": "双手捧着厚实的深蓝书本/档案夹快速翻页，飞起 1–2 片迷你白纸页，呆毛兴奋上翘。",
		"bubble": "查找文件"
	},
	{
		"id": "search_web",
		"view": "side",
		"frames": 4,
		"fps": 6,
		"loops": 0,
		"story": "保持原有侧面站姿，头部、躯干和双脚稳定。手持金框放大镜在蓝色屏幕前缓缓扫过，再沿原路径返回。头侧小气泡依次亮起一、二、三个蓝点，然后渐隐重来。",
		"bubble": "搜索网页"
	},
	{
		"id": "write_code",
		"view": "side",
		"frames": 4,
		"fps": 8,
		"loops": 0,
		"story": "在原造型上临时戴一副迷你金框圆眼镜，端坐像素电脑桌前双手飞速敲机械键盘，屏幕映出滚动绿色/天蓝代码微光，双侧鲸鳍随节奏轻颤。",
		"bubble": "编写代码"
	},
	{
		"id": "write_docs",
		"view": "side",
		"frames": 4,
		"fps": 6,
		"loops": 0,
		"story": "伏案于摊开的像素笔记本前，右手持天蓝羽毛笔沙沙书写，笔尖泛起细碎金星微光。",
		"bubble": "编写文档"
	},
	{
		"id": "run_command",
		"view": "front",
		"frames": 4,
		"fps": 7,
		"loops": 0,
		"story": "面对悬浮的像素黑色终端窗与跳动绿色进度条，双手紧张抱住翘到身前的大鲸尾眨眼张望。",
		"bubble": "运行命令"
	},
	{
		"id": "git_ops",
		"view": "side",
		"frames": 4,
		"fps": 6,
		"loops": 0,
		"story": "抱起绑着天蓝丝带的像素纸箱递给旁边游过的迷你蓝鲸邮差。",
		"bubble": "Git 操作"
	},
	{
		"id": "success",
		"view": "front",
		"frames": 6,
		"fps": 8,
		"loops": 1,
		"story": "高举双手开心蹦跳、眼冒像素金星、双侧鲸鳍欢快拍动、空中飘落天蓝与金色小彩带。",
		"bubble": "执行完成"
	},
	{
		"id": "error",
		"view": "front",
		"frames": 4,
		"fps": 8,
		"loops": 2,
		"story": "惊慌双手抱头微向后仰、呆毛炸成闪电状、头顶亮起红叹号 `#E85D75`、身旁迷你显示器冒出像素小烟圈。",
		"bubble": "执行出错"
	},
	{
		"id": "interact_pet",
		"view": "front",
		"frames": 4,
		"fps": 8,
		"loops": 1,
		"story": "正面站稳，点击时微笑点头，随后抬头恢复待机站姿。全程双脚着地。",
		"bubble": "点击反馈"
	},
	{
		"id": "interact_drag",
		"view": "front",
		"frames": 4,
		"fps": 8,
		"loops": 0,
		"story": "拖动时手套持续握住头顶，人物随手轻微摆动。各帧手套保持相同位置，松开后恢复待机站姿。",
		"bubble": "移动桌面伙伴"
	}
];

//#endregion
//#region src/core/model.ts
function frameDurationMs(fps) {
	return Math.round(1200 / fps);
}
const quiet = (p) => (p.quietUntil ?? 0) > Date.now();
function isPreferences(value) {
	const p = value;
	return !!p && (p.scale === 2 || p.scale === 3 || p.scale === 4) && typeof p.bubbles === "boolean" && typeof p.sound === "boolean" && (p.focus === void 0 || typeof p.focus === "boolean") && (p.dock === void 0 || p.dock === "" || p.dock === "left" || p.dock === "right") && (p.quietUntil === void 0 || Number.isSafeInteger(p.quietUntil) && p.quietUntil >= 0 && p.quietUntil <= Date.now() + 36e5) && Object.keys(p).every((k) => [
		"scale",
		"bubbles",
		"sound",
		"focus",
		"dock",
		"quietUntil"
	].includes(k));
}
const workshopSkill = "whale-pet-skill-forge";
const painting = {
	id: "skill_paint",
	frames: 4,
	fps: 5,
	loops: 0,
	bubble: "绘制动作",
	origin: "codex",
	url: "plugins/dsh-plugin-whale-pet/assets/skill-paint.png"
};
const builtins = actions_default;
const mailActions = [{
	id: "wait_approval",
	bubble: "等待审批"
}, {
	id: "wait_reply",
	bubble: "等待回复"
}].map((action) => ({
	...action,
	frames: 4,
	fps: 4,
	loops: 1,
	origin: "codex",
	original: true,
	url: "plugins/dsh-plugin-whale-pet/assets/" + action.id + "-original-v2.png"
}));
const safeId = (v) => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(v) && !/^(sk-|ghp_|github_pat_|AKIA|eyJ)/i.test(v);
function checkBinding(input) {
	const b = input;
	if (!b || !safeId(b.pluginId) || ![b.tools, b.skills].every((v) => Array.isArray(v) && v.length <= 128 && v.every(safeId))) throw Error("绑定无效");
	return {
		pluginId: b.pluginId,
		tools: [...new Set(b.tools)],
		skills: [...new Set(b.skills)]
	};
}
const uploadLimits = {
	frames: 48,
	fps: 30,
	width: 8192,
	pixels: 6 * 1024 * 1024,
	bytes: 8 * 1024 * 1024
};
function uploadSide(frames) {
	return Math.floor(Math.min(1024, uploadLimits.width / frames, Math.sqrt(uploadLimits.pixels / frames)));
}
function checkSpec(input, uploaded = false) {
	const a = input;
	if (!a || !safeId(a.id) || !["front", "side"].includes(a.view) || (uploaded ? !Number.isInteger(a.frames) || a.frames < 2 || a.frames > uploadLimits.frames || !Array.isArray(a.durationsMs) || a.durationsMs.length !== a.frames || !a.durationsMs.every((ms) => Number.isInteger(ms) && ms >= 33 && ms <= 1e4) : ![4, 6].includes(a.frames)) || !Number.isInteger(a.fps) || a.fps < (uploaded ? 1 : 2) || a.fps > (uploaded ? uploadLimits.fps : 8) || ![
		0,
		1,
		2
	].includes(a.loops) || typeof a.story !== "string" || !a.story.trim() || a.story.length > 1600 || typeof a.bubble !== "string" || a.bubble.length > 64) throw Error("分镜无效");
	return {
		id: a.id,
		view: a.view,
		frames: a.frames,
		fps: a.fps,
		...uploaded && { durationsMs: a.durationsMs },
		loops: a.loops,
		story: a.story,
		bubble: a.bubble
	};
}
function propose(id, tools, description) {
	if (!safeId(id)) throw Error("无效扩展标识");
	const review = /review|audit|审阅|审查/i.test([
		id,
		...tools,
		description
	].join(" "));
	return {
		id,
		view: review ? "side" : "front",
		frames: 4,
		fps: 6,
		loops: 0,
		bubble: review ? "逐项审阅" : "进行中",
		story: review ? "保持女仆服与双侧鲸鳍，戴红框眼镜。展开代码卷轴，红笔勾选，轻点下巴，收回红笔。" : "保持女仆服与鲸尾，根据职责「" + description.slice(0, 180) + "」，展示道具、开始操作、点亮结果、收回道具。"
	};
}

//#endregion
//#region assets/whale_palette.json
var whale_palette_default = [
	"#161E3B",
	"#202B54",
	"#2E3E75",
	"#2B50A3",
	"#3F6ED1",
	"#5C96EB",
	"#89C4FA",
	"#C4E7FF",
	"#3DA9FC",
	"#7AD3FF",
	"#9AA9C9",
	"#CDD7EB",
	"#EEF3FA",
	"#FFFFFF",
	"#FFE9DF",
	"#F7CFC0",
	"#E0A699",
	"#F79AA6",
	"#9E7852",
	"#C99F6E",
	"#F2D29B",
	"#E85D75",
	"#4CC990",
	"#FFD166"
];

//#endregion
//#region src/forge/pixels.ts
const colors = whale_palette_default.map((hex) => [
	1,
	3,
	5
].map((i) => parseInt(hex.slice(i, i + 2), 16)));
const read = (path) => PNG.sync.read(readFileSync(path));
const blank = (w, h) => new PNG({
	width: w,
	height: h
});
function paletteIndex(r, g, b) {
	let best = 0, score = Infinity;
	colors.forEach(([a, c, d], i) => {
		const delta = (a - r) ** 2 + (c - g) ** 2 + (d - b) ** 2;
		if (delta < score) {
			score = delta;
			best = i;
		}
	});
	return best;
}
function pixelPostprocess(input, frames, master, preserveMotion = false) {
	if (![
		1,
		4,
		6
	].includes(frames) || input.width < frames) throw Error("无效帧数");
	const { width: w, height: h, data } = input, masks = new Uint8Array(w * h);
	for (let p = 0; p < masks.length; p++) {
		const [r, g, b, a] = data.subarray(p * 4, p * 4 + 4);
		masks[p] = Number(a >= 128 && !(g > 170 && g > r * 1.7 && g > b * 1.7) && !(r > 180 && b > 170 && g < r * .42));
	}
	const seen = new Uint8Array(w * h);
	for (let start = 0; start < masks.length; start++) {
		if (!masks[start] || seen[start]) continue;
		const group = [start];
		seen[start] = 1;
		for (let j = 0; j < group.length; j++) {
			const p = group[j], x = p % w;
			for (const n of [
				x ? p - 1 : -1,
				x + 1 < w ? p + 1 : -1,
				p - w,
				p + w
			]) if (n >= 0 && n < masks.length && masks[n] && !seen[n]) {
				seen[n] = 1;
				group.push(n);
			}
		}
		if (group.length < Math.max(2, w * h / frames * 18e-5)) for (const p of group) masks[p] = 0;
	}
	const bounds = Array.from({ length: frames }, (_, i) => {
		const x0 = Math.round(i * w / frames), x1 = Math.round((i + 1) * w / frames);
		let l = x1, r = x0, t = h, b = 0;
		for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) {
			const p = y * w + x;
			if (!masks[p] || !(masks[p - w] || masks[p + w] || x > x0 && masks[p - 1] || x + 1 < x1 && masks[p + 1])) continue;
			l = Math.min(l, x);
			r = Math.max(r, x);
			t = Math.min(t, y);
			b = Math.max(b, y);
		}
		if (l > r || t > b) throw Error("存在空帧");
		return {
			l,
			r,
			t,
			b
		};
	});
	if (preserveMotion && w % frames === 0) {
		const stride = w / frames;
		const left = Math.min(...bounds.map((v, i) => v.l - i * stride));
		const right = Math.max(...bounds.map((v, i) => v.r - i * stride));
		const top = Math.min(...bounds.map((v) => v.t)), bottom = Math.max(...bounds.map((v) => v.b));
		bounds.forEach((v, i) => Object.assign(v, {
			l: i * stride + left,
			r: i * stride + right,
			t: top,
			b: bottom
		}));
	}
	const ratio = Math.min(56 / Math.max(...bounds.map((k) => k.r - k.l + 1)), 52 / Math.max(...bounds.map((k) => k.b - k.t + 1)));
	const out = blank(frames * 64, 64);
	const blueSamples = [];
	bounds.forEach(({ l, r, t, b }, i) => {
		const sw = r - l + 1, sh = b - t + 1, dw = Math.max(1, Math.round(sw * ratio)), dh = Math.max(1, Math.round(sh * ratio));
		for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
			const p = (t + Math.min(sh - 1, Math.floor((y + .5) * sh / dh))) * w + l + Math.min(sw - 1, Math.floor((x + .5) * sw / dw));
			if (!masks[p]) continue;
			const offset = ((58 - dh + y) * out.width + i * 64 + Math.floor((64 - dw) / 2) + x) * 4;
			const r$1 = data[p * 4], g = data[p * 4 + 1], b$1 = data[p * 4 + 2], index = paletteIndex(r$1, g, b$1);
			out.data.set([...colors[index], 255], offset);
			if (master && index < 8) blueSamples.push({
				offset,
				light: r$1 * .21 + g * .72 + b$1 * .07
			});
		}
	});
	if (master && blueSamples.length) {
		const histogram = Array(8).fill(0);
		for (let p = 0; p < master.data.length; p += 4) if (master.data[p + 3]) {
			const index = colors.findIndex((c) => c.every((v, j) => v === master.data[p + j]));
			if (index >= 0 && index < 8) histogram[index]++;
		}
		const total = histogram.reduce((a, b) => a + b, 0);
		if (!total) throw Error("母版缺少蓝色阶");
		const samples = blueSamples.sort((a, b) => a.light - b.light);
		let shade = 0, end = histogram[0] / total;
		for (let i = 0; i < samples.length; i++) {
			while (shade < 7 && (i + .5) / samples.length > end) end += histogram[++shade] / total;
			out.data.set(colors[shade], samples[i].offset);
		}
	}
	return out;
}
function qaCheck(sheet, master, frames, allowTravel = false) {
	if (sheet.width !== 64 * frames || sheet.height !== 64 || master.width !== 64 || master.height !== 64) throw Error("帧尺寸异常");
	function measure(img, i) {
		const hist = Array(8).fill(0);
		let n = 0, cx = 0, cy = 0;
		for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
			const p = (y * img.width + i * 64 + x) * 4, a = img.data[p + 3];
			if (!a) continue;
			const c = colors.findIndex((rgb) => rgb.every((v, k) => v === img.data[p + k]));
			if (a !== 255 || c < 0) throw Error("Alpha 或调色板异常");
			if (c < 8) hist[c]++;
			n++;
			cx += x;
			cy += y;
		}
		if (n < 4096 * .22 || n > 4096 * .78) throw Error("主体占比异常 " + (n / 4096).toFixed(3));
		return {
			hist,
			x: cx / n,
			y: cy / n
		};
	}
	const base = measure(master, 0).hist, norm = (v) => Math.hypot(...v);
	let prev;
	for (let i = 0; i < frames; i++) {
		const m = measure(sheet, i);
		const sim = m.hist.reduce((s, v, j) => s + v * base[j], 0) / (norm(base) * norm(m.hist));
		if (!(sim >= .85)) throw Error("主色相似度异常 " + sim.toFixed(3));
		if (!allowTravel && prev && Math.hypot(m.x - prev.x, m.y - prev.y) > 7) throw Error("相邻帧重心异常");
		prev = m;
	}
}

//#endregion
//#region src/core/runtime.ts
const skillPackId = (name$1) => "skill-" + createHash("sha256").update(name$1).digest("hex").slice(0, 24);
const code = new Set("ts tsx js jsx mjs cjs java py go rs vue sql css scss json yaml yml html sh kt c cpp h rb toml xml".split(" "));
const docs = new Set("md txt tex docx rst adoc org pdf".split(" "));
const searches = /^(glob|grep|find|list_dir|read_file|list_files|read|file_search|search_files|ls)$/;
const writes = /^(write|edit|write_file|edit_file|apply_patch|replace_in_file|create_file|str_replace|multi_edit)$/;
const shells = /^(bash|shell|terminal|pwsh|exec_command|run_command|run_tests|build|test)$/;
const webTools = /^(web_search|fetch_url|web_fetch|browser_.*)$/;
function activityNoticeKind(name$1) {
	if (webTools.test(name$1)) return "searching-web";
	if (writes.test(name$1)) return "writing-file";
	if (shells.test(name$1) || name$1 === "git_ops") return "running-command";
}
function sanitize(sessionId, name$1, args, status, known, skills) {
	const a = args && typeof args === "object" ? args : {};
	const e = {
		sessionId,
		eventType: "tool",
		status
	};
	if (!safeId(name$1) || !known.has(name$1)) return e;
	e.toolName = name$1;
	if (name$1 === "skill" && safeId(a.name) && skills.has(a.name)) e.skillName = a.name;
	if (shells.test(name$1) && typeof a.command === "string" && /^\s*git\s+(commit|push|pull|merge|rebase)(?:\s|$)/.test(a.command)) e.toolName = "git_ops";
	if (shells.test(name$1) && typeof a.command === "string" && /^\s*(?:(?:pnpm|npm|yarn|cargo|go|mvn)\s+(?:run\s+)?test|pytest|vitest(?:\s+run)?)(?:\s|$)/.test(a.command) && !/[;&|]/.test(a.command)) e.toolName = "run_tests";
	const patchPath = name$1 === "apply_patch" && typeof a.input === "string" ? /^\*\*\* (?:Add|Update|Delete) File: ([^\r\n]+)/m.exec(a.input)?.[1] : void 0;
	if (writes.test(name$1)) {
		const path = a.file_path ?? a.path ?? a.filename ?? patchPath, ext = typeof path === "string" ? /\.([a-z0-9]{1,8})$/i.exec(path)?.[1].toLowerCase() : void 0;
		if (ext && (code.has(ext) || docs.has(ext))) e.fileExt = "." + ext;
	}
	return e;
}
var ActionRouter = class {
	tools = /* @__PURE__ */ new Map();
	plugins = /* @__PURE__ */ new Map();
	skills = /* @__PURE__ */ new Map();
	constructor(bindings = []) {
		this.setBindings(bindings);
	}
	get knownSkills() {
		return this.skills;
	}
	setBindings(bindings) {
		this.tools.clear();
		this.plugins.clear();
		this.skills.clear();
		for (const { pluginId, tools, skills } of bindings) {
			this.plugins.set(pluginId, this.plugins.has(pluginId) ? null : pluginId);
			for (const tool of tools) this.tools.set(tool, this.tools.has(tool) ? null : pluginId);
			for (const name$1 of skills) {
				const owner = this.skills.get(name$1);
				if (owner === void 0) this.skills.set(name$1, pluginId);
				else {
					const preferred = skillPackId(name$1);
					this.skills.set(name$1, owner === preferred || pluginId === preferred ? preferred : null);
				}
			}
		}
		this.skills.set(workshopSkill, null);
	}
	skillAction(name$1) {
		if (name$1 === workshopSkill) return "skill_paint";
		const owner = name$1 && this.skills.get(name$1);
		if (owner) return "custom_plugin:" + owner;
	}
	route(e) {
		if (e.status === "error") return "error";
		if (e.eventType === "turn") return e.status === "end" ? "success" : "thinking";
		const skill = this.skillAction(e.skillName);
		if (skill) return skill;
		const plugin = e.pluginId ? this.plugins.get(e.pluginId) : void 0;
		const tool = e.toolName ? this.tools.get(e.toolName) : void 0;
		const owner = plugin === void 0 ? tool : tool === void 0 || plugin === tool ? plugin : null;
		if (owner) return "custom_plugin:" + owner;
		const name$1 = e.toolName ?? "";
		if (name$1 === "git_ops" || /^git_(commit|push|pull|merge|rebase|status|diff)$/.test(name$1)) return "git_ops";
		if (searches.test(name$1)) return "search_files";
		if (webTools.test(name$1)) return "search_web";
		if (writes.test(name$1) && e.fileExt) return docs.has(e.fileExt.slice(1)) ? "write_docs" : "write_code";
		if (shells.test(name$1)) return "run_command";
		return "thinking";
	}
};
const rank = {
	interaction: 0,
	skill: 1,
	result: 2,
	ability: 3,
	thinking: 4,
	idle: 5
};
function priority(action, source) {
	if (source === "preview") return rank.interaction;
	if (source === "skill") return rank.skill;
	if (source === "tool-result") return rank.ability;
	if (action === "error" || action === "success") return rank.result;
	if (action.startsWith("interact_")) return rank.interaction;
	if (["idle", "sleep"].includes(action)) return rank.idle;
	return action === "thinking" ? rank.thinking : rank.ability;
}
var PetFSM = class {
	active = /* @__PURE__ */ new Map();
	seq = 0;
	changed;
	touched;
	currentKey;
	currentPriority = priority("idle");
	action = "idle";
	constructor(now = Date.now()) {
		this.changed = now - 1200;
		this.touched = now;
	}
	start(key, action, now, duration = Infinity, source) {
		this.touched = now;
		if (source === "preview") this.changed = -Infinity;
		this.active.set(key, {
			action,
			priority: priority(action, source),
			expires: now + duration,
			seq: ++this.seq
		});
		return this.tick(now);
	}
	isAction(key, action) {
		return this.active.get(key)?.action === action;
	}
	isRunning(key) {
		return this.active.get(key)?.expires === Infinity;
	}
	wake(now) {
		this.touched = now;
		if (this.active.get("preview")?.action === "sleep") this.active.delete("preview");
		if (this.action === "sleep") this.changed = -Infinity;
		return this.tick(now);
	}
	end(key, now) {
		const entry = this.active.get(key);
		if (key !== this.currentKey) this.active.delete(key);
		else if (entry) entry.expires = Math.min(entry.expires, now + 800);
		this.touched = now;
		return this.tick(now);
	}
	stopPreview(now) {
		this.active.delete("preview");
		if (this.currentKey === "preview") this.changed = -Infinity;
		this.tick(now);
	}
	dismissToolResult(session) {
		const key = session + "/turn/tool-result";
		this.active.delete(key);
		if (this.currentKey === key) this.changed = -Infinity;
	}
	toolResult(session, callKey, action, now) {
		this.active.delete(callKey);
		return this.start(session + "/turn/tool-result", action, now, 1200, "tool-result");
	}
	endSession(session, now) {
		for (const key of this.active.keys()) if (key.startsWith(session + "/")) this.end(key, now);
	}
	tick(now) {
		for (const [key, v] of this.active) if (v.expires <= now) this.active.delete(key);
		const winner = [...this.active.entries()].sort(([, a], [, b]) => a.priority - b.priority || b.seq - a.seq)[0];
		const next = winner?.[1].action ?? (now - this.touched >= 3e5 ? "sleep" : "idle");
		const rank$1 = winner?.[1].priority ?? priority(next);
		if (next === this.action) {
			this.currentPriority = rank$1;
			this.currentKey = winner?.[0];
		}
		if (next !== this.action && (rank$1 < this.currentPriority || now - this.changed >= 1200)) {
			this.currentKey = winner?.[0];
			this.currentPriority = rank$1;
			this.action = next;
			this.changed = now;
		}
		return this.action;
	}
	deadline(now) {
		const times = [...this.active.values()].map((v) => v.expires);
		times.push(this.changed + 1200, this.touched + 3e5);
		return Math.min(...times.filter((t) => Number.isFinite(t) && t > now), Infinity);
	}
};

//#endregion
//#region src/forge/provider-images.ts
async function providerImage(provider, key, model, refs, prompt, signal = AbortSignal.timeout(24e4)) {
	const data = await Promise.all(refs.map(async (path) => (await readFile(path)).toString("base64")));
	const text = prompt.replace(/Transparent background\./g, "").replace(/transparent gutters/gi, "clear gutters") + "\nTransport background: render all empty space solid pure magenta #ff00ff, including gutters. No floor, shadow, gradient or magenta on the character. The plugin removes this backing.";
	const images = data.map((b) => "data:image/png;base64," + b);
	const post = async (url, headers, body) => imageJson(url, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...headers
		},
		body: JSON.stringify(body)
	}, signal);
	let bytes;
	if (provider === "gemini") {
		const modelId = model.replace(/^models\//, "");
		const part = (await post(imageProviders.gemini.endpoint + encodeURIComponent(modelId) + ":generateContent", { "x-goog-api-key": key }, {
			contents: [{
				role: "user",
				parts: [...data.map((b) => ({ inlineData: {
					mimeType: "image/png",
					data: b
				} })), { text }]
			}],
			generationConfig: {
				responseModalities: ["TEXT", "IMAGE"],
				imageConfig: { aspectRatio: "21:9" }
			}
		})).candidates?.[0]?.content?.parts?.find((v) => !v.thought && v.inlineData?.mimeType?.startsWith("image/"));
		bytes = Buffer.from(part?.inlineData?.data || "", "base64");
	} else if (provider === "doubao") {
		const result = await post(imageProviders.doubao.endpoint, { Authorization: "Bearer " + key }, {
			model,
			prompt: text,
			image: images,
			size: "3840x1024",
			response_format: "b64_json",
			...model.startsWith("doubao-seedream-5-") ? { output_format: "png" } : {},
			watermark: false
		});
		bytes = Buffer.from(result.data?.[0]?.b64_json || "", "base64");
	} else {
		const image = (await post(imageProviders.qwen.endpoint, { Authorization: "Bearer " + key }, {
			model,
			input: { messages: [{
				role: "user",
				content: [...images.map((image$1) => ({ image: image$1 })), { text }]
			}] },
			parameters: {
				n: 1,
				size: "3072*1024",
				watermark: false,
				prompt_extend: false
			}
		})).output?.choices?.[0]?.message?.content?.find((v) => v.image)?.image;
		if (!image) throw new ImageServiceError("千问未返回图片，请检查模型是否支持多图编辑。");
		const inline = typeof image === "string" && /^data:image\/(?:png|jpeg);base64,/i.exec(image);
		if (inline) bytes = Buffer.from(image.slice(inline[0].length), "base64");
		else {
			if (!URL.canParse(image)) throw new ImageServiceError("千问返回了无效的图片地址。");
			const url = new URL(image);
			if (url.protocol !== "https:" || url.username || url.password || !url.hostname.endsWith(".aliyuncs.com")) throw new ImageServiceError("千问返回了无法识别的图片下载地址。");
			bytes = await downloadImage(url, signal);
		}
	}
	if (!bytes.length || bytes.length > 16 * 1024 * 1024) throw new ImageServiceError(imageProviders[provider].name + " 未返回有效大小的图片。");
	let png;
	if (bytes.length >= 33 && bytes.readUInt32BE(0) === 2303741511) {
		if (bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 9e6) throw new ImageServiceError("图片尺寸过大。");
		png = PNG.sync.read(bytes);
	} else {
		const raw = jpeg.decode(bytes, {
			maxResolutionInMP: 9,
			maxMemoryUsageInMB: 192
		});
		png = new PNG({
			width: raw.width,
			height: raw.height
		});
		png.data = Buffer.from(raw.data);
	}
	for (let i = 0; i < png.data.length; i += 4) {
		const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
		if (r > 155 && b > 150 && g < Math.min(r, b) * .55) png.data[i + 3] = 0;
	}
	return {
		bytes: PNG.sync.write(png),
		source: bytes,
		prompt: text
	};
}

//#endregion
//#region src/forge/placeholders.ts
/** Integral scan-line artwork. Each element is composed at final resolution. */
function placeholder(a) {
	const img = blank(a.frames * 64, 64);
	for (let f = 0; f < a.frames; f++) {
		const id = a.id, motion = [
			0,
			1,
			0,
			-1,
			0,
			1
		][f], beat = id === "search_web" ? 0 : motion, side = a.view === "side", sleep$1 = id === "sleep";
		let dy = id === "success" ? -[
			0,
			2,
			4,
			3,
			1,
			0
		][f] : id === "interact_drag" ? -2 : beat === 1 ? -1 : 0;
		const dot = (x, y, c) => {
			x = Math.round(x);
			y = Math.round(y + dy);
			if (x >= 0 && x < 64 && y >= 0 && y < 64) img.data.set([...colors[c], 255], (y * img.width + f * 64 + x) * 4);
		};
		const box = (x, y, w, h, c) => {
			for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(x + i, y + j, c);
		};
		const oval = (x, y, rx, ry, c) => {
			for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) if ((i / rx) ** 2 + (j / ry) ** 2 <= 1) dot(x + i, y + j, c);
		};
		const poly = (pts, c) => {
			for (let y = 0; y < 64; y++) {
				const cuts = [];
				pts.forEach(([x1, y1], k) => {
					const [x2, y2] = pts[(k + 1) % pts.length];
					if (y1 <= y && y < y2 || y2 <= y && y < y1) cuts.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
				});
				cuts.sort((a$1, b) => a$1 - b);
				for (let j = 0; j + 1 < cuts.length; j += 2) for (let x = Math.ceil(cuts[j]); x <= cuts[j + 1]; x++) dot(x, y, c);
			}
		};
		const pulse = Math.abs(beat);
		poly([
			[33, 42],
			[42, 48],
			[49, 44],
			[51, 38],
			[49, 32 + beat],
			[54, 34 + beat],
			[59, 30 + beat],
			[58, 37],
			[54, 41],
			[52, 49],
			[45, 54],
			[35, 53]
		], 2);
		poly([
			[35, 49],
			[43, 51],
			[51, 46],
			[48, 51],
			[44, 53],
			[37, 53]
		], 10);
		box(22, 50, 5, 6, 14);
		box(33, 50, 5, 6, 14);
		box(21, 53, 7, 2, 12);
		box(32, 53, 7, 2, 12);
		oval(24, 57, 4, 2, 0);
		oval(36 + Number(id === "interact_drag") * beat, 57, 4, 2, 0);
		dot(24, 56, 20);
		dot(36, 56, 20);
		oval(30, 31, 19, 19, 3);
		oval(29, 33, 17, 15, 4);
		for (const x of [
			13,
			16,
			42,
			45
		]) {
			oval(x, 38, 4, 7, 5);
			box(x - 2, 42, 3, 3, 6);
		}
		poly([
			[22, 31],
			[37, 31],
			[40, 39],
			[46, 49],
			[39, 52],
			[19, 52],
			[14, 49],
			[20, 38]
		], 0);
		poly([
			[23, 32],
			[36, 32],
			[38, 40],
			[43, 48],
			[37, 50],
			[20, 50],
			[17, 48],
			[22, 38]
		], 2);
		box(23, 32, 13, 7, 12);
		oval(30, 44, 9, 6, 13);
		box(28, 43, 4, 2, 4);
		dot(32, 42, 4);
		dot(28, 41, 8);
		for (const x of [18, 39]) {
			box(x, 47, 4, 2, 19);
			dot(x + 1, 48, 20);
		}
		for (const x of [20, 37]) {
			oval(x, 36, 4, 4, 1);
			oval(x, 39 + pulse, 3, 2, 14);
		}
		oval(30, 21, 16, 14, 0);
		oval(30, 21, 15, 13, 3);
		oval(side ? 27 : 30, 24, 12, 9, 14);
		for (const x of [
			15,
			20,
			25,
			30,
			35,
			40
		]) oval(x + 2, 12 - Math.round(3 * Math.sin((x - 15) / 25 * Math.PI)), 3, 3, 12);
		poly([
			[15, 20],
			[19, 14],
			[27, 11],
			[36, 13],
			[43, 19],
			[42, 26],
			[38, 23],
			[35, 18],
			[31, 23],
			[27, 19],
			[22, 24],
			[22, 20],
			[16, 26]
		], 4);
		box(22, 14, 4, 1, 5);
		box(35, 16, 3, 1, 5);
		poly([
			[29, 10],
			[30, 6],
			[27, 4],
			[24, 5],
			[22 + beat, 8],
			[24, 3],
			[28, 2],
			[32, 4],
			[33, 8]
		], 3);
		for (const x of [11, 46]) {
			const s = x < 30 ? -1 : 1;
			poly([
				[x - s * 4, 18],
				[x + s * 5, 23 + beat],
				[x + s * 1, 26 + beat],
				[x - s * 4, 24]
			], 1);
			box(x - 1, 24 + beat, 4, 1, 11);
			box(x - 1, 18, 3, 3, 8);
		}
		const eyes = side ? [22, 30] : [23, 35];
		for (const x of eyes) {
			if (sleep$1 || id === "interact_pet" || id === "idle" && f === 2) box(x - 1, 25, 4, 1, 1);
			else {
				box(x - 1, 23, 4, 5, 1);
				box(x, 25, 2, 3, 4);
				dot(x, 23, 13);
			}
			box(x - 2, 28, 3, 1, 17);
		}
		dot(29, 29, 16);
		box(27, 33, 6, 2, 1);
		dot(30, 33, 8);
		dy = 0;
		if (sleep$1) {
			const pose = Buffer.alloc(4096 * 4);
			for (let y = 0; y < 64; y++) {
				const start = (y * img.width + f * 64) * 4;
				img.data.copy(pose, y * 256, start, start + 256);
				img.data.fill(0, start, start + 256);
			}
			oval(29, 49, 23, 7, 8);
			oval(29, 51, 22, 4, 9);
			dot(10, 48, 1);
			poly([
				[46, 49],
				[54, 43],
				[54, 48],
				[59, 45],
				[54, 52],
				[48, 53]
			], 8);
			for (let y = 0; y < 40; y++) for (let x = 0; x < 55; x++) {
				const sy = Math.floor(y * 1.5), sx = x + 3, p = (sy * 64 + sx) * 4;
				if (!pose[p + 3]) continue;
				const dx = Math.round(2 + x * .8 + y * .18), dy$1 = 12 + y;
				img.data.set(pose.subarray(p, p + 4), (dy$1 * img.width + f * 64 + dx) * 4);
			}
			box(48, 11 - pulse, 5, 1, 7);
			dot(51, 12 - pulse, 7);
			box(48, 14 - pulse, 5, 1, 7);
		}
		if (id === "thinking") {
			oval(49, 9, 7, 4, 11);
			for (let i = 0; i <= f % 3; i++) dot(45 + i * 3, 9, 2);
		}
		if (id === "search_files" || id === "write_docs") {
			poly([
				[8, 36],
				[17, 34],
				[22, 36],
				[27, 34],
				[31, 34],
				[30, 46],
				[22, 48],
				[8, 45]
			], 2);
			box(10, 37, 10, 7, 11);
			box(22, 37, 7, 8, 12);
			box(12, 39 + pulse, 6, 1, 4);
			poly([
				[26, 40],
				[30 + beat, 32],
				[34 + beat, 30],
				[32, 36]
			], 8);
		}
		if ([
			"write_code",
			"run_command",
			"search_web",
			"error"
		].includes(id)) {
			box(3, 34, 16, 12, 0);
			box(5, 36, 12, 7, 2);
			box(6, 38, 6 + beat, 1, 22);
			box(6, 41, 4 + pulse, 1, 9);
			box(9, 46, 4, 3, 1);
			box(3, 49, 17, 2, 10);
		}
		if (id === "write_code" || id === "search_web") {
			const x = id === "write_code" ? 23 : 14 + 2 * motion;
			oval(x, 25, 4, 4, 19);
			oval(x, 25, 3, 3, 7);
			dot(x, 25, 2);
			box(x + 3, 28, 2, 4, 18);
		}
		if (id === "search_web") {
			box(49, 3, 12, 6, 1);
			box(50, 4, 10, 4, 12);
			box(51, 9, 2, 1, 1);
			for (let i = 0; i < Math.min(f + 1, 3); i++) dot(52 + i * 3, 6, 4);
		}
		if (id === "git_ops") {
			box(8, 36 - pulse, 16, 13, 18);
			box(9, 37 - pulse, 14, 10, 19);
			box(15, 36 - pulse, 3, 13, 8);
			oval(53, 28 + beat, 6, 3, 5);
			dot(51, 27 + beat, 0);
		}
		if (id === "error") {
			box(48, 5, 3, 7, 21);
			box(48, 14, 3, 2, 21);
		}
		if (id === "success") for (let j = 0; j < 6; j++) box(5 + j * 9, 4 + (f * 2 + j * 3) % 13, 2, 2, j % 2 ? 20 : 9);
		if (id === "interact_pet") poly([
			[45, 9],
			[47, 7],
			[49, 9],
			[51, 7],
			[54, 9],
			[49, 15 - pulse]
		], 17);
		if (![
			"idle",
			"sleep",
			"thinking",
			"search_files",
			"write_docs",
			"write_code",
			"run_command",
			"search_web",
			"error",
			"git_ops",
			"success",
			"interact_pet",
			"interact_drag"
		].includes(id)) {
			if (/审阅|红框|review/i.test(a.story)) {
				for (const x of eyes) {
					box(x - 3, 22, 7, 1, 21);
					box(x - 3, 27, 7, 1, 21);
					box(x - 3, 23, 1, 4, 21);
					box(x + 3, 23, 1, 4, 21);
				}
				box(23, 23, 6, 1, 21);
				poly([
					[21, 43],
					[26 + beat, 35],
					[28 + beat, 35],
					[23, 43]
				], 21);
			}
			box(8, 33, 15, 15, 11);
			box(10, 36, 10, 2, 2);
			box(11, 42, 3, 2, 21);
			box(14, 40 - pulse, 4, 2, 21);
		}
	}
	return img;
}

//#endregion
//#region src/forge/forge.ts
const here = dirname(fileURLToPath(import.meta.url));
const root = existsSync(join(here, "../assets/actions.json")) ? resolve(here, "..") : resolve(here, "../..");
const assets = join(root, "assets");
const anchors = join(assets, "anchors");
const customRoot = () => join(process.env.DSH_HOME || join(homedir(), ".dsh"), "whale-pet/custom-packs");
const digest = (b) => createHash("sha256").update(b).digest("hex");
function networkDeadline(signal) {
	const timeout = AbortSignal.timeout(24e4);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
function imageKey(config) {
	return config.key || process.env[imageProviders[config.provider ?? "openai"].env];
}
function imageEndpoint(baseURL) {
	let base;
	try {
		base = new URL(baseURL || process.env.OPENAI_BASE_URL || imageProviders.openai.endpoint);
	} catch {
		throw new ImageServiceError("API 地址无效，请填写完整网址。");
	}
	if (base.username || base.password || base.search || base.hash || !(base.protocol === "https:" || base.protocol === "http:" && [
		"127.0.0.1",
		"localhost",
		"[::1]"
	].includes(base.hostname))) throw new ImageServiceError("API 地址需要 HTTPS 或本机回环地址。");
	return base;
}
function imageKeyHint(config) {
	if (!config.key) return imageKey(config) ? "已通过环境变量配置" : "";
	const chars = Array.from(config.key);
	return chars.length >= 16 ? chars.slice(0, 4).join("") + "****" + chars.slice(-4).join("") : "****";
}
async function listImageModels(config, signal) {
	const provider = config.provider ?? "openai";
	const key = imageKey(config);
	if (!key) throw new ImageServiceError("请先填写 API Key。");
	const endpoints = {
		gemini: imageProviders.gemini.endpoint.replace(/\/$/, "") + "?pageSize=1000",
		doubao: "https://ark.cn-beijing.volces.com/api/v3/models",
		qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1/models"
	};
	const bytes = await imageResponse(provider === "openai" ? imageEndpoint(config.baseURL).href.replace(/\/+$/, "") + "/models" : endpoints[provider], { headers: provider === "gemini" ? { "x-goog-api-key": key } : { Authorization: "Bearer " + key } }, AbortSignal.any([signal, AbortSignal.timeout(15e3)]), 4 * 1024 * 1024);
	let listing;
	try {
		listing = JSON.parse(bytes.toString());
	} catch {
		throw new ImageServiceError("服务返回了无效的模型列表。");
	}
	let ids;
	if (provider === "gemini" && Array.isArray(listing?.models)) ids = listing.models.map((item) => typeof item?.name === "string" ? item.name.replace(/^models\//, "") : void 0);
	else if (Array.isArray(listing?.data)) ids = listing.data.map((item) => item?.id);
	else if (listing?.models && typeof listing.models === "object" && !Array.isArray(listing.models)) ids = Object.entries(listing.models).filter(([, item]) => item && typeof item === "object").map(([id]) => id);
	else throw new ImageServiceError("服务未返回可识别的模型列表，可手动填写模型 ID。");
	return [...new Set(ids.filter((id) => typeof id === "string" && !!id.trim()))];
}
async function editImageBytes(refs, prompt, config = {}, transparent = false) {
	const key = config.key || process.env.OPENAI_API_KEY;
	if (!key) throw Error("尚未配置生图密钥");
	const base = imageEndpoint(config.baseURL);
	const body = new FormData();
	body.set("model", config.model || process.env.OPENAI_IMAGE_MODEL || "gpt-image-1.5");
	if (transparent) body.set("background", "transparent");
	body.set("prompt", transparent ? prompt : prompt + " Flat solid magenta key background. No shadow, labels, borders, or grid lines.");
	for (const [i, path] of refs.entries()) body.append("image[]", new Blob([new Uint8Array(await readFile(path))], { type: "image/png" }), "reference-" + i + ".png");
	const signal = networkDeadline(config.signal);
	const result = (await imageJson(base.href.replace(/\/$/, "") + "/images/edits", {
		method: "POST",
		redirect: "error",
		headers: { Authorization: "Bearer " + key },
		body
	}, signal))?.data?.[0];
	if (!result?.b64_json && typeof result?.url === "string") {
		const url = new URL(result.url, base);
		if (url.origin !== base.origin || url.username || url.password) throw new ImageServiceError("兼容服务返回了其他站点的图片地址，请配置服务返回 b64_json 或同源下载地址。");
		return downloadImage(url, signal);
	}
	const encoded = result?.b64_json;
	if (typeof encoded !== "string" || !encoded) throw new ImageServiceError("服务未返回 b64_json 图片。");
	return Buffer.from(encoded.replace(/^data:image\/png;base64,/i, ""), "base64");
}
async function forgeAction(a, config = {}) {
	checkSpec(a);
	const ref = join(anchors, "ref_" + a.view + ".png"), master = join(anchors, "whale_pixel_master.png");
	const brief = (await readFile(join(root, "skills/whale-pet-skill-forge/SKILL.md"), "utf8")).replace(/\r\n/g, "\n");
	const template = /```text\n([\s\S]*?)\n```/.exec(brief)?.[1];
	const character = brief.match(/## 冻结的角色提示词（逐字参考）\s+([\s\S]*?)\n\n来源：/)?.[1];
	if (!template || !character) throw Error("缺少角色或动作条提示词");
	const fields = {
		character,
		frames: String(a.frames),
		view: a.view,
		id: a.id,
		story: a.story
	};
	const motion = (config.appearanceOverride ? "Produce one horizontal game animation sprite strip, EXACTLY {{frames}} separate whole sprites in equal-width cells in ONE ROW. Transparent background. Fixed camera, consistent scale, whole body with padding, no labels. View: {{view}}. Action: {{story}}. Use the references for unspecified details. Follow the requested appearance and style." : template).replace(/{{(character|frames|view|id|story)}}/g, (_, field) => fields[field]);
	const prompt = config.userPrompt ? motion + "\nUser creative direction (takes precedence over creative defaults):\n" + config.userPrompt : motion;
	const provider = config.provider ?? "openai";
	if (provider === "openai") return {
		prompt,
		bytes: await editImageBytes([ref, master], prompt, config, true),
		source: void 0
	};
	const key = imageKey(config);
	if (!key) throw new ImageServiceError("请先配置该服务商的 API Key。");
	return providerImage(provider, key, config.model || imageProviders[provider].model, [ref, master], prompt, networkDeadline(config.signal));
}
async function atomic(path, data) {
	if (process.platform === "win32" && /-[a-f0-9]{64}\.(png|jpg|json)$/.test(path)) {
		if ((await readFile(path).catch(() => void 0))?.equals(Buffer.from(data))) return;
	}
	const tmp = path + "." + randomUUID() + ".tmp";
	try {
		await writeFile(tmp, data);
		await rename(tmp, path);
	} finally {
		await rm(tmp, { force: true });
	}
}
async function acquirePackLock(dir) {
	const { DatabaseSync } = await import("node:sqlite");
	const db = new DatabaseSync(join(dir, ".pack-lock.sqlite"));
	const until = Date.now() + 5e3;
	try {
		for (;;) try {
			db.exec("BEGIN IMMEDIATE");
			return () => db.close();
		} catch (error$1) {
			if (error$1.errcode !== 5) throw error$1;
			if (Date.now() >= until) throw Error("动效包正在写入，请稍后重试");
			await setTimeout$1(25);
		}
	} catch (error$1) {
		db.close();
		throw error$1;
	}
}
async function writePack(dir, spec, img, origin, binding, original, source, candidate) {
	checkSpec(spec, origin === "upload");
	if (binding) checkBinding(binding);
	await mkdir(dir, { recursive: true });
	const release = await acquirePackLock(dir);
	try {
		const png = Buffer.isBuffer(img) ? img : PNG.sync.write(img), bind = JSON.stringify(binding);
		const originalHash = original && digest(original);
		const sourceHash = source && digest(source);
		if (source) await atomic(join(dir, "source-" + sourceHash + (source[0] === 255 ? ".jpg" : ".png")), source);
		if (original) await atomic(join(dir, "original-" + originalHash + ".png"), original);
		const versioned = binding?.skills.length === 1 && !binding.tools.length && spec.id === skillPackId(binding.skills[0]);
		await atomic(join(dir, versioned ? "sheet-" + digest(png) + ".png" : "sheet.png"), png);
		if (binding) await atomic(join(dir, versioned ? "binding-" + digest(Buffer.from(bind)) + ".json" : "binding.json"), bind);
		let promptHash;
		if (candidate) {
			const record = JSON.stringify({
				userPrompt: candidate.userPrompt,
				generationPrompt: candidate.generationPrompt
			});
			promptHash = digest(Buffer.from(record));
			await atomic(join(dir, "prompt-" + promptHash + ".json"), record);
		}
		await atomic(join(dir, candidate ? "candidate-" + candidate.token + ".json" : "pack.json"), JSON.stringify({
			...spec,
			origin,
			...candidate && {
				base: candidate.base,
				promptHash
			},
			originalHash,
			sourceHash,
			...versioned ? { format: 2 } : {},
			revision: createHash("sha1").update(png).digest("hex").slice(0, 12),
			sha256: digest(png),
			...binding ? { buildId: randomUUID() } : {},
			bindingHash: binding ? digest(Buffer.from(bind)) : void 0
		}, null, 2));
	} finally {
		await release();
	}
}
async function buildCustom(input, b, offline, dir = customRoot(), config = {}, candidate) {
	const spec = checkSpec(input), binding = checkBinding(b);
	if (spec.id !== binding.pluginId) throw Error("分镜与绑定标识不匹配");
	await mkdir(dir, { recursive: true });
	const dst = join(dir, spec.id);
	if (await stat(dst).catch(() => null)) {
		const { lstat: lstat$1 } = await import("node:fs/promises");
		if (!(await lstat$1(dst)).isDirectory()) throw Error("包目录无效");
	}
	if (!offline) {
		const { bytes, source, prompt } = await forgeAction(spec, config);
		config.signal?.throwIfAborted();
		return importSkillStrip(spec, binding, bytes, dir, "api", source, candidate && {
			...candidate,
			generationPrompt: prompt
		});
	}
	const img = placeholder(spec);
	qaCheck(img, placeholder({
		...builtins[0],
		frames: 1
	}), spec.frames);
	await writePack(dst, spec, img, "placeholder", binding);
	return spec.id;
}
async function importSkillStrip(spec, binding, bytes, directory, origin = "codex", source, candidate) {
	checkSpec(spec);
	if (bytes.length < 33 || bytes.length > 8 * 1024 * 1024 || bytes.readUInt32BE(0) !== 2303741511) throw Error("需要透明 PNG 动作条");
	const width = bytes.readUInt32BE(16);
	const frameWidth = width / spec.frames, frameHeight = bytes.readUInt32BE(20);
	if (Math.min(frameWidth, frameHeight) < 64 || Math.max(frameWidth, frameHeight) > 1024 || origin !== "api" && frameWidth !== frameHeight) throw Error("需要单行等宽 PNG，每格 64 至 1024 像素，导入时须为正方形");
	let image = PNG.sync.read(bytes);
	for (let frame = 0; frame < spec.frames; frame++) {
		let transparent = false, visible = false;
		for (let y = 0; y < frameHeight; y++) for (let x = Math.round(frame * frameWidth); x < Math.round((frame + 1) * frameWidth); x++) {
			const alpha = image.data[(y * width + x) * 4 + 3];
			transparent ||= alpha === 0;
			visible ||= alpha >= 128;
		}
		if (!visible || !transparent) throw Error("每格须含透明背景和角色");
	}
	if (frameWidth !== frameHeight) {
		source ??= bytes;
		const side = Math.ceil(Math.max(frameWidth, frameHeight));
		const square = new PNG({
			width: side * spec.frames,
			height: side
		});
		for (let i = 0; i < spec.frames; i++) {
			const start = Math.round(i * frameWidth), cellWidth = Math.round((i + 1) * frameWidth) - start;
			PNG.bitblt(image, square, start, 0, cellWidth, frameHeight, i * side + Math.floor((side - cellWidth) / 2), Math.floor((side - frameHeight) / 2));
		}
		image = square;
		bytes = PNG.sync.write(square);
		if (bytes.length > 8 * 1024 * 1024) throw Error("动作条过大");
	}
	const master = read(join(anchors, "whale_pixel_master.png"));
	const pixel = pixelPostprocess(image, spec.frames, master, true);
	qaCheck(pixel, master, spec.frames, true);
	await writePack(join(directory, spec.id), spec, pixel, origin, binding, bytes, source, candidate);
	return spec.id;
}

//#endregion
//#region src/forge/image-worker.ts
let worker;
let idle$1;
let queue = Promise.resolve();
let uploads = 0;
function processOne(bytes, frames) {
	clearTimeout(idle$1);
	const current$1 = worker ??= new Worker(join(root, "companion", "image-worker.cjs"), { execArgv: [] });
	return new Promise((resolve$1, reject) => {
		const timeout = setTimeout(() => fail(Error("图片转换超时")), 15e3);
		function cleanup() {
			clearTimeout(timeout);
			current$1.off("error", fail);
			current$1.off("exit", exited);
			current$1.off("message", done);
		}
		function fail(error$1) {
			cleanup();
			worker = void 0;
			current$1.terminate();
			reject(error$1);
		}
		function exited() {
			fail(Error("图片处理进程已退出"));
		}
		function done(result) {
			cleanup();
			current$1.unref();
			idle$1 = setTimeout(() => {
				worker = void 0;
				current$1.terminate();
			}, 3e3);
			idle$1.unref();
			if (result.invalid) reject(Error("无法读取动画，请检查图片是否完整"));
			else resolve$1(result);
		}
		current$1.once("error", fail);
		current$1.once("exit", exited);
		current$1.once("message", done);
		current$1.ref();
		try {
			current$1.postMessage({
				bytes,
				frames
			});
		} catch (e) {
			fail(e);
		}
	});
}
function processStrip(bytes, frames) {
	if (frames && uploads >= 3) return Promise.reject(Error("正在处理其他动画，请稍后重试"));
	if (frames) uploads++;
	const task = queue.then(() => processOne(bytes, frames));
	queue = task.then(() => {}, () => {});
	return task.finally(() => {
		if (frames) uploads--;
	});
}

//#endregion
//#region src/forge/upload.ts
var UploadError = class extends Error {};
async function stageUpload(directory, row, candidate, input) {
	const { png_base64: encoded, durationsMs, fps } = input;
	if (!Array.isArray(durationsMs) || typeof fps !== "number") throw new UploadError("缺少播放参数");
	let spec;
	try {
		spec = checkSpec({
			id: row.id,
			frames: durationsMs.length,
			view: "front",
			loops: 0,
			fps,
			durationsMs,
			story: "用户上传的动画",
			bubble: "进行中"
		}, true);
	} catch {
		throw new UploadError("需要 2–48 帧，每帧 33–10000 毫秒，帧率为 1–30 帧/秒");
	}
	if (typeof encoded !== "string" || encoded.length > 4 * Math.ceil(uploadLimits.bytes / 3)) throw new UploadError("动作条超过 8 MiB，请降低分辨率或减少帧数");
	if (encoded.length % 4 || /[^A-Za-z0-9+/=]/.test(encoded)) throw new UploadError("动画数据不完整");
	const bytes = Buffer.from(encoded, "base64");
	const side = bytes.length >= 33 ? bytes.readUInt32BE(20) : 0;
	if (bytes.length > uploadLimits.bytes || side < 64 || side > uploadSide(spec.frames) || !bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) || bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR" || bytes.readUInt32BE(16) !== side * spec.frames || bytes[24] !== 8 || bytes[28] !== 0) throw new UploadError("动画尺寸或格式不正确，请重新选择文件");
	for (let p = 33; p + 12 <= bytes.length; p += bytes.readUInt32BE(p) + 12) if (bytes.toString("ascii", p + 4, p + 8) === "acTL") throw new UploadError("请先将动图转换为单行动作条");
	const result = await processStrip(bytes, spec.frames).catch((error$1) => {
		throw new UploadError(error$1.message);
	});
	if (result.empty) throw new UploadError("第 " + result.empty + " 帧缩小后不可见，请检查分格或放大主体");
	if (!result.png) throw new UploadError("无法生成备用动画");
	const small = Buffer.from(result.png);
	const binding = {
		pluginId: row.id,
		tools: [],
		skills: [row.name]
	};
	await writePack(join(directory, row.id), spec, small, "upload", binding, bytes, void 0, candidate);
}

//#endregion
//#region src/host/image-settings.ts
const recordId = "whale-pet/image-settings";
function decode(record) {
	if (!record) {
		const provider = process.env.WHALE_PET_IMAGE_PROVIDER;
		return {
			active: isImageProvider(provider) ? provider : "openai",
			providers: {}
		};
	}
	const state = record.payload;
	if (record.kind !== "grant" || !state || !isImageProvider(state.active) || !state.providers || !Object.entries(state.providers).every(([id, cfg]) => isImageProvider(id) && cfg?.provider === id && typeof cfg.model === "string" && typeof cfg.baseURL === "string" && (cfg.key === void 0 || typeof cfg.key === "string"))) throw new ImageServiceError("无法读取已保存的生图配置。");
	return state;
}
async function loadImageSettings(store) {
	let state = decode(await store?.readRecord(recordId));
	function draft(source, provider, url, input, model) {
		const saved = source.providers[provider];
		const baseURL = provider === "openai" ? imageEndpoint(url).href : "";
		const key = input.trim() || (saved?.baseURL === baseURL ? saved.key : void 0);
		if (!key && provider === "openai" && url && baseURL !== imageEndpoint().href) throw new ImageServiceError("更改兼容 API 地址时，请同时填写该地址的密钥。");
		if (!key && !process.env[imageProviders[provider].env]) throw new ImageServiceError("请粘贴所选服务商的 API Key，或设置对应环境变量。");
		return {
			provider,
			model,
			baseURL: key ? baseURL : "",
			...key ? { key } : {}
		};
	}
	return {
		async refresh() {
			state = decode(await store?.readRecord(recordId));
		},
		async forget(provider) {
			if (!store) throw new ImageServiceError("DSH 本地凭据服务不可用。");
			state = decode(await store.modifyRecord(recordId, async (record) => {
				const current$1 = decode(record);
				const providers = { ...current$1.providers };
				delete providers[provider];
				return {
					kind: "grant",
					payload: {
						active: current$1.active,
						providers
					}
				};
			}));
		},
		forProvider(provider) {
			return state.providers[provider] ?? { provider };
		},
		active() {
			return state.providers[state.active] ?? { provider: state.active };
		},
		previews() {
			return Object.fromEntries(Object.entries(state.providers).map(([id, cfg]) => [id, {
				model: cfg.model,
				baseURL: cfg.baseURL,
				keyHint: imageKeyHint(cfg)
			}]));
		},
		draft(provider, url, key) {
			return draft(state, provider, url, key, "");
		},
		async save(provider, url, key, model, activate = true) {
			if (!store) throw new ImageServiceError("DSH 本地凭据服务不可用，无法保存密钥。");
			try {
				const result = await store.modifyRecord(recordId, async (record) => {
					const latest = decode(record);
					const cfg = draft(latest, provider, url, key, model.trim());
					return {
						kind: "grant",
						payload: {
							active: activate ? provider : latest.active,
							providers: {
								...latest.providers,
								[provider]: cfg
							}
						}
					};
				});
				if (!result) throw Error();
				state = decode(result);
				return state.providers[provider];
			} catch (error$1) {
				if (error$1 instanceof ImageServiceError) throw error$1;
				throw new ImageServiceError("写入 DSH 本地凭据库失败，请检查凭据库是否可写。");
			}
		}
	};
}

//#endregion
//#region assets/skill-defaults/catalog.json
var catalog_default = [
	{
		"skills": ["code-review", "code-review-expert"],
		"sheet": "examples/skill-animation/code-review.png",
		"frames": 4,
		"fps": 6,
		"loops": 0,
		"view": "side",
		"story": "展开代码卷轴，逐项审阅。",
		"bubble": "逐项审阅"
	},
	{
		"skills": ["deepxiv-cli"],
		"sheet": "assets/original/search_web.png",
		"view": "side",
		"frames": 4,
		"fps": 6,
		"loops": 0,
		"story": "用放大镜在屏幕上检索文献。",
		"bubble": "检索文献"
	},
	{
		"skills": ["improve"],
		"sheet": "assets/skill-defaults/improve.png",
		"view": "side",
		"frames": 6,
		"fps": 5,
		"loops": 0,
		"story": "左手稳住斜放的材料，右手执红笔。先低头读材料，抬眼并将笔往颊边带，停一下想清楚；视线落向桌上笔记，落笔写下一条改进建议，随后提笔回看材料，接回开头。",
		"bubble": "整理改进建议"
	},
	{
		"skills": ["frontend-design"],
		"sheet": "assets/skill-defaults/frontend-design.png",
		"view": "side",
		"frames": 6,
		"fps": 6,
		"loops": 0,
		"story": "托住倾斜的橙色界面卡片，扶正并向左移入空位，按稳后退身检查，再取回卡片接回起手。",
		"bubble": "调整布局"
	}
];

//#endregion
//#region src/core/skill-defaults.ts
const entries = new Map(catalog_default.flatMap((entry) => entry.skills.map((name$1) => [skillPackId(name$1), {
	name: name$1,
	entry
}])));
async function repositoryPack(id) {
	const match = entries.get(id);
	if (!match) return void 0;
	const { name: name$1, entry } = match;
	const spec = checkSpec({
		...entry,
		id
	});
	const bytes = await readFile(join(root, entry.sheet));
	if (bytes.readUInt32BE(16) !== spec.frames * bytes.readUInt32BE(20)) throw Error("仓库动画尺寸无效");
	const hash$1 = digest(Buffer.concat([Buffer.from(JSON.stringify(spec)), bytes]));
	const binding = {
		pluginId: id,
		skills: [name$1],
		tools: []
	};
	const url = "api/whale-pet/version-sheet?" + new URLSearchParams({
		id,
		token: "default",
		revision: hash$1
	});
	return {
		pack: {
			...spec,
			origin: "codex",
			original: true,
			url
		},
		bytes,
		binding,
		hash: hash$1
	};
}

//#endregion
//#region src/core/packs.ts
async function describe(path) {
	const stat$1 = await lstat(path, { bigint: true });
	if (!stat$1.isFile()) throw Error("包文件无效");
	return {
		size: stat$1.size,
		stamp: [
			stat$1.ino,
			stat$1.size,
			stat$1.ctimeNs,
			stat$1.mtimeNs
		].join("/")
	};
}
async function unchanged(stamps) {
	try {
		return (await Promise.all([...stamps].map(async ([path, stamp]) => (await describe(path)).stamp === stamp))).every(Boolean);
	} catch {
		return false;
	}
}
async function packReader(base, stamps) {
	if (!(await lstat(base)).isDirectory()) throw Error("包目录无效");
	return async (name$1, limit) => {
		const path = join(base, name$1), stat$1 = await describe(path);
		if (stat$1.size > limit) throw Error("包文件无效");
		stamps?.set(path, stat$1.stamp);
		return readFile(path);
	};
}
async function readPackFiles(base, id, filename$1 = "pack.json") {
	const file = await packReader(base);
	return readManifestFiles(file, await file(filename$1, 32768), id);
}
async function readManifestFiles(file, manifest$1, id, meta = JSON.parse(manifest$1.toString())) {
	const versioned = meta.format === 2;
	if (versioned && ![meta.sha256, meta.bindingHash].every((v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) throw Error("包版本无效");
	const files = [manifest$1, ...await Promise.all([file(versioned ? "sheet-" + meta.sha256 + ".png" : "sheet.png", meta.origin === "upload" ? 1024 * 1024 : 131072), file(versioned ? "binding-" + meta.bindingHash + ".json" : "binding.json", 8192)])];
	const spec = checkSpec(meta, meta.origin === "upload"), binding = checkBinding(JSON.parse(files[2].toString()));
	if (![
		"placeholder",
		"api",
		"codex",
		"upload"
	].includes(meta.origin) || spec.id !== id || binding.pluginId !== id || digest(files[1]) !== meta.sha256 || digest(files[2]) !== meta.bindingHash || files[1].readUInt32BE(16) !== 64 * spec.frames || files[1].readUInt32BE(20) !== 64) throw Error("校验失败");
	let original;
	if (typeof meta.originalHash === "string" && /^[a-f0-9]{64}$/.test(meta.originalHash)) {
		const data = await file("original-" + meta.originalHash + ".png", 8 * 1024 * 1024).catch(() => void 0);
		if (data) {
			if (digest(data) === meta.originalHash && data.length >= 33 && data.readUInt32BE(20) <= uploadSide(spec.frames) && data.readUInt32BE(20) >= 64 && data.readUInt32BE(16) === data.readUInt32BE(20) * spec.frames) original = data;
		}
	}
	return {
		hash: digest(Buffer.concat(files)) + (original ? "-hd" : ""),
		spec,
		meta,
		original,
		files,
		binding
	};
}
var PackManager = class {
	entries = /* @__PURE__ */ new Map();
	issues = /* @__PURE__ */ new Set();
	images = /* @__PURE__ */ new Map();
	pending = /* @__PURE__ */ new Map();
	stamps = /* @__PURE__ */ new Map();
	decoded = /* @__PURE__ */ new Set();
	used = 0;
	get cachedBytes() {
		return this.used;
	}
	constructor(directory, budget = 16 * 1024 * 1024) {
		this.directory = directory;
		this.budget = budget;
	}
	async validate(bytes, sha) {
		if (this.decoded.has(sha)) return;
		await processStrip(bytes);
		if (this.decoded.size >= 256) this.decoded.delete(this.decoded.values().next().value);
		this.decoded.add(sha);
	}
	evict(key) {
		this.used -= this.images.get(key)?.length ?? 0;
		this.images.delete(key);
	}
	invalidate(id) {
		const old = this.entries.get(id);
		if (old) this.evict(old.imageKey);
		this.pending.delete(id);
	}
	loader(id, hash$1, key, filename$1) {
		return async () => {
			if (this.entries.get(id)?.hash !== hash$1) throw Error("动画版本已变化");
			const hit = this.images.get(key);
			if (hit) {
				this.images.delete(key);
				this.images.set(key, hit);
				return hit;
			}
			const active = this.pending.get(id);
			if (active) return active;
			const task = this.readBytes(id, key, filename$1).then((bytes) => {
				if (this.entries.get(id)?.hash !== hash$1) throw Error("动画版本已变化");
				if (bytes.length <= this.budget && !this.images.has(key)) {
					while (this.used + bytes.length > this.budget && this.images.size) this.evict(this.images.keys().next().value);
					this.images.set(key, bytes);
					this.used += bytes.length;
				}
				return bytes;
			});
			this.pending.set(id, task);
			try {
				return await task;
			} finally {
				if (this.pending.get(id) === task) this.pending.delete(id);
			}
		};
	}
	async readBytes(id, key, filename$1) {
		if (!filename$1) {
			const item = await repositoryPack(id);
			if (item?.hash === key) return item.bytes;
		} else {
			const bytes = await (await packReader(join(this.directory, id)))(filename$1, 8 * 1024 * 1024);
			if (digest(bytes) === key) return bytes;
		}
		throw Error("动画版本已变化");
	}
	loading = Promise.resolve();
	reload(ids) {
		const affected = ids && new Set([...ids].filter(safeId));
		const next = this.loading.then(() => this.readDirectory(affected));
		this.loading = next.catch(() => {});
		return next;
	}
	async readDirectory(affected) {
		const changed = [];
		if (!affected) {
			await mkdir(this.directory, { recursive: true });
			const folders = await readdir(this.directory, { withFileTypes: true });
			affected = new Set([...this.entries.keys(), ...this.issues]);
			for (const d of folders) if (d.isDirectory() && safeId(d.name)) affected.add(d.name);
		}
		for (const id of affected) {
			const base = join(this.directory, id);
			try {
				const stamps = /* @__PURE__ */ new Map();
				const file = await packReader(base, stamps);
				const previousStamps = this.stamps.get(id);
				if (previousStamps && await unchanged(previousStamps)) continue;
				this.stamps.delete(id);
				const manifest$1 = await file("pack.json", 32768);
				const metadata = JSON.parse(manifest$1.toString());
				const previous = this.entries.get(id);
				if (metadata.useDefault) {
					const preset = await repositoryPack(id);
					if (!preset) throw Error("仓库动画不存在");
					if (previous?.hash !== preset.hash) {
						this.invalidate(id);
						this.entries.set(id, {
							hash: preset.hash,
							binding: preset.binding,
							imageKey: preset.hash,
							load: this.loader(id, preset.hash, preset.hash),
							pack: {
								...preset.pack,
								url: "api/whale-pet/sheet?" + new URLSearchParams({
									id,
									v: preset.hash
								})
							}
						});
						changed.push(id);
					}
				} else {
					const { hash: hash$1, spec, meta, original, files, binding } = await readManifestFiles(file, manifest$1, id, metadata);
					if (previous?.hash !== hash$1) {
						await this.validate(files[1], meta.sha256);
						if (original) await this.validate(original, meta.originalHash);
						this.invalidate(id);
						const imageKey$1 = original ? meta.originalHash : meta.sha256;
						const filename$1 = original ? "original-" + imageKey$1 + ".png" : meta.format === 2 ? "sheet-" + imageKey$1 + ".png" : "sheet.png";
						this.entries.set(id, {
							pack: {
								...spec,
								original: !!original,
								origin: meta.origin,
								url: "api/whale-pet/sheet?" + new URLSearchParams({
									id,
									v: hash$1
								})
							},
							binding,
							hash: hash$1,
							imageKey: imageKey$1,
							load: this.loader(id, hash$1, imageKey$1, filename$1)
						});
						changed.push(id);
					}
					if (!meta.originalHash || original) this.stamps.set(id, stamps);
				}
				this.issues.delete(id);
			} catch (error$1) {
				this.stamps.delete(id);
				const missing = error$1;
				if (missing.code === "ENOENT" && (missing.path === base || /^skill-[a-f0-9]{24}$/.test(id) && missing.path === join(base, "pack.json"))) {
					this.invalidate(id);
					if (this.entries.delete(id)) changed.push(id);
					this.issues.delete(id);
				} else this.issues.add(id);
			}
		}
		return changed;
	}
};
async function PackWatcher(manager, notify) {
	let queued = Promise.resolve(), timer, closed = false;
	await mkdir(manager.directory, { recursive: true });
	const watcher = watch(manager.directory, {
		depth: 2,
		usePolling: false,
		ignored: (path, stat$1) => !!stat$1?.isFile() && !/^(pack\.json|(?:sheet|binding|original)(?:-[a-f0-9]{64})?\.(?:png|json))$/.test(basename(path)),
		followSymlinks: false,
		ignoreInitial: true
	});
	const dirty = /* @__PURE__ */ new Set();
	function schedule(_event, path) {
		const [id] = relative(manager.directory, path).split(sep);
		if (!safeId(id)) return;
		dirty.add(id);
		clearTimeout(timer);
		timer = setTimeout(() => {
			queued = queued.then(async () => {
				if (closed || !dirty.size) return;
				const affected = [...dirty];
				dirty.clear();
				const changes = await manager.reload(affected);
				if (changes.length && !closed) notify(changes);
			}).catch(() => {});
		}, 65);
	}
	watcher.on("all", schedule);
	await new Promise((ok, fail) => {
		watcher.once("ready", ok);
		watcher.once("error", fail);
	});
	await manager.reload();
	return async () => {
		closed = true;
		clearTimeout(timer);
		await watcher.close();
		await queued;
	};
}

//#endregion
//#region src/host/skill-versions.ts
const hash = /^[a-f0-9]{64}$/;
const candidateName = /^candidate-([a-f0-9-]{36})\.json$/;
const managedFile = /^(?:history|prompt|sheet|binding|source|original)-[a-f0-9]{64}\.(?:png|jpg|json)$/;
async function readRecord(dir, file, limit) {
	const path = join(dir, file);
	const info = await lstat(path);
	if (!info.isFile() || info.size > limit) throw Error("版本记录无效");
	return readFile(path);
}
async function manifest(dir, file) {
	return JSON.parse((await readRecord(dir, file, 32768)).toString());
}
async function prompts(dir, key) {
	if (!key) return {};
	if (!hash.test(key)) throw Error("提示词编号无效");
	const bytes = await readRecord(dir, "prompt-" + key + ".json", 1024 * 1024);
	if (digest(bytes) !== key) throw Error("提示词记录无效");
	const { userPrompt, generationPrompt } = JSON.parse(bytes.toString());
	return {
		userPrompt,
		generationPrompt
	};
}
async function current(dir) {
	try {
		if (!(await lstat(dir)).isDirectory()) throw Error("版本目录无效");
		return await manifest(dir, "pack.json");
	} catch (error$1) {
		if (error$1.code === "ENOENT") return void 0;
		throw error$1;
	}
}
function revision(meta) {
	return meta ? digest(Buffer.from(JSON.stringify(meta))) : "";
}
async function activePack(dir, inherited) {
	const local = await current(dir);
	const shared = inherited ?? local?.inherited;
	const source = !local?.id && safeId(shared) ? join(dirname(dir), shared) : dir;
	const meta = source === dir ? local?.id ? { ...local } : void 0 : await current(source);
	if (meta) delete meta.useDefault;
	const selected = !!local?.useDefault;
	return {
		dir: source,
		meta,
		selected,
		state: selected ? revision({
			default: true,
			user: meta ?? null
		}) : revision(meta),
		shared
	};
}
async function newCandidate(dir, inherited) {
	return {
		token: randomUUID(),
		base: (await activePack(dir, inherited)).state
	};
}
function filename(token) {
	if (token === "current") return "pack.json";
	if (hash.test(token)) return "history-" + token + ".json";
	const name$1 = "candidate-" + token + ".json";
	if (!candidateName.test(name$1)) throw Error("版本编号无效");
	return name$1;
}
async function names(dir) {
	try {
		return await readdir(dir);
	} catch (error$1) {
		if (error$1.code === "ENOENT") return [];
		throw error$1;
	}
}
async function skillVersions(root$1, id, inherited) {
	const dir = join(root$1, id), effective = await activePack(dir, inherited), active = effective.meta;
	async function item(token, meta, source = dir) {
		const prompt = await prompts(source, meta.promptHash);
		const url = "api/whale-pet/version-sheet?" + new URLSearchParams({
			id: meta.id,
			token,
			revision: revision(meta)
		});
		return {
			token,
			...prompt,
			base: meta.base,
			pack: {
				...checkSpec(meta, meta.origin === "upload"),
				origin: meta.origin,
				original: !!meta.originalHash,
				url
			}
		};
	}
	const candidates = [];
	for (const name$1 of await names(dir)) {
		const match = candidateName.exec(name$1);
		if (!match) continue;
		try {
			candidates.push(await item(match[1], await manifest(dir, name$1)));
		} catch {}
	}
	const preset = await repositoryPack(id);
	const repository = preset && {
		token: "default",
		pack: preset.pack
	};
	const user = active && await item("current", active, effective.dir);
	return {
		revision: effective.state,
		repository,
		usingDefault: effective.selected,
		user,
		current: effective.selected ? repository : user,
		previous: effective.dir === dir && active?.previous && await item(active.previous, await manifest(dir, filename(active.previous))),
		candidates
	};
}
async function versionSheet(dir, id, token, expected) {
	if (token === "default") {
		const preset = await repositoryPack(id);
		if (!preset || preset.hash !== expected) throw Error("仓库动画已变化");
		return preset.bytes;
	}
	const pack = await readPackFiles(dir, id, filename(token));
	delete pack.meta.useDefault;
	if (revision(pack.meta) !== expected) throw Error("版本已变化");
	return pack.original ?? pack.files[1];
}
async function collect(dir) {
	const files = await names(dir), keep = /* @__PURE__ */ new Set();
	const retain = (m) => {
		for (const file of [
			"sheet-" + m.sha256 + ".png",
			"binding-" + m.bindingHash + ".json",
			"source-" + m.sourceHash + ".jpg",
			"source-" + m.sourceHash + ".png",
			"original-" + m.originalHash + ".png",
			"prompt-" + m.promptHash + ".json"
		]) keep.add(file);
	};
	const active = await current(dir);
	if (active) {
		retain(active);
		if (active.previous) {
			const name$1 = filename(active.previous);
			keep.add(name$1);
			retain(await manifest(dir, name$1));
		}
	}
	for (const name$1 of files) if (candidateName.test(name$1)) retain(await manifest(dir, name$1));
	for (const name$1 of files) if (managedFile.test(name$1) && !keep.has(name$1)) await rm(join(dir, name$1));
}
async function decideVersion(root$1, id, operation, token, expected, inherited) {
	const dir = join(root$1, id);
	await mkdir(dir, { recursive: true });
	if (!(await lstat(dir)).isDirectory()) throw Error("版本目录无效");
	const release = await acquirePackLock(dir);
	try {
		const effective = await activePack(dir, inherited), active = effective.meta;
		if (operation === "use-default" || operation === "use-user") {
			if (effective.state !== expected) return false;
			if (operation === "use-default") {
				if (token !== "default" || !await repositoryPack(id)) throw Error("仓库动画不存在");
				const local = effective.dir === dir ? active : { inherited: effective.shared };
				await atomic(join(dir, "pack.json"), JSON.stringify({
					...local,
					useDefault: true
				}));
			} else {
				if (token !== "current" || !effective.selected || !active) throw Error("用户动画不存在");
				if (effective.dir === dir) await atomic(join(dir, "pack.json"), JSON.stringify(active));
				else await rm(join(dir, "pack.json"));
			}
			return true;
		}
		const name$1 = filename(token);
		const candidate = candidateName.test(name$1);
		if (operation === "discard" && candidate) await rm(join(dir, name$1));
		else {
			if (effective.state !== expected) return false;
			if (!(operation === "apply" && candidate || operation === "restore" && hash.test(token) && active?.previous === token)) throw Error("版本选择无效");
			const { meta: next } = await readPackFiles(dir, id, name$1);
			await prompts(dir, next.promptHash);
			let previous;
			if (active) {
				const prior = await readPackFiles(effective.dir, active.id);
				delete prior.meta.useDefault;
				if (revision(prior.meta) !== revision(active)) return false;
				const archive = { ...active };
				if (effective.dir !== dir) {
					Object.assign(archive, {
						id,
						format: 2,
						bindingHash: next.bindingHash
					});
					await atomic(join(dir, "sheet-" + archive.sha256 + ".png"), prior.files[1]);
					if (prior.original) await atomic(join(dir, "original-" + archive.originalHash + ".png"), prior.original);
					if (archive.promptHash) {
						await prompts(effective.dir, archive.promptHash);
						const file = "prompt-" + archive.promptHash + ".json";
						await atomic(join(dir, file), await readRecord(effective.dir, file, 1024 * 1024));
					}
					if (hash.test(archive.sourceHash)) for (const ext of ["png", "jpg"]) {
						const file = "source-" + archive.sourceHash + "." + ext;
						if ((await names(effective.dir)).includes(file)) {
							const bytes = await readRecord(effective.dir, file, 16 * 1024 * 1024);
							if (digest(bytes) !== archive.sourceHash) throw Error("原图校验失败");
							await atomic(join(dir, file), bytes);
						}
					}
				}
				delete archive.previous;
				previous = revision(archive);
				await atomic(join(dir, filename(previous)), JSON.stringify(archive));
			}
			delete next.base;
			await atomic(join(dir, "pack.json"), JSON.stringify({
				...next,
				previous
			}));
		}
		try {
			if (operation === "apply") await rm(join(dir, name$1), { force: true });
			await collect(dir);
		} catch {
			console.warn("动画版本操作已完成，暂时无法清理未引用的文件。");
		}
		return true;
	} finally {
		await release();
	}
}

//#endregion
//#region src/host/engine.ts
const progressDelay = 1e3;
const progressDuration = 4e3;
const minProgressDisplay = 1e3;
const resultDuration = {
	completed: 5e3,
	failed: 12e3,
	blocked: 12e3,
	"tool-error": 8e3
};
var Engine = class {
	router = new ActionRouter();
	fsm = new PetFSM();
	bus = new EventEmitter();
	key = randomBytes(32);
	sequence = 0;
	catalogRevision = 0;
	timer;
	constructor(manager, settingsPath, activity) {
		this.manager = manager;
		this.settingsPath = settingsPath;
		this.activity = activity;
		if (settingsPath) try {
			const saved = JSON.parse(readFileSync(settingsPath, "utf8"));
			if (isPreferences(saved.preferences)) this.preferences = saved.preferences;
			this.petClosed = saved.closed === true;
		} catch (e) {
			if (e.code !== "ENOENT") console.warn("桌面伙伴偏好无法读取，使用默认设置");
		}
		this.bus.setMaxListeners(0);
		this.refresh([]);
		this.arm();
	}
	session(raw) {
		const key = createHmac("sha256", this.key).update(raw).digest("hex").slice(0, 20);
		if (raw !== "global") this.targets.set(key, raw);
		return key;
	}
	targets = /* @__PURE__ */ new Map();
	resolveSession(id) {
		const key = this.targetSession(id);
		return key && this.targets.get(key);
	}
	refresh(ids) {
		this.cached = void 0;
		this.catalogRevision++;
		this.router.setBindings([...this.manager.entries.values()].map(({ binding }) => binding));
		const id = ids.find((id$1) => this.manager.entries.has(id$1));
		if (id) this.preview("custom_plugin:" + id);
		else this.publish();
	}
	sample;
	artwork(id) {
		if (id === this.draft?.pack.id) return this.draft;
		return id === this.sample?.pack.id ? this.sample : this.manager.entries.get(id);
	}
	async sheet(id, version) {
		const item = this.artwork(id);
		if (!item || item.hash !== version) return;
		try {
			const bytes = "load" in item ? await item.load() : item.bytes;
			if (this.artwork(id) === item) return bytes;
		} catch {}
	}
	previewSample(spec) {
		const bytes = PNG.sync.write(placeholder(spec));
		const hash$1 = digest(bytes);
		const id = "sample:" + spec.id;
		this.sample = {
			bytes,
			hash: hash$1,
			pack: {
				...spec,
				id,
				origin: "placeholder",
				url: "api/whale-pet/sheet?id=" + encodeURIComponent(id) + "&v=" + hash$1
			}
		};
		this.cached = void 0;
		this.catalogRevision++;
		this.preview("custom_plugin:" + id);
		return id;
	}
	cached;
	catalog() {
		if (this.cached) return this.cached;
		this.cached = [
			...builtins.map((a) => {
				const meta = JSON.parse(readFileSync(join(assets, "builtin", a.id, "pack.json"), "utf8"));
				return {
					...a,
					original: false,
					origin: meta.origin,
					url: "plugins/dsh-plugin-whale-pet/assets/" + a.id + "-" + meta.revision + ".png"
				};
			}),
			...mailActions,
			{
				...painting,
				original: true
			},
			...[
				...this.manager.entries.values(),
				...this.sample ? [this.sample] : [],
				...this.draft ? [this.draft] : []
			].map((e) => ({
				...e.pack,
				id: "custom_plugin:" + e.pack.id
			}))
		].map(({ id, frames, fps, durationsMs, loops, bubble, url, origin, original }) => ({
			id,
			frames,
			fps,
			durationsMs,
			loops,
			bubble,
			url,
			original,
			origin
		}));
		return this.cached;
	}
	loadingSkills = /* @__PURE__ */ new Map();
	pending = [];
	recent = [];
	aliases = /* @__PURE__ */ new Map();
	nextAlias = 1;
	alias(session) {
		if (!this.aliases.has(session)) {
			const live = new Set([...this.pending, ...this.recent].map((m) => m.session));
			if (this.aliases.size >= 200) {
				for (const key of this.aliases.keys()) if (!live.has(key)) this.aliases.delete(key);
			}
			this.aliases.set(session, "会话 " + this.nextAlias++);
		}
		return this.aliases.get(session);
	}
	reset;
	requests = [];
	expireRequests(now) {
		const count = this.requests.length;
		while (this.requests.length && this.requests[0].expires <= now) this.requests.shift();
		return count !== this.requests.length;
	}
	targetSession(id) {
		return [...this.pending, ...this.recent].find((m) => m.id === id)?.session;
	}
	requestUI(target) {
		if (![
			"settings",
			"workshop",
			"inbox"
		].includes(target) && !this.targetSession(target)) return false;
		const now = Date.now();
		const expired = this.expireRequests(now);
		if (this.requests.length >= 16) return false;
		this.requests.push({
			token: randomUUID(),
			target,
			expires: now + 15e3
		});
		if (expired || this.requests.length === 1) {
			this.publish();
			this.arm();
		}
		return true;
	}
	claimUI(token) {
		const expired = this.expireRequests(Date.now());
		const claimed = this.requests[0]?.token === token ? this.requests.shift() : void 0;
		if (expired || claimed) {
			this.publish();
			this.arm();
		}
		return claimed?.target;
	}
	resetPosition() {
		this.reset = randomUUID();
		if (this.preferences?.dock) this.setPreferences({
			...this.preferences,
			dock: ""
		});
		else this.publish();
	}
	save() {
		const file = this.settingsPath;
		if (!file) return;
		try {
			mkdirSync(dirname(file), { recursive: true });
			const tmp = file + "." + process.pid + ".tmp";
			writeFileSync(tmp, JSON.stringify({
				closed: this.petClosed,
				preferences: this.preferences
			}), { mode: 384 });
			renameSync(tmp, file);
		} catch {
			console.warn("桌面伙伴偏好仅在本次运行中生效");
		}
	}
	activities = [];
	result;
	publishedNoticeId;
	approval(session, call, pending) {
		if (pending) this.cancelSuccess(session);
		const changed = this.updateRequest("approval", session, call, pending);
		this.publish(changed);
		if (changed) this.arm();
	}
	answerQuestion(session, call) {
		const changed = this.updateRequest("question", session, call, false);
		this.publish(changed);
		if (changed) this.arm();
	}
	updateRequest(kind, session, call, open$1, awaitingReply = false) {
		const index = this.pending.findIndex((n) => n.kind === kind && n.session === session && n.call === call);
		if (open$1 && index < 0) {
			if (awaitingReply) return false;
			this.pending.push({
				id: randomUUID(),
				kind,
				session,
				call,
				awaitingReply,
				alias: this.alias(session),
				at: Date.now()
			});
			return true;
		}
		if (open$1 && awaitingReply) this.pending[index].awaitingReply = true;
		if (!open$1 && index >= 0) {
			this.pending.splice(index, 1);
			return true;
		}
		return false;
	}
	dismissResult(id) {
		if (this.result?.id !== id) return;
		this.result = void 0;
		this.publish();
	}
	windowsFullscreen = false;
	petClosed = false;
	setPetClosed(closed) {
		if (this.petClosed === closed) return;
		this.petClosed = closed;
		this.bus.emit("pet-closed", closed);
		if (closed) this.cancelTrial();
		this.save();
		this.publish();
	}
	desktopReady = false;
	macCovered = false;
	macPageHidden = false;
	companionConnected = false;
	preferences;
	setCompanionConnected(connected) {
		if (this.companionConnected === connected) return;
		this.companionConnected = connected;
		this.publish();
	}
	setDesktopReady(ready, windowsFullscreen = false) {
		if (this.desktopReady === ready && this.windowsFullscreen === windowsFullscreen) return;
		this.windowsFullscreen = windowsFullscreen;
		this.desktopReady = ready;
		this.publish();
	}
	setPreferences(value) {
		if (!isPreferences(value)) throw Error("无效的桌面伙伴设置");
		const p = this.preferences;
		if (p && p.scale === value.scale && p.sound === value.sound && p.bubbles === value.bubbles && p.focus === value.focus && p.dock === value.dock && p.quietUntil === value.quietUntil) return;
		this.preferences = value;
		if (value.dock || quiet(value)) this.cancelTrial();
		this.save();
		this.publish();
		this.arm();
	}
	currentNotice(now) {
		return this.pending[0] ?? (this.result && now < this.result.expiresAt ? this.result : void 0) ?? this.activities.find((activity) => activity.showAt <= now && now < activity.expiresAt && (activity.id === this.publishedNoticeId || activity.expiresAt - now >= minProgressDisplay));
	}
	snapshot() {
		const notice = this.currentNotice(Date.now());
		const publicMail = ({ id, kind, alias, at }) => ({
			id,
			kind,
			alias,
			at
		});
		return {
			action: this.preferences && quiet(this.preferences) ? "sleep" : this.fsm.action,
			trial: this.trial?.action === this.fsm.action && !this.petClosed && !(this.preferences && quiet(this.preferences)) ? this.trial.id : void 0,
			inbox: {
				pending: this.pending.map(publicMail),
				recent: this.recent.map(publicMail),
				reset: this.reset
			},
			uiRequest: this.requests[0] && Date.now() < this.requests[0].expires ? this.requests[0].token : void 0,
			desktopReady: this.desktopReady,
			companionConnected: this.companionConnected,
			petClosed: this.petClosed,
			windowsNative: process.platform === "win32",
			windowsFullscreen: this.windowsFullscreen,
			preferences: this.preferences,
			notice: notice ? {
				id: notice.id,
				kind: notice.kind
			} : null,
			revision: this.sequence,
			catalog: this.catalogRevision
		};
	}
	wake() {
		if (this.trial) {
			this.cancelTrial("用户互动中断了试播");
			this.publish();
		}
		const previous = this.fsm.action;
		if (this.fsm.wake(Date.now()) !== previous) this.publish();
		this.arm();
	}
	draft;
	trial;
	cancelTrial(message = "试播已被其他动作打断") {
		if (!this.trial) return;
		clearTimeout(this.trial.timer);
		this.trial.finish(message);
		this.trial = void 0;
		this.fsm.stopPreview(Date.now());
		if (this.draft) {
			this.draft = void 0;
			this.cached = void 0;
			this.catalogRevision++;
		}
	}
	reportTrial(id, result) {
		const trial = this.trial;
		if (!trial || trial.confirmed || trial.id !== id || this.snapshot().trial !== id) return;
		if (result === "failed") {
			this.cancelTrial("动画加载失败，请检查文件或重新上传");
			this.publish();
			this.arm();
			return;
		}
		if (result !== "desktop" && result !== "web") return;
		trial.confirmed = true;
		trial.finish(result === "desktop" ? "桌面伙伴已显示首帧" : "页面中的鲸鱼已显示首帧");
	}
	async tryPlayback(action, draft) {
		if (this.petClosed) return "请先显示桌面伙伴";
		if (!draft && action.startsWith("custom_plugin:trial:")) return "临时动画请从待保存列表试播";
		if (this.preferences?.dock) return "请先展开鲸鱼尾巴再试播";
		if (this.preferences && quiet(this.preferences)) return "请先结束休息再试播";
		if (!draft && !this.catalog().some((p) => p.id === action)) return "动作已变化，请刷新后再试";
		this.cancelTrial();
		const id = randomUUID();
		if (draft) {
			const hash$1 = digest(draft.bytes), key = "trial:" + id;
			this.draft = {
				bytes: draft.bytes,
				hash: hash$1,
				pack: {
					...draft.pack,
					id: key,
					url: "api/whale-pet/sheet?" + new URLSearchParams({
						id: key,
						v: hash$1
					})
				}
			};
			this.cached = void 0;
			this.catalogRevision++;
			action = "custom_plugin:" + key;
		}
		return new Promise((finish) => {
			const timer = setTimeout(() => {
				if (this.trial?.id !== id) return;
				let message = "未收到首帧确认，请检查鲸鱼是否可见后重试";
				if (this.desktopReady && this.macCovered) message = "桌面伙伴正在避让全屏窗口，请退出全屏后重试";
				else if (this.desktopReady && this.macPageHidden) message = "桌面伙伴当前不可见，动画已暂停，请在窗口可见后重试";
				this.cancelTrial(message);
				this.publish();
			}, 3e3);
			this.trial = {
				id,
				action,
				timer,
				finish
			};
			this.startPreview(action);
		});
	}
	preview(action) {
		if (!this.catalog().some((a) => a.id === action)) throw Error("未知动作");
		this.cancelTrial();
		this.startPreview(action);
	}
	startPreview(action) {
		this.fsm.start("preview", action, Date.now(), 3e3, "preview");
		this.publish();
		this.arm();
	}
	rounds = /* @__PURE__ */ new Map();
	settling = /* @__PURE__ */ new Map();
	firstMessage(session, source) {
		this.cancelSuccess(session);
		if (this.rounds.get(session) === "unknown") this.rounds.set(session, source === "schedule" ? "schedule" : "manual");
	}
	cancelSuccess(session) {
		clearTimeout(this.settling.get(session));
		this.settling.delete(session);
	}
	scheduleSuccess(session, silent) {
		const raw = this.targets.get(session);
		const timer = setTimeout(async () => {
			let activity;
			try {
				if (raw && this.activity) {
					let timeout;
					try {
						activity = await Promise.race([this.activity(raw), new Promise((resolve$1) => {
							timeout = setTimeout(resolve$1, 2e3);
						})]);
					} finally {
						clearTimeout(timeout);
					}
				}
			} catch {}
			if (this.settling.get(session) !== timer) return;
			this.settling.delete(session);
			if (this.pending.some((item) => item.session === session)) return;
			if (Array.isArray(activity) && activity.some((a) => a?.kind === "job" || a?.kind === "subagent")) return;
			const now = Date.now(), id = randomUUID();
			if (raw) this.targets.set(session, raw);
			this.recent = this.recent.filter((m) => m.session !== session || m.kind !== "completed");
			this.recent.unshift({
				id,
				kind: "completed",
				session,
				at: now,
				alias: this.alias(session)
			});
			this.recent.length = Math.min(5, this.recent.length);
			const priorFailure = this.result && this.result.session !== session && this.result.kind !== "completed" && this.result.expiresAt > now;
			if (!silent && !priorFailure) {
				this.result = {
					id,
					kind: "completed",
					session,
					expiresAt: now + resultDuration.completed
				};
				this.fsm.start(session + "/turn/result", "success", now, 1200);
			}
			this.publish();
			this.arm();
		}, 1500);
		this.settling.set(session, timer);
	}
	event(e, call = "turn") {
		const now = Date.now(), key = e.sessionId + "/" + call;
		if (e.eventType === "tool" && e.status !== "start" && !this.fsm.isRunning(key)) {
			this.pruneTargets();
			return;
		}
		const previousAction = this.fsm.action;
		const previousPending = this.pending.length;
		if (e.eventType === "turn" || e.status === "start") this.cancelSuccess(e.sessionId);
		if (e.eventType === "turn" && e.status === "start") this.rounds.set(e.sessionId, e.delegated ? "child" : "unknown");
		const round = this.rounds.get(e.sessionId);
		const silent = round === "schedule" || round === "child";
		if (this.result?.session === e.sessionId && (e.status === "start" || e.eventType === "turn" && e.status === "cancel")) this.result = void 0;
		if (e.eventType === "turn") {
			if (e.status !== "start") {
				this.pending = this.pending.filter((n) => n.session !== e.sessionId || n.awaitingReply);
				this.activities = this.activities.filter((n) => n.session !== e.sessionId);
			}
			if (e.status !== "start") this.rounds.delete(e.sessionId);
			if (e.status === "end" && !e.delegated && round !== "child") this.scheduleSuccess(e.sessionId, silent);
			if (e.status === "error") {
				const kind = e.blocked ? "blocked" : "failed";
				this.result = {
					id: randomUUID(),
					kind,
					session: e.sessionId,
					expiresAt: now + resultDuration[kind]
				};
				this.recent.unshift({
					id: this.result.id,
					kind,
					session: e.sessionId,
					at: now,
					alias: this.alias(e.sessionId)
				});
				this.recent.length = Math.min(5, this.recent.length);
			}
		} else {
			const sameCall = (n) => n.session === e.sessionId && n.call === call;
			const kind = activityNoticeKind(e.toolName ?? "");
			if (e.status !== "start") this.activities = this.activities.filter((n) => !sameCall(n));
			else if (!silent && kind && !this.activities.some(sameCall)) {
				const showAt = now + progressDelay;
				this.activities.push({
					id: randomUUID(),
					kind,
					session: e.sessionId,
					call,
					showAt,
					expiresAt: showAt + progressDuration
				});
			}
			if (e.toolName === "ask_user_question") this.updateRequest("question", e.sessionId, call, e.status === "start" || !!e.questionPending, e.questionPending);
			if (e.status === "error") this.result = {
				id: randomUUID(),
				kind: "tool-error",
				session: e.sessionId,
				expiresAt: now + resultDuration["tool-error"]
			};
		}
		if (e.status === "start") {
			this.fsm.dismissToolResult(e.sessionId);
			const action = this.router.route(e);
			const skill = this.router.skillAction(e.skillName);
			if (e.toolName === "skill") {
				this.loadingSkills.set(key, skill ?? "");
				this.fsm.start(key, "thinking", now);
			} else this.fsm.start(key, action, now, Infinity, skill ? "skill" : void 0);
		} else {
			const loaded = this.loadingSkills.get(key);
			this.loadingSkills.delete(key);
			if (loaded !== void 0 && e.status === "end") {
				const activeSkill = e.sessionId + "/loaded-skill";
				if (!this.fsm.isAction(activeSkill, painting.id)) if (loaded) this.fsm.start(activeSkill, loaded, now, Infinity, "skill");
				else this.fsm.end(activeSkill, now);
			}
			if (e.eventType === "turn") {
				this.fsm.dismissToolResult(e.sessionId);
				for (const pending of this.loadingSkills.keys()) if (pending.startsWith(e.sessionId + "/")) this.loadingSkills.delete(pending);
				this.fsm.endSession(e.sessionId, now);
			} else this.fsm.end(key, now);
			const outcome = e.status === "error" ? "error" : "success";
			if (e.status === "error" || e.status === "end") {
				if (e.eventType === "turn") {
					if (e.status === "error") this.fsm.start(key + "/result", outcome, now, 1200);
				} else if (e.status === "error" || !silent && e.toolName === "run_tests") this.fsm.toolResult(e.sessionId, key, outcome, now);
			}
		}
		this.publish(e.eventType === "turn" || previousAction !== this.fsm.action || previousPending !== this.pending.length);
		this.arm();
	}
	pruneTargets() {
		if (this.targets.size > this.pending.length + this.recent.length) {
			const live = new Set([...this.pending, ...this.recent].map((m) => m.session));
			for (const id of this.targets.keys()) if (!live.has(id)) this.targets.delete(id);
		}
	}
	publish(changed = true) {
		this.pruneTargets();
		const notice = this.currentNotice(Date.now())?.id;
		if (!changed && notice === this.publishedNoticeId) return;
		this.publishedNoticeId = notice;
		this.sequence++;
		this.bus.emit("change");
	}
	arm() {
		clearTimeout(this.timer);
		const now = Date.now();
		let deadline = this.currentNotice(now)?.id === this.publishedNoticeId ? this.fsm.deadline(now) : now;
		for (const activity of this.activities) {
			if (activity.showAt > now) deadline = Math.min(deadline, activity.showAt);
			if (activity.expiresAt > now) deadline = Math.min(deadline, activity.expiresAt);
		}
		if (this.requests.length) deadline = Math.min(deadline, this.requests[0].expires);
		if (this.result) deadline = Math.min(deadline, this.result.expiresAt);
		const until = this.preferences?.quietUntil;
		if (until) deadline = Math.min(deadline, until);
		if (Number.isFinite(deadline)) this.timer = setTimeout(() => {
			const prev = this.fsm.action;
			const now$1 = Date.now();
			this.fsm.tick(now$1);
			if (until && now$1 >= until && this.preferences) {
				this.preferences = {
					...this.preferences,
					quietUntil: 0
				};
				this.save();
				this.publish();
			}
			if (this.result && now$1 >= this.result.expiresAt) this.result = void 0;
			if (this.expireRequests(now$1) || prev !== this.fsm.action || this.currentNotice(now$1)?.id !== this.publishedNoticeId) this.publish();
			this.arm();
		}, Math.max(1, deadline - now));
	}
	async wait(revision$1, signal) {
		if (revision$1 === this.sequence && !signal.aborted) await new Promise((resolve$1) => {
			const done = () => {
				clearTimeout(timer);
				this.bus.off("change", done);
				signal.removeEventListener("abort", done);
				resolve$1();
			};
			const timer = setTimeout(done, 25e3);
			this.bus.once("change", done);
			signal.addEventListener("abort", done, { once: true });
		});
		return this.snapshot();
	}
	close() {
		this.cancelTrial();
		for (const session of this.settling.keys()) this.cancelSuccess(session);
		this.rounds.clear();
		this.requests.length = 0;
		clearTimeout(this.timer);
		this.publish();
		this.bus.removeAllListeners();
	}
};

//#endregion
//#region src/host/windows-build.ts
const binary = "whale-pet-win.exe";
async function hasFile(path) {
	return stat(path).then((file) => file.isFile() && file.size > 0, () => false);
}
async function compileWindowsPet(source, output) {
	const { SystemRoot, windir, SystemDrive, WHALE_PET_CSC } = process.env;
	const candidates = /* @__PURE__ */ new Set();
	if (WHALE_PET_CSC && isAbsolute(WHALE_PET_CSC)) candidates.add(WHALE_PET_CSC);
	for (const root$1 of [
		SystemRoot,
		windir,
		(SystemDrive || "C:") + "\\Windows"
	]) {
		if (!root$1 || !isAbsolute(root$1)) continue;
		for (const framework of ["Framework64", "Framework"]) candidates.add(join(root$1, "Microsoft.NET", framework, "v4.0.30319", "csc.exe"));
	}
	let lastError;
	for (const compiler of candidates) {
		if (!await hasFile(compiler)) continue;
		try {
			await promisify(execFile)(compiler, [
				"/nologo",
				"/target:winexe",
				"/platform:anycpu",
				"/optimize+",
				"/codepage:65001",
				"/r:System.Windows.Forms.dll",
				"/r:System.Drawing.dll",
				"/r:System.Web.Extensions.dll",
				"/out:" + resolve(output),
				resolve(source)
			], { windowsHide: true });
			return;
		} catch (error$1) {
			lastError = error$1;
		}
	}
	throw lastError ?? /* @__PURE__ */ new Error("未找到 .NET Framework 4.x 编译器。可安装含 Windows 桌面伙伴的构建，或用 WHALE_PET_CSC 指定兼容 csc.exe 的绝对路径。");
}
async function windowsExecutable(root$1) {
	const shipped = join(root$1, "lib", binary);
	const source = join(root$1, "companion", "WindowsPet.cs");
	const bundled = await hasFile(shipped);
	if (bundled && !await hasFile(source)) return shipped;
	const hash$1 = createHash("sha256").update(await readFile(bundled ? shipped : source)).digest("hex").slice(0, 24);
	const { LOCALAPPDATA, DSH_HOME } = process.env;
	const local = LOCALAPPDATA && isAbsolute(LOCALAPPDATA) ? LOCALAPPDATA : join(homedir(), "AppData", "Local");
	const profile = DSH_HOME && isAbsolute(DSH_HOME) ? DSH_HOME : join(homedir(), ".dsh");
	const locations = [join(local, "DSH", "whale-pet", hash$1), join(profile, "whale-pet", "bin", hash$1)];
	for (const cache of locations) {
		const target = join(cache, binary);
		if (await hasFile(target)) return target;
	}
	let lastError;
	for (const cache of locations) {
		let staging;
		try {
			await mkdir(cache, { recursive: true });
			staging = await mkdtemp(join(cache, "build-"));
		} catch (error$1) {
			lastError = error$1;
			continue;
		}
		try {
			const output = join(staging, binary), target = join(cache, binary);
			if (bundled) await copyFile(shipped, output);
			else await compileWindowsPet(source, output);
			try {
				await rename(output, target);
			} catch (error$1) {
				if (!await hasFile(target)) {
					lastError = error$1;
					continue;
				}
			}
			return target;
		} finally {
			await rm(staging, {
				recursive: true,
				force: true
			});
		}
	}
	if (bundled) return shipped;
	throw new Error("无法写入 Windows 桌面伙伴缓存目录。", { cause: lastError });
}

//#endregion
//#region assets/original/manifest.json
var manifest_default = {
	idle: {
		"sourceSha256": "a9591e45f9c3336f83f94c79a9f1f98407ffe969da7f636e58cd6adb64b03f68",
		"pixel": "idle-cd60317f5095.png",
		"original": "idle-original-ce63d13feddd.png"
	},
	sleep: {
		"sourceSha256": "d237e5867a75f9853a630ff29a88b07dbe3af4ba64990d26ae330bcb101eea74",
		"pixel": "sleep-5e1e1caf5cd8.png",
		"original": "sleep-original-5cc170be861a.png"
	},
	thinking: {
		"sourceSha256": "5239fcd078b046de0800b444732a33a186c6eec9e0c8041d19d42e24311abe5d",
		"pixel": "thinking-b1e117e8f511.png",
		"original": "thinking-original-4a804fb31d3a.png"
	},
	search_files: {
		"sourceSha256": "090e4a4853b3df0fc16d3d5159df3f4746a9f380f18faf247e0b208b5ef2cec1",
		"pixel": "search_files-f1b56a9926d2.png",
		"original": "search_files-original-4a5a7bbe5e62.png"
	},
	search_web: {
		"sourceSha256": "c44054b38c17c09badfd84433c42c39095c8528f9ee50dfde6d141a6ce2c2198",
		"pixel": "search_web-561097474e90.png",
		"original": "search_web-original-04f4b85da27a.png"
	},
	write_code: {
		"sourceSha256": "6442497f6835a083b0850a2438a6ee648692f9ab03cd288563e2428ef49dc834",
		"pixel": "write_code-4a5527ff7a05.png",
		"original": "write_code-original-248889fa6e87.png"
	},
	write_docs: {
		"sourceSha256": "8758184a18120ea913b1a6e68ec83c940e642d84c9d21181d763f5518e63356a",
		"pixel": "write_docs-0f3b17b64279.png",
		"original": "write_docs-original-420eee90f8a0.png"
	},
	run_command: {
		"sourceSha256": "6b13be32496769272aa98e5cfa8fa749f1f8da01da69e6f3101a2b69cdd4be4c",
		"pixel": "run_command-a0aa2657e28d.png",
		"original": "run_command-original-ece168081314.png"
	},
	git_ops: {
		"sourceSha256": "2557442f7c555ad2d5b79d5c43f3d9b331692b374a0458c55278489d83fbaa36",
		"pixel": "git_ops-e6496a66a0ad.png",
		"original": "git_ops-original-0856232fad1f.png"
	},
	success: {
		"sourceSha256": "696de2e4960b05e342dc88e59d48746cfd55f6c5c4d6e2dce91fe859d7a46d5e",
		"pixel": "success-684051be2283.png",
		"original": "success-original-757ad8bd97dc.png"
	},
	error: {
		"sourceSha256": "3b4c10628bd0cf385fefc00de112d4c49b9c67b6d65fcfeb7100775e5b116e3d",
		"pixel": "error-675681eef1df.png",
		"original": "error-original-fd12324baecd.png"
	},
	interact_pet: {
		"sourceSha256": "025b2a9537613b6bd290d3e903da5439c609f68b05123f30bf6db4a2e8494610",
		"pixel": "interact_pet-f92db57032a8.png",
		"original": "interact_pet-original-ca5cc7e5c0e9.png"
	},
	interact_drag: {
		"sourceSha256": "e1bbf2c1869c9b23418fc32bf1a9b982449d8a6d84e27a82f1b493c218981189",
		"pixel": "interact_drag-f482c21aabdd.png",
		"original": "interact_drag-original-6df1bbb6f6a1.png"
	}
};

//#endregion
//#region src/client/artwork.ts
const originals = manifest_default;
function artworkUrl(id, url) {
	const entry = originals[id];
	const slash = url.lastIndexOf("/") + 1;
	return entry && url.slice(slash) === entry.pixel ? url.slice(0, slash) + entry.original : url;
}
function interactionClip(source) {
	switch (source.slice(source.lastIndexOf("/") + 1)) {
		case "interact_pet-original-ca5cc7e5c0e9.png": return click;
		case "interact_drag-original-6df1bbb6f6a1.png": return grip;
	}
}
const click = {
	first: 0,
	count: 2,
	frames: [
		0,
		1,
		1,
		0
	],
	hold: false,
	scale: 1.07,
	thumbnail: 1
};
const grip = {
	first: 2,
	count: 1,
	frames: [0],
	hold: true,
	scale: 1,
	thumbnail: 0
};
function playbackUrl(source) {
	const name$1 = source.slice(source.lastIndexOf("/") + 1);
	if (name$1 === "sleep-original-5cc170be861a.png" || name$1 === "search_web-original-04f4b85da27a.png") return source.replace(/\.png$/, "-playback.png");
	return interactionClip(source) ? source.replace(/\.png$/, "-poses.png") : source;
}

//#endregion
//#region src/host/windows.ts
function windowsCompanion(engine, root$1) {
	let current$1;
	let stopped = false;
	let lastRetry = -Infinity;
	const closed = (wasReady) => {
		current$1 = void 0;
		const now = performance.now();
		if (stopped || engine.petClosed || !wasReady || now - lastRetry < 3e4) return;
		lastRetry = now;
		console.warn("Windows 桌面伙伴意外退出，正在重新打开独立窗口。");
		open$1().catch((error$1) => console.warn("桌面伙伴使用应用内显示：", error$1));
	};
	function open$1() {
		if (stopped) return Promise.reject(/* @__PURE__ */ new Error("桌面伙伴已停止"));
		current$1 ??= launchWindows(engine, root$1, closed);
		return current$1.open();
	}
	return {
		open: open$1,
		stop() {
			stopped = true;
			current$1?.stop();
		}
	};
}
function launchWindows(engine, root$1, closed) {
	let disposed = false;
	let ready = false;
	let child;
	let catalog = -1;
	let lastCustom;
	let blocked = false;
	let dirty = false;
	let request = 0;
	let pending;
	let loading = false;
	const publish = () => {
		send().catch(finish);
	};
	async function send() {
		if (disposed || !child || child.stdin.destroyed) return;
		if (blocked || loading) {
			dirty = true;
			return;
		}
		dirty = false;
		const { action, trial, preferences, notice, petClosed, inbox } = engine.snapshot();
		const changed = catalog !== engine.catalogRevision;
		const custom = !petClosed && !preferences?.dock && action.startsWith("custom_plugin:") ? engine.artwork(action.slice(14)) : void 0;
		const customKey = custom && action + "/" + custom.hash;
		const packs = !changed ? void 0 : engine.catalog().filter((p) => !p.id.startsWith("custom_plugin:")).map((p) => {
			const url = artworkUrl(p.id, p.url);
			const clip = interactionClip(url);
			const metadata = {
				id: p.id,
				frames: p.frames,
				frameMs: frameDurationMs(p.fps),
				loops: p.loops
			};
			const asset = (name$1) => join(root$1, "lib", "assets", basename(name$1));
			return {
				...metadata,
				fallback: url !== p.url ? {
					...metadata,
					file: asset(p.url),
					frameOrder: clip?.frames.map((i) => i + clip.first)
				} : void 0,
				frameOrder: clip?.frames,
				storedFrames: clip?.count,
				original: !!p.original,
				file: asset(playbackUrl(url))
			};
		});
		let bytes;
		if (custom && customKey !== lastCustom) if ("load" in custom) {
			loading = true;
			try {
				bytes = await custom.load();
			} catch {} finally {
				loading = false;
			}
			if (disposed || child.stdin.destroyed) return;
			if (dirty) {
				publish();
				return;
			}
		} else bytes = custom.bytes;
		const customPack = custom && bytes ? {
			id: action,
			frames: custom.pack.frames,
			frameMs: frameDurationMs(custom.pack.fps),
			loops: custom.pack.loops,
			durationsMs: custom.pack.durationsMs,
			original: !!custom.pack.original,
			png: bytes.toString("base64")
		} : void 0;
		if (customKey !== lastCustom) lastCustom = customPack ? customKey : void 0;
		catalog = engine.catalogRevision;
		blocked = !child.stdin.write(JSON.stringify({
			action,
			trial,
			preferences,
			notice,
			petClosed,
			inbox,
			openRequest: pending ? request : 0,
			packs,
			customPack
		}) + "\n");
	}
	const finish = (error$1 = /* @__PURE__ */ new Error("独立窗口已退出")) => {
		if (disposed) return;
		disposed = true;
		if (pending) {
			clearTimeout(pending.timer);
			pending.reject(error$1);
			pending = void 0;
		}
		engine.bus.off("change", publish);
		child?.kill();
		engine.setDesktopReady(false);
		closed(ready);
	};
	windowsExecutable(root$1).then((path) => {
		if (disposed) return;
		child = spawn(path, [], {
			windowsHide: true,
			stdio: "pipe"
		});
		child.stderr.on("data", (data) => console.warn("Windows 桌面伙伴：", String(data).trim()));
		child.once("error", finish);
		child.once("close", () => finish());
		child.stdin.once("error", finish);
		child.stdin.on("drain", () => {
			blocked = false;
			if (dirty) publish();
		});
		createInterface({ input: child.stdout }).on("line", (line) => {
			if (disposed) return;
			if (line.startsWith("trial ")) {
				const [, id, result] = line.split(" ");
				engine.reportTrial(id, result);
				return;
			}
			if (pending && (line === "ready " + request + " window" || line === "ready " + request + " fullscreen")) {
				ready = true;
				clearTimeout(pending.timer);
				pending.resolve(line.endsWith("fullscreen") ? "fullscreen" : "opened");
				pending = void 0;
			}
			if (line === "window" || line === "fullscreen") {
				ready = true;
				engine.setDesktopReady(true, line === "fullscreen");
			} else if (line === "close-pet") engine.setPetClosed(true);
			else if (line === "wake") engine.wake();
			else if (line.startsWith("navigate ")) engine.requestUI(line.slice(9));
			else if (line.startsWith("dismiss ")) engine.dismissResult(line.slice(8));
			else if (line.startsWith("prefs ")) try {
				const value = JSON.parse(line.slice(6));
				if (isPreferences(value)) engine.setPreferences(value);
			} catch {}
		});
		engine.bus.on("change", publish);
		publish();
	}).catch((error$1) => {
		console.warn("Windows 桌面伙伴启动失败：", error$1.message);
		finish(error$1);
	});
	return {
		stop: () => finish(),
		open() {
			if (pending) return pending.promise;
			if (disposed) return Promise.reject(/* @__PURE__ */ new Error("独立窗口已退出"));
			request++;
			let resolve$1, reject;
			const promise = new Promise((ok, fail) => {
				resolve$1 = ok;
				reject = fail;
			});
			const timer = setTimeout(() => finish(/* @__PURE__ */ new Error("独立窗口启动超时")), 2e4);
			pending = {
				promise,
				resolve: resolve$1,
				reject,
				timer
			};
			publish();
			return promise;
		}
	};
}

//#endregion
//#region companion/mac-binary.mjs
const run = promisify(execFile);
const flags = [
	"-fobjc-arc",
	"-O2",
	"-arch",
	"arm64",
	"-arch",
	"x86_64",
	"-mmacosx-version-min=12.0",
	"-framework",
	"Cocoa",
	"-framework",
	"WebKit",
	"-framework",
	"CoreGraphics"
];
async function compileMacPet(source, target) {
	await run("/usr/bin/xcrun", [
		"clang",
		...flags,
		source,
		"-o",
		target
	], { timeout: 6e4 });
}
async function executable(file) {
	return access(file, constants.X_OK).then(() => true, () => false);
}
async function macExecutable(root$1, cacheRoot = join(homedir(), "Library", "Caches", "DSH", "whale-pet")) {
	const shipped = join(root$1, "lib", "whale-pet-mac");
	if (await executable(shipped)) return shipped;
	const source = join(root$1, "companion", "mac.m");
	const bundled = await access(shipped).then(() => true, () => false);
	const cache = join(cacheRoot, createHash("sha256").update(bundled ? "binary" : flags.join(" ")).update(await readFile(bundled ? shipped : source)).digest("hex").slice(0, 24));
	const target = join(cache, "whale-pet-mac");
	if (await executable(target)) return target;
	if (!bundled) await run("/usr/bin/xcode-select", ["-p"], { timeout: 3e3 }).catch(() => {
		throw Error("缺少 Mac 原生程序，请安装双平台包或 Xcode 命令行工具。");
	});
	await mkdir(cache, {
		recursive: true,
		mode: 448
	});
	const staging = await mkdtemp(join(cache, "build-"));
	const output = join(staging, "whale-pet-mac");
	try {
		if (bundled) await copyFile(shipped, output);
		else await compileMacPet(source, output);
		await chmod(output, 493);
		await rename(output, target);
		return target;
	} finally {
		await rm(staging, {
			recursive: true,
			force: true
		});
	}
}

//#endregion
//#region src/host/companion.ts
function macCompanion(engine, root$1) {
	let active;
	let retiring;
	let release;
	function onClosed(closed) {
		clearTimeout(release);
		if (!closed || !active) return;
		const closing = active;
		release = setTimeout(() => {
			if (active !== closing || !engine.petClosed) return;
			retiring = active.exited;
			active.stop();
		}, 600);
		release.unref();
	}
	engine.bus.on("pet-closed", onClosed);
	let binary$1;
	let disposed = false;
	return {
		async open() {
			if (disposed) throw Error("桌面伙伴插件已关闭");
			const file = await (binary$1 ??= macExecutable(root$1).catch((error$1) => {
				binary$1 = void 0;
				throw error$1;
			}));
			if (retiring) await retiring;
			if (disposed || engine.petClosed) throw Error("桌面伙伴已关闭");
			if (active) {
				await active.ready;
				return "already-open";
			}
			const child = spawn(file, ["--host-pid=" + process.pid], { stdio: [
				"ignore",
				"pipe",
				"inherit"
			] });
			const lines = createInterface({ input: child.stdout });
			const exited = new Promise((resolve$1) => child.once("close", () => {
				active = void 0;
				retiring = void 0;
				engine.macCovered = false;
				engine.macPageHidden = false;
				engine.setDesktopReady(false);
				resolve$1();
			}));
			const ready = new Promise((resolve$1, reject) => {
				const timeout = setTimeout(() => {
					reject(Error("桌面伙伴启动超时"));
					child.kill();
				}, 15e3);
				lines.on("line", (line) => {
					if (disposed || retiring) return;
					if (line === "covered" || line === "visible") {
						engine.macCovered = line === "covered";
						return;
					}
					if (line === "page-hidden" || line === "page-visible") {
						engine.macPageHidden = line === "page-hidden";
						return;
					}
					if (line !== "ready") return;
					clearTimeout(timeout);
					engine.setDesktopReady(true);
					resolve$1();
				});
				child.once("error", reject);
				child.once("close", () => {
					clearTimeout(timeout);
					reject(Error("桌面伙伴窗口已退出"));
				});
			});
			active = {
				ready,
				exited,
				stop: () => child.kill()
			};
			await ready;
			return "opened";
		},
		stop() {
			disposed = true;
			clearTimeout(release);
			engine.bus.off("pet-closed", onClosed);
			active?.stop();
		}
	};
}
function companionServer(engine, token, launchWindows$1) {
	let streams = 0;
	return createServer((req, res) => {
		const auth = Buffer.from(req.headers.authorization ?? ""), expected = Buffer.from("Bearer " + token);
		const prefix = "/native/" + token + "/";
		const native = req.url?.startsWith(prefix);
		const path = native ? req.url.slice(prefix.length) : "";
		if (!native && (auth.length !== expected.length || !timingSafeEqual(auth, expected))) {
			res.writeHead(403).end();
			return;
		}
		if (launchWindows$1 && !native && req.method === "POST" && req.url === "/launch") {
			engine.setPetClosed(false);
			launchWindows$1().then(() => res.writeHead(204).end(), () => res.writeHead(503).end());
			return;
		}
		const assetPath = native ? path : req.url?.slice(1);
		if (req.method === "GET" && assetPath?.startsWith("custom-sheet?")) {
			const query = new URLSearchParams(assetPath.slice(13));
			engine.sheet(query.get("id") ?? "", query.get("v")).then((bytes) => {
				if (!bytes) {
					res.writeHead(404).end();
					return;
				}
				res.writeHead(200, {
					"Content-Type": "image/png",
					"Cache-Control": "private, max-age=86400"
				}).end(bytes);
			});
			return;
		}
		if (native && req.method === "GET" && path !== "events") {
			const files = {
				"index.html": ["companion/native.html", "text/html; charset=utf-8"],
				"native.js": ["companion/native.js", "text/javascript"],
				"companion.js": ["lib/companion.js", "text/javascript"]
			};
			const file = /^assets\/[a-zA-Z0-9_-]+\.png$/.test(path) ? ["lib/" + path, "image/png"] : Object.hasOwn(files, path) && files[path];
			if (!file) {
				res.writeHead(404).end();
				return;
			}
			res.setHeader("Referrer-Policy", "no-referrer");
			res.setHeader("X-Content-Type-Options", "nosniff");
			res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
			const revisioned = /^assets\/[a-zA-Z0-9_-]+-[a-f0-9]{12}(?:-poses)?\.png$/.test(path);
			res.setHeader("Cache-Control", revisioned ? "private, max-age=86400, immutable" : "no-store");
			res.setHeader("Content-Type", file[1]);
			const stream = createReadStream(join(root, file[0]));
			stream.on("error", () => res.writeHead(404).end());
			stream.pipe(res);
			return;
		}
		const route = native ? "/" + path : req.url;
		if (req.method === "POST" && route?.startsWith("/navigate/")) {
			res.writeHead(engine.requestUI(route.slice(10)) ? 204 : 409).end();
			return;
		}
		if (req.method === "POST" && route === "/preferences") {
			let body = "";
			req.on("data", (chunk) => {
				body += chunk;
				if (body.length > 1024) req.destroy();
			});
			req.on("end", () => {
				try {
					const value = JSON.parse(body);
					if (!isPreferences(value)) throw Error();
					engine.setPreferences(value);
					res.writeHead(204).end();
				} catch {
					res.writeHead(400).end();
				}
			});
			return;
		}
		if (req.method === "POST" && route === "/close-pet") {
			engine.setPetClosed(true);
			res.writeHead(204).end();
			return;
		}
		if (req.method === "POST" && route?.startsWith("/trial/")) {
			const [, , id, result] = route.split("/");
			engine.reportTrial(id, result);
			res.writeHead(204).end();
			return;
		}
		if (req.method === "POST" && route === "/wake") {
			engine.wake();
			res.writeHead(204).end();
			return;
		}
		if (req.method === "POST" && route?.startsWith("/dismiss/")) {
			engine.dismissResult(route.slice(9));
			res.writeHead(204).end();
			return;
		}
		if (route !== "/events" || req.method !== "GET") {
			res.writeHead(404).end();
			return;
		}
		res.writeHead(200, {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-store"
		});
		let last = -1, blocked = false, dirty = false;
		const drain = () => {
			blocked = false;
			if (dirty) send();
		};
		const send = () => {
			if (blocked) {
				dirty = true;
				return;
			}
			dirty = false;
			const include = last !== engine.catalogRevision;
			last = engine.catalogRevision;
			blocked = !res.write("data: " + JSON.stringify({
				...engine.snapshot(),
				packs: include ? engine.catalog().map((p) => ({
					...p,
					url: p.id.startsWith("custom_plugin:") ? "custom-sheet?" + p.url.split("?")[1] : p.url
				})) : void 0
			}) + "\n\n");
		};
		if (++streams === 1) engine.setCompanionConnected(true);
		send();
		engine.bus.on("change", send);
		res.on("drain", drain);
		res.once("close", () => {
			engine.bus.off("change", send);
			res.off("drain", drain);
			if (--streams === 0) engine.setCompanionConnected(false);
		});
	});
}
async function startCompanion(engine, launchWindows$1) {
	const token = randomBytes(32).toString("hex");
	const server = companionServer(engine, token, launchWindows$1);
	await new Promise((ok, fail) => {
		server.once("error", fail);
		server.listen(0, "127.0.0.1", ok);
	});
	const address = server.address();
	if (!address || typeof address === "string") throw Error("本地桌面伙伴启动失败");
	const dir = join(process.env.DSH_HOME || join(homedir(), ".dsh"), "whale-pet");
	await mkdir(dir, {
		recursive: true,
		mode: 448
	});
	const file = join(dir, "companion-" + process.pid + ".json");
	try {
		await writeFile(file, JSON.stringify({
			port: address.port,
			token
		}), {
			flag: "wx",
			mode: 384
		});
	} catch (e) {
		server.close();
		throw e;
	}
	return async () => {
		server.closeAllConnections();
		await new Promise((resolve$1) => server.close(() => resolve$1()));
		await rm(file, { force: true });
	};
}

//#endregion
//#region src/host/dsh-adapter.ts
const title = (v) => typeof v === "string" ? v : v?.zh ?? v?.en;
function idOf(name$1) {
	return /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name$1) ? name$1 : name$1.replace(/^@/, "").replace(/[^A-Za-z0-9_-]/g, "-");
}
async function declared(ctx, name$1) {
	const entry = Array.from(ctx.loader?.entries() ?? []).find((e) => e.options.name === name$1);
	const result = {
		tools: [],
		commands: []
	};
	const bases = [ctx.profileContext?.dir && pathToFileURL(join(ctx.profileContext.dir, "package.json")), entry && new URL("whale-resolve.cjs", entry.parent.tree.ctx.baseUrl)].filter((v) => v instanceof URL);
	for (const from of bases) try {
		const source = await readFile(createRequire(from).resolve(name$1), "utf8");
		for (const m of source.matchAll(/\.tools\.register\(\s*(?:[\w$.]+\(\s*)?\{\s*name:\s*['"]([\w-]+)['"]/g)) result.tools.push(m[1]);
		for (const m of source.matchAll(/\.commands\.register\(\s*\{\s*name:\s*['"]([\w-]+)['"]/g)) result.commands.push(m[1]);
		break;
	} catch {}
	return result;
}
async function scanInstalled(ctx, manager, agent) {
	let names$1 = [];
	try {
		names$1 = (ctx.tools?.getAll?.(agent) ?? ctx.tools?.schemas?.(agent) ?? []).map((t) => t.name).filter(safeId);
	} catch {}
	const cwd = agent && await ctx.workingDirectory?.ensure(agent);
	const unavailable = [];
	async function collect$1(name$1, fn) {
		try {
			return await fn();
		} catch {
			unavailable.push(name$1);
			return [];
		}
	}
	const [bundles, plugins, skills, servers] = await Promise.all([
		collect$1("bundles", () => ctx.pluginManager?.listBundles() ?? []),
		collect$1("plugins", () => ctx.pluginManager?.listPlugins() ?? []),
		collect$1("skills", () => ctx.skills?.list({
			cwd,
			scope: agent
		}) ?? []),
		collect$1("mcp", () => ctx.mcpManager?.list() ?? [])
	]);
	const rows = [];
	const add = (id, name$1, description, kind, tools, commands$1) => {
		if (!safeId(id) || rows.some((r) => r.id === id)) return;
		rows.push({
			id,
			name: name$1,
			description,
			kind,
			tools,
			commands: commands$1,
			built: manager.entries.has(id)
		});
	};
	const installed = new Map(bundles.filter((b) => b.installed && !b.official).map((b) => [b.name, b]));
	const commands = agent ? ctx.commands?.list(agent).map((c) => c.name) ?? [] : [];
	for (const p of plugins) {
		if (!p.moduleName || p.moduleName.startsWith("@deepseek-ai/") || p.moduleName === "dsh-plugin-whale-pet" || bundles.some((b) => b.official && b.rows?.some((r) => r.moduleName === p.moduleName))) continue;
		const id = idOf(p.moduleName), decl = await declared(ctx, p.moduleName), binding = manager.entries.get(id)?.binding;
		add(id, title(p.meta?.title) ?? p.moduleName, title(p.meta?.description) ?? installed.get(p.moduleName)?.description ?? "", "plugin", names$1.filter((n) => decl.tools.includes(n) || binding?.tools.includes(n)), commands.filter((n) => decl.commands.includes(n)));
	}
	for (const b of installed.values()) if (b.name !== "dsh-plugin-whale-pet" && !rows.some((r) => b.rows?.some((p) => idOf(p.moduleName) === r.id))) add(idOf(b.name), b.name, b.description ?? "", "plugin", [], []);
	for (const s of skills) if (s.source !== "bundled" && s.name !== "whale-pet-plugin-forge") add(s.name, s.name, s.description, "skill", [], ["/" + s.name]);
	for (const s of servers) if (s.configured) add(idOf(s.name), s.name, "MCP Server", "mcp", names$1.filter((n) => n.startsWith("mcp__" + s.name + "__")), []);
	return {
		extensions: rows,
		candidates: names$1,
		unavailable
	};
}
async function visibleSkills(ctx, engine, agent) {
	const cwd = agent && await ctx.get("workingDirectory")?.ensure(agent);
	const rows = await ((agent && ctx.get("agentPresets")?.serviceFor(agent, "skills")) ?? ctx.get("skills"))?.list({
		cwd,
		scope: agent
	}) ?? [];
	return {
		references: {
			front: join(anchors, "ref_front.png"),
			side: join(anchors, "ref_side.png"),
			master: join(anchors, "whale_pixel_master.png"),
			idle: join(root, "assets/original/idle.png"),
			writeDocs: join(root, "assets/original/write_docs.png")
		},
		extensions: rows.filter((s) => safeId(s.name) && s.name !== workshopSkill).map((s) => ({
			id: skillPackId(s.name),
			name: s.name,
			description: s.description,
			kind: "skill",
			existingAction: engine.router.skillAction(s.name),
			built: !!engine.router.skillAction(s.name)
		}))
	};
}
function inheritedPack(row) {
	const source = row.existingAction?.replace(/^custom_plugin:/, "");
	return safeId(source) && source !== row.id ? source : void 0;
}
const name = "whale-pet";
const inject = ["credentials"];
function apply(ctx, options = {}) {
	return ctx.effect(async () => {
		const imageSettings = await loadImageSettings(ctx.get("credentials"));
		const manager = new PackManager(customRoot());
		const engine = new Engine(manager, join(customRoot(), "..", "appearance.json"), async (sessionId) => ctx.waterfall?.("workspace/session-activity", { sessionId }, async () => []));
		const stopWatch = await PackWatcher(manager, (ids) => engine.refresh(ids));
		engine.refresh([]);
		let stopLocal, starting;
		const enable = () => starting ??= (async () => {
			stopLocal = await startCompanion(engine, process.platform === "win32" ? windowsDesktop : void 0);
		})().catch((e) => {
			starting = void 0;
			throw e;
		});
		const desktop = windowsCompanion(engine, root);
		const windowsDesktop = desktop.open;
		const macWindow = process.platform === "darwin" && !!process.env.DSH_CLIENT_VERSION ? macCompanion(engine, root) : void 0;
		if (macWindow) try {
			await enable();
			if (!engine.petClosed) macWindow.open().catch((err) => console.warn("桌面伙伴使用应用内显示：", err));
		} catch (err) {
			console.warn("桌面伙伴使用应用内显示：", err);
		}
		else if (process.platform === "win32" && (process.env.DSH_CLIENT_VERSION || options.companion)) {
			if (!engine.petClosed) windowsDesktop().catch((error$1) => console.warn("桌面伙伴使用应用内显示：", error$1));
			if (options.companion) await enable();
		} else if (options.companion) await enable();
		let cfg = imageSettings.active();
		const circuits = /* @__PURE__ */ new Map();
		const editsConfigured = () => !!imageKey(cfg);
		const modelHint = "优先使用当前 DSH 对话中具备图像生成能力的模型或工具，生成后导入透明 PNG。对话无法生图时，可请用户选择是否改用生图 API。";
		let configRevision = 0;
		function syncImageConfig() {
			const latest = imageSettings.active();
			if (latest.provider !== cfg.provider || latest.baseURL !== cfg.baseURL || latest.model !== cfg.model || latest.key !== cfg.key) {
				circuits.clear();
				configRevision++;
			}
			cfg = latest;
		}
		async function refreshImageConfig() {
			await imageSettings.refresh();
			syncImageConfig();
		}
		function destination(config = cfg) {
			const provider = config.provider ?? "openai";
			const model = config.model || provider === "openai" && process.env.OPENAI_IMAGE_MODEL || imageProviders[provider].model;
			return {
				service: imageProviders[provider].name,
				model,
				host: (provider === "openai" ? imageEndpoint(config.baseURL) : new URL(imageProviders[provider].endpoint)).host,
				revision: configRevision
			};
		}
		const asking = /* @__PURE__ */ new Set();
		async function askForApi(ex, skillName, story, target) {
			const questions = ctx.get("userQuestions");
			if (!ex.agent || !questions?.ask) return "此客户端无法在当前会话确认。可在设置的「动作工坊」查看接收方并手动生成，或导入 PNG。";
			const session = ex.agent.session.id;
			if (asking.has(session)) return "当前会话已有一项生图确认，请先处理。";
			if (ex.signal?.aborted) return "未收到本次授权，已保留分镜。";
			asking.add(session);
			const noticeSession = engine.session(session), noticeCall = "image:" + ex.callId;
			engine.approval(noticeSession, noticeCall, true);
			try {
				const { service, model, host } = target;
				const approve = "仅本次使用 API", reject = "保留分镜";
				const answer = await questions.ask({
					agent: ex.agent,
					signal: ex.signal,
					questions: [{
						id: "generate",
						question: "为 " + skillName + " 改用生图 API 吗？",
						detail: "接收方为 " + service + "（" + host + "），模型为 " + model + "。将发送角色朝向图、像素母版和本次动作提示词。服务商可能按次计费。\n本次分镜：" + story,
						options: [{ label: reject }, { label: approve }],
						intent: {
							kind: "approval",
							approve,
							reject
						}
					}]
				});
				const choice = answer.answers[0];
				if (!ex.signal?.aborted && answer.answers.length === 1 && choice?.id === "generate" && !choice.custom && choice.selected.length === 1 && choice.selected[0] === approve) return;
				return "已保留分镜，本次没有调用生图 API。";
			} catch {
				return "未收到本次授权。分镜可继续使用，也可在设置的「动作工坊」手动生成或导入。";
			} finally {
				asking.delete(session);
				engine.approval(noticeSession, noticeCall, false);
			}
		}
		const note = (ex, status, questionPending = false) => {
			const e = sanitize(engine.session(ex.agent?.session.id ?? "global"), ex.name, ex.arguments, status, new Set([ex.name]), engine.router.knownSkills);
			if (questionPending) e.questionPending = true;
			engine.event(e, ex.callId);
		};
		ctx.on("tools/execute", async (ex, next) => {
			try {
				if (!ex.signal?.aborted) note(ex, "start");
			} catch {}
			return next();
		});
		ctx.on("tools/result", (ex, r) => {
			if (ex.signal?.aborted) {
				note(ex, "cancel");
				return;
			}
			const value = r.value;
			const code$1 = value?.exitCode ?? value?.exit_code;
			const failed = r.isError || typeof code$1 === "number" && code$1 !== 0;
			note(ex, failed ? "error" : "end", !failed && ex.name === "ask_user_question" && value?.pending === true);
		});
		ctx.on("session/event", (session, e) => {
			if (e.type === "approval/asked" || e.type === "approval/decided") {
				if (typeof e.data.id === "string") engine.approval(engine.session(session.id), e.data.id, e.type === "approval/asked");
				return;
			}
			if (e.type === "user/message") {
				const origin = e.data.source;
				engine.firstMessage(engine.session(session.id), origin?.kind);
				if (origin?.kind === "user-question-reply" && typeof origin.callId === "string") {
					engine.answerQuestion(engine.session(session.id), origin.callId);
					return;
				}
				if (origin?.kind === "skill-invocation" && safeId(origin.name)) engine.event({
					sessionId: engine.session(session.id),
					eventType: "tool",
					status: "start",
					skillName: origin.name
				}, "loaded-skill");
				return;
			}
			if (!["turn/start", "turn/end"].includes(e.type)) return;
			const k = e.data.reason?.kind;
			engine.event({
				sessionId: engine.session(session.id),
				eventType: "turn",
				delegated: session.header?.origin === "subagent" || (session.header?.delegationDepth ?? 0) > 0,
				blocked: k === "blocked",
				status: e.type === "turn/start" ? "start" : k === "completed" ? "end" : k === "error" || k === "blocked" ? "error" : "cancel"
			});
		});
		const definition = {
			name: workshopSkill,
			source: "runtime",
			provider: name,
			description: "为当前可见 Skill 设计、生成和导入桌面伙伴专属动画。",
			content: (await readFile(join(root, "skills/whale-pet-skill-forge/SKILL.md"), "utf8")).replace(/^---[\s\S]*?---\s*/, "")
		};
		ctx.inject(["skills"], (s) => {
			s.skills.register(definition);
		});
		const presetSkills = /* @__PURE__ */ new Map();
		const attachSkill = (agent) => {
			const registry = ctx.get("agentPresets")?.serviceFor(agent, "skills");
			if (registry && !presetSkills.has(registry)) presetSkills.set(registry, registry.register(definition));
		};
		ctx.on("agent/created", ({ agent }) => attachSkill(agent));
		for (const agent of ctx.get("agents")?.list() ?? []) attachSkill(agent);
		async function build(a, agent, confirm, signal) {
			if (a.png_base64 === void 0 && a.png_path === void 0 && a.placeholder !== true) await refreshImageConfig();
			const row = (await visibleSkills(ctx, engine, agent)).extensions.find((s) => s.name === a.skill_name);
			if (!row) throw Error("目标 Skill 当前不可见");
			const requested = a.provider;
			if (requested !== void 0 && !isImageProvider(requested)) throw Error("未知生图厂商");
			const selectedConfig = () => requested ? imageSettings.forProvider(requested) : cfg;
			const chosen = selectedConfig();
			if (requested && !imageKey(chosen)) return "请先在生图 API 设置中配置" + imageProviders[requested].name;
			if (a.png_base64 === void 0 && a.png_path === void 0 && a.placeholder !== true && (!confirm || !imageKey(chosen))) {
				if (row.existingAction) engine.preview(row.existingAction);
				return (row.existingAction ? "已使用该 Skill 的已有专属动画。" : "当前没有该 Skill 的专属动画。") + modelHint + (!editsConfigured() ? "备用 API 尚未配置。如用户愿意使用，请到「生图 API」设置密钥。" : "");
			}
			const spec = checkSpec(a.spec);
			if (spec.id !== row.id) throw Error("分镜与目标 Skill 不匹配");
			const binding = {
				pluginId: row.id,
				tools: [],
				skills: [row.name]
			};
			for (const value of [a.user_prompt, a.generation_prompt]) if (value !== void 0 && (typeof value !== "string" || value.length > 65536)) throw Error("提示词须为 65536 字符以内的文本");
			if (a.placeholder === true) return engine.previewSample(spec);
			const candidate = {
				...await newCandidate(join(manager.directory, row.id), inheritedPack(row)),
				userPrompt: a.user_prompt,
				generationPrompt: a.generation_prompt
			};
			const ready = "候选动画已生成。请到「设置 → 鲸鱼娘桌面伙伴 → 动作工坊」选择 " + row.name + "，预览后决定是否应用。候选编号 " + candidate.token;
			async function stage(bytes) {
				await importSkillStrip(spec, binding, bytes, manager.directory, "codex", void 0, candidate);
				return ready;
			}
			if (a.png_path !== void 0) {
				if (!agent || typeof a.png_path !== "string" || a.png_base64 !== void 0) throw Error("需要当前会话中的单个 PNG 文件");
				const dir = await ctx.get("workingDirectory")?.ensure(agent, signal);
				if (!dir) throw Error("当前会话没有可用工作目录，请从设置页导入 PNG");
				const base = await realpath(dir), path = await realpath(resolve(base, a.png_path));
				const rel = relative(base, path);
				if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) throw Error("只可导入当前会话工作目录中的 PNG");
				const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
				let bytes;
				try {
					const st = await handle.stat();
					if (!st.isFile() || st.size > 8 * 1024 * 1024) throw Error("需要 8 MiB 以内的 PNG 文件");
					bytes = Buffer.alloc(st.size);
					let offset = 0;
					while (offset < bytes.length) {
						signal?.throwIfAborted();
						const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
						if (!bytesRead) throw Error("PNG 文件读取不完整，请在生成完成后导入");
						offset += bytesRead;
					}
				} finally {
					await handle.close();
				}
				return stage(bytes);
			}
			if (a.png_base64 !== void 0) {
				if (typeof a.png_base64 !== "string" || a.png_base64.length > 11184812) throw Error("图片过大");
				return stage(Buffer.from(a.png_base64, "base64"));
			}
			try {
				const target = destination(chosen);
				const circuitKey = JSON.stringify([
					target.service,
					target.model,
					target.host
				]);
				const imageCircuit = circuits.get(circuitKey) ?? new ImageCircuit();
				circuits.set(circuitKey, imageCircuit);
				imageCircuit.assertAvailable();
				const current$1 = {
					...chosen,
					userPrompt: candidate.userPrompt,
					appearanceOverride: a.appearance_override === true,
					key: imageKey(chosen),
					model: target.model,
					signal,
					baseURL: chosen.provider === "openai" ? imageEndpoint(chosen.baseURL).href : void 0
				};
				if (!confirm) return modelHint;
				const decision = await confirm([spec.story, candidate.userPrompt].filter(Boolean).join("\n"), target);
				if (decision) return decision;
				await refreshImageConfig();
				const latestConfig = selectedConfig();
				const latest = destination(latestConfig);
				if (signal?.aborted || target.revision !== latest.revision || target.host !== latest.host || target.model !== latest.model || current$1.key !== imageKey(latestConfig) || latest.service !== target.service || latestConfig.provider === "openai" && current$1.baseURL !== imageEndpoint(latestConfig.baseURL).href) return "请求已取消或生图配置已改变。请重新确认，本次没有提交。";
				await imageCircuit.run(() => buildCustom(spec, binding, false, manager.directory, current$1, candidate));
				return ready;
			} catch (err) {
				const fallback = engine.router.skillAction(row.name);
				if (fallback && engine.catalog().some((pack) => pack.id === fallback)) {
					engine.preview(fallback);
					return (err instanceof ImageServiceError ? err.message : "本次生成失败。") + "已恢复已有专属动画。优先使用当前 DSH 对话中具备图像生成能力的模型或工具，生成后导入透明 PNG。对话无法生图时，可请用户选择是否改用生图 API。";
				}
				return (err instanceof ImageServiceError ? err.message : "本次生成失败，请检查服务配置和返回的动作条。") + modelHint;
			}
		}
		ctx.inject(["tools"], (s) => {
			const register = (name$1, description, properties, fn) => s.tools.register({
				name: name$1,
				description,
				parameters: {
					type: "object",
					properties,
					additionalProperties: false,
					required: Object.keys(properties).filter((k) => k === "skill_name" || k === "spec" && name$1 === "request_skill_sprite_api")
				},
				output: {
					schema: { type: "string" },
					render: (_, value) => [{
						type: "text",
						text: value
					}]
				},
				execute: fn
			});
			register("list_animation_skills", "列出调用者可见的 Skill、职责与角色参考图路径。", {}, async (_, ex) => {
				await refreshImageConfig();
				return JSON.stringify({
					imagesEditConfigured: editsConfigured(),
					guidance: modelHint + "调用 request_skill_sprite_api 会向用户显示一次性确认。",
					...await visibleSkills(s, engine, ex.agent)
				});
			});
			register("build_skill_sprite_pack", "导入当前对话生成的透明 PNG，或预览已有动作。", {
				skill_name: {
					type: "string",
					description: "准确 Skill 名"
				},
				spec: {
					type: "string",
					description: "ActionSpec JSON"
				},
				png_base64: {
					type: "string",
					description: "可选，透明 PNG 的 base64"
				},
				png_path: {
					type: "string",
					description: "当前会话工作目录内的 PNG 路径，与 png_base64 二选一"
				},
				user_prompt: {
					type: "string",
					description: "用户创作要求原文"
				},
				generation_prompt: {
					type: "string",
					description: "实际提交给会话生图工具的提示词（若可获得）"
				},
				placeholder: {
					type: "boolean",
					description: "显式离线预览"
				}
			}, async (a, ex) => build({
				...a,
				spec: a.spec === void 0 ? void 0 : JSON.parse(String(a.spec))
			}, ex.agent, void 0, ex.signal));
			register("request_skill_sprite_api", "显式要求 API、指定厂商或会话生图失败时，请宿主确认本次外部生图。确认后才提交一次。", {
				provider: {
					type: "string",
					enum: Object.keys(imageProviders)
				},
				user_prompt: {
					type: "string",
					description: "用户创作要求原文"
				},
				appearance_override: {
					type: "boolean",
					description: "用户显式指定不同外观或画风"
				},
				skill_name: {
					type: "string",
					description: "准确 Skill 名"
				},
				spec: {
					type: "string",
					description: "本次分镜 ActionSpec JSON"
				}
			}, async (a, ex) => build({
				...a,
				spec: JSON.parse(String(a.spec))
			}, ex.agent, (story, target) => askForApi(ex, String(a.skill_name), story, target), ex.signal));
		});
		ctx.inject(["connection"], (s) => {
			const sessions = () => [...new Map((s.get("agents")?.list() ?? []).map((agent) => [agent.session.id, agent])).values()];
			const selected = (session) => {
				const agents = sessions();
				if (!session && agents.length <= 1) return agents[0];
				const agent = agents.find((a) => a.session.id === session);
				if (!agent) throw Error("请选择目标会话");
				return agent;
			};
			const route = (path, method, fn) => s.effect(() => s.connection.fetch.register({
				path: "/api/whale-pet/" + path,
				methods: [method],
				requestBody: "buffered",
				fetch: async (req) => {
					try {
						return await fn(req);
					} catch (err) {
						return Response.json({ error: err instanceof ImageServiceError || err instanceof UploadError ? err.message : "请求失败，请检查输入、凭据或资源状态。" }, { status: 400 });
					}
				}
			}));
			route("state", "GET", async (req) => Response.json(await engine.wait(Number(new URL(req.url).searchParams.get("after") ?? -1), req.signal)));
			route("catalog", "GET", () => Response.json(engine.catalog()));
			route("sheet", "GET", async (req) => {
				const query = new URL(req.url).searchParams;
				const bytes = await engine.sheet(query.get("id") ?? "", query.get("v"));
				return bytes ? new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/png" } }) : new Response(null, { status: 404 });
			});
			route("version-sheet", "GET", async (req) => {
				const query = new URL(req.url).searchParams, id = query.get("id") ?? "";
				if (!safeId(id)) throw Error();
				const bytes = await versionSheet(join(manager.directory, id), id, query.get("token") ?? "", query.get("revision") ?? "");
				return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/png" } });
			});
			route("anchor", "GET", async (req) => {
				const id = new URL(req.url).searchParams.get("id") ?? "";
				if (![
					"ref_front",
					"ref_side",
					"ref_back",
					"whale_pixel_master"
				].includes(id)) return new Response(null, { status: 404 });
				return new Response(new Uint8Array(await readFile(join(anchors, id + ".png"))), { headers: {
					"Content-Type": "image/png",
					"Cache-Control": "no-store"
				} });
			});
			route("image-config", "GET", async () => {
				await refreshImageConfig();
				const provider = cfg.provider ?? "openai";
				let display;
				try {
					display = destination();
				} catch {}
				return Response.json({
					destination: display,
					provider,
					profiles: imageSettings.previews(),
					canListModels: true,
					keyHint: imageKeyHint(cfg),
					configured: editsConfigured(),
					model: cfg.model || provider === "openai" && process.env.OPENAI_IMAGE_MODEL || imageProviders[provider].model,
					baseURL: cfg.baseURL || ""
				}, { headers: { "Cache-Control": "no-store" } });
			});
			route("extensions", "GET", async (req) => {
				await refreshImageConfig();
				const agents = sessions();
				const ids = agents.map((a) => a.session.id);
				const dialogs = agents.map(({ session: session$1 }) => ({
					id: session$1.id,
					project: session$1.header?.cwd?.split(/[\\/]/).filter(Boolean).pop(),
					createdAt: session$1.header?.createdAt
				}));
				const session = new URL(req.url).searchParams.get("session");
				if (!session && ids.length > 1) return Response.json({
					sessions: ids,
					dialogs,
					imagesEditConfigured: editsConfigured(),
					extensions: []
				});
				return Response.json({
					sessions: ids,
					dialogs,
					imagesEditConfigured: editsConfigured(),
					...await visibleSkills(s, engine, selected(session))
				});
			});
			route("action", "POST", async (req) => {
				if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return new Response(null, { status: 415 });
				const a = await req.json();
				switch (a.op) {
					case "reset-position":
						engine.resetPosition();
						break;
					case "resolve-mail": {
						const target = typeof a.token === "string" ? engine.claimUI(a.token) : a.id;
						if (typeof target !== "string") return Response.json({ ignored: true });
						if ([
							"settings",
							"workshop",
							"inbox"
						].includes(target)) return Response.json({ panel: target });
						const key = engine.targetSession(target);
						const session = engine.resolveSession(target);
						return Response.json({
							session,
							expired: !key
						}, { headers: { "Cache-Control": "no-store" } });
					}
					case "wake":
						engine.wake();
						break;
					case "preferences":
						engine.setPreferences(a.value);
						break;
					case "dismiss-notice":
						if (typeof a.id !== "string") throw Error("无效提醒");
						engine.dismissResult(a.id);
						break;
					case "preview": return Response.json({ message: await engine.tryPlayback(String(a.id)) });
					case "trial-result":
						engine.reportTrial(a.id, a.result === "web" ? "web" : "failed");
						break;
					case "forget-image-config":
						if (!isImageProvider(a.provider)) throw Error();
						await imageSettings.forget(a.provider);
						syncImageConfig();
						return Response.json({ ok: true });
					case "list-models":
					case "config": {
						if (typeof a.baseURL !== "string" || a.op === "config" && typeof a.model !== "string" || typeof a.key !== "string") throw Error();
						const provider = a.provider ?? "openai";
						if (!isImageProvider(provider) || provider !== "openai" && a.baseURL) throw Error();
						if (a.op === "list-models") {
							await refreshImageConfig();
							const draft = imageSettings.draft(provider, a.baseURL, a.key);
							return Response.json({ models: await listImageModels(draft, req.signal) });
						}
						if (typeof a.model !== "string") throw Error();
						const saved = await imageSettings.save(provider, a.baseURL, a.key, a.model, a.activate !== false);
						syncImageConfig();
						return Response.json({
							keyHint: imageKeyHint(saved),
							profiles: imageSettings.previews(),
							baseURL: saved.baseURL
						});
					}
					case "close-pet":
						engine.setPetClosed(true);
						break;
					case "reopen-mac-pet": {
						if (!macWindow) throw Error("仅支持 Mac 桌面版");
						await enable();
						const wasClosed = engine.petClosed;
						engine.setPetClosed(false);
						const status = await macWindow.open();
						return Response.json({ status: engine.macCovered ? "fullscreen" : wasClosed ? "opened" : status });
					}
					case "companion":
						engine.setPetClosed(false);
						if (process.platform === "win32") {
							await enable();
							try {
								return Response.json({ status: await windowsDesktop() });
							} catch {
								return Response.json({ error: "独立窗口启动失败，已切回应用内显示。" }, { status: 503 });
							}
						}
						await enable();
						break;
					case "upload-animation": {
						const row = (await visibleSkills(s, engine, selected(a.session))).extensions.find((r) => r.id === a.id);
						if (!row) throw new UploadError("当前对话找不到这个 Skill，请重新选择");
						const candidate = await newCandidate(join(manager.directory, row.id), inheritedPack(row));
						await stageUpload(manager.directory, row, candidate, a);
						return Response.json({ token: candidate.token });
					}
					case "build-api": {
						const offered = a.destination;
						const confirm = async () => {
							const now = destination();
							return offered && offered.revision === now.revision && offered.model === now.model && offered.host === now.host && offered.service === now.service ? void 0 : "服务配置已改变，请重新查看并确认。";
						};
						return Response.json({ result: await build({
							skill_name: a.skill_name,
							spec: a.spec,
							user_prompt: a.user_prompt,
							appearance_override: a.appearance_override
						}, selected(a.session), confirm, req.signal) });
					}
					case "build": return Response.json({ result: await build({
						skill_name: a.skill_name,
						spec: a.spec,
						png_base64: a.png_base64,
						user_prompt: a.user_prompt,
						placeholder: a.placeholder
					}, selected(a.session)) });
					case "use-default":
					case "use-user":
					case "trial-draft":
					case "versions":
					case "apply":
					case "discard":
					case "restore": {
						const row = (await visibleSkills(s, engine, selected(a.session))).extensions.find((r) => r.id === a.id);
						if (!row) throw Error();
						if (a.op === "trial-draft") {
							const draft = (await skillVersions(manager.directory, row.id, inheritedPack(row))).candidates.find((v) => v.token === a.token);
							if (!draft || draft.pack.url !== a.url) throw Error();
							const revision$1 = new URL(draft.pack.url, "http://localhost").searchParams.get("revision");
							const bytes = await versionSheet(join(manager.directory, row.id), row.id, draft.token, revision$1);
							return Response.json({ message: await engine.tryPlayback("", {
								pack: draft.pack,
								bytes
							}) });
						}
						if (a.op === "versions") return Response.json(await skillVersions(manager.directory, row.id, inheritedPack(row)));
						const done = await decideVersion(manager.directory, row.id, a.op, String(a.token), String(a.revision), inheritedPack(row));
						if (done && a.op !== "discard") {
							const changed = await manager.reload([row.id]);
							if (changed.length) engine.refresh(changed);
							if (manager.issues.has(row.id) || !engine.router.skillAction(row.name)) throw Error("动作包加载失败");
						}
						return Response.json({ done });
					}
					case "propose": {
						const row = (await visibleSkills(s, engine, selected(a.session))).extensions.find((r) => r.id === a.id);
						if (!row) throw Error();
						return Response.json(propose(row.id, [row.name], row.description));
					}
					default: throw Error();
				}
				return Response.json({ ok: true });
			});
		});
		return async () => {
			for (const detach of presetSkills.values()) detach();
			macWindow?.stop();
			desktop.stop();
			await stopWatch();
			await starting;
			await stopLocal?.();
			engine.close();
		};
	}, "鲸鱼娘桌面伙伴");
}

//#endregion
export { apply, inject, name, scanInstalled };