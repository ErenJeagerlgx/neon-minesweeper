# GitHub Desktop 图形化操作指南（Windows）

> 适用对象：已在 Windows 电脑安装并登录 GitHub Desktop 的维护者；**全程尽量使用 GitHub Desktop + 文件资源管理器图形界面，不需要复杂 Git 命令行**。
> 适用基线：**3.2.0**（工作区实际版本）。任务书原文按「3.1.0」描述；本指南以当前 3.2.0 为 Git 基线，并在 §4 给出「必须保留真实 v3.1.0 标签」时的纯图形化两步法。
> 配套文档：[项目审计报告](项目审计报告.md) · [迁移路线图](模块化架构与迁移路线图.md) · [架构说明](../ARCHITECTURE.md) · [开发规范](../DEVELOPMENT.md)

---

## 0. 开始前准备

1. 打开 GitHub Desktop，确认已登录你的 GitHub 账号（`File → Options → Accounts`）。
2. 准备一个**干净的项目文件夹**，例如：`D:\Projects\neon-minesweeper`。
   - 从本轮的 GitHub 准备版压缩包（`neon-minesweeper-cloud-3.2.0-github-prep.zip`）解压得到；或把本轮新增的 `.gitignore`、`CHANGELOG.md`、`ARCHITECTURE.md`、`DEVELOPMENT.md`、`API.md`、`docs/` 复制进已有的 3.2.0 交付目录。
   - **不要放在 OneDrive/网盘同步目录**（避免同步锁文件与 `.git` 冲突）；建议纯英文路径。
   - 目录里**不要有** `.env`、`data/`、`node_modules/`、额外的 `.zip`；如果本地已有 `.env` 用于运行，保留它即可，`.gitignore` 会忽略（但首次提交前仍要人工确认它没出现在 `Changes` 中）。
   - 如果你需要保留 `neon-minesweeper-cloud-3.1.0.zip` / `3.2.0.zip` 作为历史归档，放在项目目录之外（例如 `D:\Archive\`），不要放进仓库文件夹；即使放进去也会被 `.gitignore` 忽略。
3. 可选：在文件夹中双击 `index.html` 确认离线可玩；或在项目目录打开终端运行 `npm run check` 与 `npm run verify` 确认基线正常（本项目不在本指南里要求你运行任何 Git 命令）。

---

## 1. 将 3.2.0 项目建立为本地 Git 仓库

1. 打开 GitHub Desktop。
2. 菜单栏点击 **`File → Add Local Repository…`**。
3. 在弹窗中点击 **`Choose…`**，选择项目目录（例如 `D:\Projects\neon-minesweeper`；注意选择的是**包含 `index.html`、`.gitignore` 的那一层**，不是它的父目录）。
4. 若该目录还不是 Git 仓库，GitHub Desktop 会提示类似：
   > `This directory does not appear to be a Git repository. Would you like to create a repository here instead?`
   点击其中的 **`create a repository`** 链接。
5. 在新建仓库对话框中填写：
   - **Name**：`neon-minesweeper`
   - **Description**（可选）：`NEON MINESWEEPER — bilingual minesweeper game with WeChat login & cloud scores`
   - **Local Path**：保持为你选择的项目目录（若界面把它设为父目录，请确认最终仓库根目录就是包含 `index.html` 的那一层）。
   - **Initialize this repository with a README**：**不勾选**（项目已有 `README.md`）。
   - **Git Ignore**：**None / 不选**（项目已有 `.gitignore`，不要让它覆盖）。
   - **License**：**None / 不选**。
6. 点击 **`Create Repository`**。创建完成后，GitHub Desktop 会进入该仓库的 `Changes` 页面。

> 如果 GitHub Desktop 因“目录非空”拒绝原地创建（不同版本提示略有差异）：在资源管理器里新建一个空文件夹（如 `D:\Projects\neon-minesweeper`），用 GitHub Desktop 的 `File → New Repository…` 创建同名仓库（不勾 README/.gitignore/License），然后把项目文件**复制进该文件夹**（不要复制整个外层文件夹），再回到 `Changes` 等待文件列表刷新。

### 1.1 建仓后、提交前检查（必须做）

在 `Changes` 标签页中确认：

- **应该出现**：`index.html`、`server.js`、`package.json`、`.env.example`、`.gitignore`、`README.md`、`scripts/selfcheck.js`、`CHANGELOG.md`、`ARCHITECTURE.md`、`DEVELOPMENT.md`、`API.md`、`docs/…`、历史文档（`修复记录.md` 等）、`验收证据/回归摘要.txt` / `最终ZIP验收记录.txt`（若这些非 PNG/log 文件存在）。
- **不应出现**：`.env`、`data/`、`*.sqlite*`、`*.zip`、`node_modules/`、`*.log`、`验收证据/**/*.png`、`.tmp-*`、`.DS_Store`、`Thumbs.db`。
- 若出现 `*.zip` 或 PNG：检查仓库根目录是否有 `.gitignore`，以及是否选错了目录（例如把父目录当成项目根）。修正后 GitHub Desktop 会自动刷新 `Changes`。
- 点开 `index.html` 旁的差异可看到约 7,259 行的新增内容，这是正常的初始导入。

---

## 2. 创建 GitHub Private 私有仓库并推送

1. 在 GitHub Desktop 顶部（或右上角）点击 **`Publish repository`**。
2. 在弹出窗口中：
   - **Name**：`neon-minesweeper`
   - **Description**：可选
   - **Keep this code private**：**必须勾选 ✅**（这就是 Private 私有仓库开关）。
   - **Account / Organization**：选择你的个人账号（不要选公开组织，除非你确认组织仓库也私有）。
3. 点击 **`Publish repository`**，等待上传完成（首次约 1–2 MB 文本代码，不含被忽略的 9MB 截图/ZIP，速度很快）。
4. 验证私有状态：菜单 `Repository → View on GitHub` 打开网页，仓库名旁应显示 **`Private`**。
   - 若误发布为 Public：进入 GitHub 网页仓库 → `Settings` → 最下方 `Danger Zone` → `Change repository visibility` → `Change to private`，立即改为私有。

> 说明：GitHub Free 账号也支持无限 Private 仓库；本轮不购买任何服务，不部署，不产生费用。

---

## 3. 第一次提交（Initial Commit）

1. 回到 GitHub Desktop 的 `Changes` 标签（左侧），再次确认文件清单符合 §1.1。
2. 在左下角填写：
   - **Summary（必填）**：`chore: import neon minesweeper v3.2.0 baseline (GitHub & modularization prep)`
   - **Description（选填）**：
     ```
     Import stable 3.2.0 baseline:
     - index.html / server.js / scripts/selfcheck.js / docs
     - add .gitignore, CHANGELOG, ARCHITECTURE, DEVELOPMENT, API
     - add audit report, modularization roadmap, GitHub Desktop guide
     ```
3. 点击 **`Commit to main`**。
4. 若首次提交弹出身份设置（要求 `Name` / `Email`）：`File → Options → Git`（或按弹窗提示）填写你的姓名与 GitHub 账号邮箱（可用 GitHub 提供的 `noreply` 邮箱），保存后再点 `Commit to main`。
5. 提交后顶部会出现 **`Push origin`**，点击它把初始提交推到 GitHub。
6. 验证：`History` 中出现初始提交；打开 GitHub 网页应能看到 `main` 分支与最新提交。

---

## 4. 创建稳定版本标签（`v3.2.0`；以及 `v3.1.0` 的处理）

### 4.1 推荐：给当前稳定版本打 `v3.2.0` 标签

1. 打开 GitHub Desktop 的 **`History`** 标签。
2. 在提交列表中**右键点击初始提交**（`chore: import neon minesweeper v3.2.0 baseline ...`）。
3. 选择 **`Create Tag…`**。
4. 在弹窗中填写：
   - **Name / Tag name**：`v3.2.0`
   - **Description**：`Stable baseline: 3.2.0 — bilingual UI (中文/English), WeChat OAuth login, cloud score sync; GitHub & modularization prep docs`
5. 点击 **`Create Tag`**。
6. 点击 **`Push origin`** 推送分支与标签（若顶部没有可点的 `Push origin`，说明已同步；GitHub Desktop 在推送提交时通常一并推送该提交上的标签）。
7. 验证：在 GitHub 网页仓库首页点击 **`Tags`**（或访问 `https://github.com/<你的用户名>/neon-minesweeper/tags`），确认存在 **`v3.2.0`**，且其对应提交是初始基线提交。

### 4.2 关于任务书里的 `v3.1.0` 标签（重要，不要伪造历史）

工作区当前实际交付版本是 **3.2.0**（3.1.0 基线 + 中英双语 + 英文服务端响应 + 390px 英文顶栏修复）。**不能把 `v3.1.0` 标签直接打在这个 3.2.0 提交上**，否则标签与代码版本不一致。

你有两种符合事实的选择：

- **方案 A（推荐）**：只打 `v3.2.0` 标签；旧的 3.1.0 ZIP 作为历史归档保留在仓库外（或作为 `v3.2.0` GitHub Release 的说明附件），不创建虚假的 `v3.1.0` 标签。
- **方案 B（必须在仓库里保留真实 `v3.1.0` → `v3.2.0` 两个标签）**：在 Windows 文件资源管理器 + GitHub Desktop 两步完成，无需改历史：
  1. 新建临时目录 `D:\Projects\neon-minesweeper-history`，把 `neon-minesweeper-cloud-3.1.0.zip` 解压到该目录下的 `neon-minesweeper-cloud` 文件夹；把本轮准备好的 `.gitignore` 复制进去（确保 `.env`/`data/`/ZIP/PNG/日志被忽略）。
  2. GitHub Desktop → `File → Add Local Repository…` → 选择该 3.1.0 文件夹 → 按 §1 的方法原地创建仓库，名称 `neon-minesweeper`；在 `Changes` 确认干净后提交 `chore: import neon minesweeper v3.1.0 baseline`。
  3. 在 `History` 右键该提交 → `Create Tag…` → 名称 `v3.1.0` → 创建；`Publish repository`，**勾选 Keep this code private**；`Push origin`。
  4. 回到资源管理器，把本轮 3.2.0 + 文档准备包里的**全部内容**复制到该仓库文件夹并覆盖同名文件（**不要删除 `.git` 文件夹**；不要把 `.env`/`data/`/ZIP 复制进去）。复制完成后，GitHub Desktop `Changes` 会显示从 3.1.0 到 3.2.0 的真实差异（`index.html`、`server.js`、新增文档、`.gitignore` 等）。
  5. 提交 `feat: upgrade to v3.2.0 bilingual UI and add project docs`；右键该提交 `Create Tag…` → `v3.2.0`；`Push origin`。
  6. 验证 GitHub 网页 `Tags` 中 `v3.1.0` 与 `v3.2.0` 指向各自真实提交。

> 如果你已经按 §1–§3 把 3.2.0 建成了仓库并提交，再想补真实 `v3.1.0` 历史会比较麻烦（需要改写历史，不适合新手图形界面）。建议**建仓前就选好方案**；选方案 A 最省事、最诚实。按本轮用户指令「将 3.2.0 版本完成要求」，默认按方案 A：`v3.2.0` 为基线标签。

### 4.3 创建 `develop` 分支（后续日常集成用）

1. 顶栏点击 **`Current Branch`** → **`New Branch…`**。
2. 名称填 `develop`，基于 `main`，点击 **`Create Branch`**。
3. 点击顶部 **`Publish branch`**，把 `develop` 推送到 GitHub。
4. 以后回到 `main` 只需顶栏 `Current Branch` → 选择 `main`。

---

## 5. 创建后续功能分支 / Bug 修复分支

> 规则：`main` 只放稳定版本；日常开发从 `develop` 切 `feature/<功能名>` 或 `fix/<问题名>`；每次只做一件事。

1. 先切到 `develop`：顶栏 `Current Branch` → 点击 `develop`。
2. 点击 **`Fetch origin`** 确认最新；若显示 `Pull origin` 则先拉取。
3. 顶栏 `Current Branch` → **`New Branch…`**。
4. 填写分支名：
   - 新功能：`feature/skill-xxx`、`feature/ui-xxx`
   - Bug 修复：`fix/i18n-xxx`、`fix/cloud-xxx`
5. 确认 **Based on: `develop`** → 点击 **`Create Branch`**。
6. 点击 **`Publish branch`** 把新分支推到 GitHub（推荐，便于备份和开 Pull Request）。
7. 用编辑器修改代码（遵守 `DEVELOPMENT.md`：只改相关模块、先读后改、跑测试）。
8. 回到 GitHub Desktop：
   - `Changes` 中逐个查看文件 Diff，确认无意外文件和敏感文件；
   - 填 `Summary`（Conventional Commits，如 `feat(skills): add ...`）和必要 `Description`；
   - 点击 **`Commit to feature/skill-xxx`**；
   - 点击 **`Push origin`**。
9. 合并前评审（二选一）：
   - **方式 1（推荐，有网页 Diff 审查）**：推送后 GitHub Desktop 出现 **`Create Pull Request`** 按钮 → 点击打开 GitHub 网页 → Base 选 `develop`，Compare 选 `feature/skill-xxx` → 检查 `Files changed` → `Create pull request` → 测试通过后 `Merge pull request`。回到 GitHub Desktop 切到 `develop` 点 `Fetch origin` / `Pull origin` 同步合并结果。
   - **方式 2（本地单人快速合并）**：GitHub Desktop 顶栏切到 `develop` → 菜单 `Branch → Merge into current branch…` → 选择 `feature/skill-xxx` 分支 → `Merge into develop` → `Push origin`。
10. 合并后该功能分支可保留或删除（GitHub Desktop 合并后可能提示删除分支；GitHub 网页 PR 有 `Delete branch` 按钮）。

> 紧急修复 `main`：切到 `main` → `Fetch origin` → `New Branch` 名为 `fix/xxx` → 修复、测试、提交、`Publish branch` → GitHub 网页开 PR（Base `main`）→ 合并 → 再切 `develop` 把该 `fix` 合并进 `develop`，避免修复丢失。

---

## 6. 查看代码修改差异

### 6.1 查看尚未提交的修改

1. GitHub Desktop 左上 **`Changes`** 标签。
2. 左侧列出所有被修改/新增/删除的文件，文件名旁有状态图标（修改/新增/删除）。
3. 点击任意文件，右侧显示逐行 Diff：
   - **红色 `-` 行**：被删除/旧内容；**绿色 `+` 行**：新增/新内容。
   - 右上可切换 **`Split`**（左右对比）与 **`Unified`**（单栏）视图。
   - 点击右上齿轮可勾选 **`Ignore whitespace`** 忽略空白差异。
4. 每次提交前**务必逐个点开关键文件**（特别是 `index.html`、`server.js`、`.gitignore`），确认没有：
   - 意外的整文件格式化/重排；
   - 注释掉的调试代码、临时代码；
   - `.env` / `data/` / 密钥 / 二进制文件。

### 6.2 查看历史提交与分支差异

1. 切换到 **`History`** 标签。
2. 左侧是提交时间线；点击某个提交，右侧显示该提交的说明与改动文件列表；点击文件看当次 Diff。
3. 右键提交还有 `Compare on GitHub` / `View on GitHub` 等入口（不同版本菜单略有差异）。
4. 对比两个分支（如 `develop` 与 `feature/xxx`）：最清晰的方式是推送分支后用 GitHub 网页 Pull Request 的 **`Files changed`** 页查看完整合并差异；不需要命令行。

---

## 7. 回滚到此前稳定版本

回滚前先备份/确认网络已推送，避免丢失工作。

### 7.1 丢弃尚未提交的改动

- 在 `Changes` 左侧右键某个文件 → **`Discard changes…`**（部分版本在文件旁有 `Discard changes` 按钮）。
- 若要丢弃全部未提交修改：菜单 `Repository → Discard all changes…`（若版本提供）。
- ⚠️ 丢弃后**不可恢复**；如果只是想暂时不提交，请保持不动，不要丢弃。

### 7.2 回滚某一次已提交的改动（推荐、保留历史）

1. 打开 **`History`** 标签。
2. 找到要撤销的那次提交，**右键 → `Revert Changes in Commit…`**。
3. 确认后 GitHub Desktop 会生成一个新的“反向提交”（新提交会出现在 `Changes` 或自动生成提交，视版本而定）；如显示冲突，按提示打开编辑器解决冲突，或在 GitHub 网页上操作。
4. 点击 **`Push origin`** 推送恢复提交。
5. 若要撤销最近一次提交且尚未推送：可在 `History` 右键该提交选择 `Undo Last Commit`（把改动退回 `Changes`），修改后重新提交。若已推送，优先使用 `Revert Changes in Commit…`，不要随意改写已推送历史。

> 说明：如果坏改动是通过 **Pull Request 合并**产生的，推荐到 GitHub 网页该 PR 页面点 **`Revert`** 按钮；随后回到 GitHub Desktop 切到 `develop/main` → `Fetch origin` → `Pull origin` 同步。

### 7.3 回滚到此前稳定标签/版本（整版本恢复）

安全优先的两种图形化方式：

- **方式 A（推荐，基于提交回滚）**：在 `History` 中从最新到最旧依次找到要撤销的提交，逐个 `Revert Changes in Commit…` 并推送；最终文件内容回到目标稳定标签状态，同时保留完整历史。之后打一个修复版本标签（如 `v3.2.1`）。
- **方式 B（整包恢复，适合本地环境已乱）**：
  1. 在 GitHub 网页进入你的仓库 → **`Tags`** → 找到稳定标签（如 `v3.2.0`）→ 下载对应 ZIP。
  2. 解压到一个干净文件夹，先在本地验证 `index.html` 可玩，或运行 `npm run verify`。
  3. 把解压出的稳定版本文件复制覆盖到本地工作目录（**保留 `.git` 文件夹**，不要把 ZIP 本身放进去）；GitHub Desktop 的 `Changes` 会显示与当前 `main` 的差异。
  4. 在 `main` 上提交 `revert: restore stable v3.2.0` 并 `Push origin`；再打新标签（如 `v3.2.1`）。
- **方式 C（用稳定标签创建恢复分支来查看/测试）**：`History` 中右键带标签 `v3.2.0` 的提交 → **`Create Branch from Commit…`**，命名为 `recovery/v3.2.0`（该分支内容与稳定版完全一致，可发布用来验证或对比）。注意这是恢复分支，不会自动改变 `main`；要把 `main` 恢复请用方式 A/B。

> 无论哪种方式：**不要**在未备份、未确认的情况下使用强制推送或删除分支；数据库 `data/` 若存在，回滚代码前先停止服务并单独备份 `data/neon-minesweeper.sqlite`。

---

## 8. 常见问题与安全补救

| 现象 | 处理 |
|---|---|
| `Changes` 里出现 `.env` / `data/` / `.sqlite` / ZIP / 日志 / PNG | 立即停止提交；检查项目根目录是否有 `.gitignore`、是否选错仓库根目录；修正后 `Changes` 应自动消失。若某文件已被 `.gitignore` 但仍是已跟踪状态，说明它在规则生效前就被提交过，需要先从 Git 跟踪中移除（本轮首次建仓按 §1.1 检查不会出现）。 |
| 误把 `.env` 提交并推送 | **第一优先：立刻去微信开放平台/相关平台轮换 AppSecret、Token 或密码**；然后从仓库移除该文件并提交；因为 Git 历史仍保留旧内容，还需清理历史（可在 GitHub 网页删除仓库重建，或请熟悉 Git 的人用 filter-repo/BFG 清理；清理后通知协作者重新克隆）。绝不要公开或粘贴真实密钥。 |
| 误发布为 Public | GitHub 网页仓库 `Settings → Danger Zone → Change repository visibility → Private`；如有真实密钥泄露按上一行处理。 |
| 首次提交提示 “Please tell me who you are” / 无法提交 | `File → Options → Git` 填写 Name 与 Email（或按弹窗提示），再提交。 |
| `Publish repository` 按钮找不到 | 确认已登录账号；`File → Options → Accounts` 检查登录；或 `Repository → Repository Settings` 检查 Remote 是否已存在。 |
| `Changes` 文件太多/包含无关文件夹 | 选错本地路径：仓库根应为包含 `index.html` 的直接目录；移除错误仓库（`File → Remove Repository` 不会删文件）再按 §1 重新添加。 |
| 提示文件超过 100MB | 不要把 ZIP/视频/大 PNG 放进仓库；`.gitignore` 已排除 `*.zip` 与验收 PNG，必要时把大文件移到仓库外。 |
| 分支落后，无法推送 | 先切到对应分支点击 `Fetch origin` → 若显示 `Pull origin` 则先拉取合并；必要时在 GitHub 网页解决冲突。 |
| 想确认远端是 Private | `Repository → View on GitHub`，仓库标题旁应明确显示 `Private` 锁图标。 |

---

## 9. 一页速查（保存这张表）

| 我想做… | GitHub Desktop 图形化操作 |
|---|---|
| 打开项目仓库 | `File → Add Local Repository…` → 选包含 `index.html` 的目录 |
| 首次提交 | `Changes` 核对文件 → 填 `Summary` → `Commit to main` |
| 创建私有仓库 | `Publish repository` → 勾选 **Keep this code private** → Publish |
| 推送本地提交 | `Push origin` |
| 拉取远端更新 | `Fetch origin` → `Pull origin` |
| 新建功能分支 | 切到 `develop` → `Current Branch → New Branch…` → `feature/xxx` |
| 发布新分支 | `Publish branch` |
| 查看改动 | `Changes` 点文件看 Diff；`History` 点提交看历史 Diff |
| 撤销某次提交 | `History` 右键提交 → `Revert Changes in Commit…` → Push |
| 放弃未提交改动 | `Changes` 右键文件 → `Discard changes…`（不可恢复） |
| 打稳定标签 | `History` 右键提交 → `Create Tag…` → 填 `v3.2.0` → Push |
| 切回稳定分支 | `Current Branch` → 选 `main` 或 `develop` |
| 打开网页仓库 | `Repository → View on GitHub`（确认显示 `Private`） |

> 操作原则：**先分支、再改动；先看 Diff、再提交；先测试、再合并；每个稳定版本必打标签**。任何界面按钮名称可能随 GitHub Desktop 版本略有差异，以功能含义为准（如 `Keep this code private` 是 Private 开关，`Revert Changes in Commit…` 是安全回滚入口）。