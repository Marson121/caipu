# 小灶 · 我的菜谱

一个给「自己维护菜谱」用的个人站点：卡片流浏览、搜索筛选、食材清单可勾选、步骤带计时器，**还能在页面里直接增删改菜品**，能装到 iPhone 主屏幕像 App 一样用，断网也能看。

- **零构建**：没有 npm、没有打包、没有依赖，纯 HTML / CSS / 原生 JS
- **一份 JSON 就是全部数据**：存在你的 GitHub 仓库里
- **页面内编辑**：改完直接提交回仓库，GitHub Pages 自动重新发布
- **可离线**：Service Worker 缓存，装到主屏幕后就是 PWA

| 首页 | 详情 | 夜间 |
| --- | --- | --- |
| ![首页](docs/preview-mobile.png) | ![详情](docs/preview-detail.png) | ![夜间](docs/preview-dark.png) |

| 页面内编辑 | 设置 GitHub |
| --- | --- |
| ![编辑](docs/preview-editor.png) | ![设置](docs/preview-settings.png) |

---

## 一、本地预览

```bash
cd recipe-site
python3 -m http.server 8000
# 打开 http://localhost:8000
```

macOS 上也可以直接双击 `serve.command`，它会自动起服务并打开浏览器。

> 不要直接双击 `index.html`：浏览器会拦截 `fetch('data/recipes.json')`，页面会提示你起一个本地服务器。

---

## 二、目录结构

```
recipe-site/
├── index.html              # 页面骨架 + 顶栏
├── css/style.css           # 全部样式（含深色模式、弹窗、打印样式）
├── js/
│   ├── app.js              # 路由、渲染、搜索、计时器、保存流程
│   ├── data.js             # 读取并规整 JSON
│   ├── github.js           # GitHub API 读写（提交菜谱用）
│   └── editor.js           # 编辑弹窗、设置弹窗
├── data/recipes.json       # ★ 你的菜谱（唯一数据源）
├── assets/
│   ├── covers/             # 菜品图（页面内上传的图会放这里）
│   ├── icon-*.png          # PWA 图标
│   └── favicon.svg
├── manifest.webmanifest    # PWA 声明
├── sw.js                   # 离线缓存
├── docs/                   # 预览截图
├── tools/
│   ├── make_icons.py       # 重新生成图标
│   ├── preview-393.html    # 393px 视口预览 / 截图
│   └── selftest.html       # 自动化自测（36 项）
└── serve.command           # 双击本地预览
```

---

## 三、数据到底存在哪

**没有数据库。** 菜谱就是仓库里的一个 JSON 文件：

```
GitHub 仓库
└── data/recipes.json     ← 所有菜品、食材、步骤、心得
└── assets/covers/*.jpg   ← 封面图（页面内上传时自动压缩后放这里）
        ↓ 部署
GitHub Pages（静态托管，全世界可访问）
        ↓ 浏览器 fetch（只读）
你的页面
```

浏览器端只保存两样小东西（`localStorage`）：

| 键 | 内容 | 说明 |
| --- | --- | --- |
| `xiaozhao:github` | 仓库地址 + 访问令牌 | 编辑功能用，只在你当前这台设备 |
| `xiaozhao:check:<菜 id>` | 食材勾选状态 | 纯本地，不影响菜谱数据 |

为什么不用数据库：几十道菜的体量，一个 JSON 文件更快、更可读、自带版本历史、零运维。真到几千道菜、多人协作再考虑上数据库。

---

## 四、改菜谱

### 4.1 页面内编辑（推荐）

**前提**：站点部署在 GitHub Pages 上（见第六节），并且你有这个仓库的写权限。

第一次用，需要配置一次令牌：

1. 打开 GitHub → 右上角头像 → **Settings**
2. 左侧最下面 → **Developer settings** → **Personal access tokens** → **Fine-grained tokens**
3. **Generate new token**：
   - Repository access 选 **Only select repositories**，选中你的菜谱仓库
   - **Repository permissions** → **Contents** → 改成 **Read and write**
   - 生成，复制 `github_pat_...`（只显示一次）
4. 打开你的菜谱站点 → 右上角 **齿轮** → 填用户名、仓库名、分支（一般 `main`）→ 粘贴令牌 → **保存配置** → 看到「连接成功」即可

之后：

- 首页「**＋ 添加菜品**」→ 填表 → 添加
- 详情页「**编辑**」→ 改完保存；最下面可以删除
- 封面可以直接选手机相册里的图，会先压缩到长边 1200px 再上传
- 每次保存 ≈ 在仓库里提交一次 commit，**GitHub Pages 大约 1 分钟后重新发布**；当前页面会立刻显示新内容

几个要点：

- 令牌只存在**你操作时的那个浏览器**里（localStorage）。换手机、清缓存、或者换成另一个网址（比如从 `127.0.0.1` 换到 `github.io`）都要重新填一次
- 设置页里的令牌默认是掩码的，可以点「显示」查看、点「复制」拷走
- 编辑需要联网（要提交到 GitHub）；只看菜谱不需要
- 两个人同时改同一个文件会冲突，GitHub 会拒绝后一次提交并提示重试

**令牌安全**：

GitHub 只在生成的那一刻显示一次令牌，之后在 token 列表里只能看到名字、权限、过期时间和「最近使用」，**看不到值**。丢了就重新生成一个，旧的记得删掉。

本站不保存令牌到任何服务器，只写进浏览器 localStorage（键名 `xiaozhao:github`）。这意味着：

| 谁能看到 | 说明 |
| --- | --- |
| 站点访客 | **看不到**。令牌不在仓库里，也不在页面代码里 |
| 你这台设备上的人 | 能看（设置页「显示」或浏览器 DevTools），公用电脑上别配置 |
| 浏览器扩展 / 同域名下其他页面的脚本 | 理论上能读。所以别把不可信的页面挂在同一个 `用户名.github.io` 下 |
| 网络中间人 | 看不到。请求走 HTTPS，令牌放在 `Authorization` 头里 |

最坏情况：别人拿到也只能改**这一个仓库的文件**（因为令牌只授权了这一个仓库、只给 Contents 读写），动不了账号和其他项目；菜谱删错了还能从 git 历史恢复。

降低风险的做法：

1. 令牌权限只勾 **Contents: Read and write**，Repository access 只选菜谱仓库
2. 设个过期时间（90 天 / 1 年），到期重新生成
3. 定期看一眼 GitHub 上的「Last used」，发现异常立刻 Delete
4. 怀疑泄露：先去 GitHub 删掉令牌，再重新生成一个填回设置页

### 4.2 直接改 JSON（不用令牌）

打开 `data/recipes.json`，照抄一个 `{ ... }` 块改内容，提交即可。**新菜按 `createdAt` 倒序排在最前。**

---

## 五、字段说明

| 字段 | 必填 | 类型 | 说明 |
| --- | --- | --- | --- |
| `id` | 建议 | string | 唯一标识，用拼音即可，会出现在链接里 |
| `name` | **是** | string | 菜名 |
| `subtitle` | 否 | string | 一句话描述，显示在标题下 |
| `tags` | 否 | string[] | 标签，用于筛选，如 `["家常","快手"]` |
| `difficulty` | 否 | 1–5 | 难度，详情页显示为星星 |
| `minutes` | 否 | number | 总耗时（分钟） |
| `servings` | 否 | number | 几人份 |
| `cover` | 否 | string | 封面图路径，如 `assets/covers/hongshao-rou.jpg`；留 `null` 用风格化占位 |
| `imagePrompt` | 否 | string | 记录这张图是怎么生成的（方便以后统一重生成） |
| `createdAt` | 否 | `YYYY-MM-DD` | 用于排序 |
| `notes` | 否 | string | 私房心得，支持换行 |
| `ingredients` | 否 | array | 食材，元素可以是字符串，也可以是对象 |
| `steps` | 否 | array | 步骤，元素可以是 `{ text, timer }` 或字符串 |

```json
{
  "id": "qingjiao-rousi",
  "name": "青椒肉丝",
  "subtitle": "十分钟搞定的下饭菜",
  "tags": ["家常", "快手", "下饭"],
  "difficulty": 2,
  "minutes": 15,
  "servings": 2,
  "cover": null,
  "createdAt": "2026-12-01",
  "notes": "肉丝提前用淀粉抓一下，炒出来才嫩。",
  "ingredients": [
    { "group": "主料", "name": "猪里脊", "amount": "250", "unit": "克" },
    { "group": "主料", "name": "青椒", "amount": "2", "unit": "个" },
    { "group": "调料", "name": "生抽", "amount": "1", "unit": "汤匙" }
  ],
  "steps": [
    { "text": "里脊切丝，加生抽和一点淀粉抓匀，腌十分钟。", "timer": 600 },
    { "text": "热锅下油，肉丝滑散盛出。" },
    { "text": "下青椒丝炒软，倒回肉丝翻匀出锅。", "timer": 60 }
  ]
}
```

写起来更省事的话，食材和步骤都可以直接写字符串：

```json
"ingredients": ["猪里脊 250 克", "青椒 2 个"],
"steps": ["里脊切丝腌制", "热锅滑散肉丝", "下青椒炒匀出锅"]
```

食材分组统一按 **主料 → 辅料 → 调料** 显示，组内保持你写的顺序。

---

## 六、封面图

默认的彩色卡片是**按菜名哈希生成的占位图**（6 套低饱和配色 + 菜名首字），不需要图片就能先用起来。页面里上传一张就替换掉了；也可以把文件放进 `assets/covers/`，再把 `cover` 字段填成路径。

建议：尺寸 1200×900 左右（4:3），单张 300 KB 以内，文件名用英文或拼音。

### 用 AI 生成统一风格插图

关键是**一组图放一起不能违和**。固定三样：同一套 prompt 模板、同一个画幅、同一组颜色：

```
flat vector food illustration, <菜名>, 45° overhead view,
warm cream background, muted earthy palette, thick clean outlines,
centered composition, no text, no hands, no chopsticks, 4:3
```

生成 1024×1024 后统一裁成 4:3，把 prompt / 模型 / seed 记到 `imagePrompt` 字段里，以后想整体换风格可以批量重做。工具选一个顺手的、**从头用到尾别换**，换模型等于换画风。

---

## 七、部署到 GitHub Pages

1. 新建一个 Public 仓库
2. 把 `recipe-site/` 里的文件推到仓库根目录
3. 仓库 **Settings → Pages** → Source 选 `Deploy from a branch` → `main` / `(root)` → Save
4. 等一分钟，访问 `https://<用户名>.github.io/<仓库名>/`

所有路径都是相对路径，放在子目录下也能正常工作。

> 免费账号的 GitHub Pages 只支持 **Public 仓库**，也就是菜谱内容公开可见。想私密的话：用 Cloudflare Pages（支持私有仓库，Import 时 Build command 留空、Output directory 填 `/`），或者只在本地跑。

---

## 八、装到 iPhone 主屏幕

1. 用 **Safari** 打开部署好的网址
2. 点底部「分享」→ **添加到主屏幕**
3. 之后从桌面图标进入就是全屏、无地址栏，断网也能打开已缓存的菜谱

> 必须用 Safari，微信/Chrome 内置浏览器里没有「添加到主屏幕」。

---

## 九、缓存与更新

`sw.js` 缓存了页面资源，分两种情况：

- **只改菜谱（页面内编辑或改 JSON）**：不用动缓存，数据是「网络优先」，刷新就是最新
- **改了 CSS / JS / HTML**：把 `sw.js` 顶部的 `VERSION` 改成下一个版本（当前 `v2` → `v3`），否则手机上可能还是旧缓存

---

## 十、自测

浏览器打开 `tools/selftest.html`，会自动跑 38 项检查：渲染、搜索、筛选、详情、勾选、计时器、主题、随机、404 兜底、两个弹窗、令牌显示切换，以及**用假 GitHub 跑通「新增 → 提交 → 跳转详情」的完整保存链路**（不会真的改动仓库）。

命令行版本：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --no-sandbox --disable-gpu \
  --virtual-time-budget=50000 --dump-dom \
  http://localhost:8000/tools/selftest.html | grep -o 'SUMMARY.*'
```

---

## 十一、几个实现上的选择

- **为什么不用 React / Vite**：交互量很小，原生 JS 足够；没有构建步骤意味着改完直接刷新、部署不需要 CI，几年后打开也不会因为依赖过期跑不起来。
- **编辑为什么走 GitHub API 而不是数据库**：站点保持纯静态（免费、快、离线可用），同时数据仍然是可读的 JSON，每次保存天然有一次提交历史，删错了还能从 git 里找回来。
- **令牌存在浏览器**：没有后端就没有更安全的存法。用 Fine-grained token 限定到单个仓库、只给 Contents 读写，风险可控；不建议在公用电脑上配置。
- **占位图用哈希配色**：保证每道菜颜色稳定（同一个 id 永远同一套色），不维护图片也能让列表有层次。
- **食材用量存字符串**：中餐「少许」「适量」没法数值化，强行结构化只会更麻烦。
- **搜索直接匹配食材名**：搜「豆腐」能搜到所有用到豆腐的菜。

以后菜多了想扩展，比较自然的方向：购物清单（把多道菜的食材聚合去重）、「最近做过」记录、按耗时筛选、导出 PDF 打印。
