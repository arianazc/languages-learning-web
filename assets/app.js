
/* =========================================================
   语言学习 · 应用逻辑（Vue 3 全局构建，无需构建/服务器）
   数据拆到 data/*.js：粤语常驻，英语/日语首次切换时按需加载
   ========================================================= */
const { createApp, reactive, markRaw } = Vue;

/* 大数据源一律 markRaw：Vue 不再为几万条词/字建立 Proxy，
   访问属性直接走普通对象，首屏与后续交互都省掉大量 trap 开销 */

const DATA_SRC = { ielts: "data/ielts.js", kana: "data/kana.js", catalog: "data/catalog.js", catalogAudio: "data/catalog-audio.js" };

function hasData(id) {
    if (id === "ielts") return !!window.DATA_IELTS;
    if (id === "kana") return !!window.DATA_KANA;
    if (id === "catalog") return !!window.DATA_CATALOG;
    if (id === "catalogAudio") return !!window.DATA_CAT_AUDIO;
    return !!window.DATA_HANZI;
}

function loadData(id) {
    return new Promise(function (resolve, reject) {
        if (hasData(id) || !DATA_SRC[id]) return resolve();
        const el = document.createElement("script");
        el.src = DATA_SRC[id];
        el.onload = function () { resolve(); };
        el.onerror = function () { reject(new Error(DATA_SRC[id])); };
        document.head.appendChild(el);
    });
}

/* 跨组件共享的少量状态：广东话当前是「基础学习 / 进阶学习」 */
const store = reactive({
    hanziMode: "basic"
});

const STUDY_KEYS = {
    hanzi: "cantonese_study_time_v1",
    ielts: "ielts_study_time_v1",
    kana: "jp_kana_study_time_v1"
};

/* 广东话的「基础学习」和「进阶学习」各记一套时长，标签页显示两者之和 */
const STUDY_MODE_KEYS = {
    basic: "cantonese_study_basic_v2",
    advanced: "cantonese_study_advanced_v2"
};

const BOOKMARK_KEYS = {
    hanzi: "bookmark_hanzi_v1",
    ielts: "bookmark_ielts_v1",
    kana: "bookmark_kana_v1"
};

function readBookmark(key) {
    try {
        const d = JSON.parse(localStorage.getItem(key) || "null");
        return d && d.item ? d : null;
    } catch (e) { return null; }
}

function writeBookmark(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { }
}

/* 三个语言「基础学习」各自的收藏（按收藏顺序保存；只有基础学习可以收藏） */
const FAVORITES_KEYS = {
    hanzi: "favorites_hanzi_v1",
    ielts: "favorites_ielts_v1",
    kana: "favorites_kana_v1"
};

function readFavorites(key) {
    try {
        const a = JSON.parse(localStorage.getItem(key) || "[]");
        return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string" && x; }) : [];
    } catch (e) { return []; }
}

function writeFavorites(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) { }
}

function readStudy(key) {
    try {
        const d = JSON.parse(localStorage.getItem(key) || "{}");
        return {
            totalMs: typeof d.totalMs === "number" ? d.totalMs : 0,
            lastMs: typeof d.lastMs === "number" ? d.lastMs : 0,
            lastAt: typeof d.lastAt === "number" ? d.lastAt : 0
        };
    } catch (e) {
        return { totalMs: 0, lastMs: 0, lastAt: 0 };
    }
}

/* ============================================================
   全局学习计时：按钮在顶部标签行最右侧，只有一个计时器。
   计时期间当前所在的分项（广东话基础/进阶、英语、日语）累积时长；
   中途切换分项会把已经跑过的一段结算给上一个分项，计时不中断。
   ============================================================ */
const STUDY_TARGETS = {
    hanziBasic: { key: STUDY_MODE_KEYS.basic, tab: "hanzi", mode: "basic", name: "廣東話 · 基础学习" },
    hanziAdvanced: { key: STUDY_MODE_KEYS.advanced, tab: "hanzi", mode: "advanced", name: "廣東話 · 进阶学习" },
    ielts: { key: STUDY_KEYS.ielts, tab: "ielts", mode: "", name: "English Learning" },
    kana: { key: STUDY_KEYS.kana, tab: "kana", mode: "", name: "日本語学習" }
};

function studyTargetId(tab, mode) {
    if (tab === "hanzi") return mode === "advanced" ? "hanziAdvanced" : "hanziBasic";
    return STUDY_TARGETS[tab] ? tab : "hanziBasic";
}

/* 各分项已保存的时长（响应式副本，改完 localStorage 同步刷新） */
const studyStore = reactive({
    recs: {
        hanziBasic: readStudy(STUDY_MODE_KEYS.basic),
        hanziAdvanced: readStudy(STUDY_MODE_KEYS.advanced),
        ielts: readStudy(STUDY_KEYS.ielts),
        kana: readStudy(STUDY_KEYS.kana)
    }
});

/* 本次计时：segs 存已结算的片段，当前片段用 segElapsed 实时累加 */
const studyRun = reactive({
    running: false,
    target: "hanziBasic",
    sessionStart: 0,
    segStart: 0,
    elapsed: 0,
    segElapsed: 0,
    segs: [],
    timer: null
});

/* 停止时让当前页面记一下「上次学到」 */
const studyHooks = { stop: null };

function studyPendingOf(id) {
    if (!studyRun.running) return 0;
    let sum = 0;
    for (let i = 0; i < studyRun.segs.length; i++) {
        if (studyRun.segs[i].target === id) sum += studyRun.segs[i].ms;
    }
    if (studyRun.target === id) sum += studyRun.segElapsed;
    return sum;
}

function studyTotalOf(id) {
    return studyStore.recs[id].totalMs + studyPendingOf(id);
}

function studyHanziTotal() {
    return studyTotalOf("hanziBasic") + studyTotalOf("hanziAdvanced");
}

/* 最后一个学过的分项（按 lastAt 取最新），没有就返回空 */
function studyLastTargetId() {
    let best = "";
    let bestAt = 0;
    Object.keys(STUDY_TARGETS).forEach(function (id) {
        const r = studyStore.recs[id];
        if (r.lastAt > bestAt) { bestAt = r.lastAt; best = id; }
    });
    return best;
}

function studyCloseSegment() {
    const now = Date.now();
    const ms = now - studyRun.segStart;
    if (studyRun.running && ms > 0) {
        studyRun.segs.push({ target: studyRun.target, ms: ms, at: now });
    }
    studyRun.segStart = now;
    studyRun.segElapsed = 0;
}

function studyStart() {
    if (studyRun.running) return;
    studyRun.running = true;
    studyRun.sessionStart = Date.now();
    studyRun.segStart = Date.now();
    studyRun.elapsed = 0;
    studyRun.segElapsed = 0;
    studyRun.segs = [];
    clearInterval(studyRun.timer);
    studyRun.timer = setInterval(function () {
        studyRun.elapsed = Date.now() - studyRun.sessionStart;
        studyRun.segElapsed = Date.now() - studyRun.segStart;
    }, 1000);
    // 通过 server.js 打开页面时，把「开始学习」同步写入项目文件夹的 data/study-log.json
    studyFileSync({
        event: "start",
        at: studyRun.sessionStart,
        target: studyRun.target,
        targetName: targetNameOf(studyRun.target),
        state: studyStateSnapshot()
    });
}

function studySwitchTarget(id) {
    if (!STUDY_TARGETS[id]) return;
    if (studyRun.target === id) return;
    // 先把这一段结算给「原来」的分项，再换 target
    if (studyRun.running) studyCloseSegment();
    studyRun.target = id;
}

/* 返回 { counted, total }：不足 1 分钟的整次不计入 */
function studyStop() {
    if (!studyRun.running) return null;
    studyCloseSegment();
    let total = 0;
    studyRun.segs.forEach(function (s) { total += s.ms; });
    const startedAt = studyRun.sessionStart;
    const endedAt = Date.now();
    const segments = studyRun.segs.map(function (s) {
        return { target: s.target, targetName: targetNameOf(s.target), ms: s.ms, at: s.at };
    });
    clearInterval(studyRun.timer);
    studyRun.timer = null;
    studyRun.running = false;
    studyRun.elapsed = 0;
    studyRun.segElapsed = 0;
    if (total < 60000) {
        studyRun.segs = [];
        studyFileSync({
            event: "stop",
            at: endedAt,
            target: studyRun.target,
            targetName: targetNameOf(studyRun.target),
            session: { startedAt: startedAt, endedAt: endedAt, durationMs: total, counted: false, segments: segments },
            state: studyStateSnapshot()
        });
        return { counted: false, total: total };
    }
    const byTarget = {};
    studyRun.segs.forEach(function (s) {
        const g = byTarget[s.target] || (byTarget[s.target] = { ms: 0, at: 0 });
        g.ms += s.ms;
        if (s.at > g.at) g.at = s.at;
    });
    studyRun.segs = [];
    Object.keys(byTarget).forEach(function (id) {
        const g = byTarget[id];
        const rec = readStudy(STUDY_TARGETS[id].key);
        rec.totalMs += g.ms;
        rec.lastMs = g.ms;
        rec.lastAt = g.at;
        try { localStorage.setItem(STUDY_TARGETS[id].key, JSON.stringify(rec)); } catch (e) { }
        studyStore.recs[id] = rec;
        studyLogAdd(id, g.ms, g.at);
    });
    studyFileSync({
        event: "stop",
        at: endedAt,
        target: studyRun.target,
        targetName: targetNameOf(studyRun.target),
        session: { startedAt: startedAt, endedAt: endedAt, durationMs: total, counted: true, segments: segments },
        state: studyStateSnapshot()
    });
    return { counted: true, total: total };
}

/* 每个分项每天的学习量 { "2026-12-15": { hanziBasic: ms, ielts: ms, … } }，给「我的學習情況」图表用 */
const STUDY_DAILY_KEY = "study_daily_v1";

function readDaily() {
    try {
        const d = JSON.parse(localStorage.getItem(STUDY_DAILY_KEY) || "{}");
        return d && typeof d === "object" ? d : {};
    } catch (e) { return {}; }
}

const studyDaily = reactive({ map: readDaily() });

function pad2(n) { return n < 10 ? "0" + n : "" + n; }

function dayKeyOf(ms) {
    const d = new Date(ms);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function studyLogAdd(targetId, ms, at) {
    if (!targetId || !ms) return;
    const k = dayKeyOf(at);
    const row = studyDaily.map[k] || (studyDaily.map[k] = {});
    row[targetId] = (row[targetId] || 0) + ms;
    try { localStorage.setItem(STUDY_DAILY_KEY, JSON.stringify(studyDaily.map)); } catch (e) { }
}

/* ============================================================
   学习记录自动写入项目文件夹
   - 页面由 server.js 提供（http://127.0.0.1:8787/）：点「开始学习 / 结束学习」
     会把这次会话与累计数据 POST 给本地服务，写入 data/study-log.json 的 http 来源。
   - 直接双击 HTML（file://）：浏览器不允许网页写磁盘，但会把 file:// 下的累计记录
     同步给本机正在运行的本地服务（若已双击「启动学习.bat」），由服务存为 file 来源
     并与 http 来源合并写入同一个文件；本地服务没开时静默跳过，记录仍留在浏览器里。
   ============================================================ */
const STUDY_SYNC_URL = "http://127.0.0.1:8787/api/study";

function targetNameOf(id) {
    return (STUDY_TARGETS[id] && STUDY_TARGETS[id].name) || id;
}

function studyStateSnapshot() {
    const totals = {};
    Object.keys(STUDY_TARGETS).forEach(function (id) {
        const r = studyStore.recs[id];
        totals[id] = { totalMs: r.totalMs, lastMs: r.lastMs, lastAt: r.lastAt };
    });
    const daily = {};
    Object.keys(studyDaily.map).forEach(function (k) {
        daily[k] = Object.assign({}, studyDaily.map[k]);
    });
    return { totals: totals, daily: daily };
}

function studyFileSync(payload) {
    if (!payload || !payload.state) return;
    try {
        if (/^https?:$/.test(location.protocol)) {
            fetch("/api/study", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            }).then(function (r) {
                if (!r.ok) throw new Error("HTTP " + r.status);
            }).catch(function (e) {
                if (window.console) console.warn("学习记录未能写入项目文件夹：" + e.message);
            });
        } else if (location.protocol === "file:") {
            // file:// 页面只上报累计快照（event: sync），由本地服务替换 file 来源并合并总账
            fetch(STUDY_SYNC_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ event: "sync", state: payload.state })
            }).catch(function () { /* 本地服务没启动：静默跳过 */ });
        }
    } catch (e) { }
}

/* file:// 页面：打开时、之后每 15 秒、以及切回这个标签页时，
   试着把累计记录同步给本地服务 —— 学习时没开 bat 也不怕，bat 一启动就会自动补写并合并 */
if (location.protocol === "file:") {
    const pushFileOrigin = function () {
        try {
            const st = studyStateSnapshot();
            const hasData = Object.keys(st.totals).some(function (id) { return st.totals[id].totalMs > 0 || st.totals[id].lastAt > 0; })
                || Object.keys(st.daily).length > 0;
            if (hasData) studyFileSync({ event: "sync", state: st });   // 没任何学习记录就不必打扰本地服务
        } catch (e) { }
    };
    setTimeout(pushFileOrigin, 1200);
    setInterval(pushFileOrigin, 15000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) pushFileOrigin(); });
}

/* 老版本「基础+进阶共用一个时长」，升级时把旧时长归到基础学习，避免历史记录丢失。
   放在模块初始化阶段跑，保证标签页第一次算总时长时就已经迁移好。 */
(function migrateHanziStudy() {
    try {
        const legacy = readStudy(STUDY_KEYS.hanzi);
        if (legacy.totalMs > 0
            && !localStorage.getItem(STUDY_MODE_KEYS.basic)
            && !localStorage.getItem(STUDY_MODE_KEYS.advanced)) {
            localStorage.setItem(STUDY_MODE_KEYS.basic, JSON.stringify({
                totalMs: legacy.totalMs, lastMs: legacy.lastMs, lastAt: legacy.lastAt
            }));
            // 旧数据落在「基础学习」，同时把视图切回基础，免得一进来看到 0 分钟
            localStorage.setItem("cantonese_learn_mode_v1", "basic");
        }
    } catch (e) { }
})();

/* 三个视图共用：提示、说明气泡、书签、朗读 */
/* 选朗读声线：
   - 优先「本机」声线（localService），Google 等网络声线在断网/被墙时点了没声音；
   - 粤语 zh-HK 没有本机声线时，退回普通话声线（至少能读出来）； */
function pickTtsVoice(list, lang) {
    if (!list || !list.length) return null;
    const pick = function (re) {
        const hit = list.filter(function (v) { return re.test(v.lang || ""); });
        if (!hit.length) return null;
        return hit.find(function (v) { return v.localService; }) || hit[0];
    };
    if (lang === "zh-HK") {
        return pick(/yue|zh[-_]HK/i) || pick(/zh[-_]CN|zh[-_]Hans|^zh([-_]|$)/i);
    }
    // 英语优先选对应口音的本机声线（en-GB 英音 / en-US 美音），没有再退回任意英语声线
    if (/^en[-_]GB$/i.test(lang || "")) return pick(/^en[-_]GB$/i) || pick(/^en[-_]UK$/i) || pick(/^en([-_]|$)/i);
    if (/^en[-_]US$/i.test(lang || "")) return pick(/^en[-_]US$/i) || pick(/^en([-_]|$)/i);
    const pre = String(lang || "").slice(0, 2).toLowerCase();
    if (!pre) return null;
    return pick(new RegExp("^" + pre + "([-_]|$)", "i"));
}

const studyMixin = {
    data() {
        return {
            toast: { msg: "", show: false },
            tipOpen: false,
            navOpen: false,    // 左侧「学习阶段」栏默认收起
            bm: null,          // 上次学到（书签）
            pick: null         // 本次学习最后点过的卡片
        };
    },
    methods: {
        /* 计时按钮在顶部全局行，停止时回调到当前页面记「上次学到」 */
        hookStudyStop() { studyHooks.stop = () => this.commitBookmark(); },
        fmtDur(ms) {
            const totalMinutes = Math.floor(ms / 60000);
            const hours = Math.floor(totalMinutes / 60);
            const minutes = totalMinutes % 60;
            return hours > 0 ? hours + "小时" + minutes + "分钟" : minutes + "分钟";
        },
        toggleTip() { this.tipOpen = !this.tipOpen; },
        toggleNav() { this.navOpen = !this.navOpen; },
        contentBox() { return this.$el.querySelector(".content-area"); },
        onGridScroll() {
            // 每帧最多一次；rAF 回调位于样式计算之前，读 scrollTop 不会额外强制 layout
            if (this._st) return;
            this._st = requestAnimationFrame(() => {
                this._st = null;
                this.syncActiveSection();
            });
        },
        sectionCache(force) {
            const ca = this.contentBox();
            if (!ca) return null;
            const c = this._secCache;
            // 容器宽度没变就直接复用缓存的 offsetTop；避免滚动时逐个读 getBoundingClientRect
            if (!force && c && c.ca === ca && c.w === ca.clientWidth && c.n === ca.childElementCount
                && c.secs[0] && c.secs[0].parentElement === ca) return c;
            const secs = Array.prototype.slice.call(ca.querySelectorAll(".group-section"));
            if (!secs.length) return null;
            this._secCache = {
                ca: ca, w: ca.clientWidth, n: ca.childElementCount,
                secs: secs, tops: secs.map(s => s.offsetTop)
            };
            return this._secCache;
        },
        syncActiveSection() {
            const c = this.sectionCache();
            if (!c) return;
            const ca = c.ca;
            // 收藏 / 未收藏页按阶段分组；内容一屏放得下时不按滚动位置改高亮，保留手动选中的阶段
            if (this.favView && ca.scrollHeight <= ca.clientHeight + 4) return;
            // 正在定位书签（刷新恢复 / 点「上次学到」提示）：分组高亮跟着书签所在分组，
            // 避免书签在某分组开头几行时，因为卡片居中、视口顶部还落在上一分组而被改掉
            if (this._bmLanding) {
                const bmCard = ca.querySelector(".word-card.marked");
                const bmSec = bmCard && bmCard.closest(".group-section");
                if (bmSec) {
                    this.onSectionChange(0, bmSec.dataset.key);
                    return;
                }
            }
            const line = ca.scrollTop + 40;
            let idx = 0;
            for (let i = 0; i < c.tops.length; i++) {
                if (line >= c.tops[i]) idx = i;
            }
            // 到底时锁定最后一个分区（末段内容短，顶部进不来）
            if (ca.scrollTop + ca.clientHeight >= ca.scrollHeight - 4) idx = c.tops.length - 1;
            this.onSectionChange(idx, c.secs[idx].dataset.key);
        },
        scrollToSection(key) {
            const c = this.sectionCache();
            if (!c) return;
            for (let i = 0; i < c.secs.length; i++) {
                if (c.secs[i].dataset.key === key) { c.ca.scrollTop = c.tops[i]; return; }
            }
        },
        invalidateSections() { this._secCache = null; },
        scrollToCard(el) {
            const ca = this.contentBox();
            if (!ca || !el) return;
            const cr = el.getBoundingClientRect();
            const ar = ca.getBoundingClientRect();
            ca.scrollTop += cr.top - ar.top - (ca.clientHeight - cr.height) / 2;
            // 英语词卡高度不再统一（多行释义），视口外卡片又按估算高度参与布局，
            // 滚到位后附近卡片真实渲染会让高度/位置变化；随后几帧再校正几次，直到居中或已滚到头
            clearTimeout(this._scrollFixTimer);
            let tries = 0;
            const fix = () => {
                if (!document.contains(el)) return;
                const c2 = el.getBoundingClientRect();
                const a2 = ca.getBoundingClientRect();
                const diff = c2.top - a2.top - (ca.clientHeight - c2.height) / 2;
                if (Math.abs(diff) <= 2 || tries >= 8) return;
                const prev = ca.scrollTop;
                ca.scrollTop += diff;
                if (ca.scrollTop === prev) return;       // 已到滚动尽头，无法再居中
                tries++;
                this._scrollFixTimer = setTimeout(fix, 100);
            };
            this._scrollFixTimer = setTimeout(fix, 100);
        },
        findCard(key) {
            return this.$el.querySelector('.word-card[data-key="' + key + '"]');
        },
        markPick(item, label) { this.pick = { item: item, label: label || item }; },
        commitBookmark() {
            if (!this.pick) return;
            const bm = {
                mode: this.groupMode !== undefined ? this.groupMode : "",
                group: this.curGroupKey ? this.curGroupKey() : "",
                item: this.pick.item,
                label: this.pick.label,
                ts: Date.now()
            };
            this.bm = bm;
            writeBookmark(BOOKMARK_KEYS[this.langId], bm);
            // 停止学习后保持右侧详情停留在当前显示的字 / 词 / 假名上，只滚动定位到书签卡
            this.gotoBookmark();
        },
        gotoBookmark() {
            if (!this.bm) return;
            if (this.applyBookmark) this.applyBookmark(this.bm);
            // 定位期间让分组高亮跟着书签所在分组（滚动定位结束后恢复正常按滚动位置高亮）
            this._bmLanding = true;
            clearTimeout(this._bmLandingTimer);
            this._bmLandingTimer = setTimeout(() => { this._bmLanding = false; }, 1200);
            // 布局/字体可能还在变，分三次校正位置
            this.$nextTick(() => {
                [0, 200, 600].forEach(ms => setTimeout(() => this.scrollToBookmark(), ms));
            });
        },
        scrollToBookmark() {
            const card = this.$el.querySelector(".word-card.marked");
            if (card) this.scrollToCard(card);
        },
        /* 点顶栏「上次学到「…」」提示：回到上次学到的字 / 词 / 假名
           （右侧详情同步显示，并滚动定位到那张书签卡；若正在「收藏 / 未收藏」页，先回到完整列表） */
        locateBookmark() {
            if (!this.bm || !this.bm.item) return;
            this.found = "";
            this._searchQ = ""; this._searchHits = []; this._searchPos = -1;
            if (this.favView) this.favView = "";
            this.detail = this.bm.item;
            this.invalidateSections();
            this.gotoBookmark();
        },
        /* 清空搜索框后回到初始视图：有「上次学到」（学习结束时停留的字）就回到那个字
           （分组 + 右侧详情 + 滚动到那张卡），没有学习记录就回到第一组第一个字并滚回顶部；
           同时去掉搜索定位的黄框 */
        resetToHome() {
            this.found = "";
            this._searchQ = ""; this._searchHits = []; this._searchPos = -1;   // 清掉搜索匹配进度
            if (this.bm && this.bm.item) {
                this.detail = this.bm.item;
                this.invalidateSections();
                this.gotoBookmark();
                return;
            }
            if (this.applyHome) this.applyHome();
            this.detail = this.defaultItem ? this.defaultItem() : "";
            this.invalidateSections();
            this.$nextTick(() => {
                const ca = this.contentBox();
                if (ca) ca.scrollTop = 0;
                this.syncActiveSection();
            });
        },
        speakText(text, lang) {
            if (!window.speechSynthesis) {
                this.showToast("当前浏览器不支持朗读");
                return null;
            }
            const self = this;
            const synth = window.speechSynthesis;
            const run = function () {
                const list = synth.getVoices() || [];
                const voice = pickTtsVoice(list, lang);
                const isFallbackZh = lang === "zh-HK" && voice && !/yue|zh[-_]HK/i.test(voice.lang || "");
                if (list.length && (!voice || isFallbackZh)) {
                    const tips = {
                        "zh-HK": "系统未安装粤语语音，将用普通话朗读",
                        "en-GB": "系统未安装英语语音，朗读可能不发声",
                        "ja-JP": "系统未安装日语语音，朗读可能不发声"
                    };
                    self.showToast(tips[lang] || "系统缺少对应语音");
                } else if (!voice && !list.length) {
                    self.showToast("系统没有可用的朗读语音，请检查系统语音设置");
                }
                const u = new SpeechSynthesisUtterance(String(text == null ? "" : text));
                u.lang = voice ? (voice.lang || lang) : lang;
                if (voice) u.voice = voice;
                u.rate = lang === "zh-HK" ? 0.8 : 0.9;
                u.onerror = function (e) {
                    const err = e && e.error;
                    if (err && err !== "interrupted" && err !== "canceled") {
                        self.showToast("朗读失败，请检查系统语音设置");
                    }
                };
                const start = function () { try { synth.speak(u); } catch (e) { } };
                // 正在读或排队中：先停掉再读，稍等一下再 speak，避免部分浏览器把新的一句也一起取消掉
                if (synth.speaking || synth.pending) { synth.cancel(); setTimeout(start, 60); }
                else start();
                return u;
            };
            // 刚打开页面时语音列表常常还没加载完（getVoices() 为空）：等 voiceschanged 再读
            if (!(synth.getVoices() || []).length) {
                let fired = false;
                const fire = function () {
                    if (fired) return;
                    fired = true;
                    synth.removeEventListener("voiceschanged", fire);
                    run();
                };
                synth.addEventListener("voiceschanged", fire);
                setTimeout(fire, 400);
                return null;
            }
            return run();
        },
        showToast(msg) {
            this.toast.msg = msg;
            this.toast.show = true;
            clearTimeout(this.toast.timer);
            this.toast.timer = setTimeout(() => { this.toast.show = false; }, 2600);
        }
    },
    computed: {
        bmText() {
            return this.bm ? "上次学到「" + (this.bm.label || this.bm.item) + "」" : "";
        }
    },
    created() {
        this.bm = readBookmark(BOOKMARK_KEYS[this.langId]);
        this.hookStudyStop();
    },
    activated() {
        this.hookStudyStop();
    },
    mounted() {
        this._onDocClick = (e) => {
            if (!this.$el) return;
            const t = this.$el.querySelector(".doc-title, .tip-anchor");
            if (t && !t.contains(e.target)) this.tipOpen = false;
        };
        document.addEventListener("click", this._onDocClick);
        if (!this.detail) {
            this.detail = this.bm && this.bm.item ? this.bm.item : (this.defaultItem ? this.defaultItem() : "");
        }
        this.$nextTick(() => this.gotoBookmark());
    },
    beforeUnmount() {
        document.removeEventListener("click", this._onDocClick);
    },
};


/* ============================ 粤语 ============================ */
/* 简繁转换结果缓存（避免重复换算） */
const simpCache = new Map();

function toSimpText(t) {
    if (t == null || t === "") return t;
    if (simpCache.has(t)) return simpCache.get(t);
    const T = window.CONV || {};
    let r;
    if (T[t] !== undefined) {
        r = T[t];
    } else {
        let out = "", changed = false;
        for (let i = 0; i < t.length; i++) {
            const ch = t[i];
            if (T[ch] !== undefined) { out += T[ch]; changed = true; }
            else { out += ch; }
        }
        r = changed ? out : t;
    }
    simpCache.set(t, r);
    return r;
}

function escHtml(t) {
    return String(t == null ? "" : t).replace(/[&<>"]/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
}

/* ============================ 搜索索引 ============================
   广东话页：把「查询」与「字表字形」都归一化到简体，因此简体「国」和
   繁体「國」都能命中字表里的「國」；字表自身收录的简体字也照常可查。
   英语页：只认英文词和简体中文词，不做简繁转换。
   ================================================================ */
let hzSearchIndex = null;
function buildHzIndex(stages) {
    const T = window.CONV || {};
    const exact = new Map();     // 原字形 -> 命中
    const norm = new Map();      // 简体归一化 -> 候选命中
    for (let s = 0; s < stages.length; s++) {
        const str = stages[s];
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            const hit = { stage: s, idx: i, ch: ch };
            if (!exact.has(ch)) exact.set(ch, hit);
            const n = toSimpText(ch);
            if (!norm.has(n)) norm.set(n, []);
            norm.get(n).push(hit);
        }
    }
    // 一简对多繁时（后/後、制/製…）优先挑确实是繁体的那个字形
    const pick = new Map();
    norm.forEach(function (arr, n) {
        pick.set(n, arr.find(function (h) { return T[h.ch] !== undefined; }) || arr[0]);
    });
    // norm 保留全部候选：搜索按钮「下一个」在一简对多繁的多个字形间轮换
    return { exact: exact, norm: pick, normAll: norm };
}

/* 英语词库中文释义索引：惰性构建一次，供简体中文词检索
   英语页按用户约定只认「英文词 + 简体中文词」，不做简繁转换 */
let ieltsZhIndex = null;
function buildIeltsZhIndex(words) {
    const arr = [];
    Object.keys(words).forEach(function (w) {
        const d = words[w];
        if (!d || !d.s) return;
        let text = "";
        for (let i = 0; i < d.s.length; i++) {
            const s = d.s[i];
            text += "；" + String(Array.isArray(s) ? (s[1] || "") : (s || ""));
        }
        if (text.length > 1) arr.push([w, text]);
    });
    return arr;
}
/* 三轮匹配：完整义项 > 义项开头 > 任意包含 */
function matchZh(q, index) {
    const nq = q;
    if (!nq) return "";
    for (let pass = 1; pass <= 3; pass++) {
        for (let i = 0; i < index.length; i++) {
            const t = index[i][1];
            const pos = t.indexOf(nq);
            if (pos < 0) continue;
            const atStart = pos === 0 || t.charAt(pos - 1) === "；";
            const next = t.charAt(pos + nq.length);
            if (pass === 1 && atStart && (next === "；" || next === "" || next === "，" || next === "、")) return index[i][0];
            if (pass === 2 && atStart) return index[i][0];
            if (pass === 3) return index[i][0];
        }
    }
    return "";
}

/* 详情面板用：mode 0 简体 / 1 繁体 / 2 简繁双显 */
function hzFaceHtml(c, mode) {
    const sp = toSimpText(c);
    const simp = '<span class="hz-simp">' + escHtml(sp) + "</span>";
    const trad = '<span class="hz-trad">' + escHtml(c) + "</span>";
    if (mode === 0) return simp;
    if (mode === 1) return trad;
    // 详情顶部恒显「简体在左、繁体在右」两种写法（同形字也各显示一次，按各自字体渲染）
    return simp + trad;
}

/* 卡片用：简繁两版一次性渲染，显示哪版交给 CSS 类，切按钮不触碰卡片 */
function hzFaceStatic(c) {
    const sp = toSimpText(c);
    const same = sp === c ? " same" : "";
    return '<span class="hz-simp' + same + '">' + escHtml(sp) + "</span>" +
           '<span class="hz-trad' + same + '">' + escHtml(c) + "</span>";
}

const HanziView = {
    name: "hanzi-view",
    mixins: [studyMixin],
    data() {
        return {
            langId: "hanzi",
            l10n: {
                start: "開始學習",
                runningPrefix: "已學習",
                elapsed: (ms) => ms < 60000 ? Math.floor(ms / 1000) + "秒" : Math.floor(ms / 60000) + "分鐘",
                dur: (ms) => { const t = Math.floor(ms / 60000); const h = Math.floor(t / 60); return h > 0 ? h + "小時" + (t % 60) + "分鐘" : (t % 60) + "分鐘"; },
                total: (d) => "已學習 " + d,
                last: (d) => "上次学习 " + d,
                lastNone: "上次學習 —"
            },
            stages: markRaw(DATA_HANZI.stages),
            words: markRaw(DATA_HANZI.words),
            stage: 0,
            scriptMode: 0,          // 0 简体（默认）/ 1 繁体 / 2 简体和繁体
            scriptFilter: "",       // "" 全部（取消）/ "diff" 只显示简繁不同的字 / "same" 只显示简繁同字的字
            hidePinyin: false,
            pinyin: markRaw(window.JYUTPING || {}),
            detail: "",
            audioKey: "",           // 正在朗读的条目（用于高亮例词行）
            q: "",
            found: "",
            searchTimer: null,
            learnMode: "basic",     // basic 基础学习（字表） / advanced 进阶学习（職場粵語 PDF）
            catalog: window.DATA_CATALOG ? markRaw(window.DATA_CATALOG) : null,
            catAudio: window.DATA_CAT_AUDIO ? markRaw(window.DATA_CAT_AUDIO) : null,
            catalogChapter: 0,
            catTab: "list",         // 进阶学习右视图：list 課程目錄 / pdf 原文 PDF
            favView: "",            // "" 普通字表 / "fav" 我的收藏 / "unfav" 未收藏
            favorites: readFavorites(FAVORITES_KEYS.hanzi)   // 收藏的字（按收藏顺序）
        };
    },
    created() {
        // 刷新页面后广东话始终从「基础学习」开始，不恢复上次停留的「进阶学习」
        // （进阶学习只在本页内手动切换时进入；切到别的语言再切回来由 keep-alive 保持当前状态）
        try { localStorage.setItem("cantonese_learn_mode_v1", "basic"); } catch (e) { }
        store.hanziMode = "basic";
    },
    computed: {
        chars() { return this.stages[this.stage]; },
        groups() {
            return [
                { key: "s1", label: "一", name: "第一阶段", full: "第一阶段（小一至小三）", count: this.stages[0].length },
                { key: "s2", label: "二", name: "第二阶段", full: "第二阶段（小四至小六）", count: this.stages[1].length },
                { key: "s3", label: "三", name: "第三阶段", full: "第三阶段（字形表增补）", count: this.stages[2].length },
                { key: "s4", label: "口", name: "口语字", full: "口语字（粤语口语常用字）", count: this.stages[3].length }
            ];
        },
        groupName() { return this.groups[this.stage].name; },
        totalChars() { return this.stages.reduce(function (a, s) { return a + s.length; }, 0); },
        scriptName() { return ["簡體", "繁體", "簡體和繁體"][this.scriptMode]; },
        scriptLabel() { return "顯示" + ["簡體", "繁體", "簡體和繁體"][(this.scriptMode + 1) % 3]; },
        scriptFilterCounts() {
            // 全字表里简繁同字 / 不同字的字数（按钮上的数量角标）
            let diff = 0, total = 0;
            this.stages.forEach(function (s) {
                total += s.length;
                for (let i = 0; i < s.length; i++) {
                    const c = s.charAt(i);
                    if (toSimpText(c) !== c) diff++;
                }
            });
            return { diff: diff, same: total - diff };
        },
        scriptFilterLabel() {
            return this.scriptFilter === "" ? "顯示不同" : (this.scriptFilter === "diff" ? "顯示相同" : "取消");
        },
        stateHint() {
            let s = "當前顯示<em>" + this.scriptName + "</em>，" + (this.hidePinyin ? "隱藏拼音" : "顯示拼音");
            // 简繁筛选生效时追加说明；取消（全部显示）时不加文字
            if (this.scriptFilter === "same") s += "，<em>顯示簡體繁體同字</em>";
            else if (this.scriptFilter === "diff") s += "，<em>顯示簡體繁體不同字</em>";
            return s;
        },
        detailWords() { return (this.words[this.detail] || []); },
        /* ---- 我的收藏 / 未收藏 ---- */
        favSet() {
            const m = {};
            this.favorites.forEach(function (c) { m[c] = 1; });
            return m;
        },
        isFav() { return !!(this.detail && this.favSet[this.detail]); },
        favoriteCount() { return this.favorites.length; },
        /* 还没收藏的字数（「未收藏」按钮后面的数字） */
        unfavCount() {
            const set = this.favSet;
            let n = 0;
            this.stages.forEach(function (s) {
                for (let i = 0; i < s.length; i++) if (!set[s.charAt(i)]) n++;
            });
            return n;
        },
        /* 网格里实际显示的四个阶段（保持字表原顺序）：
           普通 = 全部字表；favView="fav" = 已收藏的字；favView="unfav" = 未收藏的字；
           scriptFilter="diff" = 简繁不同的字；scriptFilter="same" = 简繁同字（可与收藏视图叠加） */
        gridStages() {
            if (!this.favView && !this.scriptFilter) return this.stages;
            const set = this.favSet;
            const hasFavView = !!this.favView;
            const keepFav = this.favView === "fav";
            const filter = this.scriptFilter;
            return this.stages.map(function (s) {
                let out = "";
                for (let i = 0; i < s.length; i++) {
                    const c = s.charAt(i);
                    if (hasFavView && (!!set[c] !== keepFav)) continue;
                    if (filter) {
                        const diff = toSimpText(c) !== c;
                        if (filter === "diff" ? !diff : diff) continue;
                    }
                    out += c;
                }
                return out;
            });
        },
        stageCounts() { return this.gridStages.map(function (s) { return s.length; }); },
        gridGroups() {
            const gs = this.groups, st = this.gridStages;
            if (!this.favView && !this.scriptFilter) return gs;
            return gs.filter(function (g, i) { return st[i].length > 0; });
        }
    },
    methods: {
        /* 90 条录音的粤语转写单独成文件，晚于目录加载，不阻塞进阶页打开 */
        loadCatAudio() {
            if (window.DATA_CAT_AUDIO) { this.catAudio = markRaw(window.DATA_CAT_AUDIO); return; }
            loadData("catalogAudio").then(() => {
                this.catAudio = markRaw(window.DATA_CAT_AUDIO);
            }).catch(function () { });
        },
        setLearnMode(m) {
            const go = () => {
                if (this.learnMode === m) return;
                this.learnMode = m;
                store.hanziMode = m;     // 全局计时会把这之后的时间记到新模式上
                try { localStorage.setItem("cantonese_learn_mode_v1", m); } catch (e) { }
                if (m === "basic") this.$nextTick(() => {
                    this.invalidateSections();
                    this.gotoBookmark();
                });
            };
            if (m === "advanced" && !this.catalog) {
                loadData("catalog").then(() => {
                    this.catalog = markRaw(window.DATA_CATALOG);
                    this.loadCatAudio();
                    go();
                }).catch(() => this.showToast("進階學習資料載入失敗"));
            } else { if (m === "advanced") this.loadCatAudio(); go(); }
        },
        toSimp(t) { return toSimpText(t); },
        simp(t) {
            return this.scriptMode === 0 ? this.toSimp(t) : t;
        },
        cycleScript() {
            this.scriptMode = (this.scriptMode + 1) % 3;
            // 简繁筛选按钮受「顯示繁體」控制：切换显示模式时取消筛选
            if (this.scriptFilter) this.setScriptFilter("");
        },
        /* 简繁筛选按钮：顯示不同 → 顯示相同 → 取消 → … */
        cycleScriptFilter() {
            const next = this.scriptFilter === "" ? "diff" : (this.scriptFilter === "diff" ? "same" : "");
            this.setScriptFilter(next);
        },
        setScriptFilter(v) {
            if (this.scriptFilter === v) return;
            this.scriptFilter = v;
            this.found = "";
            this.invalidateSections();
            this.$nextTick(() => {
                const st = this.gridStages;
                const first = st.findIndex(function (s) { return s.length > 0; });
                if (first > -1) {
                    if (!st[this.stage] || !st[this.stage].length) this.stage = first;
                    const inGrid = st.some(s => s.indexOf(this.detail) > -1);
                    if (!inGrid) this.detail = (st[this.stage] || st[first]).charAt(0);
                }
                if (v) {
                    const ca = this.contentBox();
                    if (ca) ca.scrollTop = 0;
                    this.syncActiveSection();
                }
            });
        },
        escHtml(t) { return escHtml(t); },
        // 右侧详情大字恒显简体＋繁体（简体在左、繁体在右），不受简繁按钮影响
        detailFaceHtml(c) { return hzFaceHtml(c, 2); },
        wordHtml(word) {
            // 例词一律显示简体，与当前简/繁模式无关
            const shown = this.toSimp(word);
            const target = this.toSimp(this.detail);
            const inner = target
                ? shown.split(target).join("<em>" + target + "</em>")
                : this.escHtml(shown);
            return '<span class="hz-simp">' + inner + "</span>";
        },
        stageChars(i) { return (this.stages[i] || "").split(""); },
        defaultItem() { return (this.stages[0] || "").charAt(0); },
        onSectionChange(i, key) {
            // key 形如 s1..s4；收藏模式下分组可能被过滤，用 key 反推真实阶段
            const s = key ? Number(String(key).replace(/\D/g, "")) - 1 : i;
            if (s >= 0 && this.stage !== s) this.stage = s;
        },
        selectStage(i) {
            const list = this.gridStages[i] || "";
            if (!list) {
                if (this.favView === "fav") this.showToast("该阶段暂无收藏");
                else if (this.favView === "unfav") this.showToast("该阶段没有未收藏的字");
                else if (this.scriptFilter === "diff") this.showToast("该阶段暂无简繁不同的字");
                else if (this.scriptFilter === "same") this.showToast("该阶段暂无简繁同字的字");
                else this.showToast("该阶段暂无字");
                return;
            }
            this.stage = i;
            // 点分组项时右侧详情展示该阶段第一个字
            this.detail = list.charAt(0);
            this.scrollToSection("s" + (i + 1));
        },
        /* 收藏 / 取消收藏某个字（详情右上角星标 + 卡片右上角星标共用） */
        toggleFavItem(c) {
            if (!c) return;
            const i = this.favorites.indexOf(c);
            if (i > -1) this.favorites.splice(i, 1);
            else this.favorites.push(c);
            writeFavorites(FAVORITES_KEYS.hanzi, this.favorites);
            this.showToast(i > -1 ? "已取消收藏「" + c + "」" : "已收藏「" + c + "」");
            if (this.favView) {
                this.$nextTick(() => {
                    this.invalidateSections();
                    // 当前高亮阶段在当前视图（收藏 / 未收藏）里已经没有字了：高亮跳到还有字的第一个阶段
                    if (!(this.gridStages[this.stage] || "").length) {
                        const first = this.gridStages.findIndex(function (s) { return s.length > 0; });
                        if (first > -1) this.stage = first;
                    }
                });
            }
        },
        /* 详情右上角星标：收藏 / 取消收藏当前字（只有基础学习能收藏） */
        toggleFav() { this.toggleFavItem(this.detail); },
        /* 「我的收藏 / 未收藏」按钮：打开对应页面；再点同一个按钮关闭回到完整字表；
           点另一个按钮直接在两个页面间切换（布局同基础学习：上方阶段目录 + 下方字格） */
        toggleFavView(v) {
            if (this.favView === v) {
                this.favView = "";
                this.found = "";
                this.invalidateSections();
                const back = this._mainScrollTop || 0;
                this.$nextTick(() => {
                    const ca = this.contentBox();
                    if (ca) ca.scrollTop = back;
                    this.syncActiveSection();
                });
                return;
            }
            if (!this.favView) {
                const ca = this.contentBox();
                this._mainScrollTop = ca ? ca.scrollTop : 0;
            }
            this.favView = v;
            this.found = "";
            this.invalidateSections();
            this.$nextTick(() => {
                const box = this.contentBox();
                if (box) box.scrollTop = 0;
                const stages = this.gridStages;
                const first = stages.findIndex(function (s) { return s.length > 0; });
                if (first > -1) {
                    this.stage = first;
                    const inGrid = stages.some(s => s.indexOf(this.detail) > -1);
                    if (!inGrid) this.detail = stages[first].charAt(0);
                }
                this.syncActiveSection();
            });
        },
        openDetail(c) { this.detail = c; this.speak(c); this.markPick(c, c); },
        curGroupKey() { return String(this.stage); },
        applyBookmark(bm) {
            const s = Number(bm.group);
            if (s >= 0 && s < this.stages.length) this.stage = s;
        },
        applyHome() { this.stage = 0; },
        bmIndex(bm) { return (this.stages[Number(bm.group)] || "").indexOf(bm.item); },
        closeDetail() { this.detail = ""; },
        /* 点读：key 用来标记当前正在朗读的条目（例词行蓝色高亮）；再点同一项停止 */
        speak(text, key) {
            if (!window.speechSynthesis) { this.showToast("当前浏览器不支持朗读"); return; }
            key = key || "card";
            if (this.audioKey === key && window.speechSynthesis.speaking) {
                window.speechSynthesis.cancel();
                this.audioKey = "";
                return;
            }
            if (this.audioKey) this.audioKey = "";
            const u = this.speakText(text, "zh-HK");
            if (u) {
                this.audioKey = key;
                u.onend = () => { if (this.audioKey === key) this.audioKey = ""; };
                u.onerror = () => { if (this.audioKey === key) this.audioKey = ""; };
            }
        },
        onSearchInput() {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { this.resetToHome(); return; }
            this.searchTimer = setTimeout(() => this.doSearch(false), 260);
        },
        /* 列出全部匹配：原样命中排最前；一简对多繁（如「发」→「發」「髮」）依次列出；
           输入多个字时按顺序列出每个可查字。搜索按钮/回车在这些匹配间轮换 */
        findChars(q) {
            if (!hzSearchIndex) hzSearchIndex = buildHzIndex(this.stages);
            const I = hzSearchIndex;
            const out = [];
            const seen = {};
            const push = (h) => { if (h && !seen[h.ch]) { seen[h.ch] = 1; out.push(h); } };
            const n = toSimpText(q);
            // 1. 原样命中（繁体查繁体、简体查简体）
            if (I.exact.has(q)) push(I.exact.get(q));
            // 2. 简繁归一化命中：首选字形排前，其余候选字形排后
            if (I.norm.has(n)) push(I.norm.get(n));
            if (I.normAll && I.normAll.has(n)) I.normAll.get(n).forEach(push);
            // 3. 输入多个字时，按顺序收集每个可查字
            if (!out.length) {
                for (let i = 0; i < (n || q).length; i++) {
                    const ch = (n || q)[i];
                    if (I.exact.has(ch)) push(I.exact.get(ch));
                    else if (I.normAll && I.normAll.has(ch)) I.normAll.get(ch).forEach(push);
                }
            }
            return out;
        },
        doSearch(blur) {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { if (blur) this.showToast("请输入一个汉字"); return; }
            let hits, pos = 0;
            if (this._searchQ === q && this._searchHits && this._searchHits.length) {
                hits = this._searchHits;
                // 搜索按钮 / 回车：同一关键词跳到下一个匹配，到最后一个再回到第一个
                if (blur) pos = (this._searchPos + 1) % hits.length;
            } else {
                hits = this.findChars(q);
            }
            if (!hits.length) { this.showToast("未收录「" + q + "」"); return; }
            this._searchQ = q; this._searchHits = hits; this._searchPos = pos;
            const hit = hits[pos];
            this.stage = hit.stage;
            this.detail = hit.ch;                // 右侧详情栏同步显示搜到的字
            this.found = hit.ch;                 // 高亮/定位必须用字表里的字形
            this.$nextTick(() => {
                this.scrollToCard(this.findCard(hit.ch));
                const mapped = hit.ch !== q ? "「" + q + "」→「" + hit.ch + "」 · " : "";
                const total = hits.length > 1 ? "（" + (pos + 1) + " / " + hits.length + "）" : "";
                this.showToast(mapped + this.groups[hit.stage].name.split("（")[0] + " · 第 " + (hit.idx + 1) + " 字" + total);
            });
            if (blur) this.$el.querySelector(".search-input").blur();
        }
    },
    template: `
<div class="view-layout view-hanzi" :class="['script-'+scriptMode, 'mode-'+learnMode, {'hide-pinyin': hidePinyin}]">
  <aside class="sidebar learn-sidebar">
    <div class="learn-menu">
      <button class="learn-btn" :class="{active: learnMode==='basic'}" @click="setLearnMode('basic')">
        <span class="learn-name">基础学习</span>
        <span class="learn-meta">{{ totalChars }} 字 · 官方字表</span>
      </button>
      <button class="learn-btn" :class="{active: learnMode==='advanced'}" @click="setLearnMode('advanced')">
        <span class="learn-name">进阶学习</span>
        <span class="learn-meta">職場粵語 · 6 章 16 課</span>
      </button>
    </div>
  </aside>
  <div class="workspace" v-show="learnMode==='basic'">
    <div class="ws-main">
    <div class="top-bar">
      <div class="top-left">
        <div class="study-tracker">
          <div class="study-toast" :class="{show: toast.show}">{{ toast.msg }}</div>
        </div>
      </div>
      <div class="top-actions">
        <span class="tip-anchor">
            <button class="info-btn" :class="{active: tipOpen}" @click.stop="toggleTip()" title="说明">i</button>
          <span class="doc-tip tip-hanzi" :class="{open: tipOpen}" @click.stop>
            <span class="doc-tip-label">基于：</span>
            <span class="doc-tip-row"><span class="tip-key">2007 年</span>
              <span class="source">香港小學學習字詞表　附錄　常用字字形表（二零零七年重排本）首次電腦排版</span>
              <span class="tail"><span class="meta">4762 字</span></span></span>
            <span class="doc-tip-row"><span class="tip-key">2012 年</span>
              <span class="source">常用字字形表（二零零七年重排本　附粵普字音及英文解釋）電腦排版獨立成書</span>
              <span class="tail"><span class="meta">4762 字</span></span></span>
            <span class="doc-tip-row">
              <span class="source">阶段字来源：https://github.com/huwan/HKCLL4PL</span></span>
            <span class="doc-tip-row">
              <span class="source">口语字来源：https://github.com/CanCLID/rime-cantonese-upstream</span></span>
            <span class="doc-tip-label">分组：</span>
            <span class="doc-tip-row" v-for="g in groups" :key="g.key + '-tip'">
              <span class="tip-key">{{ g.full }}</span>
              <span class="tail"><span class="meta">共 {{ g.count }} 字</span></span></span>
            <span class="doc-tip-row"><span class="tip-key">合计</span>
              <span class="source">共 {{ totalChars }} 字</span></span>
            <span class="doc-tip-label">字体：</span>
            <span class="doc-tip-row"><span class="tip-key">简体</span>
              <span class="source">微软雅黑 25px　#2c3e50　常规</span></span>
            <span class="doc-tip-row"><span class="tip-key">繁体</span>
              <span class="source">华文楷体 25px　#2c3e50　常规</span></span>
            <span class="doc-tip-row"><span class="tip-key">拼音</span>
              <span class="source">Segoe UI 13px　#1976d2　常规</span></span>
          </span>
          </span>
        <div class="search-box">
          <input class="search-input" v-model="q" @input="onSearchInput" @keydown.enter.prevent="doSearch(true)" placeholder="搜尋漢字">
          <button class="search-btn" @click="doSearch(true)">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
            <span class="search-label">搜尋</span>
          </button>
        </div>
        <span class="fav-pair">
          <button class="toggle-btn fav-toggle" :class="{active: favView==='unfav'}" @click="toggleFavView('unfav')"
                  :title="favView==='unfav' ? '关闭未收藏，回到基础学习' : '查看未收藏的字'">
            未收藏<span class="fav-count">{{ unfavCount }}</span>
          </button>
          <button class="toggle-btn fav-toggle" :class="{active: favView==='fav'}" @click="toggleFavView('fav')"
                  :title="favView==='fav' ? '关闭我的收藏，回到基础学习' : '打开我的收藏'">
            <svg class="fav-star-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z"></path></svg>我的收藏<span class="fav-count" v-if="favoriteCount">{{ favoriteCount }}</span>
          </button>
        </span>
        <button class="toggle-btn" :class="{active: scriptMode!==1}" @click="cycleScript()">{{ scriptLabel }}</button>
        <button class="toggle-btn" :class="{active: hidePinyin}" @click="hidePinyin=!hidePinyin">{{ hidePinyin ? '顯示拼音' : '隱藏拼音' }}</button>
        <button class="toggle-btn script-filter-btn" @click="cycleScriptFilter()" title="筛选简体和繁体同字 / 不同字">{{ scriptFilterLabel }}<span class="script-count" v-if="scriptFilter !== 'same'">{{ scriptFilter === 'diff' ? scriptFilterCounts.same : scriptFilterCounts.diff }}</span></button>
        <div class="top-hints">
          <span class="state-hint" v-html="stateHint"></span>
          <span class="bm-hint" v-if="bmText" @click="locateBookmark" title="点击定位到上次学到的位置">{{ bmText }}</span>
        </div>
      </div>
      <div class="stage-info group-stats">
          <span v-for="(g,i) in groups" :key="g.key" class="ks-item" :class="{active: stage===i}" @click="selectStage(i)">
            {{ g.name }}<b>{{ stageCounts[i] }}</b>
          </span>
        </div>
    </div>
    <div class="workspace-cols">
    <div class="main-content">
    <hanzi-grid :groups="gridGroups" :stages="gridStages" :pinyin="pinyin"
                :view-mode="favView" :fav-set="favSet"
                :found="found" :bm-key="bm && bm.item" :sel="detail"
                @pick="openDetail" @fav="toggleFavItem" @scrollsec="onGridScroll"></hanzi-grid>
  </div>
  </div>
  </div>

  <div class="detail-panel open">
    <div class="detail-content">
      <button class="fav-star-btn" :class="{on: isFav}" v-if="detail" @click="toggleFav()"
              :title="isFav ? '取消收藏' : '收藏'" :aria-label="isFav ? '取消收藏' : '收藏'">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z"></path></svg>
      </button>
      <div class="detail-word" v-if="detail" @click="speak(detail)" title="点击朗读" v-html="detailFaceHtml(detail)"></div>
      <div class="detail-ipa">{{ pinyin[detail] || '' }}</div>
      <div class="detail-section">
        <h3>常用词语（附粤拼）</h3>
        <div class="kw-list">
          <div v-for="(w,i) in detailWords" :key="w.word" class="kw-item" :class="{playing: audioKey===('kw'+i)}"
               :title="'点击朗读 ' + w.word" @click="speak(w.word, 'kw' + i)">
            <span class="kw-jp" v-html="wordHtml(w.word)"></span>
            <span class="kw-r">{{ w.jyutping }}</span>
          </div>
          <div v-if="!detailWords.length" class="empty-tip">此字暂无配套词语</div>
        </div>
      </div>
    </div>
  </div>
  </div>
  <catalog-view v-if="catalog" v-show="learnMode==='advanced'" ref="catalogView"
                :catalog="catalog" :tr="catAudio" :tab="catTab"
                @chapter="catalogChapter=$event" @update:tab="catTab=$event"></catalog-view>
</div>`
};

/* ============================================================
   进阶学习：職場粵語（以 WorkplaceCantounese-Catalog.pdf 为基础）
   目录结构 / 条目音频 / PDF.js 原文渲染，全部按需加载。
   PDF.js 的 document 与渲染序号放模块级，避免被 Vue 响应式代理。
   ============================================================ */
let CAT_PDF_DOC = null;
let CAT_RENDER_SEQ = 0;

function catLoadScript(src) {
    return new Promise(function (resolve, reject) {
        const el = document.createElement("script");
        el.src = src;
        el.onload = function () { resolve(); };
        el.onerror = function () { reject(new Error(src)); };
        document.head.appendChild(el);
    });
}

const CatalogView = {
    name: "catalog-view",
    props: {
        catalog: Object,
        tr: Object,          // 90 条录音的粤语转写 {文件名: {d:时长, l:[[起,止,文本],…]}}
        tab: { type: String, default: "list" }   // list 課程目錄 / pdf 原文 PDF，由左侧栏按钮控制
    },
    emits: ["chapter", "update:tab"],
    data() {
        return {
            chapter: 0,
            lesson: null,       // null = 显示整章所有课
            sel: 0,
            q: "",
            toast: { msg: "", show: false },
            tipOpen: false,
            audio: { playing: false, cur: 0, dur: 0 },
            pdf: { loading: false, ready: false, error: "", page: 1, pages: 4, scale: 1.3, rendering: false },
            searchTimer: null
        };
    },
    computed: {
        chapters() { return this.catalog.chapters || []; },
        lessons() { return this.catalog.lessons || []; },
        items() { return this.catalog.items || []; },
        pages() { return this.catalog.pages || 4; },
        /* 每章的課數（章 > 課 > 條目三層，章后面跟的是課的数量） */
        chapterCounts() {
            const n = this.chapters.map(function () { return 0; });
            const seen = {};
            this.lessons.forEach(function (l) {
                if (n[l.chapter] === undefined) return;
                if (seen[l.chapter + "-" + l.no]) return;
                seen[l.chapter + "-" + l.no] = 1;
                n[l.chapter]++;
            });
            return n;
        },
        /* 全書一頁：按章分組、章內按課分組（沒有條目的空課自動略過） */
        chapterGroups() {
            const self = this, its = this.items;
            return this.chapters.map(function (c, ci) {
                const lessons = self.lessons.map(function (l, i) { return { l: l, i: i }; })
                    .filter(function (x) { return x.l.chapter === ci; })
                    .map(function (x) {
                        const items = its.map(function (it, i) { return { it: it, i: i }; })
                            .filter(function (y) { return y.it.lesson === x.i; });
                        return { l: x.l, i: x.i, items: items };
                    })
                    .filter(function (x) { return x.items.length > 0; });
                return { c: c, ci: ci, lessons: lessons,
                    nItems: lessons.reduce(function (s, x) { return s + x.items.length; }, 0) };
            }).filter(function (g) { return g.lessons.length > 0; });
        },
        /* 第二行只列「當前章」的課 */
        lessonChips() {
            const g = this.chapterGroups.filter(x => x.ci === this.chapter)[0];
            return g ? g.lessons : [];
        },
        selItem() { return this.items[this.sel] || null; },
        selLesson() { const it = this.selItem; return it ? this.lessons[it.lesson] : null; },
        selChapter() { const l = this.selLesson; return l ? this.chapters[l.chapter] : null; },
        stateHint() {
            const totals = "全書 " + this.chapters.length + " 章 · " + this.lessons.length + " 課 · " + this.items.length + " 個條目";
            // 目录页只显示全书总计；正在看原文 PDF 时额外显示当前 PDF 页码
            if (this.tab === "pdf") {
                return totals + " · 當前 <em>原文 PDF 第 " + this.pdf.page + " / " + this.pdf.pages + " 頁</em>";
            }
            return totals;
        },
        pdfPct() { return Math.round(this.pdf.scale * 100) + "%"; },
        audioPct() { return this.audio.dur ? Math.round(this.audio.cur / this.audio.dur * 100) : 0; },
        /* 当前条目录音的文字稿：按录音文件名取，缺失时返回空数组 */
        selLines() {
            const it = this.selItem, m = this.tr;
            if (!it || !m) return [];
            const rec = m[(it.mp3 || "").replace(/^.*\//, "")];
            return rec && rec.l ? rec.l : [];
        },
        /* 正在播放的那一句（以每句起点为界，播到下一句起点才换） */
        activeLine() {
            const L = this.selLines, t = this.audio.cur;
            let k = -1;
            for (let i = 0; i < L.length; i++) if (t + 0.06 >= L[i][0]) k = i;
            return k;
        },
        /* 没有文字稿时的说明：三张「表」是纯语音示范，识别不出可用文字 */
        scriptNote() {
            const it = this.selItem;
            if (!this.tr) return "錄音文字載入中…";
            if (it && it.kind === "表") return "此條目為聲調、聲母、韻母示範錄音，無文字稿。";
            return "此條目暫無錄音文字。";
        }
    },
    watch: {
        /* tab 现在由父组件（左侧栏按钮）控制，切到 PDF 时才惰性加载 PDF.js */
        tab(t) {
            if (t !== "pdf") return;
            this.$nextTick(async () => {
                const ok = await this.ensurePdf();
                if (ok && this.tab === "pdf") this.renderPage(this.pdf.page, true);
            });
        },
        activeLine(i) {
            if (i < 0) return;
            this.$nextTick(() => {
                const box = this.$refs.lineBox;
                const el = box && box.querySelector(".cat-line.active");
                if (!box || !el) return;
                const top = el.offsetTop, h = el.offsetHeight;
                if (top < box.scrollTop || top + h > box.scrollTop + box.clientHeight) {
                    box.scrollTop = top - box.clientHeight / 2 + h / 2;
                }
            });
        }
    },
    mounted() {
        /* 与基础/英语/日语页一致：点 ⓘ 与提示框之外的地方收起说明 */
        this._onDocClick = (e) => {
            if (!this.$el) return;
            const a = this.$el.querySelector(".tip-anchor");
            if (a && !a.contains(e.target)) this.tipOpen = false;
        };
        document.addEventListener("click", this._onDocClick);
        /* 窗口高度/宽度变化时，若提示框开着就重新算一次可用高度 */
        this._onResize = () => { if (this.tipOpen) this.fitTip(); };
        window.addEventListener("resize", this._onResize);
    },
    beforeUnmount() {
        document.removeEventListener("click", this._onDocClick);
        window.removeEventListener("resize", this._onResize);
    },
    methods: {
        /* 开合 ⓘ：内容放得下就按原高度整块显示，一点不缩；
   窗口放不下时才收到「窗口底 - 12px」并允许框内滚到底，ⓘ 始终露在外面可再点收起来 */
        toggleTip() {
            this.tipOpen = !this.tipOpen;
            if (this.tipOpen) this.fitTip();
        },
        fitTip() {
            this.$nextTick(() => {
                const t = this.$el && this.$el.querySelector(".cat-tip");
                if (!t) return;
                t.style.maxHeight = "";
                t.style.top = "";
                t.scrollTop = 0;                             // 每次打开都从「課本」第一行看起
                const m = 12;                                // 离容器底部至少留 12px
                const natH = t.scrollHeight;                 // 内容自然高度
                const top = t.getBoundingClientRect().top;   // 默认贴 ⓘ 下面
                // 提示框在左侧悬浮卡片里（卡片底边比窗口底高），可滚高度以该卡片底边为准，避免被圆角裁掉
                const card = this.$el.querySelector(".ws-main") || this.$el;
                const boxBottom = card.getBoundingClientRect().bottom;
                const h = Math.min(window.innerHeight, boxBottom) - m - top;
                t.style.maxHeight = natH <= h ? "none" : Math.round(h) + "px";
            });
        },
        /* 原书（香港教材）称粤语为「廣州話」，页面显示统一为「广东话」；
           数据与原文 PDF 仍保留原书用字，便于对照。 */
        disp(t) { return (t || "").replace(/廣州話/g, "广东话"); },
        itemsOf(li) {
            return this.items.map(function (it, i) { return { it: it, i: i }; })
                .filter(function (x) { return x.it.lesson === li; });
        },
        itemsOfChapter(ci) {
            return this.items.filter(function (it) { return it.chapter === ci; }).length;
        },
        fmtTime(s) {
            if (!isFinite(s) || s < 0) return "0:00";
            return Math.floor(s / 60) + ":" + ("0" + Math.floor(s % 60)).slice(-2);
        },
        showToast(msg) {
            this.toast.msg = msg;
            this.toast.show = true;
            clearTimeout(this.toast.timer);
            this.toast.timer = setTimeout(() => { this.toast.show = false; }, 2600);
        },
        /* 平滑滚动到目录里的某一块（章或課），不改变页面结构 */
        scrollToSection(sel, offset) {
            const area = this.$el.querySelector(".cat-area");
            const el = area && this.$el.querySelector(sel);
            if (!area || !el) return;
            const off = offset === undefined ? 12 : offset;
            const top = area.scrollTop + (el.getBoundingClientRect().top - area.getBoundingClientRect().top) - off;
            this._spyLock = Date.now() + 900;          // 平滑滚动期间别让滚动监听抢着改高亮
            if (area.scrollTo) area.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
            else area.scrollTop = Math.max(0, top);
            clearTimeout(this._spyTimer);
            this._spyTimer = setTimeout(() => { this._spyLock = 0; this.spyScroll(); }, 920);
        },
        /* 滚动时同步高亮：一级目录跟到当前章，二级目录跟到当前課 */
        onAreaScroll() {
            if (this._spyRaf) return;
            this._spyRaf = requestAnimationFrame(() => { this._spyRaf = 0; this.spyScroll(); });
        },
        spyScroll() {
            if (this._spyLock && Date.now() < this._spyLock) return;
            const area = this.$el.querySelector(".cat-area");
            if (!area) return;
            const base = area.getBoundingClientRect().top + 16;
            const atEnd = area.scrollTop >= area.scrollHeight - area.clientHeight - 4;
            let ci = -1;
            this.chapterGroups.forEach(g => {
                const ch = area.querySelector('[data-ci="' + g.ci + '"]');
                if (ch && ch.getBoundingClientRect().top <= base) ci = g.ci;
            });
            if (atEnd && this.chapterGroups.length) ci = this.chapterGroups[this.chapterGroups.length - 1].ci;
            /* 二的目录只在本章内找，跨章时归零（否则会出现「当前第四章 · 第九課」这种串章） */
            let li = null;
            const g = this.chapterGroups.filter(x => x.ci === ci)[0];
            if (g && !atEnd) {
                g.lessons.forEach(x => {
                    const el = area.querySelector('[data-li="' + x.i + '"]');
                    if (el && el.getBoundingClientRect().top <= base) li = x.i;
                });
            }
            if (ci > -1 && ci !== this.chapter) { this.chapter = ci; this.$emit("chapter", ci); }
            if (li !== this.lesson) this.lesson = li;
        },
        selectChapter(i) {
            this.chapter = i;
            this.lesson = null;
            this.tab = "list";
            this.$emit("chapter", i);
            const idx = this.items.findIndex(x => x.chapter === i);
            if (idx > -1) this.sel = idx;
            this.audio.playing = false;
            this.$nextTick(() => this.scrollToSection('[data-ci="' + i + '"]'));
        },
        selectLesson(li) {
            const l = this.lessons[li];
            if (!l) return;
            this.chapter = l.chapter;
            this.lesson = li;
            this.tab = "list";
            this.$emit("chapter", this.chapter);
            const idx = this.items.findIndex(x => x.lesson === li);
            if (idx > -1) this.sel = idx;
            this.audio.playing = false;
            this.$nextTick(() => this.scrollToSection('[data-li="' + li + '"]'));
        },
        selectItem(idx, narrow) {
            const it = this.items[idx];
            if (!it) return;
            this.sel = idx;
            this.chapter = it.chapter;
            if (narrow) this.lesson = it.lesson;
            this.audio.playing = false;
            this.audio.cur = 0;
            this.audio.dur = 0;
            this.$emit("chapter", this.chapter);
        },
        onSearchInput() {
            clearTimeout(this.searchTimer);
            if (!(this.q || "").trim()) return;
            this.searchTimer = setTimeout(() => this.doSearch(false), 260);
        },
        doSearch(blur) {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { if (blur) this.showToast("輸入課文或章節名稱"); return; }
            // 与基础学习一致：查询与目录（繁体原文）都归一化到简体，简体也能搜到
            const lq = toSimpText(q).toLowerCase();
            let idx = this.items.findIndex(it => {
                const s = toSimpText(this.disp(it.t)) + "|" + toSimpText(it.t);
                return s.toLowerCase().indexOf(lq) > -1;
            });
            if (idx < 0) {
                const li = this.lessons.findIndex(l => toSimpText(l.no + l.name).toLowerCase().indexOf(lq) > -1);
                if (li > -1) idx = this.items.findIndex(x => x.lesson === li);
            }
            if (idx < 0) {
                const ci = this.chapters.findIndex(c => toSimpText(c.no + c.name).toLowerCase().indexOf(lq) > -1);
                if (ci > -1) idx = this.items.findIndex(x => x.chapter === ci);
            }
            if (idx < 0) { this.showToast("目錄沒有「" + q + "」"); return; }
            this.tab = "list";
            this.selectItem(idx, true);
            this.$nextTick(() => {
                this.scrollToSection('.cat-item[data-idx="' + idx + '"]', 80);
                this.showToast("定位到「" + this.disp(this.items[idx].t) + "」");
            });
            if (blur) this.$el.querySelector(".search-input").blur();
        },
        /* ---- 音频：条目对应原书配套录音（需联网） ---- */
        playItem(idx) {
            if (this.sel === idx) { this.toggleAudio(); return; }
            this.selectItem(idx, false);
            this.$nextTick(() => this.toggleAudio());   // 等 audio 元素换成新条目后再播
        },
        toggleAudio() {
            const a = this.$refs.audio;
            if (!a || !this.selItem) return;
            if (a.paused) {
                const p = a.play();
                if (p && p.catch) p.catch(() => this.showToast("音頻載入失敗，請檢查網絡"));
            } else a.pause();
        },
        onTime(e) { this.audio.cur = e.target.currentTime; this.audio.dur = e.target.duration || 0; },
        /* 点文字稿的某一句：跳到该句起点并继续播 */
        seekLine(i) {
            const a = this.$refs.audio, L = this.selLines;
            if (!a || !L[i]) return;
            a.currentTime = L[i][0];
            this.audio.cur = L[i][0];
            if (a.paused) {
                const p = a.play();
                if (p && p.catch) p.catch(() => { });
            }
        },
        seekAudio(e) {
            const a = this.$refs.audio;
            if (!a || !this.audio.dur) return;
            const r = e.currentTarget.getBoundingClientRect();
            a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * this.audio.dur;
        },
        /* ---- 主区视图切换：交给父组件（左侧栏「原文 PDF」按钮） ---- */
        setTab(t) {
            if (this.tab === t) return;
            this.$emit("update:tab", t);
        },
        /* ---- PDF.js：base64 传数据，file:// 下无需 fetch/XHR ---- */
        async ensurePdf() {
            if (this.pdf.ready) return true;
            if (this.pdf.loading) return false;
            this.pdf.loading = true;
            this.pdf.error = "";
            try {
                if (!window.pdfjsLib) await catLoadScript("assets/vendor/pdf.min.js");
                if (!window.CATALOG_PDF_B64) await catLoadScript("data/catalog-pdf.js");
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = "assets/vendor/pdf.worker.min.js";
                const bin = atob(window.CATALOG_PDF_B64);
                const data = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
                CAT_PDF_DOC = await window.pdfjsLib.getDocument({ data: data }).promise;
                this.pdf.pages = CAT_PDF_DOC.numPages;
                this.pdf.ready = true;
            } catch (e) {
                this.pdf.error = "PDF 載入失敗：" + e.message;
            } finally {
                this.pdf.loading = false;
            }
            return this.pdf.ready;
        },
        async renderPage(n, force) {
            if (!CAT_PDF_DOC || !this.pdf.ready) return;
            n = Math.max(1, Math.min(this.pdf.pages, n));
            this.pdf.page = n;
            if (this.pdf.rendering && !force) return;
            const seq = ++CAT_RENDER_SEQ;
            this.pdf.rendering = true;
            try {
                const page = await CAT_PDF_DOC.getPage(n);
                if (seq !== CAT_RENDER_SEQ) return;
                const cv = this.$refs.pdfCanvas;
                if (!cv) return;
                const dpr = Math.min(window.devicePixelRatio || 1, 2);
                const vp = page.getViewport({ scale: this.pdf.scale * dpr });
                cv.width = Math.floor(vp.width);
                cv.height = Math.floor(vp.height);
                cv.style.width = Math.floor(vp.width / dpr) + "px";
                cv.style.height = Math.floor(vp.height / dpr) + "px";
                await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
            } catch (e) {
                this.showToast("PDF 渲染失敗：" + e.message);
            } finally {
                if (seq === CAT_RENDER_SEQ) this.pdf.rendering = false;
            }
        },
        zoom(d) {
            const s = Math.max(0.7, Math.min(2.6, +(this.pdf.scale + d).toFixed(2)));
            if (s === this.pdf.scale) return;
            this.pdf.scale = s;
            this.renderPage(this.pdf.page, true);
        },
        openItemPage() {
            if (!this.selItem) return;
            this.pdf.page = this.selItem.page;
            this.setTab("pdf");
            if (this.pdf.ready) this.$nextTick(() => this.renderPage(this.pdf.page, true));
        },
        gotoPage(n) { this.renderPage(n, true); }
    },
    template: `
<div class="catalog-view" :class="{'tab-pdf': tab==='pdf'}">
  <div class="ws-main">
  <div class="top-bar cat-top">
    <div class="top-left">
      <div class="study-tracker">
        <div class="study-toast" :class="{show: toast.show}">{{ toast.msg }}</div>
      </div>
    </div>
    <div class="top-actions">
        <span class="tip-anchor">
        <button class="info-btn" :class="{active: tipOpen}" @click.stop="toggleTip()" title="说明">i</button>
        <span class="doc-tip cat-tip" :class="{open: tipOpen}" @click.stop>
          <span class="doc-tip-label">來源：</span>
          <span class="doc-tip-row"><span class="source">《香港職場粵語教程》· 商務印書館</span></span>
          <span class="doc-tip-row"><span class="source">目錄與錄音取自 WorkplaceCantounese-Catalog.pdf</span></span>
          <span class="doc-tip-row"><span class="source">原文 PDF 由 PDF.js 渲染</span></span>
          <span class="doc-tip-row"><span class="source">錄音播放需聯網，錄音文字由粵語語音識別生成，僅供對照</span></span>
          <span class="doc-tip-label cat-tip-sec">章節：</span>
          <template v-for="g in chapterGroups" :key="'tip-' + g.ci">
            <span class="doc-tip-row">
              <span class="tip-key">{{ g.c.no }} {{ g.c.name }}<i class="cat-tip-n">{{ g.lessons.length }} 課 · {{ g.nItems }} 項</i></span>
              <span class="tail"><span class="meta">P{{ g.c.page }}</span></span>
            </span>
            <span class="doc-tip-row cat-tip-sub" v-for="x in g.lessons" :key="'tipl-' + x.i">
              <span class="tip-key">{{ x.l.no }} {{ x.l.name }}<i class="cat-tip-n">{{ x.items.length }} 項</i></span>
              <span class="tail"><span class="meta" v-if="x.items[0]">P{{ x.items[0].it.page }}</span></span>
            </span>
          </template>
          <span class="doc-tip-row"><span class="tip-key">合計</span>
            <span class="source">共 {{ chapters.length }} 章 · {{ lessons.length }} 課 · {{ items.length }} 個條目 · 原書目錄 {{ pages }} 頁</span></span>
        </span>
      </span>
      <div class="search-box">
        <input class="search-input" v-model="q" @input="onSearchInput" @keydown.enter.prevent="doSearch(true)" placeholder="搜尋課程目錄">
        <button class="search-btn" @click="doSearch(true)">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
          <span class="search-label">搜尋</span>
        </button>
      </div>
      <button class="learn-sub-btn" :class="{active: tab==='pdf'}"
              :title="tab==='pdf' ? '再點一次回到課程目錄' : '切換到原文 PDF'"
              @click="setTab(tab==='pdf' ? 'list' : 'pdf')">原文 PDF</button>
      <div class="top-hints">
        <span class="state-hint" v-html="stateHint"></span>
      </div>
    </div>
    <div class="stage-info group-stats" v-show="tab==='list'">
      <span v-for="(c,i) in chapters" :key="c.no" class="ks-item"
            :class="{active: chapter===i}" @click="selectChapter(i)">{{ c.no }} {{ c.name }}<b>{{ chapterCounts[i] }}</b><i class="cat-unit">課</i></span>
    </div>
    <div class="stage-info group-stats cat-lesson-stats" v-show="tab==='list'">
      <span v-for="x in lessonChips" :key="'l' + x.i" class="ks-item sub"
            :class="{active: lesson===x.i}" @click="selectLesson(x.i)">{{ x.l.no }} {{ x.l.name }}<b>{{ x.items.length }}</b><i class="cat-unit">項</i></span>
    </div>
  </div>
  <div class="workspace-cols">
  <div class="main-content cat-main">

    <div class="cat-area" v-show="tab==='list'" @scroll="onAreaScroll">
      <div class="cat-chapter" v-for="g in chapterGroups" :key="'c' + g.ci" :data-ci="g.ci">
        <div class="cat-lesson" v-for="x in g.lessons" :key="'l' + x.i" :data-li="x.i">
          <div class="cat-items">
            <div v-for="y in x.items" :key="y.i" class="cat-item"
                 :class="{active: sel===y.i}" :data-idx="y.i" @click="selectItem(y.i, false)">
              <span class="cat-kind">{{ y.it.kind }}</span>
              <span class="cat-item-name">{{ disp(y.it.t) }}</span>
              <span class="cat-item-page">P{{ y.it.page }}</span>
              <span class="cat-play" :class="{playing: sel===y.i && audio.playing}" @click.stop="playItem(y.i)">{{ sel===y.i && audio.playing ? '❚❚' : '▶' }}</span>
            </div>
          </div>
        </div>
      </div>
      <div class="cat-foot">目錄與錄音連結取自 WorkplaceCantounese-Catalog.pdf；錄音由商務印書館網站提供，播放需聯網。</div>
    </div>

    <div class="pdf-viewer" v-show="tab==='pdf'">
      <div class="pdf-toolbar">
        <button class="pdf-btn" :disabled="pdf.page<=1" @click="gotoPage(pdf.page-1)">上一頁</button>
        <span class="pdf-page-num">第 {{ pdf.page }} / {{ pdf.pages }} 頁</span>
        <button class="pdf-btn" :disabled="pdf.page>=pdf.pages" @click="gotoPage(pdf.page+1)">下一頁</button>
        <span class="pdf-sep"></span>
        <button class="pdf-btn" @click="zoom(-0.2)">縮小</button>
        <span class="pdf-scale">{{ pdfPct }}</span>
        <button class="pdf-btn" @click="zoom(0.2)">放大</button>
        <span class="pdf-sep"></span>
        <button class="pdf-btn" @click="openItemPage()">跳到當前條目所在頁</button>
        <span class="pdf-status" v-if="pdf.loading">載入 PDF.js…</span>
        <span class="pdf-status err" v-if="pdf.error">{{ pdf.error }}</span>
      </div>
      <div class="pdf-stage">
        <canvas ref="pdfCanvas" class="pdf-canvas"></canvas>
        <div class="pdf-loading" v-if="pdf.loading && !pdf.ready">正在準備原文 PDF…</div>
      </div>
    </div>
  </div>
  </div>
  </div>

  <div class="detail-panel open cat-detail">
    <div class="detail-content">
      <template v-if="tab==='pdf'">
        <div class="cat-detail-title">原文 PDF</div>
        <div class="detail-ipa">《香港職場粵語教程》· 商務印書館</div>

        <div class="detail-section">
          <h3>文件資料</h3>
          <div class="cat-meta-list">
            <div class="cat-meta-row"><span>檔案</span><b>WorkplaceCantounese-Catalog.pdf</b></div>
            <div class="cat-meta-row"><span>收錄</span><b>{{ chapters.length }} 章 · {{ lessons.length }} 課 · {{ items.length }} 個條目</b></div>
            <div class="cat-meta-row"><span>當前頁</span><b>第 {{ pdf.page }} / {{ pdf.pages }} 頁</b></div>
            <div class="cat-meta-row"><span>縮放</span><b>{{ pdfPct }}</b></div>
          </div>
        </div>

        <div class="detail-section">
          <h3>使用說明</h3>
          <div class="pdf-intro-list">
            <div class="pdf-intro-item">工具列可切換上一頁 / 下一頁，並以「縮小 / 放大」調整比例（70%–260%）。</div>
            <div class="pdf-intro-item">在「課程目錄」選好條目後，點工具列的「跳到當前條目所在頁」，可直接跳到該條目在原書中的頁碼。</div>
            <div class="pdf-intro-item">原文 PDF 已內嵌於本頁，由 PDF.js 在本機渲染，無需聯網。</div>
            <div class="pdf-intro-item">再點頂欄藍色的「原文 PDF」按鈕，即可回到課程目錄。</div>
          </div>
        </div>

        <div class="detail-section">
          <h3>原文說明</h3>
          <div class="tip-box">《香港職場粵語教程》目錄共 {{ chapters.length }} 章、{{ lessons.length }} 課、{{ items.length }} 個條目，分佈於 {{ pages }} 頁 PDF；每個條目在原書中均附一段錄音，涵蓋會話、例句、詞彙與語音練習。<br>原書稱粵語為「廣州話」（即廣東話），頁面統一顯示為「广东话」，原文 PDF 保留原書用字。</div>
        </div>
      </template>
      <template v-else>
      <div class="cat-detail-title" v-if="selItem">{{ disp(selItem.t) }}</div>
      <div class="detail-ipa" v-if="selLesson">{{ selChapter ? selChapter.no + ' ' + selChapter.name : '' }}　{{ selLesson.no }} {{ selLesson.name }}</div>

      <div class="detail-section">
        <h3>條目資料</h3>
        <div class="cat-meta-list">
          <div class="cat-meta-row"><span>類型</span><b>{{ selItem ? selItem.kind : '' }}</b></div>
          <div class="cat-meta-row"><span>目錄頁</span><b>第 {{ selItem ? selItem.page : '' }} 頁</b></div>
          <div class="cat-meta-row"><span>所屬課</span><b>{{ selLesson ? selLesson.no : '' }}</b></div>
        </div>
      </div>

      <div class="detail-section">
        <h3>課文錄音</h3>
        <div class="cat-audio">
          <button class="cat-audio-btn" @click="toggleAudio()">{{ audio.playing ? '❚❚' : '▶' }}</button>
          <div class="cat-audio-body">
            <div class="cat-progress" @click="seekAudio"><i :style="{width: audioPct + '%'}"></i></div>
            <div class="cat-audio-time">{{ fmtTime(audio.cur) }} / {{ fmtTime(audio.dur) }}</div>
          </div>
        </div>
        <audio :key="sel" ref="audio" :src="selItem ? selItem.mp3 : ''" preload="none"
               @timeupdate="onTime" @play="audio.playing=true" @pause="audio.playing=false"
               @ended="audio.playing=false" @error="showToast('音頻載入失敗，請檢查網絡')"></audio>
        <div class="cat-script" v-if="selLines.length">
          <div class="cat-script-head">錄音文字<em>播放到哪句就亮哪句 · 點句子可跳播</em></div>
          <div class="cat-script-box" ref="lineBox">
            <p class="cat-para">
              <span v-for="(ln, i) in selLines" :key="i" class="cat-line"
                    :class="{active: i===activeLine}" :title="fmtTime(ln[0])"
                    @click="seekLine(i)">{{ ln[2] }}</span>
            </p>
          </div>
        </div>
        <div class="cat-audio-note" v-else>{{ scriptNote }}</div>
        <div class="cat-audio-note">錄音連結取自原 PDF 的音頻註釋，需聯網播放；文字由粵語語音識別生成，僅供對照。</div>
      </div>

      <div class="detail-section">
        <h3>原文說明</h3>
        <div class="tip-box">《香港職場粵語教程》目錄共 {{ chapters.length }} 章、{{ lessons.length }} 課、{{ items.length }} 個條目，分佈於 4 頁 PDF；每個條目在原書中均附一段錄音，涵蓋會話、例句、詞彙與語音練習。<br>原書稱粵語為「廣州話」（即廣東話），頁面統一顯示為「广东话」，原文 PDF 保留原書用字。</div>
      </div>
      </template>
    </div>
  </div>
</div>`
};

/* ============================ 雅思 ============================ */
const IELTS_TOPICS = ["日常","社会","思维","自然","工作","健康","教育","情感","科学","旅行","经济","艺术","科技","政务","城市","环境","历史","体育","传媒"];
/* 英式 / 美式发音与例句朗读音频（word-atlas 开放数据，CC BY 4.0）：
   {kind}/{id}.mp3，kind = uk | us | ex（第一条例句）| ex2（第二条例句，部分词条有）。
   默认走官网静态资源，失败时自动换 jsDelivr 镜像重试。 */
const IELTS_AUDIO_BASES = [
    "https://0xlei.tech/words/atlas/audio/",
    "https://fastly.jsdelivr.net/gh/designfuchen/word-atlas@main/public/atlas/audio/"
];

const IeltsView = {
    name: "ielts-view",
    mixins: [studyMixin],
    data() {
        return {
            langId: "ielts",
            l10n: {
                start: "Start studying",
                runningPrefix: "Studying",
                elapsed: (ms) => ms < 60000 ? Math.floor(ms / 1000) + "s" : Math.floor(ms / 60000) + " min",
                dur: (ms) => { const t = Math.floor(ms / 60000); const h = Math.floor(t / 60); return h > 0 ? h + "h " + (t % 60) + "m" : (t % 60) + " min"; },
                total: (d) => "Studied " + d,
                last: (d) => "Last " + d,
                lastNone: "Last —"
            },
            learnMode: "basic",   // basic 基础学习 / advanced 进阶学习（内容待填，先留空页）
            words: markRaw(DATA_IELTS.words),
            letters: markRaw(DATA_IELTS.letters),
            letter: "A",
            groupMode: "letter",   // letter 字母 / cefr 等级 / topic 话题
            idx: { cefr: {}, topic: {} },
            mode: 1,            // 0 双显 / 1 只中文（默认）/ 2 只英文
            ipaMode: 2,          // 0 英式音标 / 1 美式音标 / 2 隐藏音标（默认）
            detail: "",
            q: "",
            found: "",
            searchTimer: null,
            audioKey: "",       // 正在播放的音频按钮：uk / us / ex / ex2
            defaultAccent: "us",   // 默认读音：us 美式（默认）/ uk 英式（点击词卡、释义、例词、例句时播放）
            favView: "",            // "" 普通词表 / "fav" 我的收藏 / "unfav" 未收藏
            favorites: readFavorites(FAVORITES_KEYS.ielts)   // 收藏的词（按收藏顺序）
        };
    },
    created() {
        const cefr = {}, topic = {};
        Object.keys(this.words).forEach(w => {
            const d = this.words[w];
            if (d.c) (cefr[d.c] = cefr[d.c] || []).push(w);
            if (d.t) (topic[d.t] = topic[d.t] || []).push(w);
        });
        this.idx = markRaw({ cefr: cefr, topic: topic });
    },
    computed: {
        groups() {
            if (this.groupMode === "cefr") {
                return ["A1", "A2", "B1", "B2", "C1", "C2"].map(k => ({
                    key: k, label: k, count: (this.idx.cefr[k] || []).length
                }));
            }
            if (this.groupMode === "topic") {
                return IELTS_TOPICS.map(t => ({
                    key: t, label: t, count: (this.idx.topic[t] || []).length
                }));
            }
            return "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(L => ({
                key: L, label: L, count: (this.letters[L] || []).length
            }));
        },
        wordsOfGroup() {
            if (this.groupMode === "cefr") return this.idx.cefr[this.letter] || [];
            if (this.groupMode === "topic") return this.idx.topic[this.letter] || [];
            return this.letters[this.letter] || [];
        },
        modeClass() { return ["mode-both", "mode-cn", "mode-en"][this.mode]; },
        stateHint() {
            const m = ["Chinese & English", "Chinese", "English"][this.mode];
            const def = this.defaultAccent === "us" ? "US" : "UK";
            const spk = '<span class="hint-speaker" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 6a8.5 8.5 0 0 1 0 12"></path></svg></span>';
            if (this.ipaMode === 2) return "Showing <em>" + m + "</em> · IPA hidden · " + spk + "<em>" + def + "</em>";
            const v = this.ipaMode === 0 ? "UK" : "US";
            return "Showing <em>" + m + "</em> · <em>" + v + "</em> IPA · " + spk + "<em>" + def + "</em>";
        },
        wordTotal() { return Object.keys(this.words).length; },
        detailData() { return this.words[this.detail] || null; },
        detailSenses() { return this.detailData ? (this.detailData.s || []) : []; },
        detailEx() { return this.detailData ? (this.detailData.ex || []) : []; },
        detailCol() {
            const c = window.DATA_IELTS_COL || {};
            const raw = c[this.detail] || [];
            return raw.map(function (x) {
                const i = x.indexOf("｜");
                return { en: i > -1 ? x.slice(0, i) : x, zh: i > -1 ? x.slice(i + 1) : "" };
            });
        },
        detailIpa() {
            // 详情恒显英美双音标，英式在前美式在后，不受音标按钮控制。
            // 词库只在英美读音不同时才给 us，其余词 us 为空 → 用 uk 回退，保证两套齐全。
            const d = this.detailData;
            if (!d) return "";
            const uk = d.uk || d.us || "";
            const us = d.us || uk;
            return "UK " + uk + "　US " + us;
        },
        /* ---- 我的收藏 / 未收藏 ---- */
        favSet() {
            const m = {};
            this.favorites.forEach(function (w) { m[w] = 1; });
            return m;
        },
        isFav() { return !!(this.detail && this.favSet[this.detail]); },
        favoriteCount() { return this.favorites.length; },
        /* 还没收藏的词数（「未收藏」按钮后面的数字） */
        unfavCount() {
            const set = this.favSet;
            const words = this.words;
            let n = 0;
            Object.keys(words).forEach(function (w) { if (!set[w]) n++; });
            return n;
        },
        /* 当前视图（全部 / 收藏 / 未收藏）下每个分组的词数，与 groups 一一对应 */
        stageCounts() {
            if (!this.favView) return this.groups.map(function (g) { return g.count; });
            const set = this.favSet, keepFav = this.favView === "fav";
            return this.groups.map(g => {
                const list = this.itemsOf(g);
                let n = 0;
                for (let i = 0; i < list.length; i++) if (!!set[list[i]] === keepFav) n++;
                return n;
            });
        },
        /* 网格里实际显示的分组（保持原分组顺序）：普通 = 全部；收藏 / 未收藏 = 过滤后的词，空分组不显示 */
        gridGroups() {
            if (!this.favView) return this.groups;
            const counts = this.stageCounts;
            return this.groups.filter(function (g, i) { return counts[i] > 0; });
        }
    },
    methods: {
        defaultItem() {
            const g = this.groups.find(x => x.count > 0);
            const list = g ? this.itemsOf(g) : [];
            return list[0] || "";
        },
        /* 当前视图（全部 / 收藏 / 未收藏）下某个分组要显示的词 */
        viewWordsOf(L) {
            const list = this.itemsOf({ key: L }) || [];
            if (!this.favView) return list;
            const set = this.favSet, keepFav = this.favView === "fav";
            return list.filter(function (w) { return !!set[w] === keepFav; });
        },
        itemsOf(g) {
            if (this.groupMode === "cefr") return this.idx.cefr[g.key] || [];
            if (this.groupMode === "topic") return this.idx.topic[g.key] || [];
            return this.letters[g.key] || [];
        },
        /* 搭配短语中把目标词标黄：先整体转义，再按词边界包 <em>，避免注入 */
        colEnHtml(en) {
            const esc = escHtml(en);
            const w = escHtml(this.detail);
            if (!w) return esc;
            const low = esc.toLowerCase(), lw = w.toLowerCase();
            let i = low.indexOf(lw);
            while (i > -1) {
                const before = i === 0 ? "" : low[i - 1];
                const after = low[i + lw.length] || "";
                if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) {
                    return esc.slice(0, i) + "<em>" + esc.slice(i, i + lw.length) + "</em>" + esc.slice(i + lw.length);
                }
                i = low.indexOf(lw, i + 1);
            }
            return esc;
        },
        onSectionChange(i, key) { if (this.letter !== key) this.letter = key; },
        selectLetter(L) {
            const list = this.viewWordsOf(L);
            if (!list.length) {
                this.showToast(this.favView === "fav" ? "该分组暂无收藏" : (this.favView === "unfav" ? "该分组没有未收藏的词" : "该分组暂无词"));
                return;
            }
            this.letter = L;
            // 点分组项时右侧详情展示该组第一个词
            this.detail = list[0];
            this.scrollToSection(L);
        },
        /* 收藏 / 取消收藏某个词（详情右上角星标 + 卡片右上角星标共用） */
        toggleFavItem(w) {
            if (!w) return;
            const i = this.favorites.indexOf(w);
            if (i > -1) this.favorites.splice(i, 1);
            else this.favorites.push(w);
            writeFavorites(FAVORITES_KEYS.ielts, this.favorites);
            this.showToast(i > -1 ? "已取消收藏「" + w + "」" : "已收藏「" + w + "」");
            if (this.favView) {
                this.$nextTick(() => {
                    this.invalidateSections();
                    // 当前高亮分组在当前视图（收藏 / 未收藏）里已经没有词了：高亮跳到还有词的第一个分组
                    const counts = this.stageCounts;
                    const cur = this.groups.findIndex(g => g.key === this.letter);
                    if (cur < 0 || !counts[cur]) {
                        const first = counts.findIndex(function (n) { return n > 0; });
                        if (first > -1) this.letter = this.groups[first].key;
                    }
                });
            }
        },
        /* 详情右上角星标：收藏 / 取消收藏当前词（只有基础学习能收藏） */
        toggleFav() { this.toggleFavItem(this.detail); },
        /* 「我的收藏 / 未收藏」按钮：打开对应页面；再点同一个按钮关闭回到完整词表；
           点另一个按钮直接在两个页面间切换（布局同基础学习：上方分组目录 + 下方词卡） */
        toggleFavView(v) {
            if (this.favView === v) {
                this.favView = "";
                this.found = "";
                this.invalidateSections();
                const back = this._mainScrollTop || 0;
                this.$nextTick(() => {
                    const ca = this.contentBox();
                    if (ca) ca.scrollTop = back;
                    this.syncActiveSection();
                });
                return;
            }
            if (!this.favView) {
                const ca = this.contentBox();
                this._mainScrollTop = ca ? ca.scrollTop : 0;
            }
            this.favView = v;
            this.found = "";
            this.invalidateSections();
            this.$nextTick(() => {
                const box = this.contentBox();
                if (box) box.scrollTop = 0;
                const counts = this.stageCounts;
                const first = counts.findIndex(function (n) { return n > 0; });
                if (first > -1) {
                    this.letter = this.groups[first].key;
                    const keepFav = this.favView === "fav";
                    const keep = this.detail && this.words[this.detail] && (!!this.favSet[this.detail] === keepFav);
                    if (!keep) {
                        const list = this.viewWordsOf(this.letter);
                        this.detail = list[0] || "";
                    }
                }
                this.syncActiveSection();
            });
        },
        setGroupMode(m) {
            if (this.groupMode === m) return;
            this.groupMode = m;
            this.invalidateSections();
            const counts = this.stageCounts;
            const first = counts.findIndex(n => n > 0);
            this.letter = first > -1 ? this.groups[first].key : "";
            // 切换分组模式后同样展示新模式第一组的第一个词
            if (this.letter) {
                const list = this.viewWordsOf(this.letter);
                if (list.length) this.detail = list[0];
            }
            this.$nextTick(() => {
                const ca = this.contentBox();
                if (ca) ca.scrollTop = 0;
            });
        },
        groupOfWord(w) {
            const d = this.words[w] || {};
            if (this.groupMode === "cefr") return d.c || "";
            if (this.groupMode === "topic") return d.t || "";
            return w[0].toUpperCase();
        },
        openDetail(w) {
            this.detail = w;
            this.markPick(w, w);
            // 先让 detail 监听里的 stopAudio 停掉上一段，再按「默认读音」播当前词
            this.$nextTick(() => { this.playDefaultWordAudio(); });
        },
        curGroupKey() { return this.letter; },
        applyBookmark(bm) {
            if (bm.mode) this.groupMode = bm.mode;
            this.letter = bm.group;
        },
        applyHome() {
            const g = this.groups.find(x => x.count > 0);
            this.letter = g ? g.key : "";
        },
        bmIndex(bm) { return this.wordsOfGroup.indexOf(bm.item); },
        closeDetail() { this.detail = ""; },
        firstZh(w) {
            const d = this.words[w];
            return d && d.s && d.s[0] ? d.s[0][1] : "";
        },
        cycleLang() {
            this.mode = (this.mode + 1) % 3;
        },
        cycleIpa() {
            this.ipaMode = (this.ipaMode + 1) % 3;
        },
        ipaBtnLabel() {
            // 按钮显示“下一步动作”
            return ["Show US IPA", "Hide IPA", "Show UK IPA"][this.ipaMode];
        },
        ipaOf(d) {
            if (!d) return "";
            if (this.ipaMode === 0) return d.uk || d.us || "";
            return d.us || d.uk || "";
        },
        langBtnLabel() { return ["Show Chinese", "Show English", "Show both"][this.mode]; },
        speak(text, accent) {
            this.speakText(text, accent === "us" ? "en-US" : "en-GB");
        },
        /* 切换默认读音：英式 UK ↔ 美式 US（点击词卡、详情词时播放） */
        toggleDefaultAccent() {
            this.defaultAccent = this.defaultAccent === "us" ? "uk" : "us";
        },
        /* 默认读音播放：优先词库录音（按当前默认读音选 uk/ 或 us/，需联网），
           加载失败时退回浏览器朗读（en-GB / en-US） */
        playDefaultWordAudio() {
            const w = this.detail;
            if (!w) return;
            const accent = this.defaultAccent === "us" ? "us" : "uk";
            const d = this.detailData;
            if (!d || !d.id) { this.speak(w, accent); return; }
            this.stopAudio();
            let base = 0;
            const audio = new Audio();
            this._audio = audio;
            this.audioKey = accent;      // 与详情里的 UK / US 按钮共用播放状态
            audio.onended = () => { if (this._audio === audio) this.audioKey = ""; };
            audio.onerror = () => {
                if (this._audio !== audio) return;
                if (base === 0 && IELTS_AUDIO_BASES[1]) {
                    base = 1;
                    audio.src = IELTS_AUDIO_BASES[1] + accent + "/" + d.id + ".mp3";
                    audio.play().catch(function () { });
                    return;
                }
                this.audioKey = "";
                // 词库录音加载失败（例如离线）：退回浏览器朗读
                this.speak(this.detail, accent);
            };
            audio.src = IELTS_AUDIO_BASES[0] + accent + "/" + d.id + ".mp3";
            audio.play().catch(function () { });
        },
        /* ---- 单词 / 例句音频：按词条 id 拼地址在线播放（word-atlas 开放数据，需联网） ---- */
        stopAudio() {
            if (this._audio) {
                try { this._audio.pause(); } catch (e) { }
                this._audio.onended = null;
                this._audio.onerror = null;
                this._audio = null;
            }
            if (window.speechSynthesis) window.speechSynthesis.cancel();
            if (this.audioKey) this.audioKey = "";
        },
        playAudio(kind, key) {
            const d = this.detailData;
            if (!d || !d.id) return;
            key = key || kind;
            // 再点一次正在播的按钮 = 停止
            if (this.audioKey === key && this._audio && !this._audio.paused) { this.stopAudio(); return; }
            this.stopAudio();
            let base = 0;
            const audio = new Audio();
            this._audio = audio;
            this.audioKey = key;
            audio.onended = () => { if (this._audio === audio) this.audioKey = ""; };
            audio.onerror = () => {
                if (this._audio !== audio) return;
                if (base === 0 && IELTS_AUDIO_BASES[1]) {
                    base = 1;
                    audio.src = IELTS_AUDIO_BASES[1] + kind + "/" + d.id + ".mp3";
                    audio.play().catch(function () { });
                    return;
                }
                if (this.audioKey === key) this.audioKey = "";
                this.showToast("音频载入失败，请检查网络");
            };
            audio.src = IELTS_AUDIO_BASES[0] + kind + "/" + d.id + ".mp3";
            audio.play().catch(function () { });
        },
        /* 例句录音在仓库里每种只有一条：例句一 = 英音（ex/，全部词都有），
           例句二 = 美音（ex2/，只有 m 的 16 位为 1 的部分词有）。
           每个例句都放 UK、US 两个按钮：有仓库录音的用仓库录音，没有的用浏览器语音合成 */
        hasEx2Audio() { const d = this.detailData; return !!(d && (d.m & 16)); },
        exHasRepoAudio(i, accent) {
            if (i === 0 && accent === "uk") return true;          // ex/：例句一 · 英音
            if (i === 1 && accent === "us") return this.hasEx2Audio();   // ex2/：例句二 · 美音（部分词）
            return false;
        },
        exAudioTitle(i, accent) {
            const zh = accent === "uk" ? "英音 UK" : "美音 US";
            return (this.exHasRepoAudio(i, accent) ? "播放例句朗读（" : "播放浏览器朗读（") + zh + "）";
        },
        playExAudio(i, accent) {
            const e = this.detailEx[i];
            if (!e) return;
            const key = "ex" + i + accent;
            if (this.exHasRepoAudio(i, accent)) {
                this.playAudio(i === 0 ? "ex" : "ex2", key);
                return;
            }
            // 没有仓库录音：用浏览器语音合成朗读（英音 en-GB / 美音 en-US）
            if (!window.speechSynthesis) { this.showToast("当前浏览器不支持朗读"); return; }
            if (this.audioKey === key && window.speechSynthesis.speaking) { this.stopAudio(); return; }
            this.stopAudio();
            const plain = String(e[0]).replace(/<[^>]+>/g, "");
            const u = this.speakText(plain, accent === "uk" ? "en-GB" : "en-US");
            if (u) {
                this.audioKey = key;
                u.onend = () => { if (this.audioKey === key) this.audioKey = ""; };
                u.onerror = () => { if (this.audioKey === key) this.audioKey = ""; };
            }
        },
        /* 释义里的英文解释可点击朗读：没有词库录音，用浏览器语音合成；
           口音跟随顶栏「默认读音」按钮（UK → en-GB / US → en-US） */
        playSenseAudio(i) {
            const s = this.detailSenses[i];
            if (!s || !s[2]) return;
            const key = "sense" + i;
            if (!window.speechSynthesis) { this.showToast("当前浏览器不支持朗读"); return; }
            if (this.audioKey === key && window.speechSynthesis.speaking) { this.stopAudio(); return; }
            this.stopAudio();
            const accent = this.defaultAccent === "us" ? "us" : "uk";
            const u = this.speakText(s[2], accent === "uk" ? "en-GB" : "en-US");
            if (u) {
                this.audioKey = key;
                u.onend = () => { if (this.audioKey === key) this.audioKey = ""; };
                u.onerror = () => { if (this.audioKey === key) this.audioKey = ""; };
            }
        },
        /* 例词（搭配短语）没有词库录音，点击时用浏览器语音合成朗读；
           口音跟随顶栏「默认读音」按钮（UK → en-GB / US → en-US） */
        playColAudio(i) {
            const c = this.detailCol[i];
            if (!c) return;
            const key = "col" + i;
            if (!window.speechSynthesis) { this.showToast("当前浏览器不支持朗读"); return; }
            if (this.audioKey === key && window.speechSynthesis.speaking) { this.stopAudio(); return; }
            this.stopAudio();
            const accent = this.defaultAccent === "us" ? "us" : "uk";
            const u = this.speakText(c.en, accent === "uk" ? "en-GB" : "en-US");
            if (u) {
                this.audioKey = key;
                u.onend = () => { if (this.audioKey === key) this.audioKey = ""; };
                u.onerror = () => { if (this.audioKey === key) this.audioKey = ""; };
            }
        },
        allWords() { return Object.keys(this.words); },
        /* 列出全部匹配：第一个保持原搜索优先级里最优的词（英文 精确 > 前缀 > 包含；
           没有英文命中再看中文释义三轮），其余命中一律按词库顺序（= 网格里卡片的先后）排，
           这样「下一个」按卡片顺序逐张走，不会跳过相邻的卡片（如 accept 与 acceptance 之间的 acceptable） */
        findWords(q) {
            const words = this.allWords();
            const lq = q.toLowerCase();
            const out = [];
            const seen = {};
            const push = (w, via) => { if (w && !seen[w]) { seen[w] = 1; out.push({ w: w, via: via }); } };
            const best = words.find(w => w.toLowerCase() === lq)
                || words.find(w => w.toLowerCase().indexOf(lq) === 0)
                || words.find(w => w.toLowerCase().indexOf(lq) > -1);
            if (best) {
                push(best, "en");
                words.forEach(w => { if (w.toLowerCase().indexOf(lq) > -1) push(w, "en"); });
                return out;
            }
            // 中文释义：简体/繁体归一化后三轮匹配
            if (!ieltsZhIndex) ieltsZhIndex = buildIeltsZhIndex(this.words);
            const bestZh = matchZh(q, ieltsZhIndex);
            if (!bestZh) return out;
            push(bestZh, "zh");
            ieltsZhIndex.forEach(function (e) { if (e[1].indexOf(q) > -1) push(e[0], "zh"); });
            return out;
        },
        onSearchInput() {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { this.resetToHome(); return; }
            this.searchTimer = setTimeout(() => this.doSearch(false), 260);
        },
        doSearch(blur) {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { if (blur) this.showToast("输入单词或中文释义"); return; }
            let hits, pos = 0;
            if (this._searchQ === q && this._searchHits && this._searchHits.length) {
                hits = this._searchHits;
                // 搜索按钮 / 回车：同一关键词跳到下一个匹配，到最后一个再回到第一个
                if (blur) pos = (this._searchPos + 1) % hits.length;
            } else {
                hits = this.findWords(q);
            }
            if (!hits.length) { this.showToast("词库没有「" + q + "」"); return; }
            this._searchQ = q; this._searchHits = hits; this._searchPos = pos;
            const r = hits[pos];
            const w = r.w;
            const key = this.groupOfWord(w);
            this.letter = key;
            const idx = this.wordsOfGroup.indexOf(w);
            this.detail = w;                     // 右侧详情栏同步显示搜到的词
            this.found = w;
            this.$nextTick(() => {
                this.scrollToCard(this.findCard(w));
                const label = this.groupMode === "letter" ? key + " 组" : key;
                const via = r.via === "zh" ? "「" + q + "」→ " + w + " · " : "";
                const total = hits.length > 1 ? "（" + (pos + 1) + " / " + hits.length + "）" : "";
                this.showToast(via + label + " · 第 " + (idx + 1) + " 词" + total);
            });
            if (blur) this.$el.querySelector(".search-input").blur();
        }
    },
    watch: {
        /* 换词 / 搜索定位到别的词时，停掉上一段音频 */
        detail() { this.stopAudio(); }
    },
    deactivated() { this.stopAudio(); },
    beforeUnmount() { this.stopAudio(); },
    template: `
<div class="view-layout view-ielts" :class="[modeClass, 'ipa-'+ipaMode]">
  <aside class="sidebar learn-sidebar">
    <div class="learn-menu">
      <button class="learn-btn" :class="{active: learnMode==='basic'}" @click="learnMode='basic'">
        <span class="learn-name">基础学习</span>
        <span class="learn-meta">{{ wordTotal }} 词 · IELTS</span>
      </button>
      <button class="learn-btn" :class="{active: learnMode==='advanced'}" @click="learnMode='advanced'">
        <span class="learn-name">进阶学习</span>
        <span class="learn-meta">待开放</span>
      </button>
    </div>
  </aside>
  <div class="workspace" v-show="learnMode==='basic'">
    <div class="ws-main">
    <div class="top-bar">
      <div class="top-left">
        <div class="study-tracker">
          <div class="study-toast" :class="{show: toast.show}">{{ toast.msg }}</div>
        </div>
      </div>
      <div class="top-actions">
        <span class="tip-anchor">
          <button class="info-btn" :class="{active: tipOpen}" @click.stop="toggleTip()" title="说明">i</button>
        <span class="doc-tip" :class="{open: tipOpen}" @click.stop>
          <span class="doc-tip-label">基于：</span>
          <span class="doc-tip-row"><span class="source">词库来源：https://github.com/designfuchen/word-atlas</span></span>
          <span class="doc-tip-row"><span class="source">7,298 个 IELTS 核心词 · 每词两条例句</span></span>
          <span class="doc-tip-row"><span class="source">释义：词性 + 中文 + 英文解释（senses[].en）</span></span>
          <span class="doc-tip-row"><span class="source">发音：英式 / 美式单词发音与例句朗读（22,905 段，需联网）</span></span>
          <span class="doc-tip-label">分组：</span>
          <span class="doc-tip-row"><span class="tip-key">字母 A–Z</span>
            <span class="source">共 26 组</span></span>
          <span class="doc-tip-row"><span class="tip-key">CEFR（Common European Framework of Reference for Languages · 欧洲语言共同参考框架）等级 A1–C2</span>
            <span class="source">共 6 组</span></span>
          <span class="doc-tip-row"><span class="tip-key">话题</span>
            <span class="source">共 19 类</span></span>
          <span class="doc-tip-row"><span class="tip-key">合计</span>
            <span class="source">共 {{ wordTotal }} 词</span></span>
          <span class="doc-tip-label">字体：</span>
          <span class="doc-tip-row"><span class="tip-key">英文</span>
            <span class="source">Arial 17px　#2c3e50　加粗（600）</span></span>
          <span class="doc-tip-row"><span class="tip-key">中文</span>
            <span class="source">微软雅黑 15px　#2c3e50　常规</span></span>
          <span class="doc-tip-row"><span class="tip-key">音标</span>
            <span class="source">Segoe UI 13px　#1976d2　常规</span></span>
        </span>
        </span>
        <div class="search-box">
          <input class="search-input" v-model="q" @input="onSearchInput" @keydown.enter.prevent="doSearch(true)" placeholder="Find word">
          <button class="search-btn" @click="doSearch(true)">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
            <span class="search-label">Search</span>
          </button>
        </div>
        <span class="fav-pair">
          <button class="toggle-btn fav-toggle" :class="{active: favView==='unfav'}" @click="toggleFavView('unfav')"
                  :title="favView==='unfav' ? '关闭未收藏，回到基础学习' : '查看未收藏的词'">
            未收藏<span class="fav-count">{{ unfavCount }}</span>
          </button>
          <button class="toggle-btn fav-toggle" :class="{active: favView==='fav'}" @click="toggleFavView('fav')"
                  :title="favView==='fav' ? '关闭我的收藏，回到基础学习' : '打开我的收藏'">
            <svg class="fav-star-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z"></path></svg>我的收藏<span class="fav-count" v-if="favoriteCount">{{ favoriteCount }}</span>
          </button>
        </span>
        <button class="toggle-btn" :class="{active: mode!==0}" @click="cycleLang()">{{ langBtnLabel() }}</button>
        <button class="toggle-btn" :class="{active: ipaMode!==0}" @click="cycleIpa()">{{ ipaBtnLabel() }}</button>
        <button class="audio-pill default-accent-pill" @click="toggleDefaultAccent()"
                :title="'默认读音：' + (defaultAccent==='us' ? '美式 US' : '英式 UK') + '（点击切换）'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 6a8.5 8.5 0 0 1 0 12"></path></svg>
          <span>{{ defaultAccent === 'us' ? 'US' : 'UK' }}</span>
        </button>
        <div class="top-hints">
          <span class="state-hint" v-html="stateHint"></span>
          <span class="bm-hint" v-if="bmText" @click="locateBookmark" title="点击定位到上次学到的位置">{{ bmText }}</span>
        </div>
      </div>
      <div class="stage-info group-stats">
        <div class="group-switch">
      <button class="gs-btn" :class="{active: groupMode==='letter'}" @click="setGroupMode('letter')">字母</button>
      <button class="gs-btn" :class="{active: groupMode==='cefr'}" @click="setGroupMode('cefr')">CEFR</button>
      <button class="gs-btn" :class="{active: groupMode==='topic'}" @click="setGroupMode('topic')">话题</button>
    </div>
        <span class="ks-wrap">
          <span v-for="(g,i) in groups" :key="g.key" class="ks-item" :class="{active: letter===g.key}" @click="selectLetter(g.key)">
            {{ g.label }}<b>{{ stageCounts[i] }}</b>
          </span>
        </span>
      </div>
    </div>
    <div class="workspace-cols">
    <div class="main-content">
    <ielts-grid :groups="gridGroups" :letters="letters" :idx="idx" :words="words"
                :group-mode="groupMode" :view-mode="favView" :fav-set="favSet"
                :found="found" :bm-key="bm && bm.item" :sel="detail"
                @pick="openDetail" @fav="toggleFavItem" @scrollsec="onGridScroll"></ielts-grid>
  </div>
  </div>
  </div>

  <div class="detail-panel open">
    <div class="detail-content">
      <button class="fav-star-btn" :class="{on: isFav}" v-if="detail" @click="toggleFav()"
              :title="isFav ? '取消收藏' : '收藏'" :aria-label="isFav ? '取消收藏' : '收藏'">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z"></path></svg>
      </button>
      <div class="detail-word" v-if="detail" @click="playDefaultWordAudio()" title="点击朗读默认读音">{{ detail }}</div>
      <div class="detail-ipa">{{ detailIpa }}</div>
      <div class="detail-audio-row" v-if="detail">
        <button class="audio-pill" :class="{playing: audioKey==='uk'}" @click="playAudio('uk')" title="播放英式发音">
          <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 6a8.5 8.5 0 0 1 0 12"></path></svg>
          <span>UK</span>
        </button>
        <button class="audio-pill" :class="{playing: audioKey==='us'}" @click="playAudio('us')" title="播放美式发音">
          <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 6a8.5 8.5 0 0 1 0 12"></path></svg>
          <span>US</span>
        </button>
      </div>

      <div class="detail-section senses" v-show="mode!==2">
        <h3>释义</h3>
        <div class="sense-list">
          <div v-for="(s,i) in detailSenses" :key="i" class="sense-item"
               :class="{playing: audioKey===('sense'+i)}"
               @click="playSenseAudio(i)"
               :title="'点击朗读英文释义（' + (defaultAccent === 'us' ? '美音 US' : '英音 UK') + '）'">
            <span class="sense-pos">{{ s[0] }}</span>
            <div class="sense-body">
              <span class="sense-zh">{{ s[1] }}</span>
              <div class="sense-en" v-if="s[2]">{{ s[2] }}</div>
            </div>
          </div>
          <div v-if="!detailSenses.length" class="empty-tip">暂无释义</div>
        </div>
      </div>

      <div class="detail-section collocations" v-if="detailCol.length">
        <h3>例词</h3>
        <div class="col-list">
          <div v-for="(c,i) in detailCol" :key="i" class="col-item"
               :class="{playing: audioKey===('col'+i)}"
               @click="playColAudio(i)"
               :title="'点击朗读（' + (defaultAccent === 'us' ? '美音 US' : '英音 UK') + '）'">
            <span class="col-en" v-html="colEnHtml(c.en)"></span><span class="col-zh">{{ c.zh }}</span>
          </div>
        </div>
      </div>

      <div class="detail-section">
        <h3>例句</h3>
        <div class="ex-list">
          <div v-for="(e,i) in detailEx" :key="i" class="ex-item"
               :class="{playing: audioKey===('ex'+i+'uk') || audioKey===('ex'+i+'us')}"
               @click="playExAudio(i, defaultAccent === 'us' ? 'us' : 'uk')"
               :title="'点击朗读例句（' + (defaultAccent === 'us' ? '美音 US' : '英音 UK') + '）'">
            <div class="ex-audio-btns">
              <button class="ex-audio-btn" :class="{playing: audioKey===('ex'+i+'uk')}"
                      @click.stop="playExAudio(i, 'uk')" :title="exAudioTitle(i, 'uk')">
                <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 6a8.5 8.5 0 0 1 0 12"></path></svg>
                <span>UK</span>
              </button>
              <button class="ex-audio-btn" :class="{playing: audioKey===('ex'+i+'us')}"
                      @click.stop="playExAudio(i, 'us')" :title="exAudioTitle(i, 'us')">
                <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"></path><path d="M16.5 8.5a5 5 0 0 1 0 7"></path><path d="M19 6a8.5 8.5 0 0 1 0 12"></path></svg>
                <span>US</span>
              </button>
            </div>
            <div class="ex-en"><span class="ex-num">{{ i+1 }}.</span> <span class="ex-sent" v-html="e[0]"></span></div>
            <div class="ex-zh">{{ e[1] }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
  </div>
  <div class="workspace empty-workspace" v-show="learnMode==='advanced'"></div>
</div>`
};

/* ============================ 日语 ============================ */
const KanaView = {
    name: "kana-view",
    mixins: [studyMixin],
    data() {
        return {
            langId: "kana",
            l10n: {
                start: "学習開始",
                runningPrefix: "学習中",
                elapsed: (ms) => ms < 60000 ? Math.floor(ms / 1000) + "秒" : Math.floor(ms / 60000) + "分",
                dur: (ms) => { const t = Math.floor(ms / 60000); const h = Math.floor(t / 60); return h > 0 ? h + "時間" + (t % 60) + "分" : (t % 60) + "分"; },
                total: (d) => "学習時間 " + d,
                last: (d) => "前回の学習 " + d,
                lastNone: "前回の学習 —"
            },
            learnMode: "basic",   // basic 基础学习 / advanced 进阶学习（内容待填，先留空页）
            scriptMode: 3,       // 默认罗马音（表示中：ローマ字）；0 平假名 / 1 片假名 / 2 平假名＋片假名 / 3 罗马音
            group: "",
            showRomaji: true,    // 是否显示罗马音
            detail: "",
            audioKey: "",           // 正在朗读的条目（用于高亮例词行）
            q: "",
            found: "",
            searchTimer: null,
            groups: [],
            index: {},
            favView: "",            // "" 普通假名表 / "fav" 我的收藏 / "unfav" 未收藏
            favorites: readFavorites(FAVORITES_KEYS.kana)   // 收藏的假名（按收藏顺序）
        };
    },
    created() {
        this.buildGroups();
        this.group = this.groups[0].key;
    },
    computed: {
        cells() {
            const g = this.groups.find(x => x.key === this.group);
            return g ? g.cells : [];
        },
        groupName() {
            const g = this.groups.find(x => x.key === this.group);
            return g ? g.full : this.group;
        },
        kanaCounts() {
            const n = i => (this.groups[i] && this.groups[i].cells.length) || 0;
            const seion = n(0), dakuon = n(1), yoon = n(2), special = n(3);
            return { seion: seion, dakuon: dakuon, yoon: yoon, special: special, total: seion + dakuon + yoon + special };
        },
        stateHint() {
            // 罗马音模式：卡片只显示罗马音，状态行也只写「ローマ字」
            if (this.scriptMode === 3) return "表示中：<em>ローマ字</em>";
            const sc = ["平仮名", "片仮名", "平仮名と片仮名"][this.scriptMode];
            return "表示中：<em>" + sc + "</em>・ローマ字" + (this.showRomaji ? "表示" : "非表示");
        },
        detailCell() {
            const k = this.index[this.detail];
            return k ? k.cell : null;
        },
        detailWords() { return this.detailCell ? (this.detailCell.words || []) : []; },
        detailSents() { return this.detailCell ? (this.detailCell.sents || []) : []; },
        /* ---- 我的收藏 / 未收藏 ---- */
        favSet() {
            const m = {};
            this.favorites.forEach(function (h) { m[h] = 1; });
            return m;
        },
        isFav() { return !!(this.detail && this.favSet[this.detail]); },
        favoriteCount() { return this.favorites.length; },
        /* 还没收藏的假名数（「未收藏」按钮后面的数字） */
        unfavCount() {
            const set = this.favSet;
            let n = 0;
            this.groups.forEach(function (g) {
                g.cells.forEach(function (c) { if (!set[c.h]) n++; });
            });
            return n;
        },
        /* 当前视图下各分组过滤后的结构（保持原来的五段表格布局，未命中的格子留空、整行空则省略），
           与 groups 一一对应（用来显示每个分组的数量 / 取第一个非空分组） */
        gridGroupsAll() {
            if (!this.favView) return this.groups;
            const set = this.favSet, keepFav = this.favView === "fav";
            const keepCell = function (c) { return !!set[c.h] === keepFav; };
            return this.groups.map(function (g) {
                const cells = g.cells.filter(keepCell);
                const rows = [];
                g.table.rows.forEach(function (r) {
                    const rc = r.cells.map(function (c) { return (c && keepCell(c)) ? c : undefined; });
                    if (rc.some(Boolean)) rows.push({ label: r.label, cells: rc });
                });
                return {
                    key: g.key, label: g.label, full: g.full, cells: cells,
                    table: { cols: g.table.cols, head: g.table.head, labeled: g.table.labeled, rows: rows }
                };
            });
        },
        stageCounts() { return this.gridGroupsAll.map(function (g) { return g.cells.length; }); },
        /* 网格里实际显示的分组：收藏 / 未收藏页过滤掉空分组，保持原分组顺序 */
        gridGroups() {
            if (!this.favView) return this.groups;
            return this.gridGroupsAll.filter(function (g) { return g.cells.length > 0; });
        }
    },
    methods: {
        /* 例词与例句里的当前假名标黄：先转义，再把目标假名包 <em>，
           与英语例句、粤语词语的高亮共用同一套样式 */
        kanaHi(text) {
            const esc = escHtml(text);
            const h = this.detailCell ? escHtml(this.detailCell.h) : "";
            if (!h) return esc;
            return esc.split(h).join("<em>" + h + "</em>");
        },
        buildGroups() {
            const D = DATA_KANA;
            const groups = [];
            const idx = {};
            const push = (key, label, cells, full) => {
                const real = cells.filter(c => c && c.h);
                groups.push({ key: key, label: label, full: full || key, cells: real });
                real.forEach((c, i) => { if (!idx[c.h]) idx[c.h] = { cell: c, group: key, i: i }; });
            };
            const flat = arr => arr.reduce((a, r) => a.concat(r.cells || r.items || []), []);

            // 按《中日交流标准日本语》入门发音单元的编排分组
            // 清音（五十音図，含拨音 ん）→ 浊音・半浊音 → 拗音 → 特殊音（促音・长音）
            push("清音", "あ", flat(D.SEION).concat([D.HATSUON]), "清音（轻音）");
            push("浊音・半浊音", "が", flat(D.DAKUON), "浊音・半浊音（带振动音）");
            push("拗音", "きゃ", flat(D.YOON), "拗音（组合音）");

            // 特殊音也要遵循平假名 / 片假名 / 平片 / 罗马字切换：促音的片假名是「ッ」，
            // 长音符「ー」两种写法相同
            const KATA = { "っ": "ッ", "ー": "ー" };
            const ROMAJI = { "っ": "sokuon", "ー": "chōon" };
            const rules = D.RULES.filter(r => r.t === "っ" || r.t === "ー").map(r => {
                // 蓝字（罗马音位）显示拉丁字母罗马音，和其它假名卡片一致（不再带「促音 · / 長音 ·」前缀）
                const sub = String(r.sub || "");
                const read = sub.indexOf("·") > -1 ? sub.slice(sub.lastIndexOf("·") + 1).trim() : sub;
                return {
                    h: r.t, k: KATA[r.t] || r.t, r: ROMAJI[r.t] || read, pos: sub, tip: r.cn,
                    words: (r.ex || []).map(e => ({ j: e[0], k: "", r: e[1], c: e[2] })),
                    sents: []
                };
            });
            push("特殊音", "っ", rules, "特殊音（促音・长音）");
            groups.forEach(g => { g.table = this.buildKanaTable(g); });
            this.groups = markRaw(groups);
            this.index = markRaw(idx);
        },
        buildKanaTable(g) {
            const SEG5 = ["あ段", "い段", "う段", "え段", "お段"];
            let cols = 5, head = SEG5, labeled = true, sizes = [], labels = [];
            if (g.key === "清音") {
                sizes = [5, 5, 5, 5, 5, 5, 5, 3, 5, 2, 1];
                labels = ["あ行", "か行", "さ行", "た行", "な行", "は行", "ま行", "や行", "ら行", "わ行", "ん"];
            } else if (g.key === "浊音・半浊音") {
                sizes = [5, 5, 5, 5, 5];
                labels = ["が行", "ざ行", "だ行", "ば行", "ぱ行"];
            } else if (g.key === "拗音") {
                // 拗音同样按五段排：きゃ(あ段) きゅ(う段) きょ(お段)，中间留空
                cols = 5;
                head = SEG5;
                sizes = Array(11).fill(3);
                labels = ["きゃ行", "しゃ行", "ちゃ行", "にゃ行", "ひゃ行", "みゃ行", "りゃ行", "ぎゃ行", "じゃ行", "びゃ行", "ぴゃ行"];
            } else {
                // 特殊音：沿用表头行的样式，在「っ」「ー」所在的两列上方分别标「促音」「長音」
                cols = 5;
                head = ["促音", "長音", "", "", ""];
                labeled = false;
                sizes = [g.cells.length];
                labels = [""];
            }
            let p = 0;
            const rows = sizes.map((n, ri) => {
                const slice = g.cells.slice(p, p + n);
                p += n;
                const row = new Array(cols).fill(null);
                if (n === 3 && (g.key === "清音" || g.key === "拗音")) { [0, 2, 4].forEach((pos, k) => row[pos] = slice[k]); }
                else if (n === 2 && g.key === "清音") { [0, 4].forEach((pos, k) => row[pos] = slice[k]); }
                else if (n === 1 && g.key === "清音") { row[0] = slice[0]; }
                else slice.forEach((c, k) => row[k] = c);
                return { label: labels[ri] || "", cells: row };
            });
            return { cols: cols, head: head, labeled: labeled, rows: rows };
        },
        tableStyle(g) {
            return { gridTemplateColumns: "56px repeat(" + g.table.cols + ", minmax(0, 1fr))" };
        },
        kanaOf(c) {
            if (this.scriptMode === 0) return c.h;
            if (this.scriptMode === 1) return c.k || c.h;
            if (this.scriptMode === 2) return c.k && c.k !== c.h ? c.h + "　" + c.k : c.h;
            return "";           // 罗马音模式：卡片只显示罗马音
        },
        onSectionChange(i, key) { if (this.group !== key) this.group = key; },
        defaultItem() {
            const g = this.groups.find(x => x.cells && x.cells.length);
            return g ? g.cells[0].h : "";
        },
        selectGroup(g) {
            const grp = this.gridGroupsAll.find(x => x.key === g);
            if (!grp || !grp.cells.length) {
                this.showToast(this.favView === "fav" ? "该分组暂无收藏" : (this.favView === "unfav" ? "该分组没有未收藏的假名" : "该分组暂无假名"));
                return;
            }
            this.group = g;
            // 点分组项时右侧详情展示该组第一个音
            this.detail = grp.cells[0].h;
            this.scrollToSection(g);
        },
        /* 收藏 / 取消收藏某个假名（详情右上角星标 + 卡片右上角星标共用） */
        toggleFavItem(h) {
            if (!h) return;
            const i = this.favorites.indexOf(h);
            if (i > -1) this.favorites.splice(i, 1);
            else this.favorites.push(h);
            writeFavorites(FAVORITES_KEYS.kana, this.favorites);
            this.showToast(i > -1 ? "已取消收藏「" + h + "」" : "已收藏「" + h + "」");
            if (this.favView) {
                this.$nextTick(() => {
                    this.invalidateSections();
                    // 当前高亮分组在当前视图（收藏 / 未收藏）里已经没有假名了：高亮跳到还有假名的第一个分组
                    const counts = this.stageCounts;
                    const cur = this.groups.findIndex(g => g.key === this.group);
                    if (cur < 0 || !counts[cur]) {
                        const first = counts.findIndex(function (n) { return n > 0; });
                        if (first > -1) this.group = this.groups[first].key;
                    }
                });
            }
        },
        /* 详情右上角星标：收藏 / 取消收藏当前假名（只有基础学习能收藏） */
        toggleFav() { this.toggleFavItem(this.detail); },
        /* 「我的收藏 / 未收藏」按钮：打开对应页面；再点同一个按钮关闭回到完整假名表；
           点另一个按钮直接在两个页面间切换（布局同基础学习：上方分组目录 + 下方假名表） */
        toggleFavView(v) {
            if (this.favView === v) {
                this.favView = "";
                this.found = "";
                this.invalidateSections();
                const back = this._mainScrollTop || 0;
                this.$nextTick(() => {
                    const ca = this.contentBox();
                    if (ca) ca.scrollTop = back;
                    this.syncActiveSection();
                });
                return;
            }
            if (!this.favView) {
                const ca = this.contentBox();
                this._mainScrollTop = ca ? ca.scrollTop : 0;
            }
            this.favView = v;
            this.found = "";
            this.invalidateSections();
            this.$nextTick(() => {
                const box = this.contentBox();
                if (box) box.scrollTop = 0;
                const counts = this.stageCounts;
                const first = counts.findIndex(function (n) { return n > 0; });
                if (first > -1) {
                    this.group = this.groups[first].key;
                    const keepFav = this.favView === "fav";
                    const keep = this.detail && this.index[this.detail] && (!!this.favSet[this.detail] === keepFav);
                    if (!keep) {
                        const grp = this.gridGroupsAll[first];
                        this.detail = grp && grp.cells.length ? grp.cells[0].h : "";
                    }
                }
                this.syncActiveSection();
            });
        },
        curGroupKey() { return this.group; },
        applyBookmark(bm) { if (bm.group) this.group = bm.group; },
        applyHome() {
            const g = this.groups.find(x => x.cells && x.cells.length);
            if (g) this.group = g.key;
        },
        bmIndex(bm) {
            const g = this.groups.find(x => x.key === bm.group);
            return g ? g.cells.findIndex(c => c.h === bm.item) : -1;
        },
        toggleScript() {
            this.scriptMode = (this.scriptMode + 1) % 4;
        },
        scriptBtnLabel() {
            return ["片仮名を表示", "平仮名と片仮名を表示", "ローマ字を表示", "平仮名を表示"][this.scriptMode];
        },
        toggleRomaji() { this.showRomaji = !this.showRomaji; },
        openDetail(h) {
            this.detail = h;
            const kk = this.index[h];
            this.markPick(h, kk && kk.cell ? kk.cell.h : h);
            // 点左侧假名卡 / 右侧顶部「あ ア」：直接读这个假名本身的音
            this.speak(h, "card");
        },
        closeDetail() { this.detail = ""; },
        /* 点读：key 用来标记当前正在朗读的条目（例词行蓝色高亮）；再点同一项停止 */
        speak(text, key) {
            if (!window.speechSynthesis) { this.showToast("当前浏览器不支持朗读"); return; }
            key = key || "card";
            if (this.audioKey === key && window.speechSynthesis.speaking) {
                window.speechSynthesis.cancel();
                this.audioKey = "";
                return;
            }
            if (this.audioKey) this.audioKey = "";
            const u = this.speakText(text, "ja-JP");
            if (u) {
                this.audioKey = key;
                u.onend = () => { if (this.audioKey === key) this.audioKey = ""; };
                u.onerror = () => { if (this.audioKey === key) this.audioKey = ""; };
            }
        },
        allCells() {
            const arr = [];
            this.groups.forEach(g => g.cells.forEach(c => arr.push(c)));
            return arr;
        },
        /* 列出全部匹配：假名/片假名 > 罗马音精确 > 罗马音前缀 > 例词命中。
           搜索按钮/回车在这些匹配间轮换 */
        findKanas(q) {
            const lq = q.toLowerCase();
            const all = this.allCells();
            const out = [];
            const seen = {};
            const push = (h) => { if (h && !seen[h]) { seen[h] = 1; out.push(h); } };
            if (this.index[q]) push(this.index[q].cell.h);
            all.forEach(c => { if ((c.r || "").toLowerCase() === lq) push(c.h); });
            all.forEach(c => { if ((c.r || "").toLowerCase().indexOf(lq) === 0) push(c.h); });
            all.forEach(c => { if (c.k === q) push(c.h); });
            if (!out.length) {
                all.forEach(c => {
                    if ((c.words || []).some(w => (w.c || "").indexOf(q) > -1 || (w.k || "").indexOf(q) > -1)) push(c.h);
                });
            }
            return out;
        },
        onSearchInput() {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { this.resetToHome(); return; }
            this.searchTimer = setTimeout(() => this.doSearch(false), 260);
        },
        doSearch(blur) {
            clearTimeout(this.searchTimer);
            const q = (this.q || "").trim();
            if (!q) { if (blur) this.showToast("输入假名、罗马音或中文"); return; }
            let hits, pos = 0;
            if (this._searchQ === q && this._searchHits && this._searchHits.length) {
                hits = this._searchHits;
                // 搜索按钮 / 回车：同一关键词跳到下一个匹配，到最后一个再回到第一个
                if (blur) pos = (this._searchPos + 1) % hits.length;
            } else {
                hits = this.findKanas(q);
            }
            if (!hits.length) { this.showToast("没有找到「" + q + "」"); return; }
            this._searchQ = q; this._searchHits = hits; this._searchPos = pos;
            const h = hits[pos];
            const k = this.index[h];
            this.group = k.group;
            this.detail = k.cell.h;              // 右侧详情栏同步显示搜到的假名
            this.found = k.cell.h;
            this.$nextTick(() => {
                this.scrollToCard(this.findCard(k.cell.h));
                const total = hits.length > 1 ? "（" + (pos + 1) + " / " + hits.length + "）" : "";
                this.showToast(k.group + " · 第 " + (k.i + 1) + " 个" + total);
            });
            if (blur) this.$el.querySelector(".search-input").blur();
        }
    },
    template: `
<div class="view-layout view-kana" :class="{'hide-romaji': !showRomaji && scriptMode!==3, 'mode-romaji': scriptMode===3}">
  <aside class="sidebar learn-sidebar">
    <div class="learn-menu">
      <button class="learn-btn" :class="{active: learnMode==='basic'}" @click="learnMode='basic'">
        <span class="learn-name">基础学习</span>
        <span class="learn-meta">假名 {{ kanaCounts.total }} 音</span>
      </button>
      <button class="learn-btn" :class="{active: learnMode==='advanced'}" @click="learnMode='advanced'">
        <span class="learn-name">进阶学习</span>
        <span class="learn-meta">待开放</span>
      </button>
    </div>
  </aside>
  <div class="workspace" v-show="learnMode==='basic'">
    <div class="ws-main">
    <div class="top-bar">
      <div class="top-left">
        <div class="study-tracker">
          <div class="study-toast" :class="{show: toast.show}">{{ toast.msg }}</div>
        </div>
      </div>
      <div class="top-actions">
        <span class="tip-anchor">
            <button class="info-btn" :class="{active: tipOpen}" @click.stop="toggleTip()" title="说明">i</button>
          <span class="doc-tip" :class="{open: tipOpen}" @click.stop>
            <span class="doc-tip-label">基于：</span>
            <span class="doc-tip-row"><span class="source">《中日交流标准日本语》五十音図、例词 / 例句参照该教材初级词汇整理</span></span>
            <span class="doc-tip-row"><span class="tip-key">平假名</span>
              <span class="source">由汉字草书演变，写日语固有词与语法助词，笔画圆润</span></span>
            <span class="doc-tip-row"><span class="tip-key">片假名</span>
              <span class="source">取自汉字楷书偏旁，写外来语、拟声词与强调，笔画方正</span></span>
            <span class="doc-tip-label">分组：</span>
            <span class="doc-tip-row"><span class="tip-key">清音（轻音）</span>
              <span class="source">共 {{ kanaCounts.seion }} 音</span></span>
            <span class="doc-tip-row"><span class="tip-key">浊音・半浊音（带振动音）</span>
              <span class="source">共 {{ kanaCounts.dakuon }} 音</span></span>
            <span class="doc-tip-row"><span class="tip-key">拗音（组合音）</span>
              <span class="source">共 {{ kanaCounts.yoon }} 音</span></span>
            <span class="doc-tip-row"><span class="tip-key">特殊音（促音・长音）</span>
              <span class="source">共 {{ kanaCounts.special }} 音</span></span>
            <span class="doc-tip-row"><span class="tip-key">合计</span>
              <span class="source">共 {{ kanaCounts.total }} 音</span></span>
            <span class="doc-tip-label">字体：</span>
            <span class="doc-tip-row"><span class="tip-key">假名</span>
              <span class="source">Yu Gothic 27px　#2c3e50　加粗（600）</span></span>
            <span class="doc-tip-row"><span class="tip-key">罗马音</span>
              <span class="source">Segoe UI 13px　#1976d2　常规</span></span>
          </span>
          </span>
        <div class="search-box">
          <input class="search-input" v-model="q" @input="onSearchInput" @keydown.enter.prevent="doSearch(true)" placeholder="仮名を検索">
          <button class="search-btn" @click="doSearch(true)">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
            <span class="search-label">検索</span>
          </button>
        </div>
        <span class="fav-pair">
          <button class="toggle-btn fav-toggle" :class="{active: favView==='unfav'}" @click="toggleFavView('unfav')"
                  :title="favView==='unfav' ? '关闭未收藏，回到基础学习' : '查看未收藏的假名'">
            未收藏<span class="fav-count">{{ unfavCount }}</span>
          </button>
          <button class="toggle-btn fav-toggle" :class="{active: favView==='fav'}" @click="toggleFavView('fav')"
                  :title="favView==='fav' ? '关闭我的收藏，回到基础学习' : '打开我的收藏'">
            <svg class="fav-star-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z"></path></svg>我的收藏<span class="fav-count" v-if="favoriteCount">{{ favoriteCount }}</span>
          </button>
        </span>
        <button class="toggle-btn" :class="{active: scriptMode!==0}" @click="toggleScript()">{{ scriptBtnLabel() }}</button>
        <button class="toggle-btn" :class="{active: !showRomaji}" @click="toggleRomaji()">{{ showRomaji ? 'ローマ字を非表示' : 'ローマ字を表示' }}</button>
        <div class="top-hints">
          <span class="state-hint" v-html="stateHint"></span>
          <span class="bm-hint" v-if="bmText" @click="locateBookmark" title="点击定位到上次学到的位置">{{ bmText }}</span>
        </div>
      </div>
      <div class="stage-info group-stats">
          <span v-for="(g,i) in groups" :key="g.key" class="ks-item" :class="{active: group===g.key}" @click="selectGroup(g.key)">
            {{ g.full }}<b>{{ stageCounts[i] }}</b>
          </span>
        </div>
    </div>
    <div class="workspace-cols">
    <div class="main-content">
    <kana-grid :groups="gridGroups" :script-mode="scriptMode" :show-romaji="showRomaji"
               :view-mode="favView" :fav-set="favSet"
               :found="found" :bm-key="bm && bm.item" :sel="detail"
               @pick="openDetail" @fav="toggleFavItem" @scrollsec="onGridScroll"></kana-grid>
  </div>
  </div>
  </div>

  <div class="detail-panel open">
    <div class="detail-content">
      <button class="fav-star-btn" :class="{on: isFav}" v-if="detailCell" @click="toggleFav()"
              :title="isFav ? '取消收藏' : '收藏'" :aria-label="isFav ? '取消收藏' : '收藏'">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z"></path></svg>
      </button>
      <div class="detail-word" v-if="detailCell" @click="openDetail(detail)">
        <span>{{ detailCell.h }}</span>
        <span class="detail-alt" v-if="detailCell.k && detailCell.k !== detailCell.h">{{ detailCell.k }}</span>
      </div>
      <div class="detail-ipa">{{ detailCell ? detailCell.r : '' }}</div>

      <div class="detail-section">
        <h3>发音要点</h3>
        <div class="kana-meta"><span class="sense-pos">{{ detailCell ? detailCell.pos : '' }}</span></div>
        <div class="tip-box">{{ detailCell ? detailCell.tip : '' }}</div>
      </div>

      <div class="detail-section">
        <h3>例词</h3>
        <div class="kw-list">
          <div v-for="(w,i) in detailWords" :key="i" class="kw-item" :class="{playing: audioKey===('kw'+i)}"
               :title="'点击朗读 ' + w.j" @click="speak(w.j, 'kw' + i)">
            <span class="kw-k" v-if="w.k && w.k !== '—'">{{ w.k }}</span>
            <span class="kw-jp" v-html="kanaHi(w.j)"></span>
            <span class="kw-r">{{ w.r }}</span>
            <span class="kw-c">{{ w.c }}</span>
          </div>
          <div v-if="!detailWords.length" class="empty-tip">暂无例词</div>
        </div>
      </div>

      <div class="detail-section">
        <h3>例句</h3>
        <div class="ex-list">
          <div v-for="(s,i) in detailSents" :key="i" class="ex-item" :class="{playing: audioKey===('ex'+i)}"
               :title="'点击朗读 ' + s.j" @click="speak(s.j, 'ex' + i)">
            <div class="ex-en">{{ i+1 }}. <span v-html="kanaHi(s.j)"></span></div>
            <div class="ex-r">{{ s.r }}</div>
            <div class="ex-zh">{{ s.c }}</div>
          </div>
          <div v-if="!detailSents.length" class="empty-tip">暂无例句</div>
        </div>
      </div>
    </div>
  </div>
  </div>
  <div class="workspace empty-workspace" v-show="learnMode==='advanced'"></div>
</div>`
};

/* =========================================================
   卡片网格子组件
   把数千张卡片隔离成独立更新边界：父视图的计时、滚动高亮、
   提示框等状态变化时，props 不变 → 子组件整体跳过 patch。
   点击用事件委托替代每张卡一个监听器。
   ========================================================= */
function gridPick(vm, e) {
    const t = e.target;
    if (!t || !t.closest) return;
    // 卡片右上角的收藏星按钮：只切换收藏，不打开详情 / 不朗读
    const fb = t.closest(".card-fav-btn");
    if (fb) {
        const card = fb.closest(".word-card");
        if (card && vm.$el.contains(card)) vm.$emit("fav", card.dataset.key);
        return;
    }
    const el = t.closest(".word-card");
    if (el && vm.$el.contains(el)) vm.$emit("pick", el.dataset.key);
}

const STAR_PATH = "M12 3.2 L14.8 8.5 L20.7 9.6 L16.6 13.9 L17.4 19.8 L12 17.2 L6.6 19.8 L7.4 13.9 L3.3 9.6 L9.2 8.5 Z";

const HanziGrid = {
    name: "hanzi-grid",
    props: {
        groups: Array, stages: Array, pinyin: Object,
        viewMode: { type: String, default: "" },
        favSet: { type: Object, default: null },     // 已收藏的字（右上角星标 + 完整列表页的框格高亮）
        found: String, bmKey: String, sel: String
    },
    emits: ["pick", "fav", "scrollsec"],
    methods: {
        onScroll() { this.$emit("scrollsec"); },
        onPick(e) { gridPick(this, e); },
        isFav(k) { return !!(this.favSet && this.favSet[k]); },
        /* 收藏 / 未收藏页里所有卡片本来就是同一类，不再叠加收藏框格 */
        isFaved(k) { return !this.viewMode && this.isFav(k); },
        /* 按分组 key（s1..s4）取该阶段的字：收藏模式下分组可能被过滤，不能用 v-for 下标 */
        stageChars(key) {
            const n = Number(String(key).replace(/\D/g, "")) - 1;
            return (this.stages[n] || "").split("");
        },
        faceHtml(c) { return hzFaceStatic(c); }
    },
    template: `
<div class="content-area" @scroll.passive="onScroll" @click="onPick">
  <div v-if="!groups.length" class="fav-empty">
    <div class="fav-empty-star">☆</div>
    <div class="fav-empty-title">{{ viewMode === 'unfav' ? '全部字都已收藏' : '还没有收藏的字' }}</div>
    <div class="fav-empty-sub">{{ viewMode === 'unfav' ? '没有未收藏的字了' : '点右侧详情右上角的 ☆ 即可收藏，收藏的字会显示在这里' }}</div>
  </div>
  <div v-for="g in groups" :key="g.key" class="group-section" :data-key="g.key">
    <div class="word-grid">
      <div v-for="c in stageChars(g.key)" :key="g.key + c" :data-key="c"
           v-memo="[c, found===c, bmKey===c, sel===c, isFav(c), isFaved(c)]"
           class="word-card" :class="{found: found===c, marked: bmKey===c, selected: sel===c, faved: isFaved(c)}">
        <button type="button" class="card-fav-btn" :class="{on: isFav(c)}" tabindex="-1"
                :title="isFav(c) ? '取消收藏' : '收藏'" :aria-label="isFav(c) ? '取消收藏' : '收藏'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"></path></svg>
        </button>
        <div class="word-face" v-html="faceHtml(c)"></div>
        <div class="word-ipa">{{ pinyin[c] || '—' }}</div>
      </div>
    </div>
  </div>
</div>`
};

const IeltsGrid = {
    name: "ielts-grid",
    props: {
        groups: Array, letters: Object, idx: Object, words: Object,
        groupMode: String,
        viewMode: { type: String, default: "" },
        favSet: { type: Object, default: null },     // 已收藏的词（右上角星标 + 完整列表页的框格高亮）
        found: String, bmKey: String, sel: String
    },
    emits: ["pick", "fav", "scrollsec"],
    methods: {
        onScroll() { this.$emit("scrollsec"); },
        onPick(e) { gridPick(this, e); },
        isFav(k) { return !!(this.favSet && this.favSet[k]); },
        isFaved(k) { return !this.viewMode && this.isFav(k); },
        itemsOf(g) {
            let list;
            if (this.groupMode === "cefr") list = this.idx.cefr[g.key] || [];
            else if (this.groupMode === "topic") list = this.idx.topic[g.key] || [];
            else list = this.letters[g.key] || [];
            // 收藏 / 未收藏页：只留当前视图的词（顺序不变）
            if (this.viewMode !== "fav" && this.viewMode !== "unfav") return list;
            const set = this.favSet || {}, keep = this.viewMode === "fav";
            return list.filter(function (w) { return !!set[w] === keep; });
        },
        /* 卡片中文释义：直接取右侧详情栏的释义（词性 + 中文，全部义项都列出） */
        sensesOf(w) {
            const d = this.words[w];
            return (d && d.s) || [];
        }
    },
    template: `
<div class="content-area" @scroll.passive="onScroll" @click="onPick">
  <div v-if="!groups.length" class="fav-empty">
    <div class="fav-empty-star">☆</div>
    <div class="fav-empty-title">{{ viewMode === 'unfav' ? '全部词都已收藏' : '还没有收藏的词' }}</div>
    <div class="fav-empty-sub">{{ viewMode === 'unfav' ? '没有未收藏的词了' : '点右侧详情右上角的 ☆ 即可收藏，收藏的词会显示在这里' }}</div>
  </div>
  <div v-for="g in groups" :key="g.key" class="group-section" :data-key="g.key">
    <div class="word-grid">
      <div v-for="w in itemsOf(g)" :key="g.key + w" :data-key="w"
           v-memo="[w, found===w, bmKey===w, sel===w, isFav(w), isFaved(w)]"
           class="word-card" :class="{found: found===w, marked: bmKey===w, selected: sel===w, faved: isFaved(w)}">
        <button type="button" class="card-fav-btn" :class="{on: isFav(w)}" tabindex="-1"
                :title="isFav(w) ? '取消收藏' : '收藏'" :aria-label="isFav(w) ? '取消收藏' : '收藏'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"></path></svg>
        </button>
        <div class="word-face">{{ w }}</div>
        <div class="word-zh">
          <div v-for="(s, si) in sensesOf(w)" :key="si" class="word-sense">
            <span class="word-sense-pos">{{ s[0] }}</span><span class="word-sense-zh">{{ s[1] }}</span>
          </div>
        </div>
        <div class="word-ipa"><span class="ipa-uk">{{ ((words[w]||{}).uk || (words[w]||{}).us || '') }}</span><span class="ipa-us">{{ ((words[w]||{}).us || (words[w]||{}).uk || '') }}</span></div>
      </div>
    </div>
  </div>
</div>`
};

const KanaGrid = {
    name: "kana-grid",
    props: {
        groups: Array, scriptMode: Number, showRomaji: Boolean,
        viewMode: { type: String, default: "" },
        favSet: { type: Object, default: null },     // 已收藏的假名（右上角星标 + 完整列表页的框格高亮）
        found: String, bmKey: String, sel: String
    },
    emits: ["pick", "fav", "scrollsec"],
    methods: {
        onScroll() { this.$emit("scrollsec"); },
        onPick(e) { gridPick(this, e); },
        isFav(k) { return !!(this.favSet && this.favSet[k]); },
        isFaved(k) { return !this.viewMode && this.isFav(k); },
        tableStyle(g) {
            return { gridTemplateColumns: "56px repeat(" + g.table.cols + ", minmax(0, 1fr))" };
        },
        kanaOf(c) {
            if (this.scriptMode === 0) return c.h;
            if (this.scriptMode === 1) return c.k || c.h;
            if (this.scriptMode === 2) return c.k && c.k !== c.h ? c.h + "　" + c.k : c.h;
            return "";           // 罗马音模式：卡片只显示罗马音
        }
    },
    template: `
<div class="content-area" @scroll.passive="onScroll" @click="onPick">
  <div v-if="!groups.length" class="fav-empty">
    <div class="fav-empty-star">☆</div>
    <div class="fav-empty-title">{{ viewMode === 'unfav' ? '全部假名都已收藏' : '还没有收藏的假名' }}</div>
    <div class="fav-empty-sub">{{ viewMode === 'unfav' ? '没有未收藏的假名了' : '点右侧详情右上角的 ☆ 即可收藏，收藏的假名会显示在这里' }}</div>
  </div>
  <div v-for="g in groups" :key="g.key" class="group-section" :data-key="g.key">
    <div class="kana-table" :style="tableStyle(g)">
      <span v-if="g.table.head.length" class="kt-corner"></span>
      <span v-for="(h,hi) in g.table.head" :key="'h'+hi" class="kt-head">{{ h }}</span>
      <template v-for="(row,ri) in g.table.rows" :key="'r'+ri">
        <span class="kt-row">{{ row.label }}</span>
        <div v-for="(c,ci) in row.cells" :key="'c'+ci" class="kt-cell">
          <div v-if="c" :data-key="c.h" class="word-card"
               v-memo="[c, scriptMode, showRomaji, found===c.h, bmKey===c.h, sel===c.h, isFav(c.h), isFaved(c.h)]"
               :class="{found: found===c.h, marked: bmKey===c.h, selected: sel===c.h, faved: isFaved(c.h)}">
            <button type="button" class="card-fav-btn" :class="{on: isFav(c.h)}" tabindex="-1"
                    :title="isFav(c.h) ? '取消收藏' : '收藏'" :aria-label="isFav(c.h) ? '取消收藏' : '收藏'">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"></path></svg>
            </button>
            <div class="word-face">{{ kanaOf(c) }}</div>
            <div class="word-ipa" v-show="showRomaji || scriptMode === 3">{{ c.r }}</div>
          </div>
        </div>
      </template>
    </div>
  </div>
</div>`
};

/* ============================ 根组件 ============================ */
const App = {
    data() {
        return {
            active: "hanzi",
            ready: false,          // 目标语言的数据就绪后才挂载视图，避免刷新时先闪一下广东话基础页
            tabs: [
                { id: "hanzi", name: "廣東話學習", view: "hanzi-view" },
                { id: "ielts", name: "English Learning", view: "ielts-view" },
                { id: "kana", name: "日本語学習", view: "kana-view" }
            ],
            run: studyRun,
            // 每次新打开页面检查一次月份；同一标签页刷新沿用已记录月份
            seasonMonth: (() => {
                try {
                    const opened = sessionStorage.getItem("study_season_opened_v1");
                    const savedMonth = sessionStorage.getItem("study_season_month_v1");
                    if (opened && savedMonth !== null && !isNaN(+savedMonth)) return +savedMonth;
                    const m = new Date().getMonth();
                    sessionStorage.setItem("study_season_opened_v1", "1");
                    sessionStorage.setItem("study_season_month_v1", String(m));
                    return m;
                } catch (e) {
                    return new Date().getMonth();
                }
            })(),
            gsToast: { msg: "", show: false, timer: null },
            chartOpen: false,
            chartRange: "7",       // 7 / 30 / 365，默认最近 7 天
            ranges: [
                { v: "7", t: "最近 7 天" },
                { v: "30", t: "最近一月" },
                { v: "365", t: "最近一年" }
            ]
        };
    },
    computed: {
        /* 品牌区季节主题：1–3月春、4–6月夏、7–9月秋、10–12月冬 */
        season() {
            const m = this.seasonMonth;
            if (m < 3) return "spring";
            if (m < 6) return "summer";
            if (m < 9) return "autumn";
            return "winter";
        },
        currentView() {
            const t = this.tabs.find(x => x.id === this.active);
            return t ? t.view : "hanzi-view";
        },
        /* 当前分项：决定这段时间记到谁头上 */
        activeTarget() {
            return studyTargetId(this.active, store.hanziMode);
        },
        progress() {
            return {
                hanzi: studyHanziTotal(),
                ielts: studyTotalOf("ielts"),
                kana: studyTotalOf("kana")
            };
        },
        lastTarget() {
            return studyLastTargetId();
        },
        lastText() {
            const id = this.lastTarget;
            if (!id) return "上次学习 —";
            return "上次学习 " + STUDY_TARGETS[id].name + " " + this.durText(studyStore.recs[id].lastMs);
        },
        sessionText() {
            const s = Math.floor(studyRun.elapsed / 1000);
            const mm = Math.floor(s / 60);
            const ss = s % 60;
            return (mm < 10 ? "0" + mm : mm) + ":" + (ss < 10 ? "0" + ss : ss);
        },
        /* 图表数据：7 天/30 天按天，一年按月汇总 */
        chartData() {
            const map = studyDaily.map || {};
            const out = [];
            const now = new Date();
            const blank = () => ({ hanzi: 0, ielts: 0, kana: 0 });
            const addRow = (b, row) => {
                if (!row) return;
                b.hanzi += (row.hanziBasic || 0) + (row.hanziAdvanced || 0);
                b.ielts += row.ielts || 0;
                b.kana += row.kana || 0;
            };
            if (this.chartRange === "365") {
                for (let i = 11; i >= 0; i--) {
                    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                    const b = Object.assign({ key: d.getFullYear() + "-" + (d.getMonth() + 1), label: (d.getMonth() + 1) + "月", showLabel: true }, blank());
                    out.push(b);
                }
                Object.keys(map).forEach(k => {
                    const p = k.split("-");
                    const idx = out.findIndex(b => b.key === p[0] + "-" + Number(p[1]));
                    if (idx >= 0) addRow(out[idx], map[k]);
                });
            } else {
                const n = this.chartRange === "30" ? 30 : 7;
                for (let i = n - 1; i >= 0; i--) {
                    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
                    const key = dayKeyOf(d.getTime());
                    const b = Object.assign({ key: key, label: (d.getMonth() + 1) + "/" + d.getDate() }, blank());
                    out.push(b);
                }
                out.forEach((b, i) => {
                    addRow(b, map[b.key]);
                    // 30 天太密，只标几个日期
                    if (n === 30) b.showLabel = (i % 5 === 0) || i === n - 1;
                    else b.showLabel = true;
                });
            }
            const max = Math.max(60000, ...out.map(b => b.hanzi + b.ielts + b.kana));
            out.forEach(b => {
                b.total = b.hanzi + b.ielts + b.kana;
                b.h = Math.round(b.hanzi / max * 132);
                b.e = Math.round(b.ielts / max * 132);
                b.k = Math.round(b.kana / max * 132);
                b.tip = b.label + "　廣東話 " + this.durText(b.hanzi)
                    + " · English " + this.durText(b.ielts)
                    + " · 日本語 " + this.durText(b.kana)
                    + "　合计 " + this.durText(b.total);
            });
            return out;
        },
        chartTotals() {
            const t = { hanzi: 0, ielts: 0, kana: 0, all: 0 };
            this.chartData.forEach(b => {
                t.hanzi += b.hanzi; t.ielts += b.ielts; t.kana += b.kana; t.all += b.total;
            });
            return t;
        },
        chartAvgText() {
            const days = this.chartRange === "365" ? 365 : Number(this.chartRange);
            return this.durText(Math.round(this.chartTotals.all / days));
        }
    },
    methods: {
        fmt(ms, id) {
            const L = {
                hanzi: { none: "尚未开始", prefix: "已学习 ", sub: "不足 1 分钟", unit: (h, m) => h > 0 ? h + "小时" + m + "分钟" : m + "分钟" },
                ielts: { none: "Not started", prefix: "Studied ", sub: "<1 min", unit: (h, m) => h > 0 ? h + "h " + m + "m" : m + " min" },
                kana: { none: "未開始", prefix: "学習 ", sub: "1分未満", unit: (h, m) => h > 0 ? h + "時間" + m + "分" : m + "分" }
            }[id] || { none: "尚未开始", prefix: "已学习 ", sub: "不足 1 分钟", unit: (h, m) => h > 0 ? h + "小时" + m + "分钟" : m + "分钟" };
            const totalMinutes = Math.floor(ms / 60000);
            const hours = Math.floor(totalMinutes / 60);
            const minutes = totalMinutes % 60;
            if (!ms) return L.none;
            if (ms < 60000) return L.prefix + L.sub;
            return L.prefix + L.unit(hours, minutes);
        },
        /* 顶部统计行用：分钟为单位，超过 1 小时写成「N 小時 M 分鐘」 */
        durText(ms) {
            if (ms > 0 && ms < 60000) return "不足 1 分钟";
            const t = Math.floor(ms / 60000);
            const h = Math.floor(t / 60);
            return h > 0 ? h + " 小时 " + (t % 60) + " 分钟" : (t % 60) + " 分钟";
        },
        gsShow(msg) {
            this.gsToast.msg = msg;
            this.gsToast.show = true;
            clearTimeout(this.gsToast.timer);
            this.gsToast.timer = setTimeout(() => { this.gsToast.show = false; }, 2600);
        },
        toggleStudy() {
            if (!this.run.running) { studyStart(); return; }
            const r = studyStop();
            if (r && !r.counted) { this.gsShow("本次不足 1 分钟，未计入"); return; }
            if (studyHooks.stop) studyHooks.stop();
        },
        selectTab(id) {
            const go = () => {
                this.active = id;
                try { localStorage.setItem("study_active_tab_v1", id); } catch (e) { }
                try { sessionStorage.setItem("study_active_tab_v1", id); } catch (e) { }
            };
            if (hasData(id)) { go(); return; }
            loadData(id).then(go).catch(function (e) {
                console.error("词库加载失败：" + e.message);
            });
        }
    },
    watch: {
        /* 记住当前打开的语言标签，刷新后仍停在同一个语言页面
           （sessionStorage 按标签页各存一份，多开标签页时互不覆盖；localStorage 供新开窗口回退） */
        active(v) {
            try { localStorage.setItem("study_active_tab_v1", v); } catch (e) { }
            try { sessionStorage.setItem("study_active_tab_v1", v); } catch (e) { }
        },
        /* 换标签或换「基础/进阶」时，正在跑的计时改记到新分项上（不中断） */
        activeTarget(v) { studySwitchTarget(v); }
    },
    mounted() {
        this._onDocClickChart = (e) => {
            if (!this.chartOpen) return;
            const box = this.$el.querySelector(".gs-chart, .gs-info");
            if (box && !box.contains(e.target)) this.chartOpen = false;
        };
        document.addEventListener("click", this._onDocClickChart);

    },
    beforeUnmount() {
        document.removeEventListener("click", this._onDocClickChart);

    },
    created() {
        studyRun.target = studyTargetId(this.active, store.hanziMode);
        let want = "";
        let need = "";     // 目标页面依赖、但尚未加载的数据文件
        try {
            let saved = "";
            try { saved = sessionStorage.getItem("study_active_tab_v1") || ""; } catch (e) { }
            if (!saved || !this.tabs.some(t => t.id === saved)) {
                try { saved = localStorage.getItem("study_active_tab_v1") || ""; } catch (e) { }
            }
            // 刷新只停在当前语言页面（当前标签页打开的语言），不按「上次学过的分项」跨语言跳转；
            // 每个语言页内部由各自的视图恢复：有该书签（学习进度）就回到书签位置，没有就停在基础学习第一个
            if (saved && this.tabs.some(t => t.id === saved)) want = saved;
            if (!want || !this.tabs.some(t => t.id === want)) want = "";
            // 广东话刷新后固定从基础学习开始，不需要预加载进阶目录；其它语言按需加载词库
            if (want && want !== "hanzi" && !hasData(want)) need = want;
        } catch (e) { want = ""; need = ""; }

        if (!want) { this.ready = true; return; }
        // 顶部标签立即指向目标语言；视图等所需数据到位后再挂载，
        // 避免加载数据期间先渲染出广东话基础学习页再跳走
        this.active = want;
        if (!need) { this.ready = true; return; }
        const self = this;
        loadData(need).then(function () { self.ready = true; }).catch(function () {
            self.active = "hanzi";
            self.ready = true;
        });
    },
    template: `
<div class="app">
  <header class="app-tabs">
    <div class="app-brand" :class="'season-' + season">
      <span v-if="season==='winter'" class="brand-snow" aria-hidden="true">
        <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
        <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
      </span>
      <span v-else-if="season==='spring'" class="brand-spring" aria-hidden="true">
        <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
        <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
      </span>
      <span v-else-if="season==='summer'" class="brand-summer" aria-hidden="true">
        <span class="pool-shimmer shimmer-a"></span>
        <span class="pool-shimmer shimmer-b"></span>
        <span class="dive-splash"></span>
        <i class="pool-glint gl1"></i><i class="pool-glint gl2"></i>
        <i class="pool-glint gl3"></i><i class="pool-glint gl4"></i>
        <i class="pool-glint gl5"></i><i class="pool-glint gl6"></i>
      </span>
      <span v-else class="brand-autumn" aria-hidden="true">
        <svg class="halloween-bat bat1" viewBox="0 0 28 14"><path d="M14 6C12 2 9 1 6 2c1 1.5 1.5 3 0 5 2-1 4-.5 5.5 1 1-1.2 1.7-1.5 2.5.5.8-2 1.5-1.7 2.5-.5C18 6.5 20 6 22 7c-1.5-2-1-3.5 0-5-3-1-6 0-8 4Z" fill="currentColor"/></svg>
        <svg class="halloween-bat bat2" viewBox="0 0 28 14"><path d="M14 6C12 2 9 1 6 2c1 1.5 1.5 3 0 5 2-1 4-.5 5.5 1 1-1.2 1.7-1.5 2.5.5.8-2 1.5-1.7 2.5-.5C18 6.5 20 6 22 7c-1.5-2-1-3.5 0-5-3-1-6 0-8 4Z" fill="currentColor"/></svg>
        <i class="autumn-spark sp1"></i><i class="autumn-spark sp2"></i>
        <i class="autumn-spark sp3"></i><i class="autumn-spark sp4"></i>
      </span>
      <span class="brand-logo-wrap">
        <svg class="brand-logo" viewBox="0 0 32 32" aria-hidden="true">
          <rect x="1" y="1" width="30" height="30" rx="9" fill="#1976d2"></rect>
          <path d="M16 10.4c-2.6-1.8-5.4-2.3-8.5-1.8v12.1c3.1-.5 5.9 0 8.5 1.8 2.6-1.8 5.4-2.3 8.5-1.8V8.6c-3.1-.5-5.9 0-8.5 1.8z" fill="#fff"></path>
          <path d="M16 10.4v12.1" stroke="#1976d2" stroke-width="1.4" stroke-linecap="round"></path>
          <path d="M10.2 13.4h3.4M10.2 16.4h3.4M18.4 13.4h3.4M18.4 16.4h3.4" stroke="#1976d2" stroke-width="1.2" stroke-linecap="round"></path>
        </svg>
        <svg v-if="season==='winter'" class="santa-hat" viewBox="0 0 32 28" aria-hidden="true">
          <path d="M25 22 C23 12 18 5 8 3 C11 8 12 15 6 22 Z" fill="#E53935"></path>
          <path d="M22 22 C20 15 17 10 12 7 C15 11 16 16 15 22 Z" fill="#C62828" opacity="0.35"></path>
          <rect x="3.5" y="20.5" width="26" height="6.5" rx="3.25" fill="#fff" stroke="#D6E4F2" stroke-width="0.9"></rect>
          <circle cx="7.6" cy="3.3" r="3.3" fill="#fff" stroke="#D6E4F2" stroke-width="0.9"></circle>
        </svg>
        <svg v-else-if="season==='spring'" class="season-accessory pikmin-flower" viewBox="0 0 26 22" aria-hidden="true">
          <path d="M13 21.2C12.6 18.4 12.4 15.6 12.8 12.6" stroke="#43A047" stroke-width="2" fill="none" stroke-linecap="round"></path>
          <path d="M12.8 18.1C9.8 17.6 6.9 15.7 5.4 13.4 8 13.2 11 14.7 12.8 18.1Z" fill="#66BB6A"></path>
          <path d="M12.8 16.2C14.8 12.6 18 10.8 21 10.9 19.8 14.2 16.7 16.2 12.8 16.2Z" fill="#81C784"></path>
          <path d="M12.9 18.2C10.8 18.2 8.9 17.7 7.3 16.8" stroke="#43A047" stroke-width=".7" fill="none" stroke-linecap="round" opacity=".5"></path>
          <g transform="translate(12.8 8.2)">
            <g class="pikmin-bloom">
              <ellipse cx="0" cy="-3.9" rx="2.8" ry="3.9" fill="#FFF4F9" stroke="#F48FB1" stroke-width=".75"></ellipse>
              <ellipse cx="0" cy="-3.9" rx="2.8" ry="3.9" fill="#FFF4F9" stroke="#F48FB1" stroke-width=".75" transform="rotate(72)"></ellipse>
              <ellipse cx="0" cy="-3.9" rx="2.8" ry="3.9" fill="#FFF4F9" stroke="#F48FB1" stroke-width=".75" transform="rotate(144)"></ellipse>
              <ellipse cx="0" cy="-3.9" rx="2.8" ry="3.9" fill="#FFF4F9" stroke="#F48FB1" stroke-width=".75" transform="rotate(216)"></ellipse>
              <ellipse cx="0" cy="-3.9" rx="2.8" ry="3.9" fill="#FFF4F9" stroke="#F48FB1" stroke-width=".75" transform="rotate(288)"></ellipse>
              <circle r="2.6" fill="#FFD54F" stroke="#F9A825" stroke-width=".55"></circle>
              <circle cx="-.9" cy="-.9" r=".7" fill="#FFF59D" opacity=".9"></circle>
            </g>
          </g>
        </svg>
      </span>
      <span class="brand-text">語言學習系統</span>
      <svg v-if="season==='autumn'" class="season-accessory pumpkin" viewBox="0 0 28 26" aria-hidden="true">
        <path d="M14 6C14 3.5 15.5 2 17.5 2" stroke="#5D4037" stroke-width="1.8" fill="none" stroke-linecap="round"></path>
        <path d="M15 5C17 3 20 3 21 4.2 19 5.4 17 5.6 15 5Z" fill="#66BB6A"></path>
        <ellipse cx="14" cy="14" rx="11" ry="8.5" fill="#FB8C00"></ellipse>
        <path d="M14 5.8C10 8 10 20 14 22.2M14 5.8C18 8 18 20 14 22.2" stroke="#EF6C00" stroke-width="1.2" fill="none"></path>
        <path d="M8 12 10.5 14.2 7.5 14.8Z" fill="#4E342E"></path>
        <path d="M20 12 17.5 14.2 20.5 14.8Z" fill="#4E342E"></path>
        <path d="M9 17Q14 21 19 17Q16.5 19 14 18Q11.5 19 9 17Z" fill="#4E342E"></path>
      </svg>
      <span v-if="season==='summer'" class="brand-swimmer" aria-hidden="true">
        <svg viewBox="0 0 36 40">
          <path d="M15.4 25 15 36" stroke="#FFBF8A" stroke-width="3.2" stroke-linecap="round" fill="none"></path>
          <path d="M20.6 25 21 36" stroke="#FFAD73" stroke-width="3.2" stroke-linecap="round" fill="none"></path>
          <path d="M14 15C11.4 10.4 12 5.4 16.8 1.8" stroke="#FFBF8A" stroke-width="3" stroke-linecap="round" fill="none"></path>
          <path d="M22 15C24.6 10.4 24 5.4 19.2 1.8" stroke="#FFAD73" stroke-width="3" stroke-linecap="round" fill="none"></path>
          <circle cx="18" cy="1.8" r="1.6" fill="#FFD0A0"></circle>
          <path d="M13.8 14.5C13.2 12.5 15 11.5 18 11.5 21 11.5 22.8 12.5 22.2 14.5L21.8 24C21.6 26.2 20.4 27.2 18 27.2 15.6 27.2 14.4 26.2 14.2 24Z" fill="#FF6F61"></path>
          <path d="M15 17.2C17 18.2 19 18.2 21 17.2" stroke="#fff" stroke-opacity=".45" stroke-width="1.2" fill="none" stroke-linecap="round"></path>
          <circle cx="18" cy="8.8" r="4.7" fill="#FFD0A0"></circle>
          <path d="M13.3 8.4C13.6 3.8 19.2 2.8 22.7 6.1 22.9 7.1 22.8 8.1 22.5 9.1 19.9 6.9 15.9 7.1 13.3 8.4Z" fill="#26C6DA"></path>
          <path d="M14.7 9.5Q18 11 21.3 9.5" stroke="#1976d2" stroke-width="1.2" fill="none" stroke-linecap="round"></path>
        </svg>
      </span>
    </div>
    <button v-for="t in tabs" :key="t.id" class="tab" :class="{active: active===t.id}" @click="selectTab(t.id)">
      <span class="tab-name">{{ t.name }}</span>
      <span class="tab-time">{{ fmt(progress[t.id], t.id) }}</span>
    </button>
    <div class="global-study">
      <div class="gs-stats">
        <span class="gs-line">
          <span class="gs-item">廣東話<b>{{ durText(progress.hanzi) }}</b></span>
          <span class="gs-sep">·</span>
          <span class="gs-item">English<b>{{ durText(progress.ielts) }}</b></span>
          <span class="gs-sep">·</span>
          <span class="gs-item">日本語<b>{{ durText(progress.kana) }}</b></span>
        </span>
        <span class="gs-last">{{ lastText }}</span>
      </div>
      <button class="info-btn gs-info" :class="{active: chartOpen}" title="我的学习情况" @click.stop="chartOpen = !chartOpen">i</button>
      <div class="gs-chart" :class="{open: chartOpen}" v-if="chartOpen" @click.stop>
        <div class="gsc-head">
          <span class="gsc-title">我的学习情况</span>
          <span class="gsc-tabs">
            <button v-for="r in ranges" :key="r.v" class="gsc-tab" :class="{active: chartRange===r.v}"
                    @click="chartRange=r.v">{{ r.t }}</button>
          </span>
        </div>
        <div class="gsc-legend">
          <span><i class="gsc-dot d-h"></i>廣東話 {{ durText(chartTotals.hanzi) }}</span>
          <span><i class="gsc-dot d-e"></i>English {{ durText(chartTotals.ielts) }}</span>
          <span><i class="gsc-dot d-k"></i>日本語 {{ durText(chartTotals.kana) }}</span>
        </div>
        <div class="gsc-plot">
          <div v-for="b in chartData" :key="b.key" class="gsc-col" :title="b.tip">
            <span class="gsc-stack">
              <i class="gsc-bar b-h" :style="{height: b.h + 'px'}"></i>
              <i class="gsc-bar b-e" :style="{height: b.e + 'px'}"></i>
              <i class="gsc-bar b-k" :style="{height: b.k + 'px'}"></i>
            </span>
            <span class="gsc-x" :class="{dim: !b.showLabel}">{{ b.showLabel ? b.label : '' }}</span>
          </div>
          <div class="gsc-empty" v-if="!chartTotals.all">还没有学习记录，点「开始学习」开始累计</div>
        </div>
        <div class="gsc-foot">
          <span>合计 {{ durText(chartTotals.all) }}</span>
          <span>平均每日 {{ chartAvgText }}</span>
        </div>

      </div>
      <button class="gs-btn" :class="{running: run.running}" :title="run.running ? '结束本次学习' : '开始计时，切换语言或基础/进阶都会继续累计'" @click="toggleStudy()">
        <span v-if="run.running" class="study-dot"></span>
        <span>{{ run.running ? "学习中 " + sessionText : "开始学习" }}</span>
      </button>
      <div class="gs-toast" :class="{show: gsToast.show}">{{ gsToast.msg }}</div>
    </div>
  </header>
  <div class="app-body">
    <keep-alive v-if="ready">
      <component :is="currentView"></component>
    </keep-alive>
  </div>
</div>`
};

createApp(App)
    .component("hanzi-view", HanziView)
    .component("catalog-view", CatalogView)
    .component("ielts-view", IeltsView)
    .component("kana-view", KanaView)
    .component("hanzi-grid", HanziGrid)
    .component("ielts-grid", IeltsGrid)
    .component("kana-grid", KanaGrid)
    .mount("#app");






