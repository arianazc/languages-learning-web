# 语言学习 · Language Learning

一个打开浏览器就能用的三语学习网页：**廣東話（香港粵語）、English（IELTS 词汇）、日本語（五十音）**。
无需安装、无需构建，一个页面同时管理三种语言的学习进度、收藏与学习时间。

A ready-to-use web app for learning three languages in one place: **Cantonese, English (IELTS vocabulary), and Japanese (kana)**. No installation or build step required — just open it in a browser.

![春 · Spring](assets/brand/spring.svg) ![夏 · Summer](assets/brand/summer.svg) ![秋 · Autumn](assets/brand/autumn.svg) ![冬 · Winter](assets/brand/winter.svg)

[中文说明](#中文说明) ｜ [English](#english)

---

## 中文说明

### 这个网站适合谁

- 想从零开始认识**香港粤语**常用字、掌握粤拼拼读，或想进入香港职场的人
- 正在备考 **IELTS**、想系统过一遍核心词汇（释义、搭配、例句、英美发音）的人
- 想记住**日语五十音**（平假名 / 片假名 / 拗音 / 促音・长音）并顺带积累例词例句的人

### 三种语言

#### 廣東話學習

- **基础学习**：4,879 个常用字，分为第一、二、三阶段及「口语字」四个阶段
- 支持 **简体 / 繁体 / 简繁对照** 显示，粤拼（Jyutping）可随时显示或隐藏
- 右侧详情：粤拼、常用词语（附粤拼，点击词语即可朗读）
- 点击字卡即可朗读，优先使用系统粤语语音（香港粤语），没有时退回普通话并提示
- **搜索**：支持汉字与粤拼，搜索按钮 / 回车可在全部匹配中依次跳转
- **我的收藏 / 未收藏**：可收藏任意字，目录与计数实时联动；未收藏按钮同时显示剩余未收藏字数
- **上次学习位置**：结束学习后留下书签，刷新页面自动回到该字；点击顶栏「上次学到「…」」可快速定位
- **进阶学习**：配合《香港職場粵語教程》原文，6 章 16 课 90 条目录条目，带条目录音与原文 PDF 阅读器

#### English Learning

- 收录 **7,298 个 IELTS 核心词**
- 每个词包含：词性 + 中文释义 + 英文解释（senses）、例词搭配、两条例句（英文 + 中文）
- **发音**：单词英式 / 美式发音；每条例句都有英式 UK、美式 US 两个朗读按钮
  - 优先播放原库录音（例句一 · 英音；例句二 · 美音为部分重点词提供）
  - 没有原库录音时使用浏览器语音合成朗读（en-GB / en-US）
- 显示模式：只中文 / 只英文 / 中英双显；音标可隐藏，详情恒显 UK 在前 US 在后
- 分组方式：**字母 A–Z / CEFR 等级 A1–C2 / 19 个话题**，可随时切换
- 搜索（英文单词或中文释义）、我的收藏 / 未收藏、上次学习位置书签

#### 日本語学習

- 共 **106 个假名**：清音 46、浊音・半浊音 25、拗音 33、特殊音（促音・長音）2
- 沿用五十音表格布局（段 / 行），特殊音也按表头对齐
- 显示模式：**平假名 / 片假名 / 平假名＋片假名 / 罗马字** 四种循环切换
  - 罗马字模式下只显示蓝色大号罗马音（与「ローマ字を表示 / 非表示」无关，始终显示）
  - 其它模式下可单独显示或隐藏罗马音
- 右侧详情：发音要点、例词、例句（支持点击朗读，日语语音）
- 搜索支持假名、罗马音、例词命中；我的收藏 / 未收藏、上次学习位置书签

### 通用功能

- **学习计时**：顶栏「开始学习 / 结束学习」计一次学习，切换语言或基础/进阶不中断计时
- **我的学习情况**：统计最近 7 天 / 30 天 / 一年的学习时长，三种语言各有专属颜色（广东话马卡龙紫、英语柠檬黄、日语樱花粉）
- **三个语言各自独立**：各自的书签（学习进度）、收藏、显示设置互不影响；刷新只停留在你当前打开的语言页面
- **视觉标记**：
  - 上次学习位置：黄色框格 + 书签符号
  - 收藏：卡片按该语言配色高亮 + 黄色实心星；鼠标移到卡片右上角可快速收藏 / 取消收藏
- **数据留在本机**：所有学习时间、收藏、书签都保存在浏览器 `localStorage`，不需要注册账号
- **可选本地记录文件**：通过 `启动学习.bat` 启动本地服务后，点开始 / 结束学习会把记录写入项目文件夹的 `data/study-log.json`；平时直接打开 HTML 的学习记录也会在下次启动服务时自动同步合并
- 页面自适应窗口宽度；除英语音频需联网外，其余内容全部本地可用

### 如何打开

1. **直接打开**：用 Chrome / Edge 打开 `语言学习.html` 即可使用（推荐，离线也能用）。
2. **带学习记录文件**：安装 [Node.js](https://nodejs.org/) 后双击 `启动学习.bat`，会自动启动本地服务并打开页面；学习记录会写到 `data/study-log.json`（只保存在你自己的电脑上）。

### 数据与致谢

- 英语词库、英文释义、例句与英美录音：**[designfuchen/word-atlas](https://github.com/designfuchen/word-atlas)**（CC BY 4.0）
- 进阶学习：基于《香港職場粵語教程》原文与配套录音整理
- 日语假名、例词、例句参照《中日交流标准日本语》入门发音单元整理
- 界面使用 Vue 3（MIT）与 PDF.js（Apache-2.0），均已放在 `assets/vendor/` 内本地加载

### 开源协议

本项目采用 MIT License，详见 [LICENSE](LICENSE)。

---

## English

### Who is this for?

- Learners who want to start reading common **Cantonese** characters with Jyutping, or want to enter the Hong Kong workplace
- IELTS candidates who want a systematic pass over core vocabulary (senses, collocations, example sentences, UK/US pronunciation)
- Learners memorising **Japanese kana** (hiragana, katakana, yōon, sokuon / long vowels) with example words and sentences

### The three languages

#### Cantonese (廣東話學習)

- **Basic study**: 4,879 common characters across four stages (Stages 1–3 plus colloquial characters)
- Display in **Simplified / Traditional / both**, with Jyutping pronunciation shown or hidden
- Detail panel: Jyutping and common words (with Jyutping; click a word to hear it)
- Click any character card to hear it (prefers a local Hong Kong Cantonese voice, falls back to Mandarin with a notice)
- **Search** by character or Jyutping; the search button / Enter cycles through every match
- **Favorites / Unfavorites** pages with live counts; the Unfavorites button also shows how many items are left
- **Last studied position**: a bookmark is saved when you finish studying, restored on refresh; click “上次学到「…」” in the top bar to jump back
- **Advanced study**: the original 《香港職場粵語教程》 textbook — 6 chapters, 16 lessons, 90 catalog entries with audio and a built-in PDF reader

#### English Learning

- **7,298 IELTS core words**
- Each entry includes part-of-speech tags, Chinese senses, English definitions, collocations, and two example sentences with Chinese translations
- **Pronunciation**: UK and US audio for words; every example sentence has both a UK and a US button
  - Plays recordings from the source library when available (example 1 · UK; example 2 · US for selected key words)
  - Falls back to browser speech synthesis (en-GB / en-US) otherwise
- Display modes: Chinese only / English only / both; IPA can be hidden, and the detail panel always shows UK before US
- Groupings: **A–Z letters / CEFR levels A1–C2 / 19 topics**
- Search (English word or Chinese meaning), favorites / unfavorites, last studied bookmark

#### Japanese (日本語学習)

- **106 kana**: 46 basic, 25 voiced / semi-voiced, 33 contracted sounds, and 2 special sounds (sokuon / chōonpu)
- Traditional gojūon table layout (rows / columns), with the special sounds aligned under their own headers
- Script modes cycle through **Hiragana / Katakana / Hiragana + Katakana / Romaji**
  - In Romaji mode only the large blue romaji is shown (regardless of the “show/hide romaji” toggle)
  - In other modes romaji can be shown or hidden separately
- Detail panel: pronunciation tips, example words, example sentences with Japanese text-to-speech
- Search by kana, romaji, or example words; favorites / unfavorites and last studied bookmark

### Shared features

- **Study timer**: “开始学习 / 结束学习” records a study session; switching language or basic/advanced mode keeps the timer running
- **Study chart**: total time over the last 7 / 30 / 365 days, with a colour for each language (macaron purple for Cantonese, lemon yellow for English, sakura pink for Japanese)
- **Independent per language**: each language keeps its own bookmark, favorites and display settings; refreshing stays on the language tab you are currently viewing
- **Visual markers**:
  - Last studied card: yellow outline and bookmark icon
  - Favorites: language-coloured highlight with a filled yellow star; hover the top-right corner of any card to favorite / unfavorite it
- **Local-first data**: study time, favorites and bookmarks live in browser `localStorage`; no account needed
- **Optional local log file**: launching through `启动学习.bat` starts a small local server; Start / Stop writes your log to `data/study-log.json` in the project folder. Records made while opening the HTML directly are synced and merged the next time the server runs
- Responsive layout; everything except the English audio works offline

### Getting started

1. **Open directly**: open `语言学习.html` in Chrome or Edge (recommended; works offline).
2. **With the local study log**: install [Node.js](https://nodejs.org/) and double-click `启动学习.bat`. It starts a local server, opens the page, and writes study records to `data/study-log.json` on your own computer.

### Data & credits

- English vocabulary, English definitions, examples and UK/US audio: **[designfuchen/word-atlas](https://github.com/designfuchen/word-atlas)** (CC BY 4.0)
- Advanced Cantonese study is based on the original 《香港職場粵語教程》 and its accompanying audio
- Japanese kana, example words and sentences reference 《中日交流标准日本语》 (Standard Japanese)
- Built with Vue 3 (MIT) and PDF.js (Apache-2.0), bundled locally under `assets/vendor/`

### License

This project is released under the MIT License. See [LICENSE](LICENSE).
