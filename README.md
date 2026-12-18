# LUMIX Lab Archive

一份个人使用的 LUMIX Lab 创作者 LUT 离线档案。把官方社区里的 LUT 目录、前后样张、简介与 grid33 下载包收进本地，可以按格调、国家·作者、时间和场景浏览，也能直接对比前后效果。

当前快照：**210 款 LUT · 57 位创作者 · 12 个国家/地区 · 14 种照片/视频格调 · 18 类场景**。日期范围 2024-02-21 至 2026-11-20，另有 4 款文件时间缺失。

## 公网访问

本项目已同时部署到两个云端入口（无需一直开着电脑，推送 `main` 分支后自动同步）：

- **国内免代理直连（推荐）**：`https://buff11.github.io/lumix-lab-archive/`（GitHub Pages + Gcore CDN 加速）
- **代理备用入口**：`https://lumix-lab-archive.2381995220.workers.dev/`（Cloudflare Workers，国内直连 `workers.dev` 需代理）

## 本地打开

最简单的方式是直接双击 `index.html`。页面是纯静态的，数据与图片都在本地，`file://` 下也能正常浏览和下载。

想在手机或局域网看，双击 `启动手机访问.bat`，或者在项目目录运行：

```powershell
python scripts/serve.py 8080
```

手机和电脑连同一个 Wi-Fi，然后在手机浏览器打开 `http://<电脑的局域网 IP>:8080/`（例如 `http://192.168.110.104:8080/`）。电脑本机可用 `http://127.0.0.1:8080/`。

注意：只绑定 `127.0.0.1` 时，手机是打不开的，因为那个地址只代表电脑自己。

站点路由使用 hash，例如：

- `#/luts` 全部 LUT（支持关键词、题材、格调、色调、国家、场景与收藏筛选）
- `#/luts?style=PORT&country=JPN` 组合筛选
- `#/match` 以图找色（上传参考图或试预设，从 210 款真实 `.cube` 色彩指纹中推荐最接近的 8 款）
- `#/lut/lut_0205` 详情、前后对比、上传照片实时试色、**LUT1 + LUT2 双层叠套**、个人备注、`.zip` / `.cube` 下载
- `#/styles`、`#/countries`、`#/timeline`、`#/scenes`
- `#/favorites` 我的收藏与备注（支持 JSON 导出/导入）
- `#/compare` 多款 LUT 同屏对比工作台（最多 4 款，支持官方样张或同一张自己的照片）

## 目录

```text
index.html                         页面壳
assets/css/style.css               视觉样式（支持深色暗房 / 浅色画册切换）
assets/js/core.js                  搜索/筛选/排序等纯函数
assets/js/lut-engine.js            多线路竞速、ZIP 提取 .cube、双 LUT 渲染与以图找色
assets/js/app.js                   路由与页面渲染
assets/js/data/luts.js             构建产物（window.LUT_DATA）
assets/js/data/colors.js           210 款 LUT 色彩指纹（window.LUT_COLORS）
assets/luts/<code>/                每款 LUT 的 after.jpg / before.jpg / thumb.jpg
assets/creators/<code>/            创作者头像
downloads/<code>.zip               官方 grid33 下载包
data/luts.json                     同一份数据的 JSON
data/colors.json                   色彩指纹 JSON
data/build-report.json             构建统计
data/scene-report.md               场景归类报告
scripts/build-data.mjs             数据构建
scripts/build-color-profiles.mjs   从 .cube 生成色彩指纹与色调标签
scripts/validate-data.mjs          交付前校验
scripts/test-core.mjs              纯函数测试
scripts/test-engine.mjs            LUT 引擎、双层叠套与以图找色测试
```

## 重新构建

需要 Node.js 18+，没有 npm 依赖。

```powershell
node scripts/build-data.mjs
node scripts/validate-data.mjs
node scripts/test-core.mjs
```

常用参数：

```powershell
# 只重建元数据与本地已有文件，不下载 zip
node scripts/build-data.mjs --skip-files

# 只抓少量数据做冒烟
node scripts/build-data.mjs --limit=2 --skip-files
```

构建会把接口响应缓存到 `.cache/`，重复运行会很快；加 `--force` 可强制重新请求。下载 zip 时会读取 `.cube` 文件的 DOS 时间戳作为 `releasedAt`，异常时间（如 1980-01-01）会标记为日期未知。

卡片和场景页优先使用 `thumb.jpg`（640×427，约 30–60KB），详情页仍用 1080×720 原图；缺失缩略图时会自动回退原图。重新抓取图片后如需重新生成缩略图：

```powershell
python scripts/make-thumbs.py
```

该脚本需要 Pillow。缩略图不是必需文件，只影响首屏速度。

## 为什么公网访问慢

如果通过 Cloudflare Quick Tunnel 把本机服务临时发布出去，访问速度取决于这台电脑的**上行带宽**，而不是 Cloudflare 的边缘网络。实测当前网络上行约 **0.5 Mbps**，1 MB 内容约需 16 秒；首页即使优化到约 1 MB，首屏也要 7–8 秒。Cloudflare Quick Tunnel 不会缓存静态图片（响应头 `CF-Cache-Status: DYNAMIC`），所以每个访客都要回源到这台电脑。

已做的优化：

- 卡片不再加载隐藏的 `before.jpg`，只加载 `thumb.jpg`；缩略图约 30–60 KB，原图约 200 KB。
- `scripts/serve.py` 使用多线程并给图片/zip 设置长缓存头；浏览器第二次打开会快很多。
- 首屏图片使用 `loading="lazy"`，详情页才加载 1080×720 原图。

要真正快，建议把静态文件部署到 **Cloudflare Pages** 或 **GitHub Pages**：上传一次后由边缘节点直接返回，不再依赖本机上行，也不需要一直开着电脑。Quick Tunnel 只适合临时给同一网络或少量人看。

## 部署到 GitHub + Cloudflare Pages

仓库已经在本地初始化并提交（`main` 分支，约 122 MB、919 个文件）。上传一次后，Cloudflare Pages 会从 GitHub 拉取并托管，之后 `git push` 自动更新。

1. 在 GitHub 新建仓库，名称建议 `lumix-lab-archive`，可见性选 **Private**；**不要**勾选 “Add a README file”“Add .gitignore”“Choose a license”，本地已经有这些文件。
2. 在项目目录执行（把 `你的用户名` 换成 GitHub 用户名）：

   ```powershell
   git remote add origin https://github.com/你的用户名/lumix-lab-archive.git
   git push -u origin main
   ```

   首次约 122 MB；当前上行约 0.5 Mbps，可能需要 30–40 分钟，期间不要关闭窗口。弹出 GitHub 登录窗口时按提示授权；如果失败，重新执行 `git push -u origin main`。
3. 打开 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**，授权 GitHub 并选择这个仓库。
4. 部署设置：
   - Production branch：`main`
   - Framework preset：`None`
   - Build command：留空（若必须填，填 `exit 0`）
   - Build output directory：`/`
5. 点 **Save and Deploy**。首次会显示上传/部署日志，完成后得到 `https://<项目名>.pages.dev`。
6. 以后改完本地文件，`git add -A`、`git commit -m "..."`、`git push`，Cloudflare 会自动重新部署。私有仓库也可以连接，Pages 的 `*.pages.dev` 默认公开访问。

根目录的 `_headers` 已为图片和 zip 设置一周的 immutable 缓存；CSS/JS 不设长缓存，避免更新后浏览器一直用旧文件。

## 数据说明

- 目录、标题、作者、头像、样张和简介来自 LUMIX Lab 官方公开接口的构建时快照。接口没有 CORS，页面不能实时请求，所以数据是快照而不是实时同步。
- 官方接口没有发布日期。时间线使用每款 LUT 官方 zip 内 `.cube` 文件的修改时间，通常接近上线日，但可能与实际发布相差 1–2 天。
- 官方没有场景字段。场景是根据中文简介、标题和格调推断的，一款 LUT 最多归入 5 类，可在 `scripts/scenes.overrides.json` 中人工修正后重新构建。
- 场景卡封面按画面内容人工挑选，不一定是该场景的第一款 LUT。

## 边界

这是一个个人离线档案，不是 LUMIX 官方站点。LUT、样张、简介与创作者头像的版权归 Panasonic 及各创作者所有；这里只用于个人浏览与试用，不对外分发，也不提供商业服务。