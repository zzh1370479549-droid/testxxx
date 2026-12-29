# MODX M7 Live Set 切换台

一个纯静态的网页工具：用浏览器通过 **Web MIDI** 直接切换 Yamaha **MODX M7** 的 Live Set 音色（16 页 × 16 槽位），并把常用音色命名、配色，做成现场可用的音色面板。

> 在线地址：<https://zzh1370479549-droid.github.io/testxxx/>（已通过 GitHub Pages 发布，HTTPS）
>
> 独立第三方工具，与 Yamaha 官方无关。

![桌面端界面截图](docs/screenshot-desktop.jpg)

## 功能

- **一键切换音色**：4 × 4 音色格对应琴上当前 Live Set 库的 16 页 × 16 槽位，点击即发送 MIDI 切换指令。
- **命名与配色**：每个槽位可自定义名称、颜色（10 种颜色 + 自动配色）；每页可命名；16 个音色库（Preset、User 1–8、Library 01–08）各有独立配置。
- **现场友好**：深色高对比界面、当前音色高亮与「当前音色」状态栏、重发按钮、断线重连提示、键盘快捷键。
- **多设备 / 多通道**：自动识别并优先选择 Yamaha / MODX 输出设备，可手动切换输出设备与 MIDI 通道（1–16）。
- **音色库切换（可选 SysEx）**：切换「Live Set 库」时可同时发送 SysEx 切换琴上的 Live Set 库；默认使用 MODX M OS 3.00+ 格式，也支持旧固件和旧款 MODX/MODX+ 格式，或关闭。
- **配置备份**：导出 / 导入 JSON 配置，重置单个音色库。
- **PWA 离线可用**：首次打开并允许 MIDI 后可离线运行，可安装为桌面 / 主屏幕应用。
- **零依赖、无后端**：全部逻辑运行在浏览器本地，所有数据保存在 `localStorage`，不会上传到任何服务器。

## 使用方法

1. 用支持数据传输的 USB 线把 MODX M7 接到电脑，并在琴上确认 USB MIDI 已启用（`Utility` → `Settings` → `MIDI I/O` 等，视系统版本而定）。
2. 使用**电脑版 Chrome 或 Edge** 打开在线地址。
3. 点击右上角 **「连接 MIDI」**，在浏览器弹窗中允许使用 MIDI 设备；如需切换音色库，请同时允许 SysEx。
4. 在设备下拉框中确认选中的是 MODX M7（通常显示为 `MODX M7` 或 `Digital Keyboard`）。
5. 点击音色格即可切换；点击音色格右上角的铅笔按钮编辑名称与颜色。
6. 在琴上把 MIDI I/O Channel 设为与网页设置一致的通道（默认通道 1）。

> 提示：可在 Chrome / Edge 地址栏的安装图标中把本页安装为应用，现场全屏使用更清爽。

### 键盘快捷键

| 按键 | 作用 |
| --- | --- |
| `1` `2` `3` `4` | 槽位 1–4 |
| `Q` `W` `E` `R` | 槽位 5–8 |
| `A` `S` `D` `F` | 槽位 9–12 |
| `Z` `X` `C` `V` | 槽位 13–16 |
| `[` / `]` 或 `PageUp` / `PageDown` | 上一页 / 下一页 |

弹窗打开或输入框聚焦时快捷键不生效。

### 音色库与 SysEx 同步

MIDI 标准的槽位切换指令**只作用于琴上当前选中的 Live Set 库**，无法指定库。因此：

- 网页上方的「Live Set 库」首先是一个**本地配置档案**：每个库保存各自的 16 页 × 16 槽位命名。
- 当设置中的 SysEx 库切换不为「不发送」且已连接设备时，切换该下拉框还会发送 SysEx 把琴上的库切到对应库；工具栏的 **「同步到琴」** 按钮可手动重发当前库的 SysEx。
- 默认格式为 **MODX M · OS 3.00 及以上**：

  ```text
  F0 43 10 7F 1C 0D 02 00 00 00 xx F7
  xx = 00 预设库 / 01–08 User 1–8 / 09 起为 Library
  ```

  其他可选格式（设置 → 切换音色库时同步琴上的 Live Set 库）：
  - 旧款 MODX / MODX+（型号 07）：`F0 43 10 7F 1C 07 09 00 00 xx F7`
  - MODX M 旧固件（OS 3.00 之前）：`F0 43 10 7F 1C 06 09 00 00 xx F7`
  - 不发送（仅切换网页配置）

> 该 SysEx 地址来自社区在 YamahaSynth 论坛上的验证（MODX M OS 3.00 起改用与 MONTAGE M 相同的型号 ID `0D` 与 4 字节地址），**并非 Yamaha 官方文档功能**。如果系统升级后失效，请在设置中切换为「不发送」，槽位切换功能不受影响。
>
> 另外，旧固件格式基于早期版本论坛反馈，如你的琴仍在使用旧固件，请先试「MODX M 旧固件」格式，或直接使用「不发送」。

### 槽位切换指令

切换第 `p` 页（1–16）第 `s` 个槽位（1–16）时，网页在选定通道 `n` 上按顺序发送：

```text
Bank Select MSB : CC0  = 62        (0x3E，表示 Live Set)
Bank Select LSB : CC32 = p - 1     (0x00–0x0F，页码)
Program Change  : PC   = s - 1     (0x00–0x0F，槽位)
```

例如通道 1 第 5 页第 11 个槽位：`B0 00 3E` → `B0 20 04` → `C0 0A`。实际发送时三条消息合并在一个 MIDI 包中按顺序发出；目标槽位必须非空。

## 浏览器支持

- **推荐**：桌面版 Chrome / Edge（Chromium 内核）。Web MIDI 需要安全上下文，GitHub Pages 提供的 HTTPS 满足要求。
- 其他 Chromium 浏览器（Opera、Brave 等）通常可用，但未逐一验证。
- 手机 / 平板浏览器对 Web MIDI 的支持有限；iOS / iPadOS 上建议不要依赖本工具连接 MIDI。无 Web MIDI 时仍可浏览和编辑命名配置。
- 首次访问需要联网以加载页面并注册 Service Worker；之后支持离线打开（PWA）。

## 本地运行

项目无需构建步骤，任意静态服务器即可：

```bash
# 在项目目录下
python3 -m http.server 4173
# 打开 http://localhost:4173/
```

> 直接双击 `index.html`（`file://`）时 Service Worker 不可用，浏览器也可能不提供 Web MIDI，请使用 `localhost` 或 HTTPS。

## 部署到 GitHub Pages

本仓库本身就是发布目录（无构建产物），使用 `main` 分支根目录发布：

1. 推送到 GitHub 的 `main` 分支。
2. 打开仓库 **Settings → Pages**，**Build and deployment → Source** 选择 **Deploy from a branch**，分支选 `main`、目录选 `/ (root)`，保存。
3. 等待一两分钟，访问 `https://<用户名>.github.io/<仓库名>/`。

所有资源均使用相对路径（`./`），因此放在仓库子路径下也能正常工作；Service Worker 的作用域同样是相对路径。

## 项目结构

```text
.
├── index.html                 页面结构
├── styles.css                 样式（深色舞台风、响应式）
├── app.js                     全部逻辑：MIDI、状态、渲染、导入导出
├── sw.js                      Service Worker（网络优先，离线回退缓存）
├── manifest.webmanifest       PWA 清单
├── icons/                     应用图标（SVG + PNG 192/512 + maskable）
├── docs/screenshot-desktop.jpg
├── .nojekyll                  跳过 Jekyll 处理，加快 GitHub Pages 发布
└── README.md
```

## 数据与隐私

- 音色名称、颜色、页面名称、MIDI 通道、SysEx 格式、当前库 / 页、上次选择的输出设备均保存在当前浏览器的 `localStorage`。
- 不会写入琴内，不会上传到网络；导出的 JSON 文件只保存在你选择的下载位置。
- 更换浏览器、设备或清理站点数据前，请在 **设置 → 配置管理** 中导出备份。
- 「当前音色」高亮只记录本次打开页面后最近发送的槽位，刷新页面会清空；琴上的实际音色不受影响。

## 已知限制

- 琴不会把当前选中的 Live Set / 槽位回传给浏览器，因此无法双向同步（在琴上手动切换后，网页高亮不会跟随）。
- 空槽位无法被 MIDI 选中；请在琴上把要用的音色放进对应槽位，并在网页中按相同位置命名。
- 切换音色需要琴上的 `MIDI I/O Channel` 与网页 MIDI 通道一致；音符等其它通道不受本工具影响。
- 一次只能切换当前 Live Set 库内的槽位；切换库依赖上文所述的可选 SysEx 功能。
- 已在无头 Chrome 中通过模拟 MIDI 设备完成自动化验证（指令字节、断线重连、权限回退、导入导出、离线运行等），但**未在真实 MODX M7 硬件上逐项测试**。如遇 SysEx 库切换无效，可改用「不发送」并手动在琴上切库。

## 参考

- YamahaSynth 论坛：[Live set change using midi](https://yamahasynth.com/community/modx-series-synthesizers/live-set-change-using-midi/)（槽位切换 MSB 62 / LSB 页 / PC 槽位）
- YamahaSynth 论坛：[Issue selecting Live Set Bank on MODX M via SysEx and OS 3.00](https://yamahasynth.com/community/modx-series-synthesizers/issue-selecting-live-set-bank-on-modx-m-via-sysex-and-os-3-00-2/)（MODX M OS 3.00+ SysEx 格式）
- YamahaSynth 论坛：[Sysex to change live set bank and page](https://yamahasynth.com/community/modx-series-synthesizers/sysex-to-change-live-set-bank-and-page/)（旧款 MODX / MODX+ 库切换地址）
