# 构建与验证 YX-DOS w355

以下路径和命令均相对于仓库根目录。`native/` 保存系统源码、构建资源、手册和测试脚本。原始文件校验值见 [w355-native.sha256](w355-native.sha256)。

## 复现 w355

在 Linux x86_64 上准备 Python 3、sha256sum 和 Debian cc65 2.19-2。把 `CC65_ROOT` 设为含 `bin/` 和 `share/cc65/` 的绝对路径。可用 `dpkg-deb -x` 解包工具链，无需全局安装。基线工具包 SHA-256 为 `b3923a7a4a434e3cefc9a1e444b3b799893341b006c708a2ec3eb1ff91ef8b0f`。

- `sh rebuild.sh` 核验原始源码，固定 `SOURCE_DATE_EPOCH=1798579571`，构建并校验 `out/YX-DOS-w355.img`。
- `sh rebuild.sh test` 加跑 F 型 BIOS 离线测试。需要 Node.js 和本地 `YX_RUNTIME` 目录，包含 `ember_wasm.js`、同名 `.wasm` 与 `.data` 文件以及 `yuxing_v9.2-f.bin`。测试依次检查 `A:\>`、`DIR` 列表和 `YXCDOS` 中文画面。
- `sh rebuild.sh dev` 用修改后的代码生成 `out/dev.img`，不更改基线校验清单。

标准镜像大小为 1,474,560 字节，SHA-256 为 `f01e49f93dc639fbde514dc38f4fd91796497a7846a5046c8276a619af7ec193`。BIOS、离线运行时和工具链需自行准备。历史测试脚本可能需要单独配置机型与路径。

## 源码导航

从 `native/startup.s`、`native/shell.c`、`native/fs.c` 和 `native/floppy/yx_floppy.s` 阅读启动、命令、文件系统及软驱逻辑。`native/MANUAL.TXT` 是操作手册。应用程序布局见 `native/YX16.md`，服务号还需对照 `native/console/app.inc` 的实际分派。

## 双版本构建

`VERSION` 保存正式版本号 `1.0`，`WORK_VERSION` 保存开发号 `w355`。配置 `CC65_ROOT` 和 `YX_RUNTIME` 后执行以下命令。

| 命令 | 输出文件（位于 `out/`） |
|---|---|
| `sh package.sh test` | `YX-DOS-v1.0-test-w355.img` 和 `YX-DOS-v1.0-test-w355.nes` |
| `sh package.sh release` | `YX-DOS-v1.0.img` 和 `YX-DOS-v1.0.nes` |

开发迭代时递增 `WORK_VERSION`，正式发布时单独管理 `VERSION`。正式构建会验证基线文件和整盘摘要。切换基线时需同步更新校验清单、镜像摘要及卡带加载器布局检查。原始 `w355` 标签保留。

`cartridge/build.py` 以磁盘镜像的内存副本构造只读 C 盘，13 个 ROM 页各存放 63 个扇区。脚本校验引导读扇区调用、系统盘读入口及原生程序跳转指令。使用者须自行提供有权使用的 F 型固件。生成的 NES 包含部分固件字库和兼容例程，分发前应确认相应授权。

```sh
for scenario in boot drives; do
  node cartridge/verify.cjs "$YX_RUNTIME/ember_wasm.js" out/YX-DOS-v1.0.nes out/YX-DOS-v1.0.img "out/$scenario" "$scenario" || exit 1
done
```
