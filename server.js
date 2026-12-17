/* =========================================================
   语言学习 · 本地服务器（零依赖，Node.js 运行）
   1. 把项目文件夹作为网站提供：http://127.0.0.1:8787/
   2. 页面点「开始学习 / 结束学习」时，把学习记录自动写入
      data/study-log.json（项目文件夹内）
   用法：
     node server.js            启动并自动打开浏览器
     node server.js --no-open  只启动服务、不开浏览器
     set PORT=9000 && node server.js   换端口（默认 8787）
   也可以直接双击项目里的「启动学习.bat」。
   ========================================================= */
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

/* 允许直接双击打开的 file:// 页面把累计记录同步过来（跨来源请求带 CORS 头） */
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

/* ---------- 学习记录文件 data/study-log.json ----------
   记录分两个来源各自保存累计快照：
     origins.http —— 由 bat 启动的 http://127.0.0.1:8787 页面点开始/结束时写入（另有 sessions 明细）
     origins.file —— 直接双击 HTML（file://）页面在本地服务运行时同步过来的累计快照
   totals / daily 为两者相加合并后的总账；同一来源重复同步只替换自己的快照，不会越加越多。 */
function emptyOrigin() {
    return { updatedAt: "", totals: {}, daily: {} };
}

function emptyLog() {
    return { version: 1, updatedAt: "", active: null, sessions: [], origins: { http: emptyOrigin(), file: emptyOrigin() }, totals: {}, daily: {} };
}

function readLog() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(LOG_FILE, "utf8")); } catch (e) { /* 文件还不存在或损坏：从空白开始 */ }
    if (!d || typeof d !== "object") return emptyLog();
    const base = emptyLog();
    const doc = Object.assign(base, d);
    doc.sessions = Array.isArray(doc.sessions) ? doc.sessions : [];
    if (!doc.origins || typeof doc.origins !== "object") {
        // 旧格式：顶层 totals/daily 是 http 页面同步来的，迁移进 origins.http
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
    // 先写临时文件再改名，避免写到一半中断把记录弄坏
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
        // file:// 页面同步来的累计快照：只替换 file 来源，再重新合并总账；内容没变就不写盘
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

    // 页面顺带传来的累计时长 / 按天汇总 = http 来源快照，再与 file 来源合并成总账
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

/* ---------- 静态文件 ---------- */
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

/* ---------- 启动 ---------- */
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
                if (body.length > 1024 * 1024) req.destroy();   // 1MB 上限
            });
            req.on("end", () => handleStudyPost(req, res, body));
            return;
        }
        return sendJson(res, 405, { ok: false, error: "method not allowed" });
    }
    if (url.pathname === "/favicon.ico") {
        // 页面没配图标，浏览器每次都会来要；直接回 204，控制台不报 404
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
    try { exec(cmd); } catch (e) { /* 打不开浏览器不影响服务 */ }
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
