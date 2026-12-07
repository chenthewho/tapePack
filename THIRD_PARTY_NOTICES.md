# 第三方组件与许可

本项目以 [MIT](LICENSE) 许可发布。仓库内包含以下第三方内容，其原始许可证保留在对应目录：

## 内置源码

| 内容 | 位置 | 许可 | 来源 |
|---|---|---|---|
| TapeKit 内核 / 网关客户端（vendored） | `packages/core/vendor/tapekit/` | MIT（见 `LICENSE`） | https://github.com/TapeOutProtocol/TapeKit |
| Archivo 字体 | `packages/core/vendor/fonts/archivo-*.woff2` | SIL Open Font License 1.1（见 `LICENSE-Archivo.txt`） | https://github.com/Omnibus-Type/Archivo |
| IBM Plex Mono 字体 | `packages/core/vendor/fonts/ibm-plex-mono-*.woff2` | SIL Open Font License 1.1（见 `LICENSE-IBM-Plex-Mono.txt`） | https://github.com/IBM/plex |

## npm 直接依赖

| 包 | 许可 |
|---|---|
| `esbuild` / `esbuild-wasm` | MIT |
| `ethers` | MIT |
| `sharp` | Apache-2.0 |
| `fflate` | MIT |
| `@modelcontextprotocol/sdk` | MIT |
| `zod` | MIT |
| `@jsquash/jpeg` / `@jsquash/oxipng` / `@jsquash/webp` | Apache-2.0；随包的 wasm 编码器另受其上游许可约束（libwebp：BSD-3-Clause，mozjpeg：IJG/BSD 风格，oxipng：MIT） |
| `@fontsource-variable/archivo` / `@fontsource/ibm-plex-mono` / `@fontsource/instrument-serif` | SIL Open Font License 1.1 |
| `@reown/appkit` / `@reown/appkit-adapter-ethers` | Apache-2.0 |

完整依赖树（含间接依赖）的许可证以各包随附的 `LICENSE` 文件为准，可通过 `npm ls` 与各包目录查看。

## 其他

- `design/` 下的界面设计稿为本项目原创。
- 文档中引用的协议规范（如 TAP-10）版权归 TapeOut 社区所有，本项目仅链接、不再分发原文。
