/* 本地服务器：提供项目文件夹于 http://127.0.0.1:8787/（PORT 可改），并把学习记录写入 data/study-log.json。
   node server.js [--no-open] */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const ROOT = __dirname;
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 8787;
const HOME_PAGE = "/语言学习.html";
const LOG_FILE = path.join(ROOT, "data", "study-log.json");

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8"
};

/* 允许直接双击打开的 file:// 页面同步累计记录（跨来源请求带 CORS 头） */
function sendJson(res, status, obj) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
    });
    res.end(JSON.stringify(obj));
}

/* data/study-log.json 分来源保存累计快照：origins.http（本地服务页面）与 origins.file（file:// 页面同步）；
   totals / daily 为两者合并，同一来源重复同步只替换自身快照。 */
function emptyOrigin() {
    return { updatedAt: "", totals: {}, daily: {} };
}

function emptyLog() {
    return { version: 1, updatedAt: "", active: null, sessions: [], origins: { http: emptyOrigin(), file: emptyOrigin() }, totals: {}, daily: {} };
}

function readLog() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(LOG_FILE, "utf8")); } catch (e) { }
    if (!d || typeof d !== "object") return emptyLog();
    const base = emptyLog();
    const doc = Object.assign(base, d);
    doc.sessions = Array.isArray(doc.sessions) ? doc.sessions : [];
    if (!doc.origins || typeof doc.origins !== "object") {
        // 缺 origins 字段时，顶层 totals/daily 视为 http 快照并迁入 origins.http
        doc.origins = {
            http: { updatedAt: doc.updatedAt || "", totals: d.totals || {}, daily: d.daily || {} },
            file: emptyOrigin()
        };
    }
    if (!doc.origins.http) doc.origins.http = emptyOrigin();
    if (!doc.origins.file) doc.origins.file = emptyOrigin();
    return doc;
}

function writeLog(doc) {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    const tmp = LOG_FILE + ".tmp";
    // 先写临时文件再重命名，避免写入中断损坏记录
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), "utf8");
    fs.renameSync(tmp, LOG_FILE);
}

function cleanState(state) {
    const s = state && typeof state === "object" ? state : {};
    return {
        totals: s.totals && typeof s.totals === "object" ? s.totals : {},
        daily: s.daily && typeof s.daily === "object" ? s.daily : {}
    };
}

/* totals / daily = http 快照 + file 快照（按分项、按天相加；lastMs/lastAt 取最近的一次） */
function mergeOrigins(doc) {
    const h = doc.origins.http || emptyOrigin();
    const f = doc.origins.file || emptyOrigin();
    const totals = {};
    const ids = {};
    [h.totals || {}, f.totals || {}].forEach(function (t) { Object.keys(t).forEach(function (id) { ids[id] = 1; }); });
    Object.keys(ids).forEach(function (id) {
        const a = (h.totals || {})[id] || {};
        const b = (f.totals || {})[id] || {};
        const last = (Number(b.lastAt) || 0) > (Number(a.lastAt) || 0) ? b : a;
        totals[id] = {
            totalMs: (Number(a.totalMs) || 0) + (Number(b.totalMs) || 0),
            lastMs: Number(last.lastMs) || 0,
            lastAt: Number(last.lastAt) || 0
        };
    });
    const daily = {};
    [h.daily || {}, f.daily || {}].forEach(function (d) {
        Object.keys(d).forEach(function (day) {
            const row = daily[day] || (daily[day] = {});
            Object.keys(d[day] || {}).forEach(function (id) {
                row[id] = (row[id] || 0) + (Number(d[day][id]) || 0);
            });
        });
    });
    doc.totals = totals;
    doc.daily = daily;
}

function handleStudyPost(req, res, body) {
    let payload;
    try { payload = JSON.parse(body || "{}"); } catch (e) {
        return sendJson(res, 400, { ok: false, error: "invalid json" });
    }
    const doc = readLog();
    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    if (payload.event === "sync") {
        // file:// 页面同步的累计快照：仅替换 file 来源并重新合并总账，内容未变时不写入文件
        const state = cleanState(payload.state);
        const prev = doc.origins.file || emptyOrigin();
        const same = JSON.stringify({ t: prev.totals, d: prev.daily }) === JSON.stringify({ t: state.totals, d: state.daily });
        if (!same) {
            doc.origins.file = { updatedAt: nowIso, totals: state.totals, daily: state.daily };
            mergeOrigins(doc);
            doc.updatedAt = nowIso;
            try { writeLog(doc); } catch (e) {
                return sendJson(res, 500, { ok: false, error: "写入失败：" + (e.message || e) });
            }
            console.log("[" + new Date(now).toLocaleString() + "] 已同步 file:// 页面记录并合并写入 study-log.json");
        }
        return sendJson(res, 200, { ok: true, synced: "file", changed: !same, totals: doc.totals, daily: doc.daily, sessions: doc.sessions.length, updatedAt: doc.updatedAt });
    }

    if (payload.event === "start") {
        doc.active = {
            target: payload.target || "",
            targetName: payload.targetName || "",
            startedAt: Number(payload.at) || now,
            startedAtISO: new Date(Number(payload.at) || now).toISOString()
        };
    } else if (payload.event === "stop") {
        const s = payload.session || {};
        const startedAt = Number(s.startedAt) || now;
        const endedAt = Number(s.endedAt) || now;
        doc.active = null;
        doc.sessions.push({
            startedAt: startedAt,
            endedAt: endedAt,
            startedAtISO: new Date(startedAt).toISOString(),
            endedAtISO: new Date(endedAt).toISOString(),
            durationMs: Number(s.durationMs) || 0,
            counted: !!s.counted,
            target: payload.target || "",
            targetName: payload.targetName || "",
            segments: Array.isArray(s.segments) ? s.segments : []
        });
    } else {
        return sendJson(res, 400, { ok: false, error: "unknown event" });
    }

    // 页面随请求提交的累计时长 / 按天汇总作为 http 来源快照，再与 file 来源合并成总账
    if (payload.state && typeof payload.state === "object") {
        const state = cleanState(payload.state);
        doc.origins.http = { updatedAt: nowIso, totals: state.totals, daily: state.daily };
    }
    mergeOrigins(doc);
    doc.updatedAt = nowIso;

    try {
        writeLog(doc);
    } catch (e) {
        return sendJson(res, 500, { ok: false, error: "写入失败：" + (e.message || e) });
    }
    sendJson(res, 200, { ok: true, active: doc.active, sessions: doc.sessions.length, totals: doc.totals, updatedAt: nowIso });
}

function serveStatic(req, res, pathname) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch (e) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("400 Bad Request");
    }
    if (rel === "/" || rel === "") rel = HOME_PAGE;
    const file = path.normalize(path.join(ROOT, rel));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("403 Forbidden");
    }
    fs.stat(file, (err, st) => {
        if (err || !st.isFile()) {
            res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
            return res.end("404 Not Found");
        }
        const ext = path.extname(file).toLowerCase();
        res.writeHead(200, {
            "Content-Type": MIME[ext] || "application/octet-stream",
            "Content-Length": st.size,
            "Cache-Control": "no-cache"
        });
        if (req.method === "HEAD") return res.end();
        fs.createReadStream(file).pipe(res);
    });
}

const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, "http://" + HOST + ":" + PORT); } catch (e) {
        res.writeHead(400); return res.end();
    }
    if (url.pathname === "/api/study") {
        if (req.method === "OPTIONS") {
            // file:// 页面跨来源 POST（application/json）前的预检请求
            res.writeHead(204, {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                "Access-Control-Allow-Headers": "Content-Type",
                "Access-Control-Max-Age": "86400"
            });
            return res.end();
        }
        if (req.method === "GET") return sendJson(res, 200, readLog());
        if (req.method === "POST") {
            let body = "";
            req.on("data", (c) => {
                body += c;
                if (body.length > 1024 * 1024) req.destroy();   // 请求体上限 1MB
            });
            req.on("end", () => handleStudyPost(req, res, body));
            return;
        }
        return sendJson(res, 405, { ok: false, error: "method not allowed" });
    }
    if (url.pathname === "/favicon.ico") {
        // 页面未配置图标，浏览器每次请求 favicon；直接返回 204，避免控制台出现 404
        res.writeHead(204);
        return res.end();
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("405 Method Not Allowed");
    }
    serveStatic(req, res, url.pathname);
});

function openBrowser(url) {
    const cmd = process.platform === "win32" ? 'start "" "' + url + '"'
        : process.platform === "darwin" ? 'open "' + url + '"'
        : 'xdg-open "' + url + '"';
    try { exec(cmd); } catch (e) { /* 打开浏览器失败不影响服务运行 */ }
}

server.on("error", (e) => {
    if (e.code === "EADDRINUSE") {
        console.error("端口 " + PORT + " 已被占用：可能已经开着另一个「启动学习」。");
        console.error("可直接打开 http://" + HOST + ":" + PORT + "/ ，或换端口：set PORT=8788 && node server.js");
    } else {
        console.error("服务启动失败：" + (e.message || e));
    }
    process.exit(1);
});

server.listen(PORT, HOST, () => {
    const addr = "http://" + HOST + ":" + PORT + "/";
    console.log("语言学习本地服务已启动：" + addr);
    console.log("学习记录写入：" + LOG_FILE);
    console.log("关闭这个窗口或按 Ctrl+C 即可停止服务。");
    if (!process.argv.includes("--no-open")) openBrowser(addr);
});
