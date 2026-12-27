window.__ModuleLoader__.load({id:'dsh-plugin-whale-pet',factory(require){const module={exports:{}};const exports=module.exports;
//#region rolldown:runtime
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") {
		for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
			key = keys[i];
			if (!__hasOwnProp.call(to, key) && key !== except) {
				__defProp(to, key, {
					get: ((k) => from[k]).bind(null, key),
					enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
				});
			}
		}
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));

//#endregion
let react = require("react");
react = __toESM(react);

//#region src/core/model.ts
function frameDurationMs(fps) {
	return Math.round(1200 / fps);
}
const quiet = (p) => (p.quietUntil ?? 0) > Date.now();
function visibleNotice(p, notice) {
	if (!p.bubbles || quiet(p) || !notice) return;
	return !p.focus || [
		"approval",
		"question",
		"blocked",
		"failed"
	].includes(notice.kind) ? notice : void 0;
}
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

//#endregion
//#region src/client/pet/Mailbox.tsx
const emptyInbox = {
	pending: [],
	recent: []
};
const names = {
	approval: "需要审批",
	question: "等待回复",
	completed: "已完成",
	blocked: "工作受阻",
	failed: "执行失败"
};
function Signal({ approval = false, size = 32 }) {
	return /* @__PURE__ */ react.default.createElement("svg", {
		viewBox: "0 0 36 36",
		width: size,
		height: size,
		"aria-hidden": true,
		style: { pointerEvents: "none" }
	}, /* @__PURE__ */ react.default.createElement("g", {
		stroke: "#243d72",
		strokeWidth: "2.1",
		strokeLinejoin: "round",
		strokeLinecap: "round"
	}, approval ? /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("rect", {
		x: "7",
		y: "6",
		width: "22",
		height: "27",
		rx: "3",
		fill: "#ffdfa0"
	}), /* @__PURE__ */ react.default.createElement("path", {
		fill: "#f9fdff",
		d: "M10 10h16v20H10z"
	}), /* @__PURE__ */ react.default.createElement("rect", {
		x: "13",
		y: "3",
		width: "10",
		height: "7",
		rx: "2",
		fill: "#81cfff"
	}), /* @__PURE__ */ react.default.createElement("path", {
		d: "M14 19l3 3 6-7",
		fill: "none"
	}), /* @__PURE__ */ react.default.createElement("circle", {
		cx: "26",
		cy: "27",
		r: "6",
		fill: "#ff9976"
	})) : /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("path", {
		fill: "#b5dcff",
		d: "M2 15L18 4l16 11v16H2z"
	}), /* @__PURE__ */ react.default.createElement("path", {
		fill: "#fff",
		d: "M8 3h20v23H8z"
	}), /* @__PURE__ */ react.default.createElement("path", {
		fill: "none",
		d: "M15 9c0-4 7-4 7 0 0 3-4 2-4 5m0 3v.4"
	}), /* @__PURE__ */ react.default.createElement("path", {
		fill: "#80c4fa",
		d: "M2 15l16 10 16-10v16H2z"
	}), /* @__PURE__ */ react.default.createElement("path", {
		fill: "#d5efff",
		d: "M2 31l16-10 16 10z"
	}))));
}
function Tail() {
	return /* @__PURE__ */ react.default.createElement("svg", {
		width: "36",
		height: "36",
		viewBox: "0 0 40 40",
		"aria-hidden": true,
		style: { pointerEvents: "none" }
	}, /* @__PURE__ */ react.default.createElement("path", {
		d: "M19 34C20 16 2 28 2 6Q15 4 20 16Q26 4 38 6C37 25 23 17 25 34Z",
		fill: "#78bbef",
		stroke: "#253e74",
		strokeWidth: "2.5"
	}), /* @__PURE__ */ react.default.createElement("path", {
		d: "M7 10l5 2m18-1l-5 4",
		stroke: "white",
		strokeWidth: "3",
		strokeLinecap: "round"
	}), /* @__PURE__ */ react.default.createElement("path", {
		d: "M5 32q6-5 13 0t16 0",
		fill: "none",
		stroke: "#3b70be",
		strokeWidth: "3"
	}));
}
function Mailbox({ inbox, navigate, close, position }) {
	const ref = (0, react.useRef)(null);
	const [error$1, setError] = (0, react.useState)("");
	const [busy, setBusy] = (0, react.useState)(false);
	const [showRecent, setShowRecent] = (0, react.useState)(!inbox.pending.length);
	(0, react.useEffect)(() => {
		if (!close) return;
		const outside = (e) => {
			if (!e.composedPath().includes(ref.current)) close();
		};
		const escape = (e) => {
			if (e.key === "Escape") close();
		};
		document.addEventListener("pointerdown", outside, true);
		window.addEventListener("keydown", escape);
		ref.current?.querySelector("button")?.focus({ preventScroll: true });
		return () => {
			document.removeEventListener("pointerdown", outside, true);
			window.removeEventListener("keydown", escape);
		};
	}, [close]);
	const row = (m) => /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		key: m.id,
		disabled: busy || inbox.offline,
		onClick: async () => {
			setBusy(true);
			try {
				await navigate(m.id);
				close?.();
			} catch (e) {
				setError(e instanceof Error ? e.message : "无法打开会话，请到 DSH 查看");
			} finally {
				setBusy(false);
			}
		}
	}, /* @__PURE__ */ react.default.createElement("span", null, m.alias, " · ", names[m.kind]), /* @__PURE__ */ react.default.createElement("small", null, new Date(m.at).toLocaleTimeString("zh-CN", {
		hour: "2-digit",
		minute: "2-digit"
	}), "　›"));
	return /* @__PURE__ */ react.default.createElement("div", {
		className: "whale-inbox",
		role: close ? "dialog" : "region",
		"aria-label": "鲸鱼信箱",
		ref,
		style: position
	}, /* @__PURE__ */ react.default.createElement("style", null, `
    .whale-inbox{font:13px/1.55 system-ui;color:#243c65;background:#f7fbff;border:1px solid #a9c9eb;border-radius:14px;box-sizing:border-box;pointer-events:auto;overflow:auto;padding:10px;box-shadow:0 6px 22px #16396920}
    .whale-inbox header{display:flex;align-items:center;justify-content:space-between;padding:0 4px 6px}
    .whale-inbox button{font:inherit;color:inherit;background:white;cursor:pointer;border:1px solid #d7e5f5;border-radius:8px;display:flex;align-items:center;justify-content:space-between;width:100%;padding:7px;margin:3px 0}
    .whale-inbox button:hover,.whale-inbox button:focus-visible{background:#deeeff}
    .whale-inbox small{color:#526a8a}.whale-inbox header button{width:auto;padding:0 7px}
    .whale-settings .whale-inbox button{color:#243c65;background:white}
    .whale-settings .whale-inbox summary,.whale-settings .whale-inbox small{color:#526a8a}
    .whale-inbox summary{padding:7px 3px;cursor:pointer}.whale-inbox button>*{pointer-events:none}
    `), /* @__PURE__ */ react.default.createElement("header", null, /* @__PURE__ */ react.default.createElement("strong", null, "鲸鱼信箱 · ", inbox.pending.length, " 件等你"), close && /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		"aria-label": "收起信箱",
		onClick: close
	}, "×")), inbox.offline ? /* @__PURE__ */ react.default.createElement("div", { role: "status" }, "正在重新连接，暂时无法跳转") : error$1 && /* @__PURE__ */ react.default.createElement("div", { role: "alert" }, error$1), inbox.pending.map(row), !inbox.pending.length && !inbox.offline && /* @__PURE__ */ react.default.createElement("div", null, "目前没有需要你处理的事"), !!inbox.recent.length && /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		"aria-expanded": showRecent,
		onClick: () => setShowRecent(!showRecent)
	}, "最近结束 · ", inbox.recent.length, /* @__PURE__ */ react.default.createElement("span", null, showRecent ? "收起" : "展开")), showRecent && inbox.recent.map(row)));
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
	const name = source.slice(source.lastIndexOf("/") + 1);
	if (name === "sleep-original-5cc170be861a.png" || name === "search_web-original-04f4b85da27a.png") return source.replace(/\.png$/, "-playback.png");
	return interactionClip(source) ? source.replace(/\.png$/, "-poses.png") : source;
}

//#endregion
//#region src/client/pet/Pet.tsx
const warmActions = new Set([
	"idle",
	"interact_pet",
	"interact_drag"
]);
function stripImage(url) {
	const img = new Image();
	if (url.startsWith("whale-art:")) img.crossOrigin = "anonymous";
	return img;
}
const petSizes = [
	{
		scale: 2,
		label: "小 · 2×"
	},
	{
		scale: 3,
		label: "标准 · 3×"
	},
	{
		scale: 4,
		label: "大 · 4×"
	}
];
const defaultPrefs = {
	scale: 3,
	bubbles: true,
	sound: false,
	focus: true
};
function stored(key, fallback) {
	try {
		return JSON.parse(localStorage.getItem("whale-pet:" + key) ?? "null") ?? fallback;
	} catch {
		return fallback;
	}
}
function remember(key, value) {
	try {
		localStorage.setItem("whale-pet:" + key, JSON.stringify(value));
	} catch {}
}
const prefs = () => {
	const value = stored("preferences", defaultPrefs);
	return isPreferences(value) ? value : defaultPrefs;
};
function setPrefs(p, remote = false) {
	if (remote && JSON.stringify(prefs()) === JSON.stringify(p)) return;
	remember("preferences", p);
	window.dispatchEvent(new CustomEvent("whale-pet-preferences", { detail: { remote } }));
}
function hitRegion(mask, canvas$1, scale) {
	mask.clearRect(0, 0, 64, 64);
	mask.drawImage(canvas$1, 0, 0, 64, 64);
	const rgba = mask.getImageData(0, 0, 64, 64).data, paths = [];
	const minAlpha = 24;
	let bottom = 0;
	for (let y = 0; y < 64; y++) {
		let x = 0;
		while (x < 64) {
			if (rgba[(y * 64 + x) * 4 + 3] < minAlpha) {
				x++;
				continue;
			}
			bottom = (y + 1) * scale;
			const start = x;
			while (x < 64 && rgba[(y * 64 + x) * 4 + 3] >= minAlpha) x++;
			paths.push("M" + start * scale + " " + y * scale + "h" + (x - start) * scale + "v" + scale + "h-" + (x - start) * scale + "Z");
		}
	}
	return {
		path: paths.length ? "path(\"" + paths.join(" ") + "\")" : "inset(50%)",
		bottom
	};
}
function Player({ pack, scale, hit = false, playback = 0, onComplete, warmPacks, onFrameReady, onFailure, ...events }) {
	const ref = (0, react.useRef)(null);
	const target = (0, react.useRef)(null);
	const source = artworkUrl(pack.id, pack.url);
	const original = !!pack.original || source !== pack.url;
	const size = 64 * scale;
	const warm = (0, react.useRef)(/* @__PURE__ */ new Map());
	const localPreview = (0, react.useRef)(null);
	const keepWarm = !!warmPacks && warmActions.has(pack.id);
	(0, react.useEffect)(() => {
		const cache = warm.current;
		if (!warmPacks) {
			cache.clear();
			return;
		}
		const urls = new Set(warmPacks.filter((p) => warmActions.has(p.id)).map((p) => playbackUrl(artworkUrl(p.id, p.url))));
		const preload = () => {
			if (document.hidden) {
				cache.clear();
				return;
			}
			for (const url of cache.keys()) if (!urls.has(url)) cache.delete(url);
			for (const url of urls) {
				if (cache.has(url)) continue;
				const img = stripImage(url);
				img.src = url;
				cache.set(url, img);
			}
		};
		preload();
		document.addEventListener("visibilitychange", preload);
		return () => document.removeEventListener("visibilitychange", preload);
	}, [warmPacks]);
	const held = pack.id === "interact_drag";
	const wrapper = (0, react.useRef)(null);
	const wasHeld = (0, react.useRef)(false);
	(0, react.useLayoutEffect)(() => {
		const released = wasHeld.current && !held;
		wasHeld.current = held;
		if (!held && !released || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
		const movement = held ? wrapper.current?.animate?.([
			{ transform: "rotate(0deg)" },
			{ transform: "rotate(1.5deg)" },
			{ transform: "rotate(0deg)" }
		], {
			duration: 960,
			iterations: Infinity,
			easing: "ease-in-out"
		}) : wrapper.current?.animate?.([
			{ transform: "translateY(0)" },
			{
				transform: "translateY(4px)",
				offset: .28
			},
			{
				transform: "translateY(-2px)",
				offset: .62
			},
			{ transform: "translateY(0)" }
		], {
			duration: 210,
			easing: "ease-out"
		});
		return () => movement?.cancel();
	}, [held]);
	(0, react.useLayoutEffect)(() => {
		const canvas$1 = ref.current, ctx = canvas$1.getContext("2d");
		if (!ctx) return;
		const mask = target.current?.getContext("2d", { willReadFrequently: true });
		let timer, dead = false, frame = 0, ready = false;
		const url = playbackUrl(source);
		const cache = warm.current;
		if (localPreview.current?.src !== url) localPreview.current = null;
		const cached = cache.get(url) ?? localPreview.current;
		const img = cached ?? stripImage(url);
		const clip = interactionClip(source);
		const hitPaths = /* @__PURE__ */ new Map();
		function draw() {
			clearTimeout(timer);
			if (dead || !ready || document.hidden || !ctx) return;
			if (pack.loops && frame >= pack.loops * pack.frames) {
				dead = true;
				onComplete?.();
				return;
			}
			const sw = original ? img.naturalWidth / (clip?.count ?? pack.frames) : 64;
			const sh = original ? img.naturalHeight : 64;
			const limit = hit && original ? Math.ceil(size * (window.devicePixelRatio || 1)) : Infinity;
			const width = Math.min(sw, limit), height = Math.min(sh, limit);
			if (canvas$1.width !== width) canvas$1.width = width;
			if (canvas$1.height !== height) canvas$1.height = height;
			const w = canvas$1.width;
			const h = canvas$1.height;
			ctx.imageSmoothingEnabled = original;
			if (w < sw) ctx.imageSmoothingQuality = "high";
			ctx.clearRect(0, 0, w, h);
			const index = clip ? clip.frames[frame % clip.frames.length] : frame % pack.frames;
			const zoom = clip?.scale ?? 1;
			ctx.drawImage(img, index * sw, 0, sw, sh, (w - w * zoom) / 2, (h - h * zoom) * 58 / 64, w * zoom, h * zoom);
			if (mask && target.current) {
				let path = hitPaths.get(index);
				if (path === void 0) {
					const region = hitRegion(mask, canvas$1, scale);
					path = region.path;
					if (hitPaths.size === 0 && region.bottom && window.whale?.foot) {
						const top = wrapper.current?.parentElement?.getBoundingClientRect().top ?? 0;
						window.whale.foot(top + region.bottom);
					}
					hitPaths.set(index, path);
				}
				target.current.style.clipPath = path;
			}
			if (frame === 0) onFrameReady?.();
			frame++;
			if (!clip?.hold && (!pack.loops || frame < pack.loops * pack.frames || onComplete)) timer = setTimeout(draw, pack.durationsMs?.[index] ?? frameDurationMs(pack.fps));
		}
		const fail = () => {
			if (dead) return;
			dead = true;
			clearTimeout(timeout);
			if (cache.get(url) === img) cache.delete(url);
			if (localPreview.current === img) localPreview.current = null;
			onFailure?.();
		};
		let timeout;
		let started = false;
		const loaded = () => {
			if (dead || ready) return;
			clearTimeout(timeout);
			ready = true;
			draw();
		};
		img.onerror = fail;
		img.onload = loaded;
		function syncVisibility() {
			clearTimeout(timer);
			clearTimeout(timeout);
			if (document.hidden || dead) return;
			if (keepWarm) cache.set(url, img);
			if (ready) return draw();
			timeout = setTimeout(fail, 2500);
			if (started) return;
			started = true;
			if (url.startsWith("blob:")) localPreview.current = img;
			if (cached && img.complete && img.naturalWidth) loaded();
			else if (!cached || img.complete) img.src = url;
		}
		syncVisibility();
		document.addEventListener("visibilitychange", syncVisibility, true);
		return () => {
			dead = true;
			clearTimeout(timeout);
			clearTimeout(timer);
			img.onerror = img.onload = null;
			document.removeEventListener("visibilitychange", syncVisibility, true);
		};
	}, [
		source,
		keepWarm,
		original,
		pack.id,
		pack.frames,
		pack.fps,
		pack.durationsMs,
		pack.loops,
		hit,
		held,
		size,
		scale,
		playback,
		onComplete,
		onFrameReady,
		onFailure
	]);
	return /* @__PURE__ */ react.default.createElement("div", {
		ref: wrapper,
		style: {
			transformOrigin: "50% 20%",
			position: "relative",
			width: size,
			height: size,
			pointerEvents: "none"
		}
	}, /* @__PURE__ */ react.default.createElement("canvas", {
		ref,
		"aria-hidden": hit || void 0,
		"aria-label": hit ? void 0 : pack.bubble,
		style: {
			width: size,
			height: size,
			transform: held ? "rotate(var(--whale-tilt,0deg))" : void 0,
			transition: "transform 120ms ease-out",
			imageRendering: original ? "auto" : "pixelated",
			display: "block",
			pointerEvents: "none"
		}
	}), hit && /* @__PURE__ */ react.default.createElement("canvas", {
		...events,
		ref: target,
		width: 64,
		height: 64,
		"aria-label": pack.bubble,
		style: {
			position: "absolute",
			inset: 0,
			width: size,
			height: size,
			opacity: 0,
			pointerEvents: "auto",
			touchAction: "none",
			cursor: held ? "grabbing" : "grab",
			clipPath: "inset(50%)"
		}
	}));
}
function ActionPreview({ pack, idle: idle$1, scale }) {
	const [resting, setResting] = (0, react.useState)(false);
	const finish = (0, react.useCallback)(() => setResting(true), []);
	return /* @__PURE__ */ react.default.createElement(Player, {
		pack: resting && idle$1 ? idle$1 : pack,
		scale,
		onFailure: !resting ? finish : void 0,
		onComplete: pack.id === "interact_pet" && !resting ? finish : void 0
	});
}
const messages = {
	"searching-web": "正在搜索网页",
	"running-command": "正在执行命令",
	"writing-file": "正在写文件",
	approval: "有操作需要审批",
	question: "请到会话中选择或回复",
	completed: "工作已完成",
	blocked: "工作受阻",
	"tool-error": "工具执行出错",
	failed: "本轮执行遇到问题"
};
function WorkBubble({ notice, onDismiss, below }) {
	const [failed, setFailed] = (0, react.useState)(false);
	return /* @__PURE__ */ react.default.createElement("span", {
		role: "status",
		style: {
			position: "absolute",
			...below ? { top: "94%" } : { bottom: "94%" },
			left: "50%",
			transform: "translateX(-50%)",
			whiteSpace: "nowrap",
			background: "#eef3fa",
			border: "2px solid #2e3e75",
			padding: "3px 7px",
			borderRadius: 4
		}
	}, messages[notice.kind], [
		"completed",
		"failed",
		"blocked",
		"tool-error"
	].includes(notice.kind) && /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		"aria-label": failed ? "重试关闭提醒" : "关闭提醒",
		style: {
			pointerEvents: "auto",
			marginLeft: 4,
			border: 0,
			background: "transparent",
			color: "inherit",
			cursor: "pointer"
		},
		onClick: () => {
			onDismiss(notice.id).catch(() => setFailed(true));
		}
	}, failed ? "重试" : "×"));
}
function beep() {
	try {
		const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
		o.type = "square";
		o.frequency.value = 720;
		g.gain.setValueAtTime(.018, ctx.currentTime);
		g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .07);
		o.connect(g);
		g.connect(ctx.destination);
		o.start();
		o.stop(ctx.currentTime + .08);
		o.onended = () => {
			ctx.close();
		};
	} catch {}
}
function moveMenuFocus(e) {
	if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
	e.preventDefault();
	const items = [...e.currentTarget.querySelectorAll("button")];
	items[(items.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
}
function PetMenu({ point, pref, choose, dismiss, closeFailed }) {
	const root = (0, react.useRef)(null);
	const resize = (0, react.useRef)(null);
	const sizes = (0, react.useRef)(null);
	const sizeMenuId = (0, react.useId)();
	const [sizeMenu, setSizeMenu] = (0, react.useState)();
	(0, react.useEffect)(() => {
		const outside = (e) => {
			if (!e.composedPath().includes(root.current)) dismiss();
		};
		const key = (e) => {
			if (e.key === "Escape" && !e.defaultPrevented) dismiss();
		};
		document.addEventListener("pointerdown", outside, true);
		document.addEventListener("focusin", outside, true);
		window.addEventListener("blur", dismiss);
		window.addEventListener("keydown", key);
		resize.current?.focus({ preventScroll: true });
		return () => {
			document.removeEventListener("pointerdown", outside, true);
			document.removeEventListener("focusin", outside, true);
			window.removeEventListener("blur", dismiss);
			window.removeEventListener("keydown", key);
		};
	}, [dismiss]);
	(0, react.useLayoutEffect)(() => {
		if (sizeMenu === "active") sizes.current?.querySelector("button")?.focus({ preventScroll: true });
	}, [sizeMenu]);
	const width = 168, sizeWidth = 120;
	const left = Math.max(0, Math.min(point.x, innerWidth - width - 6));
	const top = Math.max(0, Math.min(point.y, innerHeight - 348));
	const right = left + width;
	const rightSpace = innerWidth - right;
	const sizeLeft = rightSpace >= sizeWidth || rightSpace > left ? Math.max(0, Math.min(right - 4, innerWidth - sizeWidth)) : Math.max(0, left - sizeWidth + 4);
	return /* @__PURE__ */ react.default.createElement("div", { ref: root }, /* @__PURE__ */ react.default.createElement("style", null, `
        .whale-context-menu { position:fixed; max-width:100vw; max-height:100vh; overflow-y:auto; box-sizing:border-box; padding:4px; border:1px solid #bdc7d1; border-radius:7px; background:#fafbfd; color:#263449; box-shadow:0 4px 14px #18243835; pointer-events:auto }
        .whale-context-menu button { display:grid; grid-template-columns:20px 1fr; gap:5px; align-items:center; width:100%; height:32px; padding:0 6px; border:0; border-radius:4px; background:transparent; color:inherit; font:14px system-ui; text-align:left; cursor:pointer }
        .whale-context-menu button:hover,.whale-context-menu button:focus-visible,.whale-context-menu button[aria-expanded=true] { background:#e5edf5 }
        .whale-context-menu button[aria-haspopup] { grid-template-columns:20px 1fr auto }
        .whale-context-menu hr { margin:3px 5px; border:0; border-top:1px solid #ccd4dd }
      `), /* @__PURE__ */ react.default.createElement("div", {
		className: "whale-context-menu",
		role: "menu",
		"aria-label": "桌面伙伴",
		style: {
			left,
			top,
			width
		},
		onKeyDown: moveMenuFocus,
		onFocus: () => {
			if (document.activeElement !== resize.current) setSizeMenu(void 0);
		},
		onMouseOver: (e) => {
			if (e.target instanceof Element && e.target.closest("button") !== resize.current) setSizeMenu(void 0);
		}
	}, /* @__PURE__ */ react.default.createElement("button", {
		ref: resize,
		role: "menuitem",
		"aria-haspopup": "menu",
		"aria-expanded": !!sizeMenu,
		"aria-controls": sizeMenu ? sizeMenuId : void 0,
		onMouseEnter: () => setSizeMenu((v) => v ?? "hover"),
		onClick: () => setSizeMenu("active"),
		onKeyDown: (e) => {
			if (e.key !== "ArrowRight") return;
			e.preventDefault();
			setSizeMenu("active");
		}
	}, /* @__PURE__ */ react.default.createElement("span", { "aria-hidden": "true" }), "调整大小", /* @__PURE__ */ react.default.createElement("span", { "aria-hidden": "true" }, "›")), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitem",
		onClick: () => choose("inbox")
	}, /* @__PURE__ */ react.default.createElement("span", null, "✉"), "鲸鱼信箱"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitem",
		onClick: () => choose("quiet")
	}, /* @__PURE__ */ react.default.createElement("span", null, "☾"), quiet(pref) ? "结束休息" : "安静 30 分钟"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitem",
		onClick: () => choose("dock")
	}, /* @__PURE__ */ react.default.createElement("span", null, "↔"), pref.dock ? "恢复显示" : "贴边收起"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitemcheckbox",
		"aria-checked": !!pref.focus && pref.bubbles,
		onClick: () => choose("focus")
	}, /* @__PURE__ */ react.default.createElement("span", null, pref.focus && pref.bubbles && "✓"), "专注模式"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitemcheckbox",
		"aria-checked": pref.bubbles,
		onClick: () => choose("bubbles")
	}, /* @__PURE__ */ react.default.createElement("span", { "aria-hidden": "true" }, pref.bubbles && "✓"), "工作提醒气泡"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitemcheckbox",
		"aria-checked": pref.sound,
		onClick: () => choose("sound")
	}, /* @__PURE__ */ react.default.createElement("span", { "aria-hidden": "true" }, pref.sound && "✓"), "互动音效"), /* @__PURE__ */ react.default.createElement("hr", null), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitem",
		onClick: () => choose("workshop")
	}, /* @__PURE__ */ react.default.createElement("span", null, "✧"), "动作工坊"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitem",
		onClick: () => choose("settings")
	}, /* @__PURE__ */ react.default.createElement("span", null, "⚙"), "桌宠设置"), /* @__PURE__ */ react.default.createElement("button", {
		role: "menuitem",
		onClick: () => choose("close")
	}, /* @__PURE__ */ react.default.createElement("span", { "aria-hidden": "true" }, "×"), closeFailed ? "重试关闭桌面伙伴" : "关闭桌面伙伴")), sizeMenu && /* @__PURE__ */ react.default.createElement("div", {
		ref: sizes,
		id: sizeMenuId,
		className: "whale-context-menu",
		role: "menu",
		"aria-label": "调整大小",
		style: {
			left: sizeLeft,
			top,
			width: sizeWidth
		},
		onKeyDown: (e) => {
			if (e.key === "Escape" || e.key === "ArrowLeft") {
				e.preventDefault();
				resize.current?.focus({ preventScroll: true });
				setSizeMenu(void 0);
			} else moveMenuFocus(e);
		}
	}, petSizes.map(({ scale, label }) => /* @__PURE__ */ react.default.createElement("button", {
		key: scale,
		role: "menuitemradio",
		"aria-checked": pref.scale === scale,
		onClick: () => choose(`scale-${scale}`)
	}, /* @__PURE__ */ react.default.createElement("span", { "aria-hidden": "true" }, pref.scale === scale && "✓"), label))));
}
function Pet({ packs, action, desktop = false, trial, reportTrial: reportTrial$1, notice: rawNotice, inbox = emptyInbox, navigate, onDock, onDrop, onDismiss, onWake, onClose, onMove }) {
	const [pref, setPref] = (0, react.useState)(prefs), [interaction, setInteraction] = (0, react.useState)(""), [playback, replay] = (0, react.useState)(0), [menu, setMenu] = (0, react.useState)(), [closeFailed, setCloseFailed] = (0, react.useState)(false);
	const [pos, setPos] = (0, react.useState)(() => stored("position", {
		x: window.innerWidth - 205,
		y: window.innerHeight - 220
	}));
	const [open, setOpen] = (0, react.useState)(false);
	const closeMail = (0, react.useCallback)(() => setOpen(false), []);
	const [, redraw] = (0, react.useState)(0);
	(0, react.useEffect)(() => {
		const resize = () => redraw((n) => n + 1);
		window.addEventListener("resize", resize);
		return () => window.removeEventListener("resize", resize);
	}, []);
	const reset = (0, react.useRef)(stored("last-reset", ""));
	(0, react.useEffect)(() => {
		const restore = !!inbox.reset && reset.current !== inbox.reset;
		if (restore) {
			reset.current = inbox.reset;
			remember("last-reset", inbox.reset);
			const p = {
				x: innerWidth - 64 * pref.scale - 32,
				y: innerHeight - 64 * pref.scale - 40
			};
			setPos(p);
			remember("position", p);
			if (pref.dock) setPrefs({
				...pref,
				dock: ""
			});
		}
		onDock?.(restore ? "" : pref.dock || "", restore);
	}, [
		inbox.reset,
		pref.dock,
		onDock
	]);
	const side = pref.dock;
	const resting = quiet(pref);
	(0, react.useEffect)(() => {
		if (!pref.quietUntil) return;
		const t = setTimeout(() => redraw((n) => n + 1), Math.max(0, pref.quietUntil - Date.now()) + 5);
		return () => clearTimeout(t);
	}, [pref.quietUntil]);
	const count = inbox.pending.length;
	const signal = !!count && pref.bubbles && !resting;
	const first = signal ? inbox.pending[0] : void 0;
	const [pose, setPose] = (0, react.useState)("");
	const finishPose = (0, react.useCallback)(() => setPose(""), []);
	(0, react.useEffect)(() => {
		if (!first || side || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
			setPose("");
			return;
		}
		setPose(first.kind === "approval" ? "wait_approval" : "wait_reply");
		replay((n) => n + 1);
	}, [first?.id, side]);
	const notice = signal ? void 0 : visibleNotice(pref, rawNotice);
	const gesture = (0, react.useRef)(void 0);
	const tilt = (0, react.useRef)(null);
	const lastPosition = (0, react.useRef)(pos);
	const dismissMenu = (0, react.useCallback)(() => setMenu(void 0), []);
	const endInteraction = (0, react.useCallback)(() => setInteraction(""), []);
	const cancelGesture = (0, react.useCallback)(() => {
		if (gesture.current?.drag) {
			onWake();
			if (!desktop) remember("position", lastPosition.current);
		}
		tilt.current?.style.removeProperty("--whale-tilt");
		gesture.current = void 0;
		endInteraction();
	}, [
		desktop,
		endInteraction,
		onWake
	]);
	(0, react.useEffect)(() => {
		const fn = () => setPref(prefs());
		window.addEventListener("whale-pet-preferences", fn);
		window.addEventListener("blur", cancelGesture);
		return () => {
			window.removeEventListener("whale-pet-preferences", fn);
			window.removeEventListener("blur", cancelGesture);
		};
	}, [cancelGesture]);
	const choose = (item) => {
		dismissMenu();
		if (item === "close") {
			onClose().catch(() => setCloseFailed(true));
			return;
		}
		const current = prefs();
		if (item === "inbox") setOpen(true);
		else if (item === "settings" || item === "workshop") navigate?.(item).catch(console.warn);
		else if (item === "quiet") setPrefs({
			...current,
			quietUntil: quiet(current) ? 0 : Date.now() + 18e5
		});
		else if (item === "focus") setPrefs({
			...current,
			focus: !current.focus || !current.bubbles,
			bubbles: true
		});
		else if (item === "dock") setPrefs({
			...current,
			dock: current.dock ? "" : !desktop && pos.x + 32 * current.scale < innerWidth / 2 ? "left" : "right"
		});
		else if (item === "bubbles" || item === "sound") setPrefs({
			...current,
			[item]: !current[item]
		});
		else {
			const size = petSizes.find(({ scale }) => item === `scale-${scale}`);
			if (size && size.scale !== current.scale) setPrefs({
				...current,
				scale: size.scale
			});
		}
	};
	const wanted = packs.find((p) => p.id === (interaction || pose || action)) ?? packs.find((p) => p.id === action);
	const attempt = (0, react.useMemo)(() => Symbol("playback"), [
		wanted?.url,
		trial,
		playback
	]);
	const [broken, setBroken] = (0, react.useState)();
	const pack = broken !== attempt && wanted || packs.find((p) => p.id === "idle") || packs[0];
	const playingTrial = !interaction && !pose && !side && !resting && wanted?.id === action && trial;
	const ready = (0, react.useCallback)(() => {
		if (playingTrial && broken !== attempt) reportTrial$1?.(playingTrial, false);
	}, [
		playingTrial,
		broken,
		attempt,
		reportTrial$1
	]);
	const failed = (0, react.useCallback)(() => {
		if (playingTrial && broken !== attempt) reportTrial$1?.(playingTrial, true);
		if (interaction) endInteraction();
		else if (pose) finishPose();
		else setBroken(attempt);
	}, [
		playingTrial,
		broken,
		attempt,
		reportTrial$1,
		interaction,
		pose,
		endInteraction,
		finishPose
	]);
	if (!pack) return null;
	const clamp = (x, max) => Math.max(0, Math.min(x, max - 64 * pref.scale));
	const left = side ? side === "left" ? 0 : innerWidth - 42 : desktop ? 0 : clamp(pos.x, innerWidth);
	const top = desktop ? 20 : clamp(pos.y, innerHeight);
	const approval = inbox.pending[0]?.kind === "approval";
	const snap = interaction === "interact_drag" && !desktop && (left <= 16 || innerWidth - left - 64 * pref.scale <= 16);
	const context = (e) => {
		e.preventDefault();
		if (desktop && window.whale?.menu) window.whale.menu(pref).then((item) => {
			if (item) choose(item);
		}).catch(console.warn);
		else setMenu({
			x: e.clientX,
			y: e.clientY
		});
	};
	function pet() {
		onWake();
		setInteraction("interact_pet");
		if (pref.sound && !resting) beep();
		replay((v) => v + 1);
	}
	return /* @__PURE__ */ react.default.createElement("div", {
		ref: tilt,
		style: {
			position: "fixed",
			left,
			top,
			zIndex: 2147482e3,
			pointerEvents: "none",
			userSelect: "none",
			color: "#202b54",
			font: "13px system-ui"
		}
	}, /* @__PURE__ */ react.default.createElement("style", null, `
      .whale-signal,.whale-tail{pointer-events:auto;cursor:pointer;background:#e7f5ff;color:#213960;border:1px solid #92b6df;border-radius:14px;box-shadow:0 2px 8px #15255324;padding:2px;display:flex;align-items:center;justify-content:center;font:600 12px system-ui}
      .whale-signal{position:absolute;z-index:2;white-space:nowrap;height:24px;box-sizing:border-box;gap:3px;padding:0 6px;background:#f4f9ff;border:1px solid #7fa2cf}
      .whale-signal[data-point]::after{content:"";position:absolute;left:calc(50% - 4px);bottom:-5px;width:7px;height:7px;transform:rotate(45deg);border:solid #7fa2cf;border-width:0 1px 1px 0;background:#f4f9ff}
      .whale-signal[data-point="up"]::after{top:-5px;transform:rotate(225deg)}
      .whale-signal svg,.whale-tail svg{pointer-events:none}
      @media(prefers-reduced-motion:reduce){.whale-signal svg{animation:none!important}}
      `), snap && /* @__PURE__ */ react.default.createElement("div", { style: {
		position: "absolute",
		top: 0,
		left: 0,
		width: "100%",
		textAlign: "center",
		background: "#dbeeff",
		borderRadius: 8
	} }, "松手贴边收起"), signal && !snap && /* @__PURE__ */ react.default.createElement("button", {
		className: "whale-signal",
		"aria-live": "polite",
		"aria-label": "鲸鱼信箱，" + count + " 件等你",
		title: count + " 件等你 · 查看鲸鱼信箱",
		onClick: () => setOpen(true),
		"data-point": side ? void 0 : !desktop && top < 24 ? "up" : "down",
		style: {
			top: side ? 46 : desktop ? -20 : top < 24 ? Math.min(64 * pref.scale - 4, innerHeight - top - 24) : -24,
			left: side ? side === "left" ? 0 : 42 : 32 * pref.scale,
			transform: side ? side === "left" ? "none" : "translateX(-100%)" : "translateX(-50%)"
		}
	}, /* @__PURE__ */ react.default.createElement(Signal, {
		approval,
		size: 16
	}), side ? count > 9 ? "9+" : count : count > 1 ? count + " 件等你" : approval ? "待审批" : "待回复"), open && navigate && /* @__PURE__ */ react.default.createElement(Mailbox, {
		inbox,
		navigate,
		close: closeMail,
		position: {
			position: "fixed",
			zIndex: 4,
			width: "min(288px, 100vw)",
			maxHeight: "min(360px, 95vh)",
			left: Math.max(0, Math.min(innerWidth - 292, left)),
			top: Math.max(0, Math.min(innerHeight - 365, top))
		}
	}), side ? /* @__PURE__ */ react.default.createElement("button", {
		className: "whale-tail",
		"aria-label": "恢复显示",
		onClick: () => choose("dock"),
		onContextMenu: context
	}, /* @__PURE__ */ react.default.createElement(Tail, null)) : /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, notice && !snap && /* @__PURE__ */ react.default.createElement(WorkBubble, {
		key: notice.id,
		notice,
		onDismiss,
		below: !desktop && clamp(pos.y, innerHeight) < 24
	}), /* @__PURE__ */ react.default.createElement(Player, {
		pack,
		scale: pref.scale,
		hit: true,
		warmPacks: packs,
		playback,
		onFrameReady: ready,
		onFailure: failed,
		onComplete: interaction === "interact_pet" ? endInteraction : !interaction && pose ? finishPose : void 0,
		tabIndex: 0,
		role: "button",
		onKeyDown: (e) => {
			if (e.key === "Enter" && !gesture.current) pet();
		},
		onContextMenu: context,
		onPointerDown: (e) => {
			if (e.button !== 0 || gesture.current) return;
			setMenu(void 0);
			gesture.current = {
				lastX: e.screenX,
				pointer: e.pointerId,
				x: e.screenX,
				y: e.screenY,
				px: clamp(pos.x, innerWidth),
				py: clamp(pos.y, innerHeight),
				drag: false
			};
			e.currentTarget.setPointerCapture(e.pointerId);
		},
		onPointerMove: (e) => {
			const g = gesture.current;
			if (!g || g.pointer !== e.pointerId) return;
			const dx = e.screenX - g.x, dy = e.screenY - g.y;
			if (!g.drag && Math.hypot(dx, dy) < 4) return;
			if (!g.drag) {
				onWake();
				g.drag = true;
				setInteraction("interact_drag");
			}
			if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
				const angle = Math.max(-5, Math.min(5, (e.screenX - g.lastX) * .35));
				tilt.current?.style.setProperty("--whale-tilt", angle + "deg");
			}
			g.lastX = e.screenX;
			if (desktop) {
				onMove?.(dx, dy);
				g.x = e.screenX;
				g.y = e.screenY;
			} else {
				const p = {
					x: clamp(g.px + dx, innerWidth),
					y: clamp(g.py + dy, innerHeight)
				};
				setPos(p);
				lastPosition.current = p;
			}
		},
		onPointerUp: (e) => {
			const g = gesture.current;
			if (!g || g.pointer !== e.pointerId) return;
			if (g.drag) {
				cancelGesture();
				if (desktop) onDrop?.().then((edge) => {
					if (edge === "left" || edge === "right") setPrefs({
						...prefs(),
						dock: edge
					});
				}).catch(console.warn);
				else {
					const x = lastPosition.current.x;
					if (x <= 16 || innerWidth - x - 64 * pref.scale <= 16) setPrefs({
						...prefs(),
						dock: x <= 16 ? "left" : "right"
					});
				}
			} else {
				gesture.current = void 0;
				pet();
			}
		},
		onPointerCancel: (e) => {
			if (gesture.current?.pointer === e.pointerId) cancelGesture();
		},
		onLostPointerCapture: (e) => {
			if (gesture.current?.pointer === e.pointerId) cancelGesture();
		}
	})), menu && /* @__PURE__ */ react.default.createElement(PetMenu, {
		key: `${menu.x},${menu.y}`,
		point: menu,
		pref,
		choose,
		dismiss: dismissMenu,
		closeFailed
	}));
}

//#endregion
//#region src/client/VersionReview.tsx
function Preview({ version, onReady }) {
	const [failed, setFailed] = (0, react.useState)(false);
	const loaded = (0, react.useCallback)(() => onReady(version.pack.url), [onReady, version.pack.url]);
	const failedPreview = (0, react.useCallback)(() => setFailed(true), []);
	return /* @__PURE__ */ react.default.createElement("div", null, /* @__PURE__ */ react.default.createElement("div", null, /* @__PURE__ */ react.default.createElement(Player, {
		pack: {
			...version.pack,
			loops: 0
		},
		scale: 3,
		onFrameReady: loaded,
		onFailure: failedPreview
	})), failed && /* @__PURE__ */ react.default.createElement("p", { role: "status" }, "动画预览未能加载，请刷新动画重试。"), version.pack.origin === "upload" ? /* @__PURE__ */ react.default.createElement("small", null, "我的上传 · ", version.pack.frames, " 帧 · 每轮 ", ((version.pack.durationsMs ?? []).reduce((a, b) => a + b, 0) / 1e3).toFixed(2), " 秒") : version.token !== "default" && /* @__PURE__ */ react.default.createElement("details", null, /* @__PURE__ */ react.default.createElement("summary", null, "查看提示词"), /* @__PURE__ */ react.default.createElement("p", null, "用户创作要求"), /* @__PURE__ */ react.default.createElement("pre", { style: { whiteSpace: "pre-wrap" } }, version.userPrompt ?? "未记录"), /* @__PURE__ */ react.default.createElement("p", null, "实际生图提示词"), /* @__PURE__ */ react.default.createElement("pre", { style: { whiteSpace: "pre-wrap" } }, version.generationPrompt ?? "未记录")));
}
function AnimationChoices({ versions, decide, busy, preferred }) {
	const discardDialog = (0, react.useRef)(null);
	const dialogId = (0, react.useId)();
	const [index, setIndex] = (0, react.useState)(() => Math.max(0, versions.candidates?.findIndex((v) => v.token === preferred) ?? 0));
	const [loaded, setLoaded] = (0, react.useState)([]);
	const candidates = versions.candidates ?? [];
	const draft = candidates[index] ?? candidates[0];
	const pending = (0, react.useRef)(null);
	(0, react.useEffect)(() => {
		if (preferred) pending.current?.scrollIntoView?.({ block: "nearest" });
	}, [preferred]);
	const user = versions.user ?? (!versions.usingDefault ? versions.current : void 0);
	const ready = (0, react.useCallback)((url) => setLoaded((urls) => urls.includes(url) ? urls : [...urls, url]), []);
	const currentReady = !versions.current || loaded.includes(versions.current.pack.url);
	function choice(label, version, empty, op, action, active = false) {
		return /* @__PURE__ */ react.default.createElement("section", { "aria-label": label }, /* @__PURE__ */ react.default.createElement("h4", null, label, active && " · 使用中"), version ? /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement(Preview, {
			key: version.pack.url,
			version,
			onReady: ready
		}), !active && /* @__PURE__ */ react.default.createElement("button", {
			disabled: busy || !loaded.includes(version.pack.url) || op === "restore" && !currentReady,
			onClick: () => decide(op, version.token)
		}, action)) : /* @__PURE__ */ react.default.createElement("p", null, empty));
	}
	return /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, choice("官方默认动画", versions.repository, "这个 Skill 暂时没有官方动画。你可以自己做一个。", "use-default", "使用官方动画", !!versions.usingDefault), choice("我的动画", user, "你还没有为这个 Skill 保存动画。可以上传本地文件、复制对话指令或手动制作。", "use-user", "使用我的动画", !!user && !versions.usingDefault), choice("我的上一版", versions.previous, "还没有上一版。下次替换「我的动画」时，原来的动画会保存在这里。", "restore", "恢复这一版"), draft && /* @__PURE__ */ react.default.createElement("section", {
		ref: pending,
		"aria-label": "待保存的新动画"
	}, /* @__PURE__ */ react.default.createElement("h4", null, "待保存的新动画"), candidates.length > 1 && /* @__PURE__ */ react.default.createElement("label", null, "选择要预览的动画", /* @__PURE__ */ react.default.createElement("select", {
		disabled: busy,
		value: index,
		onChange: (e) => setIndex(Number(e.target.value))
	}, candidates.map((v, i) => /* @__PURE__ */ react.default.createElement("option", {
		key: v.token,
		value: i
	}, "新动画 ", i + 1)))), draft.base !== void 0 && draft.base !== versions.revision && /* @__PURE__ */ react.default.createElement("p", null, "生成期间使用中的动画已改变，请重新比较后再保存。"), /* @__PURE__ */ react.default.createElement(Preview, {
		key: draft.pack.url,
		version: draft,
		onReady: ready
	}), user && /* @__PURE__ */ react.default.createElement("small", null, versions.previous ? "保存后，现在的「我的动画」会成为上一版，替换更早的记录。" : "保存后，现在的「我的动画」会保留为上一版。"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("button", {
		className: "wp-primary",
		disabled: busy || !currentReady || !loaded.includes(draft.pack.url),
		onClick: () => decide("apply", draft.token)
	}, "保存并使用"), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy || !loaded.includes(draft.pack.url),
		onClick: () => decide("trial-draft", draft.token)
	}, "在鲸鱼上试播"), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		"aria-haspopup": "dialog",
		onClick: () => discardDialog.current?.showModal()
	}, draft.pack.origin === "upload" ? "放弃这次上传" : "放弃这次生成")), /* @__PURE__ */ react.default.createElement("dialog", {
		key: draft.token,
		ref: discardDialog,
		className: "wp-confirm",
		"aria-labelledby": dialogId + "-title",
		"aria-describedby": dialogId + "-detail"
	}, /* @__PURE__ */ react.default.createElement("h3", { id: dialogId + "-title" }, "放弃", candidates.length > 1 ? "新动画 " + (index + 1) : draft.pack.origin === "upload" ? "这次上传的动画" : "这次生成的动画", "？"), /* @__PURE__ */ react.default.createElement("p", { id: dialogId + "-detail" }, "这份待保存的作品会被删除，之后无法恢复。已保存的动画会保留。"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		className: "wp-primary",
		onClick: () => discardDialog.current?.close()
	}, "保留作品"), /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		disabled: busy,
		onClick: () => {
			discardDialog.current?.close();
			decide("discard", draft.token);
		}
	}, "确认放弃")))));
}
function VersionReview({ call: call$1, session, id, changed, preferred, busy, runExclusive }) {
	const [versions, setVersions] = (0, react.useState)();
	const [attempt, refresh] = (0, react.useState)(0), [message, status] = (0, react.useState)("");
	(0, react.useEffect)(() => {
		const ctrl = new AbortController();
		call$1("action", {
			op: "versions",
			session,
			id
		}, ctrl.signal).then((value) => {
			if (!ctrl.signal.aborted) setVersions(value);
		}).catch(() => {
			if (!ctrl.signal.aborted) status("版本读取失败，请刷新。");
		});
		return () => ctrl.abort();
	}, [
		call$1,
		session,
		id,
		attempt
	]);
	async function decide(op, selected) {
		if (!versions) return;
		try {
			if (op === "trial-draft") {
				status("正在等待鲸鱼显示第一帧…");
				const url = versions.candidates.find((v) => v.token === selected)?.pack.url;
				status((await call$1("action", {
					op,
					session,
					id,
					token: selected,
					url
				})).message ?? "未收到试播确认");
				return;
			}
			const result = await call$1("action", {
				op,
				session,
				id,
				token: selected,
				revision: versions.revision
			});
			const uploaded = versions.candidates?.find((v) => v.token === selected)?.pack.origin === "upload";
			if (result.done) changed(op === "discard" ? uploaded ? "已放弃这次上传的动画。" : "已放弃这次生成的动画。" : void 0);
			else {
				setVersions(void 0);
				refresh((n) => n + 1);
				status("当前动画已变化，请重新查看预览。");
			}
		} catch {
			status("操作失败，请刷新版本后重试。");
		}
	}
	return /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, message && /* @__PURE__ */ react.default.createElement("small", { role: "status" }, message), versions ? /* @__PURE__ */ react.default.createElement(AnimationChoices, {
		key: versions.revision,
		preferred,
		versions,
		decide: (op, token) => runExclusive(() => decide(op, token)),
		busy
	}) : !message && /* @__PURE__ */ react.default.createElement("p", { role: "status" }, "正在读取动画…"), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => {
			status("");
			setVersions(void 0);
			refresh((n) => n + 1);
		}
	}, "刷新动画"));
}

//#endregion
//#region src/client/animation-frames.ts
const invalid = () => {
	throw Error("文件损坏或格式不支持，请使用 GIF、PNG、WebP 或短视频");
};
const tag = (b, p, n = 4) => String.fromCharCode(...b.subarray(p, p + n));
const view = (b) => new DataView(b.buffer, b.byteOffset, b.length);
function add(list, patch) {
	if (list.length >= uploadLimits.frames) throw Error("动图超过 48 帧，请缩短动画或降低帧率");
	list.push(patch);
}
function gif(b, frames) {
	const u16 = (i) => view(b).getUint16(i, true);
	const palette = (flags) => flags & 128 ? 6 << (flags & 7) : 0;
	const head = b.slice(0, 13 + palette(b[10]));
	let p = head.length, control = new Uint8Array();
	function blocks() {
		while (p < b.length && b[p]) p += 1 + b[p];
		if (p >= b.length) invalid();
		p++;
	}
	while (p < b.length && b[p] !== 59) {
		const start = p;
		if (b[p] === 33) {
			const kind = b[p + 1];
			p += 2;
			blocks();
			if (kind === 249) {
				if (p - start !== 8) invalid();
				control = b.slice(start, p);
			}
			continue;
		}
		if (b[p] !== 44) invalid();
		const x = u16(p + 1), y = u16(p + 3), width = u16(p + 5), height = u16(p + 7);
		const descriptor = b.slice(p, p + 10);
		descriptor.fill(0, 1, 5);
		head.set(descriptor.subarray(5, 9), 6);
		p += 11 + palette(descriptor[9]);
		blocks();
		const disposal = control[3] >> 2 & 7;
		add(frames, {
			x,
			y,
			width,
			height,
			ms: control.length ? view(control).getUint16(4, true) * 10 : 0,
			replace: false,
			dispose: disposal === 3 ? "previous" : disposal === 2 ? "clear" : "keep",
			blob: new Blob([
				head,
				control,
				descriptor,
				b.subarray(start + 10, p),
				new Uint8Array([59])
			], { type: "image/gif" })
		});
		control = new Uint8Array();
	}
	if (!frames.length || b[p] !== 59) invalid();
	return [u16(6), u16(8)];
}
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
	for (let i = 0; i < 8; i++) value = value >>> 1 ^ (value & 1 ? 3988292384 : 0);
	return value;
});
function pngChunk(name, data) {
	const chunk = new Uint8Array(data.length + 12);
	view(chunk).setUint32(0, data.length);
	chunk.set(new TextEncoder().encode(name), 4);
	chunk.set(data, 8);
	let crc = 4294967295;
	for (let i = 4; i < chunk.length - 4; i++) crc = crc >>> 8 ^ crcTable[(crc ^ chunk[i]) & 255];
	view(chunk).setUint32(chunk.length - 4, ~crc);
	return chunk;
}
function png(b, frames) {
	const u32 = (i) => view(b).getUint32(i);
	const u16 = (i) => view(b).getUint16(i);
	const header = b.slice(16, 29), palette = [];
	const end = pngChunk("IEND", new Uint8Array());
	let count = 0, current, data = [];
	function finish() {
		if (!current) return;
		if (!data.length) invalid();
		view(header).setUint32(0, current.width);
		view(header).setUint32(4, current.height);
		add(frames, {
			...current,
			blob: new Blob([
				b.subarray(0, 8),
				pngChunk("IHDR", header),
				...palette,
				...data,
				end
			], { type: "image/png" })
		});
		data = [];
	}
	if (tag(b, 12) !== "IHDR" || u32(8) !== 13) invalid();
	let chunks = 0;
	for (let p = 33; p < b.length;) {
		const n = u32(p), name = tag(b, p + 4), q = p + 8;
		if (++chunks > 16384 || q + n + 4 > b.length) invalid();
		if (name === "acTL") count = u32(q);
		if (name === "PLTE" || name === "tRNS") {
			if (n > 768 || palette.length >= 2) invalid();
			palette.push(b.subarray(p, q + n + 4));
		}
		if (name === "fcTL") {
			if (!count || n !== 26) invalid();
			finish();
			current = {
				width: u32(q + 4),
				height: u32(q + 8),
				x: u32(q + 12),
				y: u32(q + 16),
				ms: 1e3 * u16(q + 20) / (u16(q + 22) || 100),
				replace: b[q + 25] === 0,
				dispose: b[q + 24] === 2 ? "previous" : b[q + 24] === 1 ? "clear" : "keep"
			};
		}
		if (current && name === "IDAT") data.push(b.subarray(p, q + n + 4));
		if (current && name === "fdAT") data.push(pngChunk("IDAT", b.subarray(q + 4, q + n)));
		if (name === "IEND") {
			finish();
			break;
		}
		p = q + n + 4;
	}
	if (frames.length !== count) invalid();
	return [u32(16), u32(20)];
}
function webp(b, frames) {
	const u24 = (i) => b[i] + b[i + 1] * 256 + b[i + 2] * 65536;
	const kind = tag(b, 12);
	if (kind === "VP8 ") return [view(b).getUint16(26, true) & 16383, view(b).getUint16(28, true) & 16383];
	if (kind === "VP8L") {
		const bits = view(b).getUint32(21, true);
		return [(bits & 16383) + 1, (bits >>> 14 & 16383) + 1];
	}
	if (kind !== "VP8X") invalid();
	for (let p = 30; p < b.length;) {
		const n = view(b).getUint32(p + 4, true), q = p + 8;
		if (q + n > b.length) invalid();
		if (tag(b, p) === "ANMF") {
			if (n < 24) invalid();
			const head = b.slice(0, 30);
			view(head).setUint32(4, n + 6, true);
			head[20] &= 16;
			head.set(b.subarray(q + 6, q + 12), 24);
			add(frames, {
				x: 2 * u24(q),
				y: 2 * u24(q + 3),
				width: u24(q + 6) + 1,
				height: u24(q + 9) + 1,
				ms: u24(q + 12),
				replace: !!(b[q + 15] & 2),
				dispose: b[q + 15] & 1 ? "clear" : "keep",
				blob: new Blob([head, b.subarray(q + 16, q + n)], { type: "image/webp" })
			});
		}
		p = q + n + (n & 1);
	}
	if (b[20] & 2 && !frames.length) invalid();
	return [u24(24) + 1, u24(27) + 1];
}
function splitImage(b) {
	const frames = [];
	const format = tag(b, 0, 3) === "GIF" ? "GIF" : tag(b, 0) === "RIFF" && tag(b, 8) === "WEBP" ? "WebP" : b[0] === 137 && tag(b, 1, 3) === "PNG" ? "PNG" : invalid();
	const [width, height] = {
		GIF: gif,
		PNG: png,
		WebP: webp
	}[format](b, frames);
	if (!width || !height || Math.max(width, height) > 16384 || width * height > 16 * 1024 * 1024) throw Error("图片过大，请缩小到 1600 万像素以内，单边不超过 16384 像素");
	if (frames.some((f) => !f.width || !f.height || f.x + f.width > width || f.y + f.height > height)) invalid();
	return {
		width,
		height,
		frames,
		format: format === "PNG" && frames.length ? "APNG" : format
	};
}

//#endregion
//#region src/client/animation-import.ts
const codexLengths = [
	6,
	8,
	8,
	4,
	5,
	8,
	6,
	6,
	6,
	8,
	8
];
function isCodexAtlas(width, height) {
	return width === 1536 && (height === 1872 || height === 2288);
}
function codexRowLength({ width, height, grid }) {
	if (isCodexAtlas(width, height) && grid?.columns === 8 && grid.rows === height / 208 && grid.row >= 1 && grid.row <= grid.rows) return codexLengths[grid.row - 1];
}
function canvas(width, height) {
	const element = document.createElement("canvas");
	element.width = width;
	element.height = height;
	const ctx = element.getContext("2d", { willReadFrequently: true });
	if (!ctx) throw Error("无法创建画布，请降低分辨率");
	return ctx;
}
async function withVideo(file, signal, fn) {
	const video = document.createElement("video");
	video.muted = true;
	video.playsInline = true;
	video.preload = "auto";
	const url = URL.createObjectURL(file);
	function wait(event) {
		return new Promise((resolve, reject) => {
			function done() {
				clearTimeout(timer);
				video.removeEventListener(event, success$1);
				video.removeEventListener("error", fail);
				signal.removeEventListener("abort", fail);
			}
			function success$1() {
				done();
				resolve();
			}
			function fail() {
				done();
				reject(Error("当前环境无法解码这段视频，请改用透明动图或 PNG 序列"));
			}
			const timer = setTimeout(fail, 1e4);
			video.addEventListener(event, success$1);
			video.addEventListener("error", fail);
			signal.addEventListener("abort", fail);
			if (signal.aborted) fail();
		});
	}
	try {
		const loaded = wait("loadeddata");
		video.src = url;
		await loaded;
		return await fn(video, wait);
	} finally {
		video.removeAttribute("src");
		video.load();
		URL.revokeObjectURL(url);
	}
}
async function inspectFiles(input, signal) {
	signal.throwIfAborted();
	const files = [...input].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
	if (!files.length || files.length > uploadLimits.frames) throw Error("请选择 1 个文件或 2–48 张序列帧");
	if (files.reduce((n, f) => n + f.size, 0) > 24 * 1024 * 1024) throw Error("原始文件合计不能超过 24 MiB");
	if (files.length === 1 && /\.(mp4|webm|mov)$/i.test(files[0].name)) return withVideo(files[0], signal, async (video) => {
		const { videoWidth: width$1, videoHeight: height$1, duration } = video;
		if (!width$1 || !height$1 || width$1 * height$1 > 4096 * 2160 || !Number.isFinite(duration) || duration <= 0 || duration > 12) throw Error("请选择 12 秒以内、分辨率不超过 4K 的短视频");
		return {
			files,
			format: "短视频",
			width: width$1,
			height: height$1,
			duration,
			frames: []
		};
	});
	const bytes = await files[0].arrayBuffer();
	signal.throwIfAborted();
	const { width, height, frames, format } = splitImage(new Uint8Array(bytes));
	if (files.length > 1 && frames.length) throw Error("序列帧请使用静态 PNG 或 WebP");
	if (files.length === 1 && !frames.length) {
		const codex = isCodexAtlas(width, height);
		return {
			files,
			width,
			height,
			format,
			frames,
			grid: {
				columns: codex ? 8 : width > height && width % height === 0 ? width / height : 1,
				rows: codex ? height / 208 : height > width && height % width === 0 ? height / width : 1,
				row: codex ? 1 : 0
			}
		};
	}
	if (frames.length === 1) throw Error("这张图片只有一帧，请选择动图");
	return {
		files,
		width,
		height,
		frames,
		format: files.length > 1 ? "序列帧" : format
	};
}
function validFps(fps) {
	return Number.isInteger(fps) && fps >= 1 && fps <= uploadLimits.fps;
}
function layout(source, fps) {
	if (fps !== void 0 && !validFps(fps)) throw Error("帧率请输入 1–30 的整数");
	const { grid, files, frames, duration } = source;
	const { columns, rows, row } = grid ?? {
		columns: 1,
		rows: 1,
		row: 0
	};
	const width = source.width / columns, height = source.height / rows;
	if (![
		columns,
		rows,
		row,
		width,
		height
	].every(Number.isInteger) || columns < 1 || rows < 1 || row < 0 || row > rows) throw Error("行列数须能整除图片宽高，指定行不能超出范围");
	const automatic = codexRowLength(source);
	let count = frames.length || files.length;
	if (grid && automatic) {
		count = grid.frameCount ?? automatic;
		if (!Number.isInteger(count) || count > columns) throw Error("指定行的有效帧数超出范围");
	} else if (grid) count = columns * (row ? 1 : rows);
	else if (duration) {
		if (fps === void 0) throw Error("请设置视频采样帧率");
		count = Math.round(duration * fps);
	}
	if (count < 2 || count > uploadLimits.frames) throw Error("当前共 " + count + " 帧，需 2–48 帧。" + (duration ? "请调整帧率或裁短视频。" : "请检查分格或指定一行。"));
	if (Math.min(width, height) < 16 || Math.max(width, height) > 4096 || width * height * count > 128 * 1024 * 1024) throw Error("单帧宽高需在 16–4096 像素之间，全部帧合计不超过 1.28 亿像素");
	const side = Math.min(uploadSide(count), Math.max(width, height, 64));
	return {
		width,
		height,
		count,
		side,
		columns,
		offset: Math.max(0, row - 1) * columns
	};
}
async function decode(blob, width, height, draw) {
	const image = await createImageBitmap(blob).catch(() => {
		throw Error("图片解码失败，请检查文件或改用 PNG 序列");
	});
	try {
		if (image.width !== width || image.height !== height) throw Error("帧尺寸不一致，请确保所有帧的画布相同");
		draw(image);
	} finally {
		image.close();
	}
}
async function drawPatches({ width, height, frames }, signal, draw) {
	let stage;
	const coversCanvas = (f) => f.width === width && f.height === height && !f.x && !f.y;
	try {
		for (const [i, f] of frames.entries()) {
			signal.throwIfAborted();
			const { x, y, width: w, height: h } = f;
			const next = frames[i + 1];
			const needsState = next && !(next.replace && coversCanvas(next) && next.dispose !== "previous");
			await decode(f.blob, w, h, (image) => {
				signal.throwIfAborted();
				if (coversCanvas(f) && (f.replace || !stage) && (!needsState || f.dispose !== "keep")) {
					draw(i, image);
					if (needsState && f.dispose === "clear") stage?.clearRect(0, 0, width, height);
					return;
				}
				const restore = needsState && f.dispose === "previous";
				const prior = restore && stage?.getImageData(x, y, w, h);
				stage ??= canvas(width, height);
				if (f.replace) stage.clearRect(x, y, w, h);
				stage.drawImage(image, x, y);
				draw(i, stage.canvas);
				if (prior) stage.putImageData(prior, x, y);
				else if (restore || f.dispose === "clear") stage.clearRect(x, y, w, h);
			});
		}
	} finally {
		if (stage) stage.canvas.width = 0;
	}
}
async function prepare(source, signal, maxSide = 1024, sampleFps) {
	signal.throwIfAborted();
	const { files, grid, frames, duration } = source;
	const { count, width, height, side: limit, columns, offset } = layout(source, sampleFps);
	const side = Math.min(limit, maxSide);
	const sheet = canvas(side * count, side);
	const ratio = side / Math.max(width, height);
	const w = Math.max(1, Math.round(width * ratio)), h = Math.max(1, Math.round(height * ratio));
	sheet.imageSmoothingEnabled = ratio < 1;
	sheet.imageSmoothingQuality = "high";
	let opaque = true;
	function draw(i, image, sx = 0, sy = 0) {
		signal.throwIfAborted();
		const x = i * side + Math.floor((side - w) / 2), y = Math.floor((side - h) / 2);
		sheet.drawImage(image, sx, sy, width, height, x, y, w, h);
		const data = sheet.getImageData(x, y, w, h).data;
		let visible = false;
		for (let a = 3; a < data.length; a += 4) {
			if (data[a] < 16) opaque = false;
			else visible = true;
			if (visible && !opaque) break;
		}
		if (!visible) throw Error("第 " + (i + 1) + " 帧为空，请检查分格或源文件");
	}
	let blob;
	try {
		if (grid) await decode(files[0], source.width, source.height, (image) => {
			for (let i = 0; i < count; i++) draw(i, image, (offset + i) % columns * width, Math.floor((offset + i) / columns) * height);
		});
		else if (duration) await withVideo(files[0], signal, async (video, wait) => {
			for (let i = 0; i < count; i++) {
				signal.throwIfAborted();
				if (i) {
					const ready = wait("seeked");
					video.currentTime = i * duration / count;
					await ready;
				}
				draw(i, video);
			}
		});
		else if (frames.length) await drawPatches(source, signal, draw);
		else for (const [i, file] of files.entries()) {
			signal.throwIfAborted();
			const bytes = await file.arrayBuffer();
			signal.throwIfAborted();
			const info = splitImage(new Uint8Array(bytes));
			if (info.frames.length || info.width !== width || info.height !== height) throw Error(file.name + " 需要是同尺寸的静态 PNG 或 WebP");
			await decode(file, width, height, (image) => draw(i, image));
		}
		signal.throwIfAborted();
		blob = await new Promise((resolve) => sheet.canvas.toBlob(resolve, "image/png"));
	} finally {
		sheet.canvas.width = 0;
	}
	signal.throwIfAborted();
	if (!blob || blob.size > uploadLimits.bytes) throw Error("转换后超过 8 MiB 或画布过大，请缩小分辨率或减少帧数");
	return {
		blob,
		count,
		side,
		width,
		height,
		opaque
	};
}
function playbackTiming({ frames, duration }, count, fps, originalTiming) {
	const durationsMs = Array.from({ length: count }, (_, i) => {
		if (frames.length && originalTiming) return Math.min(1e4, Math.max(33, Math.round(frames[i].ms || 100)));
		const interval = duration ? duration * 1e3 / count : 1e3 / fps;
		return Math.max(33, Math.round((i + 1) * interval) - Math.round(i * interval));
	});
	const total = durationsMs.reduce((a, b) => a + b, 0);
	return {
		durationsMs,
		total,
		fps: Math.min(30, Math.max(1, Math.round(count * 1e3 / total)))
	};
}
async function uploadBase64(blob, signal) {
	signal.throwIfAborted();
	const url = await new Promise((resolve, reject) => {
		const reader = new FileReader();
		const abort = () => reader.abort();
		reader.onabort = reader.onerror = () => reject(Error("无法读取转换后的动画"));
		reader.onload = () => resolve(String(reader.result));
		reader.onloadend = () => signal.removeEventListener("abort", abort);
		signal.addEventListener("abort", abort, { once: true });
		reader.readAsDataURL(blob);
	});
	if (!url.startsWith("data:image/png;base64,") || url.length > 22 + 4 * Math.ceil(uploadLimits.bytes / 3)) throw Error("转换后超过 8 MiB 或画布过大，请缩小分辨率或减少帧数");
	signal.throwIfAborted();
	return url.slice(22);
}

//#endregion
//#region src/client/AnimationUpload.tsx
function AnimationUpload({ busy, submit }) {
	const [expanded, setExpanded] = (0, react.useState)(false);
	const [files, choose] = (0, react.useState)([]);
	const picker = (0, react.useRef)(null);
	const [source, setSource] = (0, react.useState)();
	const [fps, setFps] = (0, react.useState)(8);
	const [maxSide, setMaxSide] = (0, react.useState)(1024);
	const [original, setOriginal] = (0, react.useState)(true);
	const [sheet, setSheet] = (0, react.useState)();
	const [error$1, setError] = (0, react.useState)("");
	const timed = !!source?.frames.length;
	const invalidRate = !!source && !(timed && original) && !validFps(fps);
	const sampleFps = source?.duration ? fps : void 0;
	const preview = (0, react.useMemo)(() => {
		if (!source || !sheet || invalidRate) return;
		return {
			...sheet,
			...playbackTiming(source, sheet.count, fps, original)
		};
	}, [
		source,
		sheet,
		invalidRate,
		fps,
		original
	]);
	function reset() {
		setError("");
		setSheet(void 0);
	}
	(0, react.useEffect)(() => {
		if (!files.length) return;
		const ctrl = new AbortController();
		inspectFiles(files, ctrl.signal).then((value) => {
			if (ctrl.signal.aborted) return;
			setFps(value.duration ? Math.min(12, Math.floor(48 / value.duration)) : 8);
			setOriginal(true);
			setMaxSide(1024);
			setSource(value);
		}).catch((e) => {
			if (!ctrl.signal.aborted) setError(e instanceof RangeError ? "图片数据不完整，请重新导出。" : e.message);
		});
		return () => ctrl.abort();
	}, [files]);
	(0, react.useEffect)(() => {
		if (!source || !expanded) return;
		const ctrl = new AbortController();
		let url;
		setError("");
		const timer = setTimeout(() => {
			prepare(source, ctrl.signal, maxSide, sampleFps).then((value) => {
				if (ctrl.signal.aborted) return;
				url = URL.createObjectURL(value.blob);
				setSheet({
					...value,
					url,
					signal: ctrl.signal
				});
			}).catch((e) => {
				if (!ctrl.signal.aborted) setError(e.message);
			});
		}, 180);
		return () => {
			clearTimeout(timer);
			ctrl.abort();
			if (url) URL.revokeObjectURL(url);
		};
	}, [
		source,
		sampleFps,
		maxSide,
		expanded
	]);
	const grid = source?.grid;
	const automatic = source && codexRowLength(source);
	return /* @__PURE__ */ react.default.createElement("details", {
		className: "wp-upload",
		onToggle: (e) => {
			setExpanded(e.currentTarget.open);
			if (!e.currentTarget.open) setSheet(void 0);
		}
	}, /* @__PURE__ */ react.default.createElement("summary", null, "上传自己的动画"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, /* @__PURE__ */ react.default.createElement("small", null, "选择 GIF、动态 WebP、APNG、PNG / WebP 图集，或多选同尺寸序列帧。也可以导入 12 秒以内的 MP4、WebM、MOV 视频。"), /* @__PURE__ */ react.default.createElement("small", null, "共 2–48 帧，文件合计不超过 24 MiB。建议使用透明背景，每帧 192–512 像素。视频支持取决于当前浏览器。"), /* @__PURE__ */ react.default.createElement("input", {
		type: "file",
		hidden: true,
		ref: picker,
		"aria-label": "选择动画文件",
		disabled: busy,
		multiple: true,
		accept: ".gif,.png,.apng,.webp,.mp4,.mov,.webm",
		onChange: (e) => {
			const selected = Array.from(e.currentTarget.files ?? []);
			if (!selected.length) return;
			reset();
			setSource(void 0);
			choose(selected);
			e.currentTarget.value = "";
		}
	}), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => picker.current?.click()
	}, files.length ? "重新选择" : "选择动画文件"), !!files.length && /* @__PURE__ */ react.default.createElement("button", {
		type: "button",
		disabled: busy,
		onClick: () => {
			reset();
			setSource(void 0);
			choose([]);
		}
	}, "清除文件"), !!files.length && /* @__PURE__ */ react.default.createElement("small", null, source && source.format + " · ", source?.files[0].name ?? files[0].name, source && files.length > 1 && " … " + source.files[files.length - 1].name + "（按文件名数字顺序）")), source && grid && /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("small", null, "整张 ", source.width, " × ", source.height, " 像素。指定行从 1 起算，填 0 播放整张（最多 48 帧）。", automatic && " 已识别 Codex 图集，自动跳过行尾预留格。"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, [
		"columns",
		"rows",
		"row"
	].map((key, i) => /* @__PURE__ */ react.default.createElement("label", { key }, [
		"列数",
		"行数",
		"指定行"
	][i], " ", /* @__PURE__ */ react.default.createElement("input", {
		type: "number",
		min: key === "row" ? 0 : 1,
		max: key === "row" ? grid.rows : key === "rows" ? source.height : source.width,
		disabled: busy,
		value: grid[key],
		onChange: (e) => {
			const next = Number(e.target.value);
			if (next === grid[key]) return;
			reset();
			setSource({
				...source,
				grid: {
					...grid,
					[key]: next,
					frameCount: void 0
				}
			});
		}
	}))), automatic && /* @__PURE__ */ react.default.createElement("label", null, "有效帧数", " ", /* @__PURE__ */ react.default.createElement("select", {
		disabled: busy,
		value: grid.frameCount ?? "",
		onChange: (e) => {
			reset();
			setSource({
				...source,
				grid: {
					...grid,
					frameCount: Number(e.target.value) || void 0
				}
			});
		}
	}, /* @__PURE__ */ react.default.createElement("option", { value: "" }, "自动（", automatic, " 帧）"), [
		2,
		3,
		4,
		5,
		6,
		7,
		8
	].map((n) => /* @__PURE__ */ react.default.createElement("option", {
		key: n,
		value: n
	}, n, " 帧")))))), source && /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("label", null, "单帧上限", " ", /* @__PURE__ */ react.default.createElement("select", {
		value: maxSide,
		disabled: busy,
		onChange: (e) => {
			reset();
			setMaxSide(Number(e.target.value));
		}
	}, /* @__PURE__ */ react.default.createElement("option", { value: 1024 }, "自动（最高 1024 像素）"), [
		512,
		256,
		192,
		128,
		64
	].map((n) => /* @__PURE__ */ react.default.createElement("option", {
		key: n,
		value: n
	}, n, " 像素")))), timed && /* @__PURE__ */ react.default.createElement("label", null, /* @__PURE__ */ react.default.createElement("input", {
		type: "checkbox",
		checked: original,
		disabled: busy,
		onChange: (e) => setOriginal(e.target.checked)
	}), "沿用原帧时长"), (!timed || !original) && /* @__PURE__ */ react.default.createElement("label", null, source.duration ? "视频采样" : "播放速度", " ", /* @__PURE__ */ react.default.createElement("input", {
		type: "number",
		min: "1",
		max: "30",
		disabled: busy,
		value: fps || "",
		onChange: (e) => {
			const next = Number(e.target.value);
			if (next !== fps) {
				if (source.duration) reset();
				setFps(next);
			}
		}
	}), " ", "帧/秒")), invalidRate || error$1 ? /* @__PURE__ */ react.default.createElement("p", { role: "alert" }, invalidRate ? "帧率请输入 1–30 的整数" : error$1) : !!files.length && !preview && /* @__PURE__ */ react.default.createElement("p", { role: "status" }, "正在本地解析动画…"), preview && /* @__PURE__ */ react.default.createElement("div", { className: "wp-stage" }, /* @__PURE__ */ react.default.createElement("div", { className: "wp-water" }, expanded && /* @__PURE__ */ react.default.createElement(Player, {
		scale: 3,
		pack: {
			id: "upload-preview",
			origin: "upload",
			original: true,
			view: "front",
			story: "",
			bubble: "",
			url: preview.url,
			frames: preview.count,
			fps: preview.fps,
			durationsMs: preview.durationsMs,
			loops: 0
		}
	})), /* @__PURE__ */ react.default.createElement("div", { className: "wp-preview" }, /* @__PURE__ */ react.default.createElement("h4", null, "本地预览"), /* @__PURE__ */ react.default.createElement("small", null, preview.count, " 帧 · 每轮 ", (preview.total / 1e3).toFixed(2), " 秒", /* @__PURE__ */ react.default.createElement("br", null), "平均 ", (1e3 * preview.count / preview.total).toFixed(1), " 帧/秒", /* @__PURE__ */ react.default.createElement("br", null), "原帧 ", preview.width, " × ", preview.height, /* @__PURE__ */ react.default.createElement("br", null), "输出 ", preview.side, " × ", preview.side, " 像素"), timed && original && source?.frames.some((f) => f.ms < 33 || f.ms > 1e4) && /* @__PURE__ */ react.default.createElement("small", null, "帧时长限制在 33 毫秒到 10 秒。未设置时长的帧按 100 毫秒播放。"), preview.opaque && /* @__PURE__ */ react.default.createElement("small", null, "未检测到透明背景。桌面会显示底色，如出现黑底，请换用透明 PNG 序列。"), /* @__PURE__ */ react.default.createElement("button", {
		className: "wp-primary",
		disabled: busy,
		onClick: () => submit(preview)
	}, "上传为候选动画"))), /* @__PURE__ */ react.default.createElement("small", null, "只上传转换后的画面和播放参数到当前 DSH。选择「保存并使用」后才会替换当前动画。")));
}

//#endregion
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

//#endregion
//#region src/client/settings-style.ts
const settingsStyle = `
.whale-settings {
  --ink:#203957; --muted:#506783; --line:#cddce8; --panel:#ffffff; --wash:#e9f4fb;
  --sea:#235b89; --grid:#bdd6e7; --on-sea:#fff;
  box-sizing:border-box; color:var(--ink); background:var(--panel); max-width:760px; margin:12px auto;
  padding:clamp(16px,4%,32px); border:1px solid var(--line); border-radius:16px;
  font:15px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  container-type:inline-size; overflow-wrap:anywhere;
}
@media (prefers-color-scheme:dark) {
  .whale-settings { --ink:#e2edf6; --muted:#afc5d6; --line:#3f556a; --panel:#1d2b39; --wash:#253c4e; --sea:#9ed4fb; --grid:#375369; --on-sea:#14354e; color-scheme:dark }
}
.whale-settings * { box-sizing:border-box }
.whale-settings h2,.whale-settings h3,.whale-settings p,.whale-settings figure { margin:0 }
.whale-settings h2 { font-size:26px; letter-spacing:-.035em; line-height:1.3 }
.whale-settings h4 { margin:0 0 4px; font-size:15px; color:var(--ink) }
.whale-settings h3 { font-size:17px; color:var(--ink) }
.whale-settings p,.whale-settings small,.whale-settings figcaption { color:var(--muted) }
.whale-settings small { font-size:13px }
.whale-settings nav { display:flex; flex-wrap:wrap; gap:4px clamp(12px,4%,32px); margin:16px 0 22px; border-bottom:1px solid var(--line) }
dialog.whale-sheet::backdrop { background:#15284952 }
dialog.whale-sheet .whale-settings { border:0; margin:0; padding:24px }
dialog.whale-sheet > button { position:absolute; right:20px; top:20px; z-index:1; width:32px; height:32px; border:0; border-radius:50%; font-size:20px; cursor:pointer; background:#e6f0fb; color:#23416b }
.whale-settings .wp-stack label.wp-row { width:100%; padding:12px; cursor:pointer; border:1px solid var(--line); border-radius:10px }
.whale-settings .wp-stack label.wp-row:has(input:checked) { background:var(--wash); border-color:var(--sea) }
.whale-settings .wp-stack input[type=radio] { width:18px; height:18px; accent-color:var(--sea) }
.whale-settings button,.whale-settings input,.whale-settings select,.whale-settings textarea { font:inherit; color:inherit }
.whale-settings button,.whale-settings select,.whale-settings input:not([type=checkbox]),.whale-settings textarea {
  max-width:100%; min-width:0; border-radius:7px; border:1px solid var(--line); background:var(--panel); padding:7px 12px
}
.whale-settings button,.whale-settings summary,.whale-settings select { cursor:pointer }
.whale-settings button:hover:not(:disabled) { border-color:var(--sea) }
.whale-settings button:disabled { opacity:.55; cursor:default }
.whale-settings :focus-visible { outline:2px solid var(--sea); outline-offset:3px }
.whale-settings nav button { padding:7px 1px 9px; border:0; border-bottom:3px solid transparent; border-radius:0; background:none; color:var(--muted) }
.whale-settings nav button[aria-pressed=true] { color:var(--sea); font-weight:650; border-color:var(--sea) }
.whale-settings .wp-primary { background:var(--sea); border-color:var(--sea); color:var(--on-sea) }
.whale-settings .wp-stage { display:grid; grid-template-columns:minmax(0,1fr) minmax(175px,1fr); border:1px solid var(--line); border-radius:12px; overflow:hidden }
.whale-settings .wp-water { display:grid; place-items:center; min-height:190px; overflow:hidden; background-color:var(--wash); background-image:radial-gradient(var(--grid) 1px,transparent 1px); background-size:12px 12px }
.whale-settings .wp-preview,.whale-settings .wp-stack { display:grid; gap:12px; align-content:center; justify-items:start }
.whale-settings .wp-preview { padding:20px }
.whale-settings .wp-confirm { width:min(25rem,calc(100% - 32px)); padding:20px; border:1px solid var(--line); border-radius:12px; background:var(--panel); color:var(--ink) }
.whale-settings .wp-confirm::backdrop { background:rgba(10,24,39,.48) }
.whale-settings .wp-confirm p { margin:8px 0 18px }
.whale-settings .wp-confirm .wp-actions { justify-content:flex-end }
.whale-settings .wp-group { margin-top:22px }
.whale-settings .wp-row { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:11px 0; border-bottom:1px solid var(--line) }
.whale-settings input[type=checkbox] { accent-color:var(--sea); width:19px; height:19px; cursor:pointer }
.whale-settings details { margin-top:14px }
.whale-settings .wp-upload { padding:12px 14px; border:1px solid var(--line); border-radius:10px; margin-bottom:16px }
.whale-settings .wp-upload input[type=number] { width:5em; padding:5px 8px }
.whale-settings .wp-upload .wp-stage { width:100% }
.whale-settings .wp-upload .wp-water { min-height:200px }
.whale-settings .wp-upload [role=alert] { color:var(--ink); border-left:3px solid #d98931; padding-left:10px }
.whale-settings summary { font-weight:600; color:var(--sea) }
.whale-settings details[open]>summary { margin-bottom:10px }
.whale-settings .wp-actions,.whale-settings .wp-refs { display:flex; flex-wrap:wrap; align-items:center; gap:10px }
.whale-settings .wp-refs figure { text-align:center; font-size:13px }
.whale-settings .wp-refs img { width:76px; height:80px; object-fit:contain }
.whale-settings .wp-field { width:100%; display:grid; gap:5px }
.whale-settings .wp-stack { max-width:560px }
.whale-settings textarea { min-height:80px; resize:vertical }
.whale-settings fieldset { min-width:0; margin:16px 0; border:1px solid var(--line); padding:14px; border-radius:9px }
.whale-settings a { color:var(--sea); text-decoration:underline; text-underline-offset:3px }
.whale-settings output:not(:empty) { display:block; margin-top:14px; padding:9px 12px; background:var(--wash); border-left:3px solid var(--sea) }
@container (max-width:430px) {
  .whale-settings .wp-stage { grid-template-columns:1fr }
  .whale-settings .wp-water { min-height:144px }
  .whale-settings .wp-preview { padding:14px }
}
`;

//#endregion
//#region src/client/Settings.tsx
function Settings({ call: call$1, macDesktop = false, inbox = emptyInbox, navigate, initial }) {
	const [packs, setPacks] = (0, react.useState)([]), [id, select] = (0, react.useState)("idle"), [p, update] = (0, react.useState)(prefs);
	const [rows, setRows] = (0, react.useState)([]), [row, setRow] = (0, react.useState)(), [spec, setSpec] = (0, react.useState)();
	const [uploaded, setUploaded] = (0, react.useState)();
	const [sessions, setSessions] = (0, react.useState)([]), [session, setSession] = (0, react.useState)("");
	const [dialogNames, setDialogNames] = (0, react.useState)(/* @__PURE__ */ new Map());
	const pages = [
		"桌面伙伴外观",
		"陪伴与提醒",
		"鲸鱼信箱",
		"动作工坊",
		"生图 API"
	];
	const [page, setPage] = (0, react.useState)(initial === "workshop" ? "动作工坊" : initial === "inbox" ? "鲸鱼信箱" : "桌面伙伴外观");
	const [demo, setDemo] = (0, react.useState)(false);
	const [showRefs, setShowRefs] = (0, react.useState)(false);
	const [scanState, setScanState] = (0, react.useState)("loading");
	const [selectedId, setSelectedId] = (0, react.useState)("");
	const [offer, setOffer] = (0, react.useState)();
	const [returnToWorkshop, setReturnToWorkshop] = (0, react.useState)(false);
	const [configState, setConfigState] = (0, react.useState)("loading");
	const configReady = configState === "ready";
	const [configAttempt, retryConfig] = (0, react.useState)(0);
	const configSelect = (0, react.useRef)(null);
	const [provider, setProvider] = (0, react.useState)("openai");
	const [makeDefault, setMakeDefault] = (0, react.useState)(true);
	const [creative, setCreative] = (0, react.useState)(""), [changeAppearance, setChangeAppearance] = (0, react.useState)(false);
	const [active, setActive] = (0, react.useState)({
		provider: "openai",
		model: "",
		baseURL: ""
	});
	const [keyHint, setKeyHint] = (0, react.useState)("");
	const [profiles, setProfiles] = (0, react.useState)({});
	const [models, setModels] = (0, react.useState)([]);
	const preset = imageProviders[provider];
	const [key, setKey] = (0, react.useState)(""), [url, setUrl] = (0, react.useState)(""), [model, setModel] = (0, react.useState)(""), [configured, setConfigured] = (0, react.useState)(false), [msg, status] = (0, react.useState)(""), [busy, setBusy] = (0, react.useState)(false), [version, bump] = (0, react.useState)(0);
	(0, react.useEffect)(() => {
		const ctrl = new AbortController();
		call$1("catalog", void 0, ctrl.signal).then((list) => {
			if (!ctrl.signal.aborted) setPacks(list.filter((entry) => !entry.id.startsWith("custom_plugin:trial:")));
		}).catch(() => {
			if (!ctrl.signal.aborted) status("无法读取动作图鉴，请重新加载。");
		});
		return () => ctrl.abort();
	}, [call$1, version]);
	(0, react.useEffect)(() => {
		if (page !== "动作工坊") return;
		const ctrl = new AbortController();
		setScanState("loading");
		call$1("extensions" + (session ? "?session=" + encodeURIComponent(session) : ""), void 0, ctrl.signal).then((scan) => {
			if (ctrl.signal.aborted) return;
			setSessions(scan.sessions ?? []);
			setDialogNames(new Map((scan.dialogs ?? []).map((d, i) => {
				const date = d.createdAt && new Date(d.createdAt).toLocaleString("zh-CN", {
					month: "numeric",
					day: "numeric",
					hour: "2-digit",
					minute: "2-digit"
				});
				return [d.id, [
					"对话 " + (i + 1),
					d.project,
					date
				].filter(Boolean).join(" · ")];
			})));
			setRows(scan.extensions);
			setConfigured(scan.imagesEditConfigured === true);
			setScanState("ready");
		}).catch(() => {
			if (!ctrl.signal.aborted) setScanState("error");
		});
		return () => ctrl.abort();
	}, [
		call$1,
		version,
		session,
		page
	]);
	(0, react.useEffect)(() => {
		const sync = () => update(prefs());
		window.addEventListener("whale-pet-preferences", sync);
		return () => window.removeEventListener("whale-pet-preferences", sync);
	}, []);
	(0, react.useEffect)(() => {
		const ctrl = new AbortController();
		if (page !== "生图 API" || configReady) return;
		setConfigState("loading");
		call$1("image-config", void 0, ctrl.signal).then((c) => {
			if (!ctrl.signal.aborted) {
				setConfigState("ready");
				setConfigured(!!c.configured);
				setProfiles(c.profiles ?? {});
				setKeyHint(c.keyHint);
				setActive({
					provider: c.provider,
					model: c.model,
					baseURL: c.baseURL
				});
				setProvider(c.provider);
				setUrl(c.baseURL);
				setModel(c.model);
			}
		}).catch(() => {
			if (!ctrl.signal.aborted) setConfigState("error");
		});
		return () => ctrl.abort();
	}, [
		call$1,
		configAttempt,
		page,
		configReady
	]);
	function openConfig() {
		setReturnToWorkshop(true);
		setPage("生图 API");
	}
	(0, react.useEffect)(() => {
		if (page === "生图 API" && returnToWorkshop) configSelect.current?.focus();
	}, [
		page,
		returnToWorkshop,
		configReady
	]);
	const invocation = (skill) => "请用 " + workshopSkill + " 为 " + skill + " 制作桌面伙伴动画。";
	async function copyInvocation(skill) {
		try {
			await navigator.clipboard.writeText(invocation(skill));
			status("已复制，可粘贴到 DSH 对话中");
		} catch {
			status(invocation(skill));
		}
	}
	async function preview(id$1) {
		status("正在等待鲸鱼显示第一帧…");
		return (await call$1("action", {
			op: "preview",
			id: id$1
		})).message ?? "未收到试播确认";
	}
	const running = (0, react.useRef)(false);
	async function runExclusive(fn) {
		if (running.current) return;
		running.current = true;
		setBusy(true);
		try {
			await fn();
		} finally {
			running.current = false;
			setBusy(false);
		}
	}
	function run(fn) {
		return runExclusive(async () => {
			status("处理中…");
			try {
				const message = await fn();
				status(typeof message === "string" ? message : "已完成");
			} catch (error$1) {
				status(error$1 instanceof Error ? error$1.message : "操作失败，请检查生图配置或动效包。");
			}
		});
	}
	const pack = packs.find((v) => v.id === id) ?? packs.find((v) => v.id === "idle");
	const selected = rows.find((r) => r.id === selectedId) ?? rows[0];
	const changePrefs = (patch) => {
		const value = {
			...prefs(),
			...patch
		};
		setPrefs(value);
		update(value);
	};
	function clearDraft() {
		setOffer(void 0);
		setRow(void 0);
		setSpec(void 0);
		setUploaded(void 0);
	}
	return /* @__PURE__ */ react.default.createElement("section", { className: "whale-settings" }, /* @__PURE__ */ react.default.createElement("style", null, settingsStyle), /* @__PURE__ */ react.default.createElement("h2", null, "鲸鱼娘桌面伙伴"), /* @__PURE__ */ react.default.createElement("nav", { "aria-label": "桌面伙伴设置" }, pages.map((name) => /* @__PURE__ */ react.default.createElement("button", {
		key: name,
		"aria-pressed": name === page,
		onClick: () => {
			setOffer(void 0);
			setPage(name);
			setReturnToWorkshop(false);
			if (!busy) status("");
		}
	}, name, name === "鲸鱼信箱" && inbox.pending.length > 0 ? " · " + inbox.pending.length : ""))), page === "鲸鱼信箱" && navigate && /* @__PURE__ */ react.default.createElement(Mailbox, {
		inbox,
		navigate
	}), page === "陪伴与提醒" && /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, /* @__PURE__ */ react.default.createElement("h3", null, "什么时候叫我"), [
		[
			"focus",
			"专注模式",
			"只提示审批、回复和最终失败或受阻。"
		],
		[
			"all",
			"日常陪伴",
			"显示进度、结果和待处理事项。"
		],
		[
			"off",
			"只看角色",
			"不显示气泡和信封，仍可从鲸鱼信箱查看。"
		]
	].map(([mode, label, help]) => /* @__PURE__ */ react.default.createElement("label", {
		key: mode,
		className: "wp-row"
	}, /* @__PURE__ */ react.default.createElement("span", null, label, /* @__PURE__ */ react.default.createElement("br", null), /* @__PURE__ */ react.default.createElement("small", null, help)), /* @__PURE__ */ react.default.createElement("input", {
		type: "radio",
		name: "whale-mode",
		checked: (!p.bubbles ? "off" : p.focus ? "focus" : "all") === mode,
		onChange: () => changePrefs({
			bubbles: mode !== "off",
			focus: mode === "focus"
		})
	}))), /* @__PURE__ */ react.default.createElement("button", { onClick: () => changePrefs({ quietUntil: quiet(p) ? 0 : Date.now() + 18e5 }) }, quiet(p) ? "结束休息" : "安静 30 分钟"), /* @__PURE__ */ react.default.createElement("small", null, "休息期间暂停气泡、角标与音效，结束时恢复原设置。"), /* @__PURE__ */ react.default.createElement("button", { onClick: () => changePrefs({ dock: p.dock ? "" : "right" }) }, p.dock ? "恢复显示" : "收在屏幕右侧")), page === "桌面伙伴外观" && /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("div", { className: "wp-stage" }, /* @__PURE__ */ react.default.createElement("div", { className: "wp-water" }, pack && /* @__PURE__ */ react.default.createElement(ActionPreview, {
		key: pack.id,
		pack,
		idle: packs.find((v) => v.id === "idle"),
		scale: p.scale
	})), /* @__PURE__ */ react.default.createElement("div", { className: "wp-preview" }, /* @__PURE__ */ react.default.createElement("h3", null, "动作预览"), /* @__PURE__ */ react.default.createElement("select", {
		disabled: !packs.length,
		"aria-label": "预览动作",
		value: pack?.id ?? id,
		onChange: (e) => select(e.target.value)
	}, packs.map((v) => /* @__PURE__ */ react.default.createElement("option", {
		key: v.id,
		value: v.id
	}, v.bubble))), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy || !pack,
		className: "wp-primary",
		onClick: () => run(() => preview(pack?.id))
	}, "在桌面伙伴播放"))), /* @__PURE__ */ react.default.createElement("div", { className: "wp-group" }, /* @__PURE__ */ react.default.createElement("label", { className: "wp-row" }, "桌面伙伴大小", /* @__PURE__ */ react.default.createElement("select", {
		value: p.scale,
		onChange: (e) => {
			const size = petSizes.find(({ scale }) => String(scale) === e.target.value);
			if (size) changePrefs({ scale: size.scale });
		}
	}, petSizes.map(({ scale, label }) => /* @__PURE__ */ react.default.createElement("option", {
		key: scale,
		value: scale
	}, label)))), ["bubbles", "sound"].map((k) => /* @__PURE__ */ react.default.createElement("label", {
		key: k,
		className: "wp-row"
	}, k === "bubbles" ? "工作提醒气泡" : "互动音效", /* @__PURE__ */ react.default.createElement("input", {
		type: "checkbox",
		checked: p[k],
		onChange: (e) => changePrefs({ [k]: e.target.checked })
	})))), /* @__PURE__ */ react.default.createElement("div", { className: "wp-group" }, /* @__PURE__ */ react.default.createElement("p", null, "点人物摸头，拖到屏幕边缘收起。点信封查看等你处理的会话。内置动作无需生图账户。"), /* @__PURE__ */ react.default.createElement("button", { onClick: () => {
		setDemo(!demo);
		if (!demo) select("wait_approval");
	} }, demo ? "收起演示" : "体验一次提醒"), demo && /* @__PURE__ */ react.default.createElement("div", {
		className: "wp-row",
		role: "status"
	}, /* @__PURE__ */ react.default.createElement(Signal, { approval: true }), "模拟审批 · 不会操作真实会话", /* @__PURE__ */ react.default.createElement("button", { onClick: () => setDemo(false) }, "模拟处理")), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => run(async () => {
			changePrefs({ dock: "" });
			await call$1("action", { op: "reset-position" });
			return (await call$1("action", { op: macDesktop ? "reopen-mac-pet" : "companion" }))?.status === "fullscreen" ? "已移回主屏，退出全屏后显示。" : "已显示并移回主屏";
		})
	}, "显示并移回主屏"), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => run(async () => {
			if (macDesktop) {
				const result = await call$1("action", { op: "reopen-mac-pet" });
				if (result.status === "fullscreen") return "桌面伙伴已就绪，退出全屏后显示。";
				return result.status === "already-open" ? "桌面伙伴已经开着了" : "桌面伙伴已重新打开";
			}
			if ((await call$1("action", { op: "companion" })).status === "fullscreen") return "桌面伙伴已就绪，退出全屏后显示。";
			return "已打开桌面伙伴";
		})
	}, "打开桌面伙伴"))), page === "动作工坊" && /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, /* @__PURE__ */ react.default.createElement("h3", null, "选择 Skill 动画"), sessions.length > 1 && /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "在哪个对话里使用 Skill？", /* @__PURE__ */ react.default.createElement("select", {
		value: session,
		disabled: busy,
		onChange: (e) => {
			setSession(e.target.value);
			clearDraft();
			setRows([]);
			setSelectedId("");
		}
	}, /* @__PURE__ */ react.default.createElement("option", { value: "" }, "请选择对话"), sessions.map((v, i) => /* @__PURE__ */ react.default.createElement("option", {
		key: v,
		value: v
	}, dialogNames.get(v) ?? "对话 " + (i + 1))))), scanState === "loading" ? /* @__PURE__ */ react.default.createElement("p", null, "正在读取可用 Skill…") : scanState === "error" ? /* @__PURE__ */ react.default.createElement("div", { role: "status" }, "暂时无法读取 Skill 列表。", /* @__PURE__ */ react.default.createElement("button", { onClick: () => bump((v) => v + 1) }, "重新读取 Skill")) : !selected ? /* @__PURE__ */ react.default.createElement("p", null, sessions.length > 1 && !session ? "不同对话可用的 Skill 可能不同。选择对话后，就能看到其中的 Skill。同名 Skill 共用一套动画。" : "这里还没有可设置动画的 Skill。安装 Skill 后，重新打开动作工坊即可查看。") : /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "选择 Skill", /* @__PURE__ */ react.default.createElement("select", {
		value: selected.id,
		disabled: busy,
		onChange: (e) => {
			setSelectedId(e.target.value);
			clearDraft();
		}
	}, rows.map((r) => /* @__PURE__ */ react.default.createElement("option", {
		key: r.id,
		value: r.id
	}, r.name)))), /* @__PURE__ */ react.default.createElement("p", null, selected.description), /* @__PURE__ */ react.default.createElement("small", null, "将指令粘贴到 DSH 对话，优先用对话中的生图能力制作。"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("button", {
		className: "wp-primary",
		onClick: () => copyInvocation(selected.name)
	}, "复制对话指令"), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => run(async () => {
			setOffer(void 0);
			const draft = await call$1("action", {
				op: "propose",
				session,
				id: selected.id
			});
			setRow(selected);
			setCreative("");
			setChangeAppearance(false);
			setSpec(draft);
			return "";
		})
	}, "手动制作"), selected.existingAction && /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => run(async () => {
			return preview(selected.existingAction);
		})
	}, "播放已有动作")))), scanState === "ready" && selected && /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement(AnimationUpload, {
		key: selected.id,
		busy,
		submit: ({ blob, signal, fps, durationsMs }) => run(async () => {
			let png_base64;
			try {
				png_base64 = await uploadBase64(blob, signal);
			} catch (error$1) {
				if (signal.aborted) return "";
				throw error$1;
			}
			if (signal.aborted) return "";
			setUploaded((await call$1("action", {
				op: "upload-animation",
				session,
				id: selected.id,
				fps,
				durationsMs,
				png_base64
			})).token);
			bump((n) => n + 1);
			return "已上传，请在「待保存的新动画」中确认。";
		})
	}), /* @__PURE__ */ react.default.createElement(VersionReview, {
		key: [
			session,
			selected.id,
			version
		].join("/"),
		preferred: uploaded,
		busy,
		runExclusive,
		call: call$1,
		session,
		id: selected.id,
		changed: (message) => {
			setUploaded(void 0);
			status(message ?? "");
			bump((n) => n + 1);
		}
	})), scanState === "ready" && spec && row && selected?.id === row.id && /* @__PURE__ */ react.default.createElement("fieldset", null, /* @__PURE__ */ react.default.createElement("legend", null, row.name, " 的动作"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "分镜", /* @__PURE__ */ react.default.createElement("textarea", {
		value: spec.story,
		disabled: busy,
		onChange: (e) => {
			setOffer(void 0);
			setSpec({
				...spec,
				story: e.target.value
			});
		}
	})), /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "补充创作要求", /* @__PURE__ */ react.default.createElement("textarea", {
		value: creative,
		disabled: busy,
		onChange: (e) => {
			setOffer(void 0);
			setCreative(e.target.value);
		}
	})), /* @__PURE__ */ react.default.createElement("label", null, /* @__PURE__ */ react.default.createElement("input", {
		type: "checkbox",
		checked: changeAppearance,
		disabled: busy,
		onChange: (e) => {
			setOffer(void 0);
			setChangeAppearance(e.target.checked);
		}
	}), "按创作要求更改外观或画风"), offer ? /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("p", null, "将角色朝向图、像素母版和上述分镜发送至 ", offer.service, "（", offer.host, "），使用 ", offer.model, "，服务商可能计费。"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => setOffer(void 0)
	}, "保留分镜"), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy || !spec.story.trim(),
		onClick: () => run(async () => {
			setOffer(void 0);
			const response = await call$1("action", {
				op: "build-api",
				session,
				spec,
				skill_name: row.name,
				user_prompt: creative || void 0,
				appearance_override: changeAppearance,
				destination: offer
			});
			bump((n) => n + 1);
			return response.result === row.id ? "新动作已生成" : response.result;
		})
	}, "仅本次使用 API"))) : configured ? /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy || !spec.story.trim(),
		onClick: () => run(async () => {
			const c = await call$1("image-config");
			if (!c.configured || !c.destination) return "请检查生图配置后重试";
			setOffer(c.destination);
			return "";
		})
	}, "使用备用生图 API…") : /* @__PURE__ */ react.default.createElement("button", { onClick: openConfig }, "配置生图 API"))), /* @__PURE__ */ react.default.createElement("details", null, /* @__PURE__ */ react.default.createElement("summary", null, "在 DSH 对话中制作"), /* @__PURE__ */ react.default.createElement("p", null, "把目标 Skill 的调用语句粘贴到对话。找不到工坊时，请启用桌面伙伴插件并打开新会话。"), /* @__PURE__ */ react.default.createElement("button", { onClick: () => copyInvocation(selected?.name ?? "code-review") }, "复制示例")), /* @__PURE__ */ react.default.createElement("details", {
		open: showRefs,
		onToggle: (e) => setShowRefs(e.currentTarget.open)
	}, /* @__PURE__ */ react.default.createElement("summary", null, "角色参考图"), showRefs && /* @__PURE__ */ react.default.createElement("div", { className: "wp-refs" }, [
		"ref_front",
		"ref_side",
		"ref_back",
		"whale_pixel_master"
	].map((n, i) => /* @__PURE__ */ react.default.createElement("figure", { key: n }, /* @__PURE__ */ react.default.createElement("img", {
		src: "api/whale-pet/anchor?id=" + n,
		alt: "",
		style: { imageRendering: i === 3 ? "pixelated" : "auto" }
	}), /* @__PURE__ */ react.default.createElement("figcaption", null, [
		"正面",
		"侧面",
		"背面",
		"像素母版"
	][i])))))), page === "生图 API" && /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, /* @__PURE__ */ react.default.createElement("h3", null, configReady && configured ? "当前服务 · " + imageProviders[active.provider].name : "连接生图服务"), /* @__PURE__ */ react.default.createElement("p", null, "生成新动作时由所选服务商计费。导入 PNG 可直接使用。"), configState === "loading" ? /* @__PURE__ */ react.default.createElement("p", null, "正在读取服务配置…") : configState === "error" ? /* @__PURE__ */ react.default.createElement("button", { onClick: () => retryConfig((n) => n + 1) }, "重新读取配置") : /* @__PURE__ */ react.default.createElement(react.default.Fragment, null, /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "服务商", /* @__PURE__ */ react.default.createElement("select", {
		ref: configSelect,
		disabled: busy,
		value: provider,
		onChange: (e) => {
			const next = e.target.value;
			setProvider(next);
			setKey("");
			setModels([]);
			setModel(profiles[next]?.model || (next === active.provider ? active.model : imageProviders[next].model));
			setUrl(profiles[next]?.baseURL ?? (next === active.provider ? active.baseURL : ""));
		}
	}, Object.entries(imageProviders).map(([v, item]) => /* @__PURE__ */ react.default.createElement("option", {
		key: v,
		value: v
	}, item.name)))), /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "API Key", /* @__PURE__ */ react.default.createElement("input", {
		type: "password",
		disabled: busy,
		value: key,
		onChange: (e) => {
			setKey(e.target.value);
			setModels([]);
		},
		autoComplete: "off",
		placeholder: profiles[provider]?.baseURL === url && profiles[provider]?.keyHint || (configured && active.provider === provider && active.baseURL === url ? keyHint || "已配置，留空可沿用" : "粘贴服务商密钥")
	})), /* @__PURE__ */ react.default.createElement("div", { className: "wp-actions" }, /* @__PURE__ */ react.default.createElement("a", {
		href: preset.keys,
		target: "_blank",
		rel: "noreferrer"
	}, "获取 API Key"), /* @__PURE__ */ react.default.createElement("a", {
		href: preset.docs,
		target: "_blank",
		rel: "noreferrer"
	}, "官方调用文档")), /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => run(async () => {
			setModels([]);
			const hostConfig = await call$1("image-config");
			if (hostConfig.canListModels !== true && typeof hostConfig.keyHint !== "string") return "当前 DSH 宿主仍在使用旧版插件。请完全退出并重新打开 DSH，再填写密钥获取模型。";
			const answer = await call$1("action", {
				op: "list-models",
				provider,
				key,
				baseURL: url
			});
			setModels(answer.models);
			return answer.models.length ? "请选择支持参考图生图的模型。" : "服务未列出模型，可手动填写模型 ID。";
		})
	}, "获取可用模型"), models.length > 0 && /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "可用模型", /* @__PURE__ */ react.default.createElement("select", {
		disabled: busy,
		value: models.includes(model) ? model : "",
		onChange: (e) => setModel(e.target.value)
	}, /* @__PURE__ */ react.default.createElement("option", {
		value: "",
		disabled: true
	}, "选择模型"), models.map((id$1) => /* @__PURE__ */ react.default.createElement("option", {
		key: id$1,
		value: id$1
	}, id$1)))), /* @__PURE__ */ react.default.createElement("details", { key: provider }, /* @__PURE__ */ react.default.createElement("summary", null, "高级选项"), /* @__PURE__ */ react.default.createElement("div", { className: "wp-stack" }, /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "图像模型", /* @__PURE__ */ react.default.createElement("input", {
		disabled: busy,
		value: model,
		placeholder: preset.model,
		onChange: (e) => setModel(e.target.value)
	})), provider === "openai" && /* @__PURE__ */ react.default.createElement("label", { className: "wp-field" }, "兼容 API 地址", /* @__PURE__ */ react.default.createElement("input", {
		disabled: busy,
		value: url,
		placeholder: "默认使用 OpenAI 官方地址",
		onChange: (e) => {
			setUrl(e.target.value);
			setModels([]);
		}
	})), /* @__PURE__ */ react.default.createElement("small", null, "长期使用可在启动 DSH 前设置 ", preset.env, " 和 WHALE_PET_IMAGE_PROVIDER=", provider, "。"))), provider !== active.provider && /* @__PURE__ */ react.default.createElement("label", null, /* @__PURE__ */ react.default.createElement("input", {
		type: "checkbox",
		checked: makeDefault,
		onChange: (e) => setMakeDefault(e.target.checked)
	}), "设为默认生图厂商"), /* @__PURE__ */ react.default.createElement("small", null, "保存后，DSH 本地凭据库会分别记住每个服务商的密钥。"), /* @__PURE__ */ react.default.createElement("button", {
		className: "wp-primary",
		disabled: busy,
		onClick: () => run(async () => {
			if (!(await call$1("image-config")).profiles) return "当前宿主尚未支持长期保存。请重启 DSH 后重新保存。";
			const saved = await call$1("action", {
				op: "config",
				provider,
				key,
				model,
				baseURL: url,
				...!makeDefault && provider !== active.provider && { activate: false }
			});
			setProfiles(saved.profiles);
			setUrl(saved.baseURL);
			setKey("");
			if (makeDefault || provider === active.provider) {
				setActive({
					provider,
					model,
					baseURL: saved.baseURL
				});
				setKeyHint(saved.keyHint);
				setConfigured(true);
			}
			if (returnToWorkshop) {
				setPage("动作工坊");
				setReturnToWorkshop(false);
			}
			return "生图配置已保存";
		})
	}, "保存生图配置"), profiles[provider] && /* @__PURE__ */ react.default.createElement("button", {
		disabled: busy,
		onClick: () => {
			if (!window.confirm("移除" + preset.name + "已保存的密钥、地址和模型？")) return;
			run(async () => {
				await call$1("action", {
					op: "forget-image-config",
					provider
				});
				setKey("");
				setModels([]);
				setProfiles({});
				setKeyHint("");
				setConfigState("loading");
				retryConfig((n) => n + 1);
				return "已移除该服务商的本地配置。启动环境中的密钥仍可使用。";
			});
		}
	}, "移除已保存配置"))), /* @__PURE__ */ react.default.createElement("output", { "aria-live": "polite" }, msg));
}

//#endregion
//#region src/client/dsh-client-adapter.ts
const call = async (path, data, signal) => {
	const carrier = globalThis.__DSH_TRANSPORT__;
	const response = await (carrier?.fetch?.bind(carrier) ?? fetch)(new URL("api/whale-pet/" + path, document.baseURI), {
		method: data ? "POST" : "GET",
		headers: data ? { "Content-Type": "application/json" } : void 0,
		body: data ? JSON.stringify(data) : void 0,
		cache: "no-store",
		signal
	});
	if (!response.ok) {
		const detail = await response.json().catch(() => ({}));
		throw Error(detail.error || "Host " + response.status);
	}
	return response.json();
};
const reportTrial = (id, failed) => {
	call("action", {
		op: "trial-result",
		id,
		result: failed ? "failed" : "web"
	}).catch(console.warn);
};
const wake = () => {
	call("action", { op: "wake" }).catch(console.warn);
};
function isDesktopClient() {
	return "__DSH_HOST_PATHS__" in window || /Electron\//.test(navigator.userAgent);
}
async function navigateMail(workspace, request, open) {
	const result = await call("action", {
		op: "resolve-mail",
		...request
	});
	if (result.ignored) return;
	if (result.expired) throw Error("这件事已处理，请刷新信箱。");
	if (result.panel) {
		open(result.panel);
		return;
	}
	if (!result.session || !workspace?.openSession) throw Error("当前会话不可用，请在 DSH 会话列表查看。");
	await workspace.openSession(result.session);
	window.focus();
}
function Overlay({ bridge }) {
	const [inbox, setInbox] = (0, react.useState)(emptyInbox);
	const [error$1, setError] = (0, react.useState)("");
	const [packs, setPacks] = (0, react.useState)([]), [closed, setClosed] = (0, react.useState)(false), [external, setExternal] = (0, react.useState)(false), [windowsMode, setWindowsMode] = (0, react.useState)(null), [focused, setFocused] = (0, react.useState)(() => document.hasFocus()), [hostFullscreen, setHostFullscreen] = (0, react.useState)(() => document.documentElement.dataset.fullscreen === "true"), [trial, setTrial] = (0, react.useState)(), [action, setAction] = (0, react.useState)("idle"), [notice, setNotice] = (0, react.useState)(null);
	(0, react.useEffect)(() => {
		const ctrl = new AbortController();
		const claims = /* @__PURE__ */ new Map();
		let timer, after = -1, offline = false, last = "";
		const desktop = isDesktopClient();
		const sync = (ev) => {
			if (!ev.detail?.remote) call("action", {
				op: "preferences",
				value: prefs()
			}, ctrl.signal).catch(console.warn);
		};
		const fullscreen = new MutationObserver(() => setHostFullscreen(document.documentElement.dataset.fullscreen === "true"));
		const focus = () => setFocused(document.hasFocus());
		window.addEventListener("whale-pet-preferences", sync);
		if (desktop) {
			window.addEventListener("focus", focus);
			window.addEventListener("blur", focus);
			fullscreen.observe(document.documentElement, {
				attributes: true,
				attributeFilter: ["data-fullscreen"]
			});
		}
		async function poll() {
			try {
				const update = await call("state?after=" + after, void 0, ctrl.signal);
				if (ctrl.signal.aborted) return;
				if (last !== update.catalog || after === -1) {
					const catalog = await call("catalog", void 0, ctrl.signal);
					if (ctrl.signal.aborted) return;
					setPacks(catalog);
					last = update.catalog;
				}
				setClosed(!!update.petClosed);
				if (desktop) {
					setExternal(!!update.desktopReady);
					setWindowsMode(update.windowsNative ? update.windowsFullscreen ? "fullscreen" : "window" : null);
				}
				if (update.preferences) setPrefs(update.preferences, true);
				else if (after === -1) await call("action", {
					op: "preferences",
					value: prefs()
				}, ctrl.signal);
				if (ctrl.signal.aborted) return;
				setTrial(update.trial);
				setAction(update.action);
				if (offline || after !== update.revision) {
					setNotice(update.notice ?? null);
					setInbox(update.inbox ?? emptyInbox);
					bridge.update(update.inbox ?? emptyInbox);
				}
				offline = false;
				after = update.revision;
				if (update.uiRequest && !claims.has(update.uiRequest)) {
					const token = update.uiRequest;
					claims.set(token, setTimeout(() => {
						claims.delete(token);
						if (!ctrl.signal.aborted) bridge.claim(token).catch((e) => setError(e.message));
					}, desktop ? 0 : document.hasFocus() ? 180 : 500));
				}
				if (!ctrl.signal.aborted) poll();
			} catch {
				if (!ctrl.signal.aborted) {
					if (!offline) {
						offline = true;
						setInbox((old) => ({
							...old,
							offline: true
						}));
						bridge.update({
							...emptyInbox,
							offline: true
						});
					}
					timer = setTimeout(poll, 1600);
				}
			}
		}
		poll();
		return () => {
			fullscreen.disconnect();
			window.removeEventListener("focus", focus);
			window.removeEventListener("blur", focus);
			window.removeEventListener("whale-pet-preferences", sync);
			ctrl.abort();
			claims.forEach((id) => clearTimeout(id));
			clearTimeout(timer);
		};
	}, []);
	const banner = error$1 ? react.default.createElement("button", {
		style: {
			position: "fixed",
			bottom: 25,
			right: 15,
			zIndex: 2147482001,
			pointerEvents: "auto"
		},
		onClick: () => setError("")
	}, error$1 + " ×") : null;
	if (closed) return banner;
	if (external && !(hostFullscreen && (windowsMode === null || windowsMode === "fullscreen" && focused))) return banner;
	return react.default.createElement(react.default.Fragment, null, banner, react.default.createElement(Pet, {
		packs,
		action,
		trial,
		reportTrial,
		inbox,
		navigate: bridge.navigate,
		notice,
		onWake: wake,
		onClose: () => call("action", { op: "close-pet" }),
		onDismiss: (id) => call("action", {
			op: "dismiss-notice",
			id
		})
	}));
}
const inject = ["slots", "uiWorkspace"];
function apply(ctx) {
	let current = emptyInbox;
	const listeners = /* @__PURE__ */ new Set();
	let show;
	const panel = (value) => {
		window.focus();
		show?.(value);
	};
	const bridge = {
		update(v) {
			current = v;
			listeners.forEach((fn) => fn());
		},
		navigate: async (id) => {
			if ([
				"settings",
				"workshop",
				"inbox"
			].includes(id)) return panel(id);
			await navigateMail(ctx.uiWorkspace, { id }, panel);
		},
		claim: (token) => navigateMail(ctx.uiWorkspace, { token }, panel)
	};
	function Section({ close, initial }) {
		const inbox = react.default.useSyncExternalStore((fn) => {
			listeners.add(fn);
			return () => listeners.delete(fn);
		}, () => current);
		return react.default.createElement(Settings, {
			call,
			initial,
			inbox,
			navigate: async (id) => {
				await bridge.navigate(id);
				close?.();
			},
			macDesktop: isDesktopClient() && /Mac/i.test(navigator.platform)
		});
	}
	function Surface() {
		const [page, setPage] = (0, react.useState)("");
		const ref = react.default.useRef(null);
		(0, react.useEffect)(() => {
			show = setPage;
			return () => {
				show = void 0;
			};
		}, []);
		(0, react.useEffect)(() => {
			if (page) ref.current?.showModal();
		}, [page]);
		const close = () => setPage("");
		return react.default.createElement(react.default.Fragment, null, react.default.createElement(Overlay, { bridge }), page && react.default.createElement("dialog", {
			ref,
			onClose: close,
			"aria-label": "桌宠设置",
			className: "whale-sheet",
			style: {
				width: "min(640px,90vw)",
				maxHeight: "85vh",
				overflow: "auto",
				padding: 0,
				border: "none",
				borderRadius: 16,
				background: "Canvas",
				color: "CanvasText"
			}
		}, react.default.createElement("button", {
			onClick: close,
			style: { float: "right" },
			"aria-label": "关闭设置"
		}, "×"), react.default.createElement(Section, {
			close,
			initial: page,
			key: page
		})));
	}
	ctx.slots.inject("shell.overlay", () => ctx.slots.register({
		name: "shell.overlay",
		id: "whale-pet"
	}, Surface));
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "whale-pet",
		order: 65,
		label: () => "鲸鱼娘桌面伙伴"
	}, Section));
}

//#endregion
exports.apply = apply;
exports.inject = inject;
exports.navigateMail = navigateMail;
return module.exports;}});