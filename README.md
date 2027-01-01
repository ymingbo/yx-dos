# YX-DOS · 裕兴中文 DOS

本仓库以 w355 软盘诊断版为开发基线。`native/` 保持原始目录结构，包含 139 个源文件、构建资源、手册和测试文件。`docs/w355-native.sha256` 保存原始文件校验值。

## 复现 w355

在 Linux x86_64 上准备 Python 3、sha256sum 和 Debian cc65 2.19-2。把 `CC65_ROOT` 设为含 `bin/` 和 `share/cc65/` 的绝对路径。可用 `dpkg-deb -x` 解包工具链，无需全局安装。基线工具包 SHA-256 为 `b3923a7a4a434e3cefc9a1e444b3b799893341b006c708a2ec3eb1ff91ef8b0f`。

- `sh rebuild.sh` 核验原始源码，固定 `SOURCE_DATE_EPOCH=1798579571`，构建并校验 `out/YX-DOS-w355.img`。
- `sh rebuild.sh test` 加跑 F 型 BIOS 离线测试。需要 Node.js 和本地 `YX_RUNTIME` 目录，包含 `ember_wasm.js`、同名 `.wasm` 与 `.data` 文件以及 `yuxing_v9.2-f.bin`。测试依次检查 `A:\>`、`DIR` 列表和 `YXCDOS` 中文画面。
- `sh rebuild.sh dev` 用修改后的代码生成 `out/dev.img`，不更改基线校验清单。

标准镜像大小为 1,474,560 字节，SHA-256 为 `f01e49f93dc639fbde514dc38f4fd91796497a7846a5046c8276a619af7ec193`。交接镜像、BIOS、离线运行时和工具链在仓库外保存。历史测试脚本可能需要单独配置机型与路径。

## 源码导航与硬件状态

从 `native/startup.s`、`native/shell.c`、`native/fs.c` 和 `native/floppy/yx_floppy.s` 阅读启动、命令、文件系统及软驱逻辑。`native/MANUAL.TXT` 是操作手册。应用程序布局见 `native/YX16.md`，服务号还需对照 `native/console/app.inc` 的实际分派。

w355 的实机红屏问题尚未确认修复。实机测试请备份原盘、使用完整镜像，并按 [故障颜色表](docs/w355-hardware.txt) 记录现象。模拟器验证不能代替实机结果。
