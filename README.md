# 📚 读论文 · Paper Reading Tracker

**一个自己部署的论文阅读管理工具：PDF 多色高亮、评论、问题、生词翻译，加上论文库管理和阅读统计。电脑和 iPad 共用同一份数据，所有内容都在你自己的电脑上。**

A self-hosted paper reading tracker: multi-color PDF highlights, comments, questions and inline vocabulary translations, plus a paper library and reading stats. Use it on your computer and on your iPad over Wi‑Fi — all data stays on your machine. *(The UI is in Chinese; see [English](#english) below.)*

![阅读器](docs/reader.png)

## 功能

- **阅读与批注**
  - 选中文字后，可以用 4 种颜色高亮（每种颜色的含义可以自定义），或者写 💬 评论、❓ 问题。
  - 问题可以补上答案，并标记为“已解决”。
  - **译 生词**：选中不认识的单词，写下翻译，翻译会直接显示在 PDF 里这个单词的上方。
  - 自动记住读到第几页，并统计阅读时长。
  - 支持双指缩放；电脑上可以用快捷键：`1`–`4` 高亮，`C` 评论，`Q` 问题，`W` 生词。
- **论文库**
  - 论文可以从三个地方来：扫描文件夹（可以设多个，子文件夹会自动变成类型标签）、上传或拖入 PDF、添加单个本地文件。
  - 每篇论文可以设置类型标签、项目、阅读状态、评分；支持搜索、筛选和批量操作。
  - 标题和作者会自动从 PDF 里识别。
- **在线找论文**
  - 可以输入论文标题、arXiv 编号、DOI 或论文链接，系统会在 arXiv 和 [OpenAlex](https://openalex.org) 里搜索。
  - 有免费 PDF 的论文可以一键下载到论文库，然后直接阅读。
- **笔记**：每篇论文有一个固定的笔记模板：问题、方法、结论、局限、启发、生词。
- **总览**：今天和本周的阅读时长、连续阅读天数、阅读热力图、按类型和项目统计读了多少篇、待解决的问题。
- **批注汇总**：所有论文的问题、评论、高亮集中在一个页面，还有生词本，可以导出 CSV。
- **iPad / 手机**：和电脑连同一个 Wi‑Fi，用浏览器打开就能用，可以“添加到主屏幕”，像 App 一样打开。用访问密钥保护，别人进不来。

| 总览 | 论文库 |
|---|---|
| ![总览](docs/dashboard.png) | ![论文库](docs/library.png) |

## 安装与运行

需要 [Node.js](https://nodejs.org) 18 或更新的版本。

```bash
git clone https://github.com/LinanHuang004/paper-reading-tracker.git
cd paper-reading-tracker
npm install
npm start
```

然后在浏览器打开 http://localhost:8787 。

- 第一次启动时，会默认扫描 `~/Papers` 文件夹，可以在「设置」页改成你放论文的文件夹。
- Mac 上也可以直接双击 `启动读论文.command` 启动。

### 在 iPad / 手机上用

启动时，终端会打印一个形如下面的地址：

```
其他设备 / other devices: http://192.168.1.23:8787/?key=xxxxxxxx
```

- 让 iPad 和电脑连同一个 Wi‑Fi，在 iPad 上用 Safari 打开这个地址，再点「分享 → 添加到主屏幕」。电脑上的「设置」页里也能看到并复制这个地址。
- 地址末尾的 `key` 是访问密钥，只需要第一次带上，之后会记住。
- 机场、咖啡店这类公共 Wi‑Fi 通常会禁止设备之间互相访问，这时可以用手机热点。

### 用 Docker 部署（NAS / 服务器）

```bash
git clone https://github.com/LinanHuang004/paper-reading-tracker.git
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
| `DATA_DIR` | `./data` | 批注、笔记、统计保存的位置，每天自动备份到 `backups/` |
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

- **Read & annotate PDFs**:
  - Highlight in 4 colors with your own meaning for each color.
  - Add comments and questions in distinct colors. Questions can be answered and marked as resolved.
  - Translate unknown words: the translation is shown right above the word on the page.
- **Library**:
  - Add papers by watching folders (subfolders become tags), uploading or dragging in PDFs, or pointing to local files.
  - Organize with tags, projects, status (to read / reading / done) and ratings.
  - Search and bulk-edit.
- **Find papers online**: search by title, arXiv ID, DOI or URL (arXiv + OpenAlex). Open-access PDFs are downloaded into your library in one click.
- **Stats**: reading time, streaks, a heatmap, progress by tag and by project, and a list of open questions.
- **Multi-device**: run it on your computer and open it from an iPad or phone on the same Wi‑Fi. Access is protected by a key.

```bash
npm install && npm start        # then open http://localhost:8787
# or: docker compose up -d       (edit ACCESS_KEY in docker-compose.yml first)
```

Configuration is done through environment variables or a `.env` file (see the table above and `.env.example`). If you expose it on the internet, put it behind an HTTPS reverse proxy and set `REQUIRE_KEY=1`. The UI is currently Chinese-only; translations are welcome.

## License

[MIT](LICENSE)
