# 发布到 Obsidian 社区插件

Obsidian 现在通过 [community.obsidian.md](https://community.obsidian.md) 收录插件：目录读取 GitHub 仓库默认分支上的 `manifest.json`，并从与版本同名的 Release 下载 `main.js`、`manifest.json`、`styles.css`。插件目前位于 neurapress-pro 仓库的子目录，需要先拆分为独立仓库，以下文件已按独立仓库准备好：

| 文件                                    | 作用                                                                                                                                            |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `README.md`、`LICENSE`、`manifest.json` | 目录要求放在仓库根目录；许可证为 MIT（与 `package.json` 一致）                                                                                  |
| `.github/workflows/ci.yml`              | 推送和 PR 时在 Windows、macOS、Linux 上运行测试、构建和发布检查，仪表盘测试使用各系统自带的 Edge 或 Chrome；另在 Linux 上运行审核规则和格式检查 |
| `.github/workflows/release.yml`         | 推送 `x.y.z` 标签后测试、构建、检查，并创建附带三个插件文件的草稿 Release                                                                       |
| `tools/commands/check.mjs`              | `pnpm check [标签]`：检查版本一致、标签与版本相同、manifest 字段，以及 README、LICENSE、main.js 是否存在                                        |

子目录中的 `.github` 不会被 GitHub 执行，拆分成独立仓库后才生效。

## 发布前需要决定

- **插件名称**：社区目录已有名为「Second Brain」（id `second-brain`）的插件，另有「Smart Second Brain」等相近名称。当前名称「SecondBrain」与之几乎相同，可能被要求改名，也容易让用户混淆，建议提交前在 `manifest.json` 中换一个可区分的名称。id `neurapress-secondbrain` 目前唯一，发布后不能再改，用户的插件文件夹和设置都依赖它。
- **minAppVersion**：已从 1.4.0 提高到 1.7.2。插件使用的 `FileManager.processFrontMatter` 需要 1.4.4，`Workspace.revealLeaf` 的异步版本需要 1.7.2；打开生成的 `.base` 文件还需要启用 Bases 的 Obsidian 1.9 以上，但插件本身不依赖它。
- **许可证的版权人**：`LICENSE` 写的是 `Copyright (c) 2026 NeuraPress`，与 `package.json` 的 author 一致，如需改为个人或公司全称，请在提交前修改。

## 发布前检查

```bash
pnpm install
pnpm test          # 全部测试；有 Chrome/Edge 时包含仪表盘测试，截图存到 test-results/screenshots/（不提交）
pnpm lint          # 社区目录自动审核的规则
pnpm format:check
pnpm build
pnpm check         # 发布条件
```

目录的自动审核使用 [eslint-plugin-obsidianmd](https://github.com/obsidianmd/eslint-plugin) 的规则，项目已在 `eslint.config.mjs` 中配置 `recommendedWithLocalesEn`，`pnpm lint` 即按同一规则检查，`pnpm lint:fix` 可自动修正一部分问题。英文文案的大小写规则把「Second Brain」「My Day」「Web Clipper」等专有名词列为例外。

2026-10-28 用 0.4.2 版规则检查的结果：0 个错误，1 个提示。提示是 `PluginSettingTab.display` 自 Obsidian 1.13 起弃用：设置页已实现 `getSettingDefinitions`，1.13 及以上版本使用它（设置搜索也能找到各项）；`display` 只用于 minAppVersion 1.7.2 到 1.12 之间的旧版本，因此保留。

## 拆分独立仓库

在 neurapress-pro 仓库根目录执行（会保留插件目录的提交历史）：

```bash
git subtree split --prefix=obsidian-secondbrain -b secondbrain-standalone
# 在 GitHub 新建空仓库后推送
git push git@github.com:<账号>/<仓库>.git secondbrain-standalone:main
```

之后可以直接在独立仓库开发；如果继续在 neurapress-pro 中开发，用 `git subtree push --prefix=obsidian-secondbrain <独立仓库地址> main` 同步。`releases/` 是本地打包输出，不需要提交，建议加入 `.gitignore`。

## 发版

```bash
# 1. 修改 package.json 的 version，例如 0.1.0 → 0.1.1
pnpm run version          # 同步 manifest.json 和 versions.json
pnpm check 0.1.1          # 标签必须与版本完全一致，不加 v
git commit -am "发布 0.1.1"
git tag 0.1.1
git push origin main 0.1.1
```

推送标签后，`release.yml` 会创建草稿 Release。确认附件为 `main.js`、`manifest.json`、`styles.css` 后再发布。`manifest.json` 必须已经提交到默认分支，目录按它查找同名标签的 Release。

## 提交到社区目录

1. 用 Obsidian 账号登录 community.obsidian.md，并关联拥有该仓库的 GitHub 账号。
2. 添加插件仓库。自动审核会列出需要修正的问题，修正后发布新的版本号即可重新审核。
3. 首次收录后，之后的版本只需在 GitHub 发布新的 Release，用户会在 Obsidian 中收到更新。

## 实机验证清单

自动测试使用内存版 vault 和浏览器替身，以下行为提交前应在 Obsidian 实机确认，结果记入 [验证记录](verification.md)。标「（macOS 已自动）」的项由 `pnpm test:obsidian`（`--mobile` 为 Obsidian 桌面版自带的手机模拟）在 macOS 的 Obsidian 中检查，Windows 和真实手机上仍需人工确认：

- 插件在桌面版（macOS、Windows 10/11）和手机版加载，命令、设置页、状态栏正常；Obsidian 1.13 及以上的设置搜索能找到本插件的设置项，1.12 及以下的设置页照常显示。
- 弹窗、菜单（macOS 已自动：右键菜单、文件列表和编辑器菜单、日期窗口、确认窗口）、看板与日历拖拽；时间线上拖动色条和两端、用左右方向键调整项目日期；手机上点「移动」再点「移到这里」移动任务和项目卡片（手机模拟已自动：移动任务）。
- 首页和任务页收件箱的「批量整理」与「整理为」各类条目；转换后链接保持有效。
- `obsidian://secondbrain` 链接：桌面浏览器打开、iPhone 快捷指令分享、Android 自动化应用。
- Web Clipper 导入复制的模板并剪藏网页，笔记进入收件箱并带上属性。
- 启用日记插件和 Periodic Notes 时，首页显示和创建今天的日记，模板变量与插件一致；日记开头按 Markdown 显示（标题、列表、Callout、图片），点其中的链接会在新标签页打开；模板中的 Templater 命令在关闭和开启 Templater「新建文件时触发」两种设置下都只执行一次。
- 生成的 `.base` 文件在 Bases 中打开，筛选、排序和分组正常（macOS 已自动：项目的 base 列出项目，带视图和各列）。
- 修改文件夹设置并移动笔记，确认 Obsidian 更新了链接，`.base` 文件随文件夹移动且表格不为空（macOS 已自动：移动项目文件夹），移动收件箱后提示重新导入剪藏模板；Windows 上测试文件被占用时的提示。
- 大库中边编辑笔记边开着仪表盘时不卡顿：只有与第二大脑相关的文件变化才刷新。
