# 📚 读论文 · Paper Reading Tracker

[![GitHub stars](https://img.shields.io/github/stars/LinanHuang004/paper-reading-tracker?style=flat&logo=github&label=Stars)](https://github.com/LinanHuang004/paper-reading-tracker/stargazers)
[![Downloads](https://img.shields.io/github/downloads/LinanHuang004/paper-reading-tracker/total?style=flat&label=Downloads&color=0e9384)](https://github.com/LinanHuang004/paper-reading-tracker/releases)
[![Gitee stars](https://gitee.com/linanhuang/paper-reading-tracker/badge/star.svg?theme=white)](https://gitee.com/linanhuang/paper-reading-tracker/stargazers)
[![Latest release](https://img.shields.io/github/v/release/LinanHuang004/paper-reading-tracker?style=flat&label=最新版)](https://github.com/LinanHuang004/paper-reading-tracker/releases/latest)

**一个自己部署的论文阅读管理工具：PDF 多色高亮、评论、问题、生词翻译，加上论文库管理和阅读统计。电脑和 iPad 共用同一份数据，所有内容都在你自己的电脑上。**

A self-hosted paper reading tracker: multi-color PDF highlights, comments, questions and inline vocabulary translations, plus a paper library and reading stats. Use it on your computer and on your iPad over Wi‑Fi — all data stays on your machine. *(中文 / English interface — see [English](#english) below.)*

**👉 [下载安装（Mac / Windows，不需要懂电脑）](#安装不需要懂电脑3-分钟)**　　🇨🇳 **国内用户：[Gitee 镜像](https://gitee.com/linanhuang/paper-reading-tracker)，下载更快，安装方法见下面每一步的「国内」那一行。**

📝 **[查看更新记录 / Changelog](CHANGELOG.md)**

⭐ **觉得有用的话，请在右上角点个 Star 支持一下！** 这也能让我知道有多少人在用（转发安装包的朋友也欢迎来点一下）。  
⭐ *If you find it useful, please give it a Star — it's the only way I can tell how many people use it.*

![演示：选中高亮、记生词、悬停看翻译、卡片复习、阅读统计](docs/demo.gif)

## 功能

- **阅读与批注**
  - 选中文字后，可以用 4 种颜色高亮，或者写 💬 评论、❓ 问题。每个颜色按钮上直接写着它的含义（默认是「重点 / 方法 / 实验/结果 / 没看懂」），颜色和名字都可以点 ⚙ 自己改；评论、问题、生词的颜色也可以改。
  - 问题可以补上答案，并标记为“已解决”。
  - **页边便签**：不需要选中文字，点工具栏里的「便签」，再点 PDF 页面上的任意位置，就能记下自己的背景知识、联想或补充。正文上平时只显示一个小图标，点击才展开内容；图标可以拖动调整位置。
  - **译 生词**：选中不认识的单词，写下翻译。平时单词下面只有一条点线标记，不会挡住原文；鼠标放上去（iPad 上点一下）就会显示翻译。也可以点工具栏的「译」一直显示所有翻译。
  - 自动记住读到第几页，并统计阅读时长。
  - 支持双指缩放。
- **键盘快捷键**（按 `?` 查看全部）：选中文字后 `1`–`4` 高亮、`C` 评论、`Q` 问题、`W` 生词；点开批注后 `Delete` 删除（可以 `⌘/Ctrl+Z` 撤销）；`←` `→` 翻页，`+` `−` 缩放，`/` 搜索论文库；复习生词时 `空格` 翻面、`1`–`4` 打分、`P` 朗读。
- **论文库**
  - 论文可以从三个地方来：扫描文件夹（可以设多个，子文件夹会自动变成类型标签）、上传或拖入 PDF、添加单个本地文件。
  - 添加论文（上传、拖入、在线下载）时可以直接选已有的类型和项目，也可以当场新建；之后随时可以在论文库里点 🏷 或在阅读页「信息」里修改。
  - 在「设置」里可以给类型、项目改名、合并或删除，所有论文一起更新。
  - 每篇论文可以设置类型标签、项目、阅读状态、评分；支持搜索、筛选和批量操作。
  - 标题和作者会自动从 PDF 里识别。
- **在线找论文**
  - 可以输入论文标题、arXiv 编号、DOI 或论文链接，系统会在 arXiv 和 [OpenAlex](https://openalex.org) 里搜索。
  - 有免费 PDF 的论文可以一键下载到论文库，然后直接阅读。
- **笔记**：每篇论文有一个固定的笔记模板：问题、方法、结论、局限、启发、生词。
- **总览**：今天和本周的阅读时长、连续阅读天数、阅读热力图、今天要复习的生词、按类型和项目统计读了多少篇、继续读和待解决的问题。
- **批注汇总**：所有论文的问题、评论、高亮集中在一个页面。可以直接在这里改内容、换类型或颜色、删除（可以撤销），也可以不选原文直接添加问题或评论。
- **生词**：读论文时标记的生词集中在「生词」页，带原句和出处，可以朗读。
  - 卡片复习：先想意思再翻面，按「不认识 / 模糊 / 认识 / 太简单」打分，记住的词会隔 1、2、4、7…天再出现，一路记住就变成「已掌握」。
  - 可以手动添加、修改、删除生词，导出 CSV。总览热力图旁边的生词卡片显示今天要复习几个词；已掌握的词在论文里的标记会变淡。
- **中文 / English 界面**：点页面右上角的「中 / EN」切换，默认跟随浏览器语言。
- **iPad / 手机**：和电脑连同一个 Wi‑Fi，用浏览器打开就能用，可以“添加到主屏幕”，像 App 一样打开。用访问密钥保护，别人进不来。

| 总览 | 论文库 |
|---|---|
| ![总览](docs/dashboard.png) | ![论文库](docs/library.png) |
| **批注汇总** | **生词** |
| ![批注汇总](docs/notes.png) | ![生词](docs/words.png) |

## 安装（不需要懂电脑，3 分钟）

不需要另外安装任何软件，安装包里已经带好了所有需要的东西。

### Mac

**方法一：复制一行字（最简单）**

1. 按 `⌘ + 空格`，输入「终端」，按回车，打开「终端」这个 App。
2. 把下面这一行复制、粘贴进去，按回车：

   ```bash
   curl -fsSL https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.sh | bash
   ```

   🇨🇳 **国内**（打不开 GitHub 的话用这一行，从 Gitee 下载）：

   ```bash
   curl -fsSL https://gitee.com/linanhuang/paper-reading-tracker/raw/main/install.sh | PR_MIRROR=gitee bash
   ```

3. 等它下载完（大约 40 MB），浏览器会自动打开「读论文」。以后双击**桌面上的「读论文」**就能打开。

**方法二：下载安装包**

1. 到 [下载页面](https://github.com/LinanHuang004/paper-reading-tracker/releases/latest)（🇨🇳 国内：[Gitee 下载页面](https://gitee.com/linanhuang/paper-reading-tracker/releases)）下载：
   - M 系列芯片（M1/M2/M3/M4，大部分 2021 年以后买的 Mac）：`PaperReader-mac-arm64.zip`
   - 更早的 Intel 芯片 Mac：`PaperReader-mac-x64.zip`
   - 不确定的话：点屏幕左上角  →「关于本机」，看“芯片”那一行。
2. 双击 zip 解压，把「读论文」拖进「应用程序」文件夹，然后双击打开。
3. 第一次打开时，Mac 可能会提示“无法验证开发者”。因为这是个人开发的免费软件，没有向苹果付费签名。这时：
   1. 打开「系统设置 → 隐私与安全性」。
   2. 往下拉，点「仍要打开」。
   
   这一步只需要做一次。用方法一安装不会遇到这个提示。

### Windows

**方法一：复制一行字**

1. 在开始菜单搜索「PowerShell」并打开。
2. 把下面这一行粘贴进去，按回车：

   ```powershell
   irm https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.ps1 | iex
   ```

   🇨🇳 **国内**（从 Gitee 下载）：

   ```powershell
   $env:PR_MIRROR='gitee'; irm https://gitee.com/linanhuang/paper-reading-tracker/raw/main/install.ps1 | iex
   ```

3. 装好后，桌面上会出现「读论文」图标。

**方法二：下载安装包**

1. 到 [下载页面](https://github.com/LinanHuang004/paper-reading-tracker/releases/latest)（🇨🇳 国内：[Gitee 下载页面](https://gitee.com/linanhuang/paper-reading-tracker/releases)）下载 `PaperReader-windows-x64.zip`。
2. 右键 →「全部解压缩」。
3. 双击里面的 `PaperReader.bat`。如果出现蓝色的“Windows 已保护你的电脑”，点「更多信息 → 仍要运行」。

### 开始用

- **打开**：双击「读论文」，浏览器会打开它的页面。它在后台运行，关掉浏览器也没关系，再双击一次图标就回来了。不用时可以在「设置」页底部点「退出读论文」。（Windows 上关掉那个最小化的黑色窗口也是退出。）
- **放论文**：安装后已经自动建好了论文文件夹（Mac/Windows 是 `PaperReader/Papers`）。点「📂 打开论文文件夹」，把 PDF 拖进去（以前整理好的整个文件夹也可以直接拖进去），再点「🔄 重新扫描」。也可以在「论文库」里直接上传、拖入 PDF，或者在线搜索论文。
  - 想用别的文件夹：「设置 → 论文文件夹」里点「换一个文件夹…」或「＋ 添加文件夹…」，在弹出的窗口里选就行，不用移动文件。PDF 换了位置，批注也不会丢。
- **你的数据**：论文和批注都保存在用户文件夹下的 `PaperReader` 文件夹里。重新安装或更新都不会丢。
- **更新**：再运行一次上面的安装命令，或者下载新的安装包覆盖旧的。

### 在 iPad / 手机上用

1. 让 iPad 和电脑连同一个 Wi‑Fi，并且电脑上的「读论文」开着。
2. 在电脑上打开「读论文 → 设置」，最上面有一个 iPad 地址，可以点「复制」，或者用隔空投送发给 iPad。
3. 在 iPad 上用 Safari 打开这个地址，再点「分享 → 添加到主屏幕」，以后就像 App 一样打开。

另外几点：

- 地址末尾的 `key` 是访问密钥，只需要第一次带上，之后会记住。
- 第一次运行时，电脑可能会问“是否允许接受传入的网络连接”或“允许 Node.js 访问网络”。选**允许**，iPad 才能连上。
- 机场、咖啡店这类公共 Wi‑Fi 通常会禁止设备之间互相访问，这时可以用手机热点。

## 进阶：用源码运行 / 部署到服务器

### 用源码运行（开发者）

需要 [Node.js](https://nodejs.org) 18 或更新的版本：

```bash
git clone https://github.com/LinanHuang004/paper-reading-tracker.git   # 国内：https://gitee.com/linanhuang/paper-reading-tracker.git
cd paper-reading-tracker
npm install
npm start          # 打开 http://localhost:8787
```

- 用源码运行时，数据保存在项目的 `data/` 文件夹，默认扫描 `~/Papers`（第一次启动时自动创建），这些都可以在配置里改。
- 打包一键安装版：在 Mac 上运行 `scripts/build-release.sh`，生成的安装包在 `dist/`。

### 用 Docker 部署（NAS / 服务器）

```bash
git clone https://github.com/LinanHuang004/paper-reading-tracker.git   # 国内：https://gitee.com/linanhuang/paper-reading-tracker.git
cd paper-reading-tracker
# 先把 docker-compose.yml 里的 ACCESS_KEY 换成你自己的长随机字符串
docker compose up -d
docker compose logs     # 查看访问地址
```

打开 `http://<服务器IP>:8787/?key=<你的 ACCESS_KEY>`。目录对应关系：

- `./papers`：放 PDF 的文件夹，可以改成你已有的论文文件夹。
- `./data`：保存批注、笔记和统计。

Docker 镜像默认开启 `REQUIRE_KEY=1`，所有访问都需要密钥。

> ⚠️ **部署到公网服务器时**：
> - 请放在 HTTPS 反向代理（例如 Caddy、nginx）后面，并设置 `REQUIRE_KEY=1`，否则经过反向代理的请求会被当作本机访问，不需要密钥就能打开。
> - 这个工具是为个人使用设计的，没有多用户和账号系统。

## 配置

所有配置都是可选的，可以用环境变量设置，也可以把 `.env.example` 复制成 `.env` 后修改。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | 端口 |
| `HOST` | `0.0.0.0` | 改成 `127.0.0.1` 就只允许本机访问 |
| `DATA_DIR` | `./data`（安装版：`~/PaperReader/data`） | 批注、笔记、统计保存的位置，每天自动备份到 `backups/` |
| `PAPERS_DIR` | `~/Papers` | 第一次启动时默认扫描和保存 PDF 的文件夹 |
| `ACCESS_KEY` | 自动生成 | 其他设备的访问密钥 |
| `REQUIRE_KEY` | `0` | 设为 `1` 后，本机访问也需要密钥（部署到服务器时用） |
| `VOCAB_DIR` | 不启用 | 可选：把生词同步到一个离线词汇本（见下文） |

## 数据与隐私

- **数据保存**：所有数据都保存在 `DATA_DIR/db.json`，是一个普通的 JSON 文件，「设置」页里可以导出备份。PDF 文件本身不会被修改；从论文库移除论文，也不会删除 PDF。
- **会访问的外部服务**：只有你使用「在线找论文」时，才会把你输入的搜索内容发给 arXiv、OpenAlex、Crossref，或者你粘贴的网页。其他功能都在本地运行。
- **OpenAlex 的次数限制**：没有 API key 时，OpenAlex 每天大约能搜 100 次。

## 可选：和离线词汇本联动

设置 `VOCAB_DIR` 后，你标的生词里，词汇本中还没有的会自动写进 `VOCAB_DIR/reading/paper-words.js`，并登记到 `VOCAB_DIR/app/manifest.js`，论文里的原句会作为例句一起写进去。

这个功能对应的是一种简单的离线词汇本格式：

- `app/manifest.js` 里用 `window.VOCAB_FILES` 列出词库文件；
- 每个词库文件用 `window.VOCAB_DAYS.push({ week, day, title, words })` 添加一天的内容。

如果你没有这样的词汇本，不用管这个设置。

## 技术说明

- **后端**：Node.js，不依赖任何框架，只用了一个依赖 [PDF.js](https://mozilla.github.io/pdf.js/)。
- **前端**：原生 JavaScript，不需要构建步骤。
- **文件结构**：`server.js` 是服务器；`online.js` 负责在线搜索和下载；`vocab-sync.js` 负责词汇本同步；`public/` 是网页。

## English

**Paper Reading Tracker** is a small self-hosted web app for reading research papers every day.

![Demo: highlight, save a word, hover translation, flashcard review, reading stats](docs/demo-en.gif)

- **Read & annotate PDFs**:
  - Highlight in 4 colors. Each color button shows its meaning; click ⚙ to change the colors and names, and the colors of comments, questions and words.
  - Add comments and questions in distinct colors. Questions can be answered and marked as resolved.
  - Place free-position sticky notes anywhere on a PDF page without selecting text. Only a small draggable icon stays visible; click it to open the note.
  - Mark unfamiliar words with a translation or gloss. The word gets a subtle dotted underline, and the translation pops up when you hover (or tap on iPad).
- **Library**:
  - Add papers by watching folders (subfolders become tags), uploading or dragging in PDFs, or pointing to local files. A papers folder (`PaperReader/Papers`) is created for you; drop PDFs or a whole existing folder into it, or pick other folders in Settings with a folder picker. Moving a PDF keeps its annotations.
  - When adding a paper, pick existing tags and projects or create new ones on the spot. Edit them any time later, and rename, merge or delete them across all papers in Settings.
  - Organize with tags, projects, status (to read / reading / done) and ratings.
  - Search and bulk-edit.
- **Notes**: one note per paper with a fixed template: problem, method, results, limitations, takeaways, vocabulary.
- **Find papers online**: search by title, arXiv ID, DOI or URL (arXiv + OpenAlex). Open-access PDFs are downloaded into your library in one click.
- **Keyboard shortcuts** (press `?` for the full list): `1`–`4`/`C`/`Q`/`W` to annotate a selection, `Delete` to remove an annotation (undo with `⌘/Ctrl+Z`), `←`/`→` to turn pages, `/` to search.
- **Annotations overview**: all questions, comments and highlights in one place. Edit them, change their type or color, delete (with undo), or add a question or comment without selecting text.
- **Vocabulary**: every word you marked, with its sentence and source, plus pronunciation. Flashcard review with spaced repetition (Forgot / Hard / Good / Easy); add, edit or delete words by hand; export CSV. A card next to the heatmap on the dashboard shows how many words are due today, and mastered words get a lighter mark in your papers.
- **Stats**: reading time, streaks (reading or reviewing words both count), a heatmap, progress by tag and by project, papers in progress and open questions.
- **Multi-device**: run it on your computer and open it from an iPad or phone on the same Wi‑Fi. Access is protected by a key.

**Install (no setup needed — Node.js is bundled):**

- **Mac:** run `curl -fsSL https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.sh | bash` in Terminal, or download the zip from [Releases](https://github.com/LinanHuang004/paper-reading-tracker/releases/latest). The app is unsigned, so on first open go to *System Settings → Privacy & Security → Open Anyway*.
- **Windows:** run `irm https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.ps1 | iex` in PowerShell, or download the zip and double-click `PaperReader.bat`.
- Your data lives in `~/PaperReader`; PDFs go in `~/PaperReader/Papers`. Re-run the install command to update — your data is kept.
- On iPad or phone: open the address shown at the top of *Settings* in Safari on the same Wi‑Fi, then *Share → Add to Home Screen*.
- Mirror for users in China: [Gitee](https://gitee.com/linanhuang/paper-reading-tracker).

**From source:** run `npm install && npm start`, then open http://localhost:8787.

**Docker:** edit `ACCESS_KEY` in `docker-compose.yml`, then run `docker compose up -d`.

Configuration is done through environment variables or a `.env` file (see the table above and `.env.example`). If you expose it on the internet, put it behind an HTTPS reverse proxy and set `REQUIRE_KEY=1`.

The interface is available in English and Chinese. It follows your browser language by default; switch it with the *中 / EN* button in the top-right corner.

| Dashboard | Vocabulary |
|---|---|
| ![Dashboard](docs/dashboard-en.png) | ![Vocabulary](docs/words-en.png) |

## License

[MIT](LICENSE)
