---
tap: 10
title: DeWEB Access and Messaging Layers
description: How clients open TapeOut on-chain websites through tape:// names and exchange encrypted messages between circuit containers, verifying everything they read against the chain.
author: TapeOut (@TapeOutProtocol)
discussions-to: https://github.com/TapeOutProtocol/TAPs/pull/2
status: Draft
type: Standards
version: 1.1
created: 2026-09-17
updated: 2026-09-28
license: CC0-1.0
translation-note: 本文件为 TAP-10 v1.1（2026-09-28）的中英对照翻译，仅供学习参考；规范含义以英文原文为准。原文见 TAPs 仓库 TAPs/TAP-10.md。
---

# TAP-10: DeWEB Access and Messaging Layers
# TAP-10：DeWEB 访问层与消息层

## Summary 摘要

TAP-10 defines how anyone can open a website stored on BNB Smart Chain, Base or X Layer by its on-chain name, and send encrypted messages to the container behind it, without trusting a domain, a gateway or a server.

> TAP-10 定义了任何人如何通过链上名字打开存储在 BNB Smart Chain、Base 或 X Layer 上的网站，并向其背后的容器发送加密消息——全程无需信任任何域名、网关或服务器。

## Abstract 概要

A TapeOut circuit container is an ERC-6551 account bound to a circuit NFT. DeWEB gives every container two roles, and this TAP specifies both:

> TapeOut 电路容器是与一个电路 NFT 绑定的 ERC-6551 账户。DeWEB 赋予每个容器两个角色，本 TAP 对两者分别作出规定：

- **Access layer (tape://).** The container is the address of a website whose files are stored on chain. The TAP defines the on-chain names and URLs, the resolution from a name to a container and its files, the verification of every byte, and the isolation rules that shells (viewers, gateways, extensions, desktop apps) must follow so that on-chain sites cannot harm users or each other (§6–§11).
- **Messaging layer (TapeSend).** The container is an endpoint that sends and receives messages across chains through the DeWEB hub contract: keys derived from a wallet signature, the payload and content formats, message identity, reading and sending (§12–§20).

> - **访问层（tape://）。** 容器是一个网站的门牌号，网站文件存储在链上。本 TAP 定义链上名字与 URL、从名字到容器及其文件的解析、对每一个字节的校验，以及外壳（查看器、网关、扩展、桌面应用）必须遵守的隔离规则，使链上站点无法伤害用户或彼此（§6–§11）。
> - **消息层（TapeSend）。** 容器是一个跨链收发消息的端点，通过 DeWEB hub 合约实现：从钱包签名推导密钥、载荷与内容格式、消息身份、读取与发送（§12–§20）。

Both layers share one set of names, one chain table, one resolution procedure and one rule for reading the chain: several independent nodes must agree, all reads are pinned to one block, and a client never accepts an address that someone merely reports (§1–§5). There is no DNS, bridge, indexer or server in either path.

> 两层共用同一套名字、同一张链表、同一个解析流程和同一条读链规则：多个独立节点必须给出一致结果，所有读取都锚定到同一个区块，且客户端绝不接受任何人"口头报告"的地址（§1–§5）。两条路径中都没有 DNS、跨链桥、索引器或服务器。

Status: **Draft**, version 1.1. The access layer replaces the tape:// specification v0.2 (TapeKit `SPEC.md`, 2026-09-13); the messaging layer replaces TAP-10 v1.0 (2026-09-18). Following TAP-01, this TAP becomes Candidate once reviewed, and Final once the contracts it depends on are sealed or no longer upgradeable on every active chain (Deployments). As of 2026-09-27 none of them is sealed. The contracts and clients were reviewed internally only; **no independent audit has been published**.

> 状态：**Draft（草案）**，版本 1.1。访问层取代 tape:// 规范 v0.2（TapeKit `SPEC.md`，2026-09-13）；消息层取代 TAP-10 v1.0（2026-09-18）。按 TAP-01 流程，本 TAP 在评审通过后进入 Candidate（候选），在其依赖的合约于每条活跃链上被封印（sealed）或不再可升级后进入 Final（定稿）（见 Deployments）。截至 2026-09-27，尚无任何合约被封印。合约与客户端仅经过内部评审；**未发布任何独立审计**。

## Motivation 动机

TapeOut already stores website files in full on chain, but reaching them used to require a domain name, a DNS record and a gateway, each of which can lie or disappear. Containers on different chains also had no way to reach each other privately. TAP-10 lets independent implementations agree, byte for byte, on what a name means, which files belong to it and which messages were sent to it, and lets every user check this against the chain without trusting the implementer. It also records the deployed addresses and the trust that remains until the contracts are sealed.

> TapeOut 已经把网站文件完整地存储在链上，但访问它们过去需要域名、DNS 记录和网关，而这三者每一个都可能说谎或消失。不同链上的容器之间也没有私密通信的手段。TAP-10 让相互独立的实现能够逐字节地就"一个名字意味着什么、哪些文件属于它、哪些消息曾发给它"达成一致，并让每个用户都能对照链自行核验，而无需信任实现者。它还记录了已部署的合约地址，以及合约封印之前仍然残留的信任。

## Specification 规范

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in RFC 2119 and RFC 8174 when, and only when, they appear in all capitals.

> 本文中的关键词 "MUST"、"MUST NOT"、"REQUIRED"、"SHALL"、"SHALL NOT"、"SHOULD"、"SHOULD NOT"、"RECOMMENDED"、"NOT RECOMMENDED"、"MAY"、"OPTIONAL"，当且仅当它们以全大写出现时，按 RFC 2119 与 RFC 8174 的描述解释。（译注：正文译文中此类关键词保留英文原词。）

Part I (§1–§5) applies to both layers. Part II (§6–§11) is the access layer and Part III (§12–§20) the messaging layer. §21 states what may change. Every address referred to by role ("the factory", "the site store", "the hub") is listed per chain under Deployments.

> 第 I 部分（§1–§5）适用于两层。第 II 部分（§6–§11）为访问层，第 III 部分（§12–§20）为消息层。§21 说明哪些内容允许变化。凡以角色指称的地址（"工厂"、"站点存储"、"hub"）均在 Deployments 一节按链列出。

## Part I. Common 第 I 部分：公共规则

## 1. Terms and notation 术语与记法

| Term | Meaning |
|---|---|
| Processor | A CPU in TapeOut. On chain it is an independent circuit NFT contract (ERC-721), the **processor contract**, created by the chain's processor factory |
| Processor number | The index of a processor contract in its factory: `factory.cpuAt(number)`. Starts at 0, in creation order, append-only and never reused. Numbers are per chain |
| #ID | A circuit's token ID within its processor contract; every processor numbers from 1 |
| Circuit | A pair (processor contract, #ID) |
| Container | The ERC-6551 account bound to a circuit. Its address is derived from (chain, processor contract, #ID) with `opener.accountOf(processor contract, #ID)`. One container is one website and one messaging endpoint |
| Holder | The current `ownerOf(#ID)` of the circuit NFT |
| Opened | The circuit's container has been opened (its one-time opening fee is paid). The access layer reads `opener.isOpened(processor contract, #ID)`; the hub reads `payments.paid(container)` |
| Plain account | An address with no code, or whose code is exactly an EIP-7702 delegation designator (`0xef0100` followed by 20 bytes, 23 bytes in total) |
| Site store | The `SiteRegistry` contract, storing files by (container, path) with a SHA-256 for every file |
| Payment contract | The `DomainBinding` contract, recording until when a name or domain is paid for a container |
| Kernel | A library that reads the chain, resolves and verifies. It does not render and does not connect wallets |
| Shell | An application built on a kernel that displays sites: a web viewer, a browser extension, a desktop or mobile app, a wallet's browser, a Service Worker gateway |
| Area code | The number that marks a chain other than BNB Smart Chain in names (§2.1, §3.1). BNB Smart Chain has none |
| Operator | The organization that runs a node. Nodes of one operator count as one wherever this TAP counts answers |
| Answer | A well-formed JSON-RPC result, including `null` and an execution revert. Transport errors, other JSON-RPC errors, timeouts and malformed results are not answers |
| Default agreement, strict agreement | The two ways of adopting a read (§5.2) |
| Pinned block | The block at which a set of reads is made (§5.3) |
| Finality tag | The block tag a chain uses to decide that a message can no longer be reorganized away: `finalized` or `safe` (§2.1, §17) |
| Endpoint, endpoint ID | A container as a messaging address, and its 32-byte identifier (§12.1) |
| Hub | The DeWEB hub contract on one chain (§13). It has the same address on every chain |
| Home chain | The chain a container lives on. Its site, its messaging key and its sent messages are on that chain |
| Entry | One record in an inbox (§13.6) |
| Payload | The bytes carried by a message (§15) |
| Content | The JSON object inside a payload (§16) |

> | 术语 | 含义 |
> |---|---|
> | Processor（处理器） | TapeOut 中的一颗 CPU。在链上它是一个独立的电路 NFT 合约（ERC-721），即**处理器合约**，由该链的处理器工厂创建 |
> | Processor number（处理器编号） | 处理器合约在其工厂中的索引：`factory.cpuAt(number)`。从 0 开始、按创建顺序、只增不减、永不复用。编号按链各自独立 |
> | #ID | 电路在所属处理器合约内的 token ID；每个处理器都从 1 开始编号 |
> | Circuit（电路） | 一个二元组（处理器合约, #ID） |
> | Container（容器） | 与电路绑定的 ERC-6551 账户。其地址由（链, 处理器合约, #ID）经 `opener.accountOf(processor contract, #ID)` 推导得出。一个容器即一个网站加一个消息端点 |
> | Holder（持有人） | 电路 NFT 当前的 `ownerOf(#ID)` |
> | Opened（已开启） | 电路的容器已完成开启（一次性开启费已付）。访问层读 `opener.isOpened(processor contract, #ID)`；hub 读 `payments.paid(container)` |
> | Plain account（普通账户） | 无代码的地址，或其代码恰好为 EIP-7702 委托标识（`0xef0100` 后接 20 字节，共 23 字节）的地址 |
> | Site store（站点存储） | `SiteRegistry` 合约，按（容器, 路径）存储文件，每个文件带一个 SHA-256 |
> | Payment contract（支付合约） | `DomainBinding` 合约，记录某个名字或域名为某容器付费到何时 |
> | Kernel（内核） | 读链、解析并校验的库。它不渲染页面，也不连接钱包 |
> | Shell（外壳） | 基于内核构建、用于展示站点的应用：网页查看器、浏览器扩展、桌面或移动应用、钱包内置浏览器、Service Worker 网关 |
> | Area code（区号） | 名字中标记 BNB Smart Chain 以外某条链的数字（§2.1、§3.1）。BNB Smart Chain 没有区号 |
> | Operator（运营方） | 运行节点的组织。凡本 TAP 统计应答之处，同一运营方的多个节点只算一个 |
> | Answer（应答） | 格式正确的 JSON-RPC 结果，包括 `null` 和执行 revert。传输错误、其他 JSON-RPC 错误、超时和格式错误的结果都不是应答 |
> | Default agreement / strict agreement（默认一致性 / 严格一致性） | 采纳一次读数的两种方式（§5.2） |
> | Pinned block（锚定区块） | 一组读取所在的区块（§5.3） |
> | Finality tag（最终性标签） | 链用来判定消息不再可能被重组掉的区块标签：`finalized` 或 `safe`（§2.1、§17） |
> | Endpoint / endpoint ID（端点 / 端点 ID） | 作为消息地址的容器，及其 32 字节标识符（§12.1） |
> | Hub | 某条链上的 DeWEB hub 合约（§13）。它在每条链上地址相同 |
> | Home chain（主链） | 容器所在的链。其站点、消息密钥和发出的消息都在该链上 |
> | Entry（条目） | 收件箱中的一条记录（§13.6） |
> | Payload（载荷） | 消息携带的字节（§15） |
> | Content（内容） | 载荷内部的 JSON 对象（§16） |

Notation: `‖` is byte concatenation. `uint256(x)` is the 32-byte big-endian encoding of `x`; `uint64(x)` and `uint32(x)` are 8- and 4-byte big-endian. An address in a byte string is its 20 raw bytes. ASCII labels such as `"TAP-10/key/v2"` are used as their raw bytes, without a terminator. Hex is lowercase and `0x`-prefixed unless stated otherwise; addresses in tables are EIP-55 checksummed and compared case-insensitively.

> 记法：`‖` 表示字节拼接。`uint256(x)` 是 `x` 的 32 字节大端编码；`uint64(x)` 与 `uint32(x)` 分别为 8 字节和 4 字节大端编码。字节串中的地址即其 20 字节原始字节。ASCII 标签（如 `"TAP-10/key/v2"`）按原始字节使用，不带终结符。十六进制除非另有说明均为小写并带 `0x` 前缀；表格中的地址为 EIP-55 校验和格式，比较时不区分大小写。

## 2. Chains 链

### 2.1 Chain table 链表

The chain table is part of this specification. The **area code** is used in names (§3.1). The **bitmap bit** is used only in messaging keys (§14.3). They are different numbers: always take each from this table.

> 链表是本规范的一部分。**区号**用于名字（§3.1）；**位图位**只用于消息密钥（§14.3）。两者是不同的数字：务必各自以本表为准。

| Bitmap bit | Chain | chainId | Area code | Short name | Finality tag | Max pin lag (blocks) | Status |
|---|---|---|---|---|---|---|---|
| 0 | BNB Smart Chain | 56 | none | `bnb` | `finalized` | 400 | Active |
| 1 | Base | 8453 | `3` | `base` | `safe` | 150 | Active since 2026-09-19 |
| 2 | X Layer | 196 | `2` | `xlayer` | `safe` | 300 | Active since 2026-09-19 |

> | 位图位 | 链 | chainId | 区号 | 短名 | 最终性标签 | 最大锚定滞后（区块） | 状态 |
> |---|---|---|---|---|---|---|---|
> | 0 | BNB Smart Chain | 56 | 无 | `bnb` | `finalized` | 400 | 活跃 |
> | 1 | Base | 8453 | `3` | `base` | `safe` | 150 | 2026-09-19 起活跃 |
> | 2 | X Layer | 196 | `2` | `xlayer` | `safe` | 300 | 2026-09-19 起活跃 |

- A chain becomes active when the TapeOut circuit protocol, the site contracts and a reviewed hub implementation are deployed on it and listed under Deployments. Bitmap bits are never reused or renumbered; new chains are appended.
- Area codes are assigned once and never changed or reused. `0` and `1` are reserved and never assigned. BNB Smart Chain has no area code, so each of its containers has exactly one name.
- The finality tag is used in §17. The max pin lag bounds how far a pinned block may fall behind the highest head reported by any operator (§5.3); each value is about five minutes of blocks on that chain.
- The short name identifies a chain in configuration only. It is not part of any name or display form.

> - 一条链在 TapeOut 电路协议、站点合约和一个经过评审的 hub 实现部署其上并列于 Deployments 后即成为活跃链。位图位永不复用或重排；新链只追加。
> - 区号一次性分配，永不更改或复用。`0` 和 `1` 为保留值，永不分配。BNB Smart Chain 没有区号，因此其每个容器恰好有一个名字。
> - 最终性标签用于 §17。最大锚定滞后限定锚定区块最多可落后于任何运营方报告的最高区块头多远（§5.3）；每个值约合该链五分钟的区块。
> - 短名仅在配置中标识一条链。它不出现在任何名字或展示形式中。

### 2.2 Contracts on each chain 每条链上的合约

Each active chain has its own processor factory, container opener, ERC-6551 registry and container implementation, site store, payment contract, container payments table and DeWEB hub. Their addresses, and the implementations a client accepts behind each upgradeable proxy, are listed under Deployments. A client **MUST** use, for each chain, only the addresses listed for that chain, and **MUST NOT** learn addresses from any server, site or message.

> 每条活跃链都有自己的处理器工厂、容器开启器（opener）、ERC-6551 注册表与容器实现、站点存储、支付合约、容器付费表和 DeWEB hub。它们的地址，以及客户端在每个可升级代理背后接受的实现，均列于 Deployments。客户端对每条链 **MUST** 只使用为该链列出的地址，且 **MUST NOT** 从任何服务器、站点或消息获取地址。

## 3. Names and input 名字与输入

### 3.1 Names 名字

Every processor numbers its #IDs from 1, so a #ID alone does not identify a circuit; "processor + #ID" does. Processor names are not unique and processor contract addresses are long, so names use the processor number, and, for chains other than BNB Smart Chain, the area code.

> 每个处理器的 #ID 都从 1 开始编号，因此单独一个 #ID 不能确定一个电路；"处理器 + #ID" 才能。处理器名字不唯一，处理器合约地址又太长，所以名字使用处理器编号；对于 BNB Smart Chain 以外的链，还加上区号。

| Form | BNB Smart Chain | Other chains in §2.1 | Example (BNB) | Example (Base) |
|---|---|---|---|---|
| **On-chain name** (canonical) | `<#ID>.<processor number>.tape` | `<#ID>.<area code>.<processor number>.tape` | `4246.0.tape` | `1.3.1.tape` |
| Short name | `<#ID>.<processor number>` | `<#ID>.<area code>.<processor number>` | `4246.0` | `1.3.1` |
| Display label | `#<#ID>@<processor number>` | `#<#ID>@<area code>.<processor number>` | `#4246@0` | `#1@3.1` |

> | 形式 | BNB Smart Chain | §2.1 中其他链 | 示例（BNB） | 示例（Base） |
> |---|---|---|---|---|
> | **链上名字**（规范形式） | `<#ID>.<处理器编号>.tape` | `<#ID>.<区号>.<处理器编号>.tape` | `4246.0.tape` | `1.3.1.tape` |
> | 短名 | `<#ID>.<处理器编号>` | `<#ID>.<区号>.<处理器编号>` | `4246.0` | `1.3.1` |
> | 展示标签 | `#<#ID>@<处理器编号>` | `#<#ID>@<区号>.<处理器编号>` | `#4246@0` | `#1@3.1` |

- All numbers are decimal ASCII without leading zeros (except `0` itself); 1 ≤ #ID ≤ 10^18 and 0 ≤ processor number ≤ 10^9. The canonical forms are lowercase;
- A name with an area code denotes a circuit on that chain only; a name without an area code denotes a circuit on BNB Smart Chain. An area code that is not in §2.1 (including `0` and `1`) is an input error;
- The on-chain name is also, character for character, the name registered in the payment contract (§6.3);
- `#` is the URL fragment delimiter, so the display label is only for display and typing; URLs use the on-chain name;
- A client **MUST** produce identical resolution results for every form of one name. A chain that is not in §2.1 is displayed as `#<#ID>@<processor number>.chain<chainId>`; that form **MUST NOT** be accepted as input.

> - 所有数字均为十进制 ASCII 且无前导零（`0` 本身除外）；1 ≤ #ID ≤ 10^18，0 ≤ 处理器编号 ≤ 10^9。规范形式为小写；
> - 带区号的名字只表示该链上的电路；不带区号的名字表示 BNB Smart Chain 上的电路。不属于 §2.1 的区号（包括 `0` 和 `1`）属于输入错误；
> - 链上名字同时——逐字符一致地——是支付合约中注册的名字（§6.3）；
> - `#` 是 URL 片段分隔符，因此展示标签仅用于展示和输入；URL 使用链上名字；
> - 客户端对同一名字的任何形式 **MUST** 产生完全相同的解析结果。不在 §2.1 中的链展示为 `#<#ID>@<处理器编号>.chain<chainId>`；该形式 **MUST NOT** 被接受为输入。

### 3.2 URLs

```
tape://<on-chain name>/<path>
```

> （译注：`tape://<链上名字>/<路径>`）

Example: `tape://4246.0.tape/index.html`. The host is the complete on-chain name, including `.tape`, so the origin of a site is exactly `tape://4246.0.tape` (or `tape://1.3.1.tape`). The suffix cannot be dropped from URLs: Chromium parses the host of every standard scheme as IPv4 where it can, rejecting `4246.0` and rewriting `1.0` to `1.0.0.0` (measured on Electron 43, 2026-09-13). Path rules are in §7.2.

> 示例：`tape://4246.0.tape/index.html`。主机部分是完整的链上名字（含 `.tape`），因此站点的源（origin）恰为 `tape://4246.0.tape`（或 `tape://1.3.1.tape`）。URL 中不能省略该后缀：Chromium 会尽可能把标准协议的主机解析为 IPv4，从而拒绝 `4246.0`、把 `1.0` 改写成 `1.0.0.0`（实测于 Electron 43，2026-09-13）。路径规则见 §7.2。

`web+tape://` is an alias for web environments with identical host and path: browsers let web pages claim only schemes that start with `web+` (`navigator.registerProtocolHandler`), while an unprefixed `tape://` can only be registered by an installed program. Every shell **MUST** accept both; for display `tape://` **SHOULD** be used.

> `web+tape://` 是面向 Web 环境的别名，主机与路径完全相同：浏览器只允许网页注册以 `web+` 开头的协议（`navigator.registerProtocolHandler`），而不带前缀的 `tape://` 只能由已安装的程序注册。每个外壳 **MUST** 同时接受两者；展示时 **SHOULD** 使用 `tape://`。

### 3.3 Gateway host labels 网关主机标签

A Service Worker gateway (§8.8) carries the name in one DNS label, because a wildcard certificate covers only one label:

> Service Worker 网关（§8.8）把名字放进单个 DNS 标签中，因为泛域名证书只覆盖一层标签：

```
<#ID>-<processor number>.<gateway domain>                 BNB Smart Chain, e.g. 4246-0.<gateway domain>
<#ID>-<area code>-<processor number>.<gateway domain>     other chains,    e.g. 1-3-1.<gateway domain>
```

> （译注：BNB Smart Chain 形如 `4246-0.<网关域名>`；其他链形如 `1-3-1.<网关域名>`。）

A label is valid only if it matches `^[1-9][0-9]*-(?:[1-9][0-9]*-)?(0|[1-9][0-9]*)$` and the resulting name is valid under §3.1.

> 标签仅当匹配 `^[1-9][0-9]*-(?:[1-9][0-9]*-)?(0|[1-9][0-9]*)$` 且所得名字按 §3.1 有效时才有效。

### 3.4 Input 输入

A shell's address bar and a messaging client's recipient field **SHOULD** accept the following forms, case-insensitively for the `tape://`, `web+tape://` and `.tape` parts, and after resolution display the canonical name (shells) or the display label (messaging):

> 外壳的地址栏与消息客户端的收件人输入框 **SHOULD** 接受下列形式（`tape://`、`web+tape://`、`.tape` 部分不区分大小写），解析完成后展示规范名字（外壳）或展示标签（消息）：

| Form | Example | Meaning |
|---|---|---|
| On-chain name | `4246.0.tape`, `1.3.1.tape` | §3.1 |
| Short name | `4246.0`, `1.3.1` | The same |
| URL | `tape://4246.0.tape/docs/`, `tape://4246.0/docs/`, `web+tape://1.3.1.tape/` | With path; the suffix-less host is accepted as input only |
| Display label | `#4246@0`, `4246@0`, `#1@3.1` | The same name |
| Container address | `0x86DDaEF00401E3F10418398D67D7189fc458eA95` | Reverse-resolved (§4.3) |
| Processor contract#ID | `0x50A994E71615474b55559fF4F500928fbc339DD9#4246` | Reverse-resolved (§4.3) |
| Endpoint ID (messaging only) | 32 bytes, §12.1 | Carries its chain |

> | 形式 | 示例 | 含义 |
> |---|---|---|
> | 链上名字 | `4246.0.tape`、`1.3.1.tape` | §3.1 |
> | 短名 | `4246.0`、`1.3.1` | 同一名字 |
> | URL | `tape://4246.0.tape/docs/`、`tape://4246.0/docs/`、`web+tape://1.3.1.tape/` | 带路径；不带后缀的主机仅可作为输入 |
> | 展示标签 | `#4246@0`、`4246@0`、`#1@3.1` | 同一名字 |
> | 容器地址 | `0x86DDaEF00401E3F10418398D67D7189fc458eA95` | 反向解析（§4.3） |
> | 处理器合约#ID | `0x50A994E71615474b55559fF4F500928fbc339DD9#4246` | 反向解析（§4.3） |
> | 端点 ID（仅消息） | 32 字节，§12.1 | 自带链信息 |

Anything else **MUST** be rejected as an input error; a client **MUST NOT** guess.

> 其他任何输入 **MUST** 作为输入错误拒绝；客户端 **MUST NOT** 猜测。

## 4. Resolving identity 解析身份

### 4.1 Choosing the chain 选择链

- **A name** belongs to the chain its area code denotes (no area code: BNB Smart Chain). A client asked to resolve a name on another chain **MUST** stop with `wrong-chain` before reading the chain;
- **An endpoint ID** carries its chain ID (§12.1);
- **Input without chain information** (a container address, or a processor contract with a #ID) is resolved on every active chain, each at its own pinned block:
  - a container address can be a container on one chain only, because its derivation includes the chain ID; the client uses the chain on which it resolves;
  - a processor contract with a #ID is resolved only when exactly one chain resolves it. If it resolves on more than one chain, the client **MUST** stop with `ambiguous` and ask for a name with an area code. The processor factories on Base and X Layer share an address, so the same processor contract address can exist on both (for example `0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b` is processor 1 on both; see Test Cases). If the input resolves on one of them while the other could not be read or its site store implementation is not accepted, the client **MUST** report the other chain's status rather than guess;
  - if the input resolves on no chain, but some chain could not be read or its implementation is not accepted, the client **MUST** report that chain's status and **MUST NOT** report `not-tapeout`.

> - **名字**属于其区号所表示的链（无区号即 BNB Smart Chain）。客户端被要求在别的链上解析某名字时，**MUST** 在读链之前以 `wrong-chain` 停止；
> - **端点 ID** 自带链 ID（§12.1）；
> - **不带链信息的输入**（容器地址，或处理器合约 + #ID）在每条活跃链上解析，各链用各自的锚定区块：
>   - 容器地址只可能是某一条链上的容器，因为其推导包含链 ID；客户端采用解析成功的那条链；
>   - 处理器合约 + #ID 仅当恰好一条链能解析它时才算解析成功。若多条链都能解析，客户端 **MUST** 以 `ambiguous` 停止并要求提供带区号的名字。Base 与 X Layer 的处理器工厂地址相同，因此同一处理器合约地址可能在两条链上都存在（例如 `0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b` 在两链上都是 1 号处理器；见 Test Cases）。若输入在其中一条链上解析成功，而另一条链无法读取或其站点存储实现不被接受，客户端 **MUST** 报告另一条链的状态，而不是猜测；
>   - 若输入在任何链上都不解析，但某条链无法读取或其实现不被接受，客户端 **MUST** 报告该链的状态，且 **MUST NOT** 报告 `not-tapeout`。

### 4.2 Name → container 名字 → 容器

All of the following reads are made at one pinned block (§5.3) of the chosen chain:

> 下列所有读取都在所选链的同一个锚定区块（§5.3）上进行：

1. `factory.cpuCount()`; processor number ≥ count → `no-such-cpu`;
2. `factory.cpuAt(processor number)` gives the processor contract (a revert → `no-such-cpu`);
3. `opener.accountOf(processor contract, #ID)` gives the container address;
4. `processor contract.ownerOf(#ID)`: a revert → `no-such-token`; otherwise it gives the holder;
5. `opener.isOpened(processor contract, #ID)` gives whether the container is opened.

> 1. `factory.cpuCount()`；处理器编号 ≥ 总数 → `no-such-cpu`；
> 2. `factory.cpuAt(processor number)` 得到处理器合约（revert → `no-such-cpu`）；
> 3. `opener.accountOf(processor contract, #ID)` 得到容器地址；
> 4. `processor contract.ownerOf(#ID)`：revert → `no-such-token`；否则得到持有人；
> 5. `opener.isOpened(processor contract, #ID)` 得到容器是否已开启。

The processor's `name()` **MAY** be read for display; it is not unique and **MUST NOT** be used for identity.

> 处理器的 `name()` **MAY** 出于展示目的读取；它不唯一，**MUST NOT** 用于身份判定。

### 4.3 Container address or processor contract#ID → name 容器地址或处理器合约#ID → 名字

Container address:

> 容器地址：

1. `container.token()` returns (chainId, processor contract, #ID). If the call fails, returns no code, or its chainId is not the chain being read → `not-tapeout`;
2. `factory.isCPU(processor contract)` is false → `not-tapeout`;
3. Find the processor number: the factory has no reverse table, so the client scans `cpuAt(i)` by index in batches. Not found → `not-tapeout`;
4. `opener.accountOf(processor contract, #ID)` **MUST** equal the input container address, otherwise `not-tapeout`. This defends against a contract that merely claims to be a container;
5. Continue with §4.2 steps 4–5.

> 1. `container.token()` 返回 (chainId, 处理器合约, #ID)。若调用失败、无代码返回、或其 chainId 不是正在读的链 → `not-tapeout`；
> 2. `factory.isCPU(processor contract)` 为 false → `not-tapeout`；
> 3. 查找处理器编号：工厂没有反向表，客户端按索引分批扫描 `cpuAt(i)`。找不到 → `not-tapeout`；
> 4. `opener.accountOf(processor contract, #ID)` **MUST** 等于输入的容器地址，否则 `not-tapeout`。这防御仅"自称"是容器的合约；
> 5. 继续 §4.2 第 4–5 步。

Processor contract#ID: steps 2 and 3, then §4.2 steps 3–5.

> 处理器合约#ID：先做第 2、3 步，再做 §4.2 第 3–5 步。

Numbers are append-only, so the table from processor number to processor contract **MAY** be cached indefinitely per chain and factory; only new numbers need scanning.

> 编号只增不减，因此"处理器编号 → 处理器合约"表 **MAY** 按链、按工厂无限期缓存；只需扫描新增编号。

### 4.4 Identity outcomes 身份解析结果

| Outcome | Meaning |
|---|---|
| Input error | The input matches no form of §3.4, has a leading zero, is out of range, or has an unknown area code |
| `wrong-chain` | A name was to be resolved on a chain other than the one its area code denotes |
| `ambiguous` | Input without chain information resolves on more than one chain |
| `no-such-cpu` | No processor with this number on that chain |
| `no-such-token` | The processor has no circuit with this #ID |
| `not-tapeout` | Not a TapeOut circuit container, or not a TapeOut processor |
| `unavailable` | The reads could not be adopted (§5.2) |

> | 结果 | 含义 |
> |---|---|
> | 输入错误 | 输入不匹配 §3.4 任何形式、有前导零、超范围，或区号未知 |
> | `wrong-chain` | 名字被要求在其区号所示之外的链上解析 |
> | `ambiguous` | 不带链信息的输入在多于一条链上解析成功 |
> | `no-such-cpu` | 该链上没有此编号的处理器 |
> | `no-such-token` | 该处理器没有此 #ID 的电路 |
> | `not-tapeout` | 不是 TapeOut 电路容器，或不是 TapeOut 处理器 |
> | `unavailable` | 读取无法被采纳（§5.2） |

## 5. Nodes, agreement and the pinned block 节点、一致性与锚定区块

### 5.1 Nodes and operators 节点与运营方

A client reads each chain through a list of JSON-RPC nodes. Each node carries an operator label; nodes of one operator count as one. A client **SHOULD** let users add or replace nodes, including self-hosted ones, **MUST** keep such settings where site code cannot change them (§8.3), and **MUST NOT** fetch node lists, implementation lists or any other part of its configuration dynamically from a server: the lists travel with the client version (§21).

> 客户端通过一组 JSON-RPC 节点读取每条链。每个节点带运营方标签；同一运营方的节点只算一个。客户端 **SHOULD** 允许用户添加或替换节点（包括自建节点），**MUST** 把这类设置保存在站点代码改不到的地方（§8.3），且 **MUST NOT** 从服务器动态拉取节点列表、实现列表或其配置的任何其他部分：这些列表随客户端版本发布（§21）。

A node URL that carries an API key or identifies the caller **MUST NOT** be written into public files such as a gateway's bootstrap (§8.8), and **MUST NOT** be offered to site code as a node the site may use: a site could otherwise make visitors' browsers send requests billed to the site owner's own key.

> 带 API key 或能标识调用者的节点 URL **MUST NOT** 写进网关引导文件（§8.8）等公开文件，也 **MUST NOT** 作为站点可用的节点提供给站点代码：否则站点可以让访客的浏览器发出请求，费用记在站点主人自己的 key 上。

### 5.2 Agreement 一致性

- **Default agreement.** A read is adopted when answers from at least two different operators agree exactly after normalization. If any two answers received disagree, the client **MUST** reject the read and **MUST NOT** take a majority vote. If a node errors or times out, the client **MAY** ask the next one. A client whose user has configured a single node **MAY** adopt that node's answers.
- **Strict agreement.** A read is sent to every configured node and adopted only when every answer agrees after normalization and the agreeing answers come from at least max(2, min(3, number of configured operators)) different operators, within a deadline. Any disagreement means rejection; too few answers means `unavailable`. Strict agreement is used wherever a few colluding nodes could otherwise misdirect encryption or forge messages: every messaging read of §12–§20 that this TAP marks strict, and the seal checks of §13.8.

> - **默认一致性。** 当至少两个不同运营方的应答在归一化后完全一致时，该读取被采纳。若收到的任意两个应答不一致，客户端 **MUST** 拒绝该读取，**MUST NOT** 采用多数投票。若某节点出错或超时，客户端 **MAY** 询问下一个。用户只配置了单节点的客户端 **MAY** 采纳该节点的应答。
> - **严格一致性。** 读取被发送到所有已配置节点，仅当所有应答在归一化后一致、且在截止时间内给出一致应答的运营方不少于 max(2, min(3, 已配置运营方数)) 个时才采纳。任何不一致即拒绝；应答过少则为 `unavailable`。凡少数几个串通节点可能误导加密或伪造消息之处，均使用严格一致性：§12–§20 中本 TAP 标注为 strict 的所有消息读取，以及 §13.8 的封印检查。

The access layer uses default agreement. Normalization compares results as returned for hex strings, and compares objects (blocks, transactions, receipts, logs) on the fields the client uses, as canonical JSON with keys sorted and strings lowercased.

> 访问层使用默认一致性。归一化对十六进制串按原样比较；对对象（区块、交易、回执、日志）在客户端使用的字段上比较，比较时序列化为键排序、字符串小写的规范 JSON。

### 5.3 Pinned block and freshness 锚定区块与新鲜度

All reads for one resolution, one site open, one key lookup or one send are made at one pinned block, so that a change on chain in the middle cannot produce a mix of old and new state.

> 一次解析、一次站点打开、一次密钥查询或一次发送的所有读取都在同一个锚定区块上进行，使中途发生的链上变化不会造成新旧状态混杂。

A client asks every configured node for its head (`eth_blockNumber`). Once heads from Q different operators have arrived, where Q = min(2, number of configured operators), it waits up to 1.5 seconds for the others. For each operator it keeps the lowest head that operator's nodes reported. The pinned block is the Q-th highest of these operator heads, minus 2. The **pin lag** is the highest operator head minus the pinned block.

> 客户端向所有已配置节点询问其区块头（`eth_blockNumber`）。当来自 Q 个不同运营方的区块头到达后（Q = min(2, 已配置运营方数)），再最多等其余节点 1.5 秒。对每个运营方，取其各节点报告的最低区块头。锚定区块为这些运营方区块头中第 Q 高者减 2。**锚定滞后（pin lag）**为最高运营方区块头减锚定区块。

A client **MUST** reject a pinned block as `stale-block` when its pin lag exceeds the chain's max pin lag (§2.1). The check uses only block numbers, so a wrong clock on the client's device does not make it fail. (TAP-10 v1.0 compared the block time with the client clock and defined `clock-skew`; §18.6 keeps the code, but it is no longer produced.) Security Considerations describes what this check cannot detect.

> 当锚定滞后超过该链的最大锚定滞后（§2.1）时，客户端 **MUST** 以 `stale-block` 拒绝该锚定区块。该检查只使用区块号，因此客户端设备时钟错误不会导致失败。（TAP-10 v1.0 曾将区块时间与客户端时钟比较并定义了 `clock-skew`；§18.6 保留了该代码，但不再产生此状态。）此检查无法发现什么，见 Security Considerations。

### 5.4 Chain check 链检查

A messaging client **MUST** confirm with `eth_chainId`, under strict agreement, that the nodes of each chain are on the expected chain, and stop with `wrong-chain` otherwise. A shell **SHOULD** make the same check. The chain ID of a container is taken only from the client's configuration and from `token()` compared with it (§4.3), never from other data.

> 消息客户端 **MUST** 在严格一致性下用 `eth_chainId` 确认每条链的节点确实在预期链上，否则以 `wrong-chain` 停止。外壳 **SHOULD** 做同样检查。容器的链 ID 只取自客户端配置，以及与之比对的 `token()`（§4.3），绝不来自其他数据。

## Part II. Access layer (tape://) 第 II 部分：访问层（tape://）

## 6. Sites 站点

### 6.1 Pinned implementations 锚定实现

The site store and the payment contract are upgradeable proxies (UUPS behind ERC-1967). At the pinned block, a client **MUST** read the ERC-1967 implementation slot `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc` of both proxies of the chosen chain, and compare each with the implementations listed as accepted for that proxy under Deployments. A client **MUST NOT** call the contract's own `implementation()` for this purpose: after an upgrade the new code answers. If either implementation is not accepted, the status is `store-changed` and the client **MUST NOT** read the site until the client is updated with a new list (fail-closed, §21).

> 站点存储与支付合约是可升级代理（ERC-1967 之下的 UUPS）。在锚定区块，客户端 **MUST** 读取所选链两个代理的 ERC-1967 实现槽 `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc`，并逐一与 Deployments 中为该代理列出的受接受实现比较。客户端 **MUST NOT** 为此调用合约自身的 `implementation()`：升级后应答的是新代码。若任一实现不受接受，状态为 `store-changed`，且在客户端更新到新列表之前 **MUST NOT** 读取站点（fail-closed，即失败即拒绝，§21）。

A site store list may hold several store addresses for one chain (a future store version next to the old one). A client looks them up in order and uses the first that has any path for the container; old store addresses stay on the list.

> 一个链的站点存储列表可容纳多个存储地址（未来版本与旧版本并存）。客户端按顺序查找，使用第一个对该容器存有路径的存储；旧存储地址保留在列表中。

### 6.2 Site resolution 站点解析

To open a site, a client resolves the input (§4) at one pinned block, checks the implementations (§6.1) in the same block, and assigns the first status that applies:

> 打开站点时，客户端在同一个锚定区块解析输入（§4）、检查实现（§6.1），并按顺序赋予第一个命中的状态：

1. `store-changed` (§6.1);
2. an identity outcome other than a resolved circuit (§4.4);
3. `not-opened` if the container is not opened;
4. `blocked` if the container address or the on-chain name is on the client's blocklist (§10);
5. `unpaid` if the name is not activated (§6.3);
6. otherwise `ok`.

> 1. `store-changed`（§6.1）；
> 2. 除"解析出电路"以外的任何身份结果（§4.4）；
> 3. 容器未开启则为 `not-opened`；
> 4. 容器地址或链上名字在客户端屏蔽列表中则为 `blocked`（§10）；
> 5. 名字未激活则为 `unpaid`（§6.3）；
> 6. 否则为 `ok`。

### 6.3 Activation 激活

A name is activated when either of the following holds at the pinned block. In both, "the container" is the one **derived** from the name (§4.2), never one reported by anyone:

> 在锚定区块，以下任一条件成立即称名字已激活。两种判定中，"容器"都是**由名字推导**出来的那个（§4.2），绝不是任何人报告的：

1. `DomainBinding.isLive(on-chain name, container)` is true: this on-chain name has been paid for this container and has not expired;
2. `DomainBinding.isContainerLive(container)` is true: this container has paid for **any** name or domain and has not expired. One payment per container activates both its bound domain and its on-chain name. On payment-contract implementations that lack this function the call reverts, and a client **MUST** treat a revert as false.

> 1. `DomainBinding.isLive(链上名字, container)` 为 true：该链上名字已为此容器付费且未过期；
> 2. `DomainBinding.isContainerLive(container)` 为 true：该容器已为**任意**名字或域名付费且未过期。每个容器一次付费即可同时激活其绑定的域名和链上名字。在不具备此函数的支付合约实现上该调用会 revert，客户端 **MUST** 把 revert 视为 false。

Consequences and rules:

> 后果与规则：

- Nobody can squat a name: if someone pays for `4246.0.tape` with their own container, clients ignore it, because the container derived from the name is not theirs;
- Paying: the container's holder calls `DomainBinding.bind(name or domain, container, months)` with `msg.value = months × monthlyFee()`, in the chain's native coin (BNB, ETH or OKB). The payment contract, not the client, enforces who may pay and for how long (Appendix A). The fee is set by the contract owner, differs per chain and can change at any time (`FeeChanged`). A client that helps a holder pay **MUST** read `monthlyFee()` from the chain at the time of payment and **MUST NOT** hard-code a fee. Deciding whether a site is activated needs only `isLive` and `isContainerLive`, never the fee;
- `DomainBinding.syncContainer(domain, container)` copies an existing name-level expiry into the container-level record; anyone may call it, and it can only raise the expiry;
- When the circuit NFT changes hands, the payment record stays with the container;
- On-chain data is public and anyone can read it. The fee is enforced only by compliant shells displaying only activated sites, not by any technical block on reading. Official shells **MUST** display only sites in state `ok`, and documentation **SHOULD** say plainly that the fee can be bypassed.

> - 无人能抢注名字：若有人用自己的容器为 `4246.0.tape` 付费，客户端会忽略之，因为由名字推导出的容器不是他的；
> - 付费：容器持有人调用 `DomainBinding.bind(名字或域名, container, months)`，`msg.value = months × monthlyFee()`，以该链原生币（BNB、ETH 或 OKB）支付。谁可以付费、能付多久由支付合约而非客户端执行（附录 A）。费用由合约所有者设定，各链不同，随时可变（`FeeChanged`）。帮助持有人付费的客户端 **MUST** 在付费时从链上读取 `monthlyFee()`，**MUST NOT** 硬编码费用。判断站点是否激活只需 `isLive` 与 `isContainerLive`，与费用无关；
> - `DomainBinding.syncContainer(domain, container)` 把已有的名字级到期时间复制到容器级记录；任何人都可调用，且只能提高到期时间；
> - 电路 NFT 易手后，付费记录仍留在容器上；
> - 链上数据是公开的，任何人都能读取。费用只由合规外壳"仅展示已激活站点"来执行，并没有读取上的技术阻断。官方外壳 **MUST** 只展示状态为 `ok` 的站点，文档 **SHOULD** 明白写出：费用可以被绕过。

### 6.4 Site status codes 站点状态码

| Status | Meaning | Shell behaviour |
|---|---|---|
| `ok` | Activated | Display |
| `unpaid` | Name not paid for, or expired | Do not display content; explain how the holder can activate it |
| `not-opened` | The circuit has not opened its container | Do not display |
| `no-such-cpu` | No processor with this number | Error |
| `no-such-token` | The processor has no such circuit | Error |
| `not-tapeout` | Not a TapeOut circuit container | Error |
| `blocked` | Blocked by this client (§10) | Show the block notice |
| `store-changed` | A site contract's implementation is not accepted (§6.1) | Refuse to read |

> | 状态 | 含义 | 外壳行为 |
> |---|---|---|
> | `ok` | 已激活 | 展示 |
> | `unpaid` | 名字未付费或已过期 | 不展示内容；说明持有人如何激活 |
> | `not-opened` | 电路尚未开启其容器 | 不展示 |
> | `no-such-cpu` | 无此编号的处理器 | 报错 |
> | `no-such-token` | 该处理器无此电路 | 报错 |
> | `not-tapeout` | 不是 TapeOut 电路容器 | 报错 |
> | `blocked` | 被本客户端屏蔽（§10） | 显示屏蔽提示 |
> | `store-changed` | 站点合约实现不受接受（§6.1） | 拒绝读取 |

Status codes are only ever added; existing ones are never changed or removed (§21).

> 状态码只增不改不删（§21）。

## 7. Files 文件

### 7.1 Reading and verification 读取与校验

All reads of one site open are made at the pinned block of its resolution.

> 一次站点打开的所有读取都在其解析的锚定区块上进行。

1. `SiteRegistry.fileInfo(container, path)` returns `(size, contentType, sha256Hash, updatedAt, chunkCount)`; `chunkCount` 0 means the file does not exist;
2. Files larger than 8,400,000 bytes (350 chunks of 24,000 bytes) **MUST NOT** be read (`too-large`);
3. Files up to 96 KiB (98,304 bytes) are read with one `read(container, path)`; larger ones with `readRange(container, path, offset, 98304)` segments;
4. After reading, the length **MUST** equal the declared size and the SHA-256 of the bytes **MUST** equal `sha256Hash`. Otherwise the file is `incomplete` (uploading or corrupted) and **MUST NOT** be displayed as a normal file;
5. A `sha256Hash` of all zeros means the owner declared no hash (`no-hash`). Shells **MAY** display such files but **MUST** mark them unverified; official shells **SHOULD** mark the whole site unverified;
6. From `contentType`, every character other than letters, digits, `_ . + / ; = -` and space is removed and the result is cut to 100 characters; if it does not then start with `type/subtype`, the file is served as `application/octet-stream`;
7. The file list comes from `pathCount(container)` and `pathsRange(container, from, n)`; a client **MAY** stop listing after 5,000 paths and **SHOULD** say that the list was cut.

> 1. `SiteRegistry.fileInfo(container, path)` 返回 `(size, contentType, sha256Hash, updatedAt, chunkCount)`；`chunkCount` 为 0 表示文件不存在；
> 2. 大于 8,400,000 字节（350 个 24,000 字节的分块）的文件 **MUST NOT** 被读取（`too-large`）；
> 3. 不超过 96 KiB（98,304 字节）的文件用一次 `read(container, path)` 读取；更大的用 `readRange(container, path, offset, 98304)` 分段读取；
> 4. 读完后，长度 **MUST** 等于声明的 size，字节的 SHA-256 **MUST** 等于 `sha256Hash`。否则文件为 `incomplete`（上传中或已损坏），**MUST NOT** 作为正常文件展示；
> 5. `sha256Hash` 全零表示所有者未声明哈希（`no-hash`）。外壳 **MAY** 展示此类文件但 **MUST** 标记为未验证；官方外壳 **SHOULD** 将整个站点标记为未验证；
> 6. 对 `contentType`，剔除字母、数字、`_ . + / ; = -` 和空格以外的所有字符并截断到 100 字符；若结果不以 `type/subtype` 开头，文件按 `application/octet-stream` 提供；
> 7. 文件列表来自 `pathCount(container)` 与 `pathsRange(container, from, n)`；客户端 **MAY** 在列出 5,000 个路径后停止，并 **SHOULD** 说明列表被截断。

File outcomes: `ok`, `no-hash`, `incomplete`, `too-large`, or not found.

> 文件结果：`ok`、`no-hash`、`incomplete`、`too-large` 或未找到。

### 7.2 Paths 路径

1. Strip everything from the first `?` or `#`, percent-decode (a malformed `%xx` makes the path invalid), apply Unicode NFC normalization, and collapse consecutive `/`;
2. A control character (U+0000–U+001F, U+007F), a `.` segment or a `..` segment makes the path invalid;
3. An empty path, `/`, or a path ending in `/` gets `index.html` appended; then the leading `/` is removed;
4. Landing order: (a) exact match; (b) if the last segment has no extension, `<path>/index.html`; (c) still nothing and no extension: the site's `fallbackPath(container)`, if it names an existing path (single-page applications); (d) otherwise not found.

> 1. 去掉第一个 `?` 或 `#` 起的一切，做百分号解码（畸形的 `%xx` 使路径无效），施加 Unicode NFC 归一化，合并连续的 `/`；
> 2. 控制字符（U+0000–U+001F、U+007F）、`.` 段或 `..` 段使路径无效；
> 3. 空路径、`/` 或以 `/` 结尾的路径追加 `index.html`；然后去掉开头的 `/`；
> 4. 落地顺序：(a) 精确匹配；(b) 若最后一段无扩展名，试 `<path>/index.html`；(c) 仍无结果且无扩展名：试站点的 `fallbackPath(container)`，当且仅当它指向一个存在的路径（单页应用）；(d) 否则未找到。

## 8. Shells 外壳

This section is the security floor. An on-chain site may be malicious; a shell **MUST** ensure that it cannot harm the user, other sites or the shell itself.

> 本节是安全底线。链上站点可能是恶意的；外壳 **MUST** 确保它无法伤害用户、其他站点或外壳自身。

### 8.1 Origins 源

Site code **MUST** run in one of these environments:

> 站点代码 **MUST** 运行在下列环境之一：

- **A real, independent origin.** A native app or desktop shell registers `tape://` and uses the on-chain name as the host: one origin per site, e.g. `tape://4246.0.tape`. Only a real origin may persist data and connect wallets (§8.4);
- **An opaque origin (preview mode).** A sandboxed iframe **without** `allow-same-origin`. The site cannot read or write any persistent storage and cannot touch the shell page;
- **A Service Worker gateway.** An ordinary HTTPS domain with one subdomain per site (§3.3). The server returns the same bootstrap for every subdomain and path; once the bootstrap has installed the Service Worker, every same-origin request is resolved, read and verified against the chain inside the user's browser, and the server never handles site content (§8.8).

> - **真实、独立的源。** 原生应用或桌面外壳注册 `tape://` 并以链上名字作主机：每个站点一个源，如 `tape://4246.0.tape`。只有真实源可以持久化数据和连接钱包（§8.4）；
> - **不透明源（预览模式）。** **不带** `allow-same-origin` 的沙盒 iframe。站点无法读写任何持久存储，也无法触碰外壳页面；
> - **Service Worker 网关。** 普通 HTTPS 域名，每个站点一个子域（§3.3）。服务器对所有子域和路径返回同一份引导文件；引导文件装好 Service Worker 后，所有同源请求都在用户浏览器内完成解析、读链与校验，服务器绝不接触站点内容（§8.8）。

Two sites **MUST NOT** share an origin, and a site **MUST NOT** share an origin with the shell's own pages. A shell **MUST NOT** let other origins frame a site (for example `frame-ancestors 'self'`).

> 两个站点 **MUST NOT** 共享一个源，站点也 **MUST NOT** 与外壳自身页面共享源。外壳 **MUST NOT** 允许其他源嵌入（frame）站点（例如 `frame-ancestors 'self'`）。

### 8.2 Privileged contexts 特权上下文

Site code **MUST NOT** run in extension pages with access to extension APIs, an app's bridge page, the shell's own page or any similarly privileged context. Browser extensions **MUST** render through a sandbox page declared in the manifest.

> 站点代码 **MUST NOT** 运行在可访问扩展 API 的扩展页面、应用的桥接页、外壳自身页面或任何类似的特权上下文中。浏览器扩展 **MUST** 通过 manifest 中声明的沙盒页渲染。

### 8.3 Storage 存储

Under a real origin, storage (localStorage, IndexedDB, cookies, caches) is isolated per origin, that is per site. Site code can read and write everything stored under its origin, so a shell running under the site's origin (a Service Worker gateway):

> 在真实源下，存储（localStorage、IndexedDB、cookies、caches）按源隔离，即按站点隔离。站点代码可以读写其源下存储的一切，因此运行在站点源之下的外壳（Service Worker 网关）：

- **MUST NOT** keep resolution results, activation status, blocklists or node settings where site code can change them;
- **MUST** verify cached file bytes again before serving them (§11).

> - **MUST NOT** 把解析结果、激活状态、屏蔽列表或节点设置放在站点代码可改动之处；
> - **MUST** 在提供缓存文件字节前再次校验（§11）。

After a circuit changes hands, the old data under the same origin remains; shells **SHOULD** offer to clear a site's data.

> 电路易手后，同一源下的旧数据仍然保留；外壳 **SHOULD** 提供清除某站点数据的功能。

### 8.4 Wallets 钱包

- A wallet (for example `window.ethereum`) **MAY** be available only under a real, independent origin; preview mode **MUST NOT** inject one;
- For every connection or signing request, the wallet interface **MUST** show the on-chain name, the processor name and the container address, not only the page's title;
- Wallet permissions **MUST** be recorded per origin, that is per site;
- A shell that injects a wallet **MUST** refuse raw-hash signing and any `personal_sign` text containing `tapesend:hub:`: whoever holds that signature holds a TapeSend key (§14.2).

> - 钱包（如 `window.ethereum`）**MAY** 仅在真实、独立的源下可用；预览模式 **MUST NOT** 注入钱包；
> - 每次连接或签名请求，钱包界面 **MUST** 展示链上名字、处理器名字和容器地址，而不只是页面标题；
> - 钱包授权 **MUST** 按源（即按站点）记录；
> - 注入钱包的外壳 **MUST** 拒绝裸哈希签名，以及任何包含 `tapesend:hub:` 的 `personal_sign` 文本：持有该签名即持有 TapeSend 密钥（§14.2）。

### 8.5 Network access 网络访问

- **Code only from the chain.** A site's scripts, workers and nested frames' scripts **MUST** come only from the site itself (same origin, inline, `blob:`), never from an off-chain address. A shell enforces this with a Content Security Policy whose `script-src` lists no off-chain source and whose `worker-src` allows only the site and `blob:`, applied to every response of the site; nested frames inherit it;
- **Off-chain data.** A shell **MAY** let a site reach off-chain data (APIs, images, fonts, styles, media, WebSocket, embedded players, wallet relays) and **MAY** block it. In either case it **MUST** record the off-chain requests it can observe and **SHOULD** list them to the user, and it **MUST** reflect them in the indication of §9;
- Requests to the shell's own chain nodes are not off-chain requests.

> - **代码只来自链上。** 站点的脚本、worker 及嵌套 frame 的脚本 **MUST** 只来自站点自身（同源、内联、`blob:`），绝不来自链下地址。外壳用内容安全策略（CSP）强制执行：`script-src` 不列任何链下来源，`worker-src` 只允许站点与 `blob:`，应用于站点每个响应；嵌套 frame 继承该策略；
> - **链下数据。** 外壳 **MAY** 允许站点访问链下数据（API、图片、字体、样式、媒体、WebSocket、内嵌播放器、钱包中继），也 **MAY** 阻止。无论哪种情况，它 **MUST** 记录其能观察到的链下请求，**SHOULD** 向用户列出，并 **MUST** 在 §9 的指示中反映出来；
> - 发往外壳自身链节点的请求不算链下请求。

### 8.6 Navigation and pop-ups 导航与弹窗

- A site **MUST NOT** navigate the shell's top-level page;
- Links within the site open inside the shell; links to off-chain destinations **MUST** open in a new window with a notice that the user is leaving the on-chain site;
- Pop-ups, notifications and downloads **MUST** require user confirmation.

> - 站点 **MUST NOT** 导航外壳的顶层页面；
> - 站点内的链接在外壳内打开；去往链下目的地的链接 **MUST** 在新窗口打开，并提示用户正在离开链上站点；
> - 弹窗、通知和下载 **MUST** 需要用户确认。

### 8.7 Displaying identity 展示身份

The shell's address bar or title bar **MUST** always show the on-chain name, the activation status and the verification status (§7.1). The page's own `<title>` may only be a subtitle. Names are all digits and have no look-alike letters, but `4246.0` and `4264.0` can still be confused, so shells **SHOULD** also show the processor name and the holder.

> 外壳的地址栏或标题栏 **MUST** 始终展示链上名字、激活状态和校验状态（§7.1）。页面自身的 `<title>` 只能作副标题。名字全为数字、没有形近字母，但 `4246.0` 与 `4264.0` 仍可能混淆，因此外壳 **SHOULD** 同时展示处理器名字和持有人。

### 8.8 Service Worker gateways Service Worker 网关

- **Trust boundary:** the bootstrap files (the bootstrap page, `sw.js` and its imports) are the only download that must be trusted. They **MUST** be open source and contain no external resources, and anyone must be able to run a gateway from the same files. Files served from the gateway's own paths **MUST** be locked (`default-src 'none'; sandbox`) when opened as documents;
- **Nodes do not belong to the gateway:** reads happen in the user's browser with the client's node list. A node the operator adds counts as one operator's vote; the agreement rules do not change;
- **Reserved paths:** `/sw.js` and the `/.tape/` prefix belong to the gateway; site files at those paths are never read. Every site **MUST** have a status page at `/.tape/status` showing identity, activation, verification, off-chain references and requests, and node statistics;
- **Gateway pages:** the status page, settings and every notice or error page **MUST NOT** contain scripts, **MUST** carry a Content Security Policy that forbids framing them and loading anything else, and **MUST NOT** echo the requested path or other attacker-chosen text;
- **Headers:** verified responses **SHOULD** carry `x-tape-name`, `x-tape-status`, `x-tape-container`, `x-tape-block`, `x-tape-sha256` and `x-tape-verified`;
- **Requests the gateway cannot see:** WebSocket, WebRTC, some cross-origin frames and requests started while the Service Worker is not controlling the page do not pass through it. Documentation **SHOULD** say so, and the indication of §9 **MUST** take it into account;
- **Sibling subdomains:** cookies can be set on the parent domain and leak between sites. Production gateways **SHOULD** put their domain on the Public Suffix List, so that every subdomain is a separate site with its own process and storage partition;
- **Hard reload** (Shift+Reload) bypasses the Service Worker once; the bootstrap page **SHOULD** explain this.

> - **信任边界：** 引导文件（引导页、`sw.js` 及其导入）是唯一必须信任的下载物。它们 **MUST** 开源且不含任何外部资源，任何人都必须能用同样文件运行一个网关。网关自身路径提供的文件作为文档打开时 **MUST** 被锁定（`default-src 'none'; sandbox`）；
> - **节点不属于网关：** 读取发生在用户浏览器内，用客户端的节点列表。运营方添加的节点算该运营方一票；一致性规则不变；
> - **保留路径：** `/sw.js` 与 `/.tape/` 前缀属于网关；这些路径上的站点文件永不被读取。每个站点 **MUST** 在 `/.tape/status` 有一个状态页，展示身份、激活、校验、链下引用与请求、节点统计；
> - **网关页面：** 状态页、设置页及所有提示/错误页 **MUST NOT** 含脚本，**MUST** 带禁止被嵌入和加载其他内容的 CSP，且 **MUST NOT** 回显所请求路径或其他攻击者可选文本；
> - **响应头：** 已校验的响应 **SHOULD** 携带 `x-tape-name`、`x-tape-status`、`x-tape-container`、`x-tape-block`、`x-tape-sha256`、`x-tape-verified`；
> - **网关看不到的请求：** WebSocket、WebRTC、部分跨源 frame，以及 Service Worker 尚未控制页面时发起的请求，不经过它。文档 **SHOULD** 说明这一点，且 §9 的指示 **MUST** 将其考虑在内；
> - **同级子域：** cookie 可设在父域上并在站点间泄漏。生产网关 **SHOULD** 将其域名加入 Public Suffix List，使每个子域成为独立站点，拥有独立的进程与存储分区；
> - **硬刷新**（Shift+Reload）会一次性绕过 Service Worker；引导页 **SHOULD** 解释这一点。

## 9. The on-chain indication "链上程度"指示

A shell **MAY** mark a site "100% on-chain" only when both hold:

> 外壳 **MAY** 将站点标为"100% 链上"仅当以下两条同时成立：

1. **Static scan:** the HTML and CSS it served contain no references to off-chain resources (`http:`, `https:`, `ws:`, `wss:`, `ftp:` or `//host` in `src`, `href`, `action`, `poster`, `data`, `formaction`, `background`, `srcset`, `url()`, `@import` or a meta refresh);
2. **Runtime:** it observed no off-chain request, and it can observe every kind of request the site can make.

> 1. **静态扫描：** 其提供的 HTML 与 CSS 不含任何链下资源引用（`src`、`href`、`action`、`poster`、`data`、`formaction`、`background`、`srcset`、`url()`、`@import` 或 meta refresh 中的 `http:`、`https:`、`ws:`、`wss:`、`ftp:` 或 `//host`）；
> 2. **运行时：** 未观察到任何链下请求，且它能观察站点可发出的每一类请求。

A shell that cannot observe every kind of request (a Service Worker gateway, §8.8) **MUST NOT** claim "100% on-chain"; it **MAY** say that no off-chain access was seen. Otherwise the shell shows that the site references off-chain resources and lists them.

> 无法观察每一类请求的外壳（Service Worker 网关，§8.8）**MUST NOT** 声称"100% 链上"；它 **MAY** 说"未发现链下访问"。否则，外壳展示该站点引用了链下资源并将其列出。

## 10. Blocking and reporting 屏蔽与举报

- Nothing on chain can be deleted, but the shell is the party that displays it. A shell **MUST** support a blocklist by container address or on-chain name, returning `blocked` on a hit, and **MUST** consult it on every resolution, including one served from a cache;
- List format: plain text, one container address or on-chain name per line; lines starting with `#` are comments;
- Official shells **SHOULD** offer a way to report a site and publish their blocking rules;
- Blocking affects only shells that follow it; it changes nothing on chain or in other shells.

> - 链上的东西无法删除，但展示它的是外壳。外壳 **MUST** 支持按容器地址或链上名字的屏蔽列表，命中时返回 `blocked`，且 **MUST** 在每次解析（包括从缓存提供的那次）时查询它；
> - 列表格式：纯文本，每行一个容器地址或链上名字；以 `#` 开头的行是注释；
> - 官方外壳 **SHOULD** 提供举报途径并公开其屏蔽规则；
> - 屏蔽只影响遵循它的外壳；不改变链上状态，也不影响其他外壳。

## 11. Caching and updates 缓存与更新

- A file cache **MUST** be keyed by the on-chain SHA-256, so an update on chain makes old entries unreachable. Before serving a cached file, a shell **MUST** recompute its SHA-256 and discard the entry on a mismatch; files without a declared hash **MUST NOT** be served from a cache;
- Resolution results (container, holder, activation) **SHOULD NOT** be cached for more than 60 seconds, **MUST NOT** be persisted where site code can write them (§8.3), and an entry whose time lies in the future is invalid;
- A shell **MAY** detect updates with `SiteRegistry` events (`FileSet`, `FileRemoved`, `FallbackSet`). Most public nodes do not serve `eth_getLogs`, so the reference kernel instead re-reads `pathCount`, `fallbackPath` and the `fileInfo` of known paths periodically and treats any change as an update;
- The processor number table **MAY** be cached indefinitely (§4.3);
- Shells **SHOULD** offer both Chinese and English interface text.

> - 文件缓存 **MUST** 以链上 SHA-256 为键，链上更新后旧条目即不可达。外壳在提供缓存文件前 **MUST** 重算其 SHA-256，不匹配则丢弃该条目；未声明哈希的文件 **MUST NOT** 从缓存提供；
> - 解析结果（容器、持有人、激活）**SHOULD NOT** 缓存超过 60 秒，**MUST NOT** 持久化到站点代码可写之处（§8.3），时间戳在未来 的条目无效；
> - 外壳 **MAY** 用 `SiteRegistry` 事件（`FileSet`、`FileRemoved`、`FallbackSet`）探测更新。多数公共节点不提供 `eth_getLogs`，因此参考内核改为周期性重读 `pathCount`、`fallbackPath` 和已知路径的 `fileInfo`，任何变化即视为更新；
> - 处理器编号表 **MAY** 无限期缓存（§4.3）；
> - 外壳 **SHOULD** 同时提供中文和英文界面文本。

## Part III. Messaging layer (TapeSend) 第 III 部分：消息层（TapeSend）

## 12. Endpoints 端点

### 12.1 Endpoint ID 端点 ID

```
endpoint ID = uint32(0) ‖ uint64(chainId) ‖ container      (32 bytes)
```

> （译注：端点 ID = 4 字节零 ‖ 8 字节链 ID ‖ 20 字节容器地址，共 32 字节。）

- The top 4 bytes **MUST** be zero, `chainId` **MUST** be non-zero and the container address **MUST** be non-zero. The hub rejects anything else with `BadEndpoint` (§13.5);
- The endpoint ID is globally unique: the same container address on two chains gives two different endpoints;
- Clients **MUST** reject endpoint IDs whose `chainId` exceeds 2^53 − 1 (such chains are not supported).

> - 高 4 字节 **MUST** 为零，`chainId` **MUST** 非零，容器地址 **MUST** 非零。hub 以 `BadEndpoint`（§13.5）拒绝其他一切；
> - 端点 ID 全局唯一：同一容器地址在两条链上是两个不同端点；
> - 客户端 **MUST** 拒绝 `chainId` 超过 2^53 − 1 的端点 ID（不支持此类链）。

Messaging clients display an endpoint by its display label (§3.1).

> 消息客户端以展示标签（§3.1）显示端点。

### 12.2 Resolving an endpoint 解析端点

A messaging client resolves input as in §4, with these differences:

> 消息客户端按 §4 解析输入，但有以下不同：

- All reads are made at one pinned block under **strict** agreement, after the chain check of §5.4;
- After §4.2 or §4.3, it reads `hub.keyFor(processor contract, #ID)` (§13.5). The `container` it returns **MUST** equal the resolved container, and its `endpoint` **MUST** equal `endpointID(chainId, container)` for the chain being read; otherwise the client **MUST** stop (`hub-mismatch`);
- §6 does **not** apply: an unpaid on-chain name, a changed site-store implementation or a site blocklist entry **MUST NOT** prevent messaging.

> - 所有读取在 §5.4 链检查之后、于**严格**一致性下的同一个锚定区块进行；
> - 在 §4.2 或 §4.3 之后，读取 `hub.keyFor(processor contract, #ID)`（§13.5）。其返回的 `container` **MUST** 等于解析出的容器，其 `endpoint` **MUST** 等于所读链的 `endpointID(chainId, container)`；否则客户端 **MUST** 停止（`hub-mismatch`）；
> - §6 不适用：链上名字未付费、站点存储实现变更或站点被屏蔽，**MUST NOT** 阻止消息收发。

The result is (chain, processor contract, processor number, #ID, container, endpoint ID, holder, opened, key view). Only the **sender** must be opened; the hub enforces it.

> 结果为（链, 处理器合约, 处理器编号, #ID, 容器, 端点 ID, 持有人, 是否已开启, 密钥视图）。只有**发送方**必须已开启；这由 hub 强制执行。

## 13. The DeWEB hub DeWEB hub 合约

### 13.1 Properties 性质

- An ERC-1967 proxy over a UUPS implementation. Until it is **sealed** its owner can replace the implementation (§13.7); after `seal()` there is no owner and no upgrade path;
- The implementation has no payable function, no `receive` and no `fallback`, so every call carrying the chain's native coin (BNB, ETH or OKB) reverts; the hub holds no assets and has no function that moves assets;
- It makes no state-changing call elsewhere. It reads other contracts only through bounded `staticcall`s: 100,000 gas each, return data never copied beyond 32 bytes, exactly 32 bytes required. A failed or malformed read counts as "not authorized" (a revert, no code, return data that is not 32 bytes, a boolean other than 0 or 1, or an address word with non-zero upper 96 bits). A failed registry read, or a zero registry answer, reverts `RegistryFailed`;
- An under-gassed transaction reverts with an authorization error rather than running out of gas (63/64 rule). Wallets **MUST** use gas estimation;
- It does not parse payloads.

> - 是覆盖在 UUPS 实现之上的 ERC-1967 代理。在被**封印**之前其所有者可替换实现（§13.7）；`seal()` 之后无所有者、无升级路径；
> - 实现没有 payable 函数、没有 `receive`、没有 `fallback`，因此任何携带链原生币（BNB、ETH 或 OKB）的调用都会 revert；hub 不持有资产，也没有转移资产的函数；
> - 它不对其他合约做任何状态变更调用。只通过受限 `staticcall` 读取其他合约：每次 100,000 gas，返回数据拷贝不超过 32 字节，且要求恰好 32 字节。失败或畸形的读取按"未授权"处理（revert、无代码、返回数据不是 32 字节、布尔值非 0/1、地址字高 96 位非零）。注册表读取失败或答案为零时 revert `RegistryFailed`；
> - gas 不足的交易以授权错误 revert 而非耗尽 gas（63/64 规则）。钱包 **MUST** 使用 gas 估算；
> - 它不解析载荷。

### 13.2 Deployment 部署

All three contracts are deployed through the deterministic CREATE2 deployer `0x4e59b44847b379578588920cA78FbF26c0B4956C`, so every address can be recomputed from source.

> 三个合约都通过确定性 CREATE2 部署器 `0x4e59b44847b379578588920cA78FbF26c0B4956C` 部署，因此每个地址都可由源码重新计算。

| Item | Value |
|---|---|
| Build | solc 0.8.28, optimizer on, 10,000 runs, EVM `shanghai`, legacy pipeline (no via-IR), `bytecode_hash = none`, `cbor_metadata = false` |
| Boot implementation | salt `keccak256("DeWEB Boot v1")`; creation code of `DeWebBoot`, no arguments. Address **`0xC0D28CA8689248B0bed26cC0aa328CF16Aa4401e`**, the same on every chain |
| Hub (proxy) | salt `keccak256("DeWEB Hub v1")`; `DeWebProxy` creation code ‖ `abi.encode(boot, abi.encodeCall(initialize, (owner)))`. With owner `0x571d447f4f24688eC35Ccf07f1D6993655F6aF15` the address is **`0xe61A9C7213a6Aa616C246a2B569e555B417b25ee`**, the same on every chain |
| Implementation | salt `keccak256("DeWEB Hub impl v2")`; `DeWebHub` creation code ‖ `abi.encode(uint256 expectedChainId, registry, accountImplementation, factory, payments, circuitBeacon, circuitImplementation, circuitCodehash)`. Its address differs per chain because the arguments do |

> | 条目 | 值 |
> |---|---|
> | 构建 | solc 0.8.28，开启优化器，10,000 runs，EVM `shanghai`，legacy 管线（无 via-IR），`bytecode_hash = none`，`cbor_metadata = false` |
> | 引导实现（Boot） | salt `keccak256("DeWEB Boot v1")`；`DeWebBoot` 创建码，无参数。地址 **`0xC0D28CA8689248B0bed26cC0aa328CF16Aa4401e`**，每链相同 |
> | Hub（代理） | salt `keccak256("DeWEB Hub v1")`；`DeWebProxy` 创建码 ‖ `abi.encode(boot, abi.encodeCall(initialize, (owner)))`。owner 为 `0x571d447f4f24688eC35Ccf07f1D6993655F6aF15` 时地址为 **`0xe61A9C7213a6Aa616C246a2B569e555B417b25ee`**，每链相同 |
> | 实现 | salt `keccak256("DeWEB Hub impl v2")`；`DeWebHub` 创建码 ‖ `abi.encode(uint256 expectedChainId, registry, accountImplementation, factory, payments, circuitBeacon, circuitImplementation, circuitCodehash)`。因构造参数不同，地址各链不同 |

The boot implementation only allows its owner to upgrade (it cannot be sealed); it exists so that the hub address does not depend on any chain's TapeOut addresses.

> 引导实现只允许其所有者升级（不可封印）；它的存在使 hub 地址不依赖任何链的 TapeOut 地址。

**Accepted implementations** are listed per chain under Deployments; §13.8 says when a client accepts the hub. The Base and X Layer implementations are built from the same source and salt as v3 on BNB Smart Chain; only the constructor arguments differ.

> **受接受的实现**按链列于 Deployments；§13.8 规定客户端何时接受 hub。Base 与 X Layer 的实现与 BNB Smart Chain 上的 v3 用同一源码和 salt 构建；仅构造参数不同。

- The constructor reverts `WrongChain` on any chain other than `expectedChainId`, and `BadEndpoint` if the chain ID is 0 or above 2^64 − 1;
- Anyone can recompute the boot, proxy and implementation addresses from source (`forge test --match-contract Pinned` in TapeKit `send/contracts`), and read the implementation slot and the constructor arguments back through the proxy with `eth_getStorageAt` and `eth_call`.

> - 构造函数在 `expectedChainId` 以外的链上 revert `WrongChain`；链 ID 为 0 或超过 2^64 − 1 时 revert `BadEndpoint`；
> - 任何人都可从源码重算 boot、代理与实现地址（TapeKit `send/contracts` 中的 `forge test --match-contract Pinned`），并通过代理用 `eth_getStorageAt` 与 `eth_call` 读回实现槽与构造参数。

### 13.3 Storage 存储

Two ERC-7201 namespaces, so records survive upgrades:

> 两个 ERC-7201 命名空间，使记录在升级后仍保留：

- `deweb.admin.v1` at `0x736671d3d7aa7b8c7f898557852b1cc8f6b8b590d42594c0a8eca138259d9100`: `owner`, `sealed`, `initialized`, `pendingOwner`;
- `deweb.hub.v1` at `0x52508d06499dccc2446f87bf89abfddc2d85f3e5a1bdd29ea2bc99cdfd6b2000`: key records, inbox counts and entries, outbox counts and entries.

> - `deweb.admin.v1` 位于 `0x736671d3d7aa7b8c7f898557852b1cc8f6b8b590d42594c0a8eca138259d9100`：`owner`、`sealed`、`initialized`、`pendingOwner`；
> - `deweb.hub.v1` 位于 `0x52508d06499dccc2446f87bf89abfddc2d85f3e5a1bdd29ea2bc99cdfd6b2000`：密钥记录、收件箱计数与条目、发件箱计数与条目。

A future implementation **MUST** keep both namespaces and their layouts.

> 未来实现 **MUST** 保留两个命名空间及其布局。

### 13.4 Authorization 授权

Every write names a circuit as `(processor contract, #ID)`. The hub checks, in this order:

> 每次写操作以 `(处理器合约, #ID)` 指明一个电路。hub 按以下顺序检查：

1. `circuitBeacon.implementation()` equals `circuitImplementation`, otherwise `CircuitsChanged`;
2. the code hash of the processor contract equals `circuitCodehash`, otherwise `NotCPU`;
3. `factory.isCPU(processor contract)` is true, otherwise `NotCPU`;
4. `processor contract.ownerOf(#ID)` returns `msg.sender`, otherwise `NotHolder`;
5. the container is `registry.account(accountImplementation, 0, block.chainid, processor contract, #ID)`; a failed read reverts `RegistryFailed`;
6. `payments.paid(container)` is true, otherwise `NotOpened`.

> 1. `circuitBeacon.implementation()` 等于 `circuitImplementation`，否则 `CircuitsChanged`；
> 2. 处理器合约的代码哈希等于 `circuitCodehash`，否则 `NotCPU`；
> 3. `factory.isCPU(processor contract)` 为 true，否则 `NotCPU`；
> 4. `processor contract.ownerOf(#ID)` 返回 `msg.sender`，否则 `NotHolder`；
> 5. 容器为 `registry.account(accountImplementation, 0, block.chainid, processor contract, #ID)`；读取失败则 revert `RegistryFailed`；
> 6. `payments.paid(container)` 为 true，否则 `NotOpened`。

The container is then the author. Consequences:

> 此后容器即作者。后果：

- only the current holder of an opened circuit on a registered processor can write for its container; after a transfer the new holder speaks for the same container;
- `send` and `revokeKey` accept **any** holder, including contracts. A contract the holder approved for the circuit NFT (for example a marketplace) can therefore take the NFT, write as the container and return it within one transaction. The hub cannot see this; clients detect it (§18.5);
- a lasting replacement of the processor implementation stops every write and makes every key unusable; a new hub would be needed;
- the pin cannot detect a **temporary** replacement by whoever controls an unsealed factory (§13.8).

> - 只有注册处理器上已开启电路的当前持有人能为其容器写入；转让后新持有人代表同一容器发言；
> - `send` 与 `revokeKey` 接受**任何**持有人，包括合约。因此持有人授权给电路 NFT 的合约（如市场）可以在一笔交易内取走 NFT、以容器身份写入、再还回来。hub 看不见这一点；由客户端检测（§18.5）；
> - 处理器实现被持久替换会终止一切写入并使所有密钥不可用；届时需要新的 hub；
> - 锚定无法检测未封印工厂控制者的**临时**替换（§13.8）。

### 13.5 Interface 接口

**Writes** (each reverts `NotProxy` when called on the implementation directly):

> **写操作**（直接对实现合约调用时均 revert `NotProxy`）：

| Function | Selector | Behaviour, in order |
|---|---|---|
| `send(address circuits, uint256 tokenId, bytes32 to, bytes32 ref, bytes payload) returns (uint256 inboxIndex)` | `0xa181b579` | `BadEndpoint` unless `to` is a valid endpoint ID (§12.1); `EmptyPayload` if empty; `PayloadTooLarge(size, 16000)` if longer than 16,000 bytes; §13.4; `BoxFull` if the recipient's inbox or the sender's outbox already holds 2^32 − 1 entries; appends an inbox entry and an outbox entry (§13.6); emits `Sent`. `to` may be on any chain and need not be opened |
| `publishKey(address circuits, uint256 tokenId, uint8 suite, uint16 keyIndex, bytes32 key, uint64 chains)` | `0x23e0bbc6` | `BadSuite` unless `suite == 1`; `EmptyKey` if `key == 0`; `NoChains` if `chains == 0`; §13.4; `ContractHolder` unless `msg.sender` is a plain account, and also when `msg.sender` has no code but is not `tx.origin`; stores the record with `holder = msg.sender` and `publishedAt = block.timestamp`, increments `version`; emits `KeyPublished` |
| `revokeKey(address circuits, uint256 tokenId)` | `0x08394925` | §13.4; `NoKey` if there is no key; zeroes `key`, `holder`, `suite`, `keyIndex`, `chains`, sets `publishedAt`, increments `version`; emits `KeyRevoked` |

> | 函数 | 选择子 | 行为（按顺序） |
> |---|---|---|
> | `send(address circuits, uint256 tokenId, bytes32 to, bytes32 ref, bytes payload) returns (uint256 inboxIndex)` | `0xa181b579` | `to` 不是有效端点 ID（§12.1）则 `BadEndpoint`；空载荷则 `EmptyPayload`；超过 16,000 字节则 `PayloadTooLarge(size, 16000)`；§13.4 授权检查；收件人收件箱或发送人发件箱已满 2^32 − 1 条则 `BoxFull`；追加一条收件箱条目和一条发件箱条目（§13.6）；发出 `Sent`。`to` 可在任何链上，无需已开启 |
> | `publishKey(address circuits, uint256 tokenId, uint8 suite, uint16 keyIndex, bytes32 key, uint64 chains)` | `0x23e0bbc6` | `suite == 1` 否则 `BadSuite`；`key == 0` 则 `EmptyKey`；`chains == 0` 则 `NoChains`；§13.4 授权检查；`msg.sender` 非普通账户则 `ContractHolder`（`msg.sender` 无代码但不等于 `tx.origin` 时同样算）；以 `holder = msg.sender`、`publishedAt = block.timestamp` 存储记录，`version` 加一；发出 `KeyPublished` |
> | `revokeKey(address circuits, uint256 tokenId)` | `0x08394925` | §13.4 授权检查；无密钥则 `NoKey`；将 `key`、`holder`、`suite`、`keyIndex`、`chains` 清零，设置 `publishedAt`，`version` 加一；发出 `KeyRevoked` |

**Reads:**

> **读操作：**

| Function | Selector | Returns |
|---|---|---|
| `keyFor(address circuits, uint256 tokenId)` | `0x3145c6cb` | `KeyView(address container, bytes32 endpoint, bool opened, address current, uint8 suite, uint16 keyIndex, bytes32 key, bool usable, uint32 version, uint64 chains)`. `current` is `ownerOf` or 0 if that read fails. `usable` is true only when a key exists, `current != 0`, the stored holder equals `current`, `current` is a plain account, and the processor is genuine (§13.4 steps 1–3). **When `usable` is false, `suite`, `keyIndex`, `key` and `chains` are returned as 0**; `version` is always returned. Reverts only `RegistryFailed` |
| `keyOf(address container)` | `0xfa073d76` | The raw record `(bytes32 key, address holder, uint40 publishedAt, uint8 suite, uint16 keyIndex, uint32 version, uint64 chains)`, unchecked. Clients **MUST NOT** use it to decide whether to encrypt |
| `inboxCount(bytes32 to)` | `0x9343ecd9` | Number of entries in `inbox[to]` on this chain |
| `inboxAt(bytes32 to, uint256 i)` | `0x3e605450` | `Entry`; reverts `OutOfRange` if `i ≥ inboxCount(to)` |
| `inboxPage(bytes32 to, uint256 start, uint256 n)` | `0x2eec4913` | `Entry[]` from `start`, oldest first, at most `min(n, 200)` entries; empty when `start ≥ count` |
| `outboxCount(address from)` | `0xf0549006` | Number of messages sent by container `from` on this chain |
| `outboxPage(address from, uint256 start, uint256 n)` | `0xcf082720` | `OutEntry[]` as for `inboxPage` |
| `digestOf(bytes32 ref, bytes payload)` | `0x120950e3` | `keccak256(ref ‖ keccak256(payload))` |
| `endpointOf(address container)` | `0x4b893642` | The endpoint ID of `container` on this chain |
| `accountOf(address circuits, uint256 tokenId)` | `0x0c1905e5` | The container address (does not check that `circuits` is a processor) |
| `MAX_PAYLOAD()`, `MAX_PAGE()`, `SUITE_X25519()` | `0xcfdd2b73`, `0x69fc09b9`, `0xda582a0e` | `16000`, `200`, `1` |
| `registry()`, `accountImplementation()`, `factory()`, `payments()`, `circuitBeacon()`, `circuitImplementation()`, `circuitCodehash()` | | The constructor arguments |

> | 函数 | 选择子 | 返回 |
> |---|---|---|
> | `keyFor(address circuits, uint256 tokenId)` | `0x3145c6cb` | `KeyView(address container, bytes32 endpoint, bool opened, address current, uint8 suite, uint16 keyIndex, bytes32 key, bool usable, uint32 version, uint64 chains)`。`current` 为 `ownerOf`，读取失败则为 0。仅当存在密钥、`current != 0`、存储的 holder 等于 `current`、`current` 为普通账户、处理器为真（§13.4 第 1–3 步）时 `usable` 为 true。**`usable` 为 false 时，`suite`、`keyIndex`、`key`、`chains` 按 0 返回**；`version` 始终返回。仅会 revert `RegistryFailed` |
> | `keyOf(address container)` | `0xfa073d76` | 原始记录 `(bytes32 key, address holder, uint40 publishedAt, uint8 suite, uint16 keyIndex, uint32 version, uint64 chains)`，不做检查。客户端 **MUST NOT** 用它决定是否加密 |
> | `inboxCount(bytes32 to)` | `0x9343ecd9` | 本链 `inbox[to]` 的条目数 |
> | `inboxAt(bytes32 to, uint256 i)` | `0x3e605450` | `Entry`；`i ≥ inboxCount(to)` 时 revert `OutOfRange` |
> | `inboxPage(bytes32 to, uint256 start, uint256 n)` | `0x2eec4913` | 从 `start` 起的 `Entry[]`，最旧在前，最多 `min(n, 200)` 条；`start ≥ count` 时为空 |
> | `outboxCount(address from)` | `0xf0549006` | 容器 `from` 在本链发送的消息数 |
> | `outboxPage(address from, uint256 start, uint256 n)` | `0xcf082720` | `OutEntry[]`，规则同 `inboxPage` |
> | `digestOf(bytes32 ref, bytes payload)` | `0x120950e3` | `keccak256(ref ‖ keccak256(payload))` |
> | `endpointOf(address container)` | `0x4b893642` | `container` 在本链的端点 ID |
> | `accountOf(address circuits, uint256 tokenId)` | `0x0c1905e5` | 容器地址（不检查 `circuits` 是否为处理器） |
> | `MAX_PAYLOAD()`、`MAX_PAGE()`、`SUITE_X25519()` | `0xcfdd2b73`、`0x69fc09b9`、`0xda582a0e` | `16000`、`200`、`1` |
> | `registry()`、`accountImplementation()`、`factory()`、`payments()`、`circuitBeacon()`、`circuitImplementation()`、`circuitCodehash()` | | 构造参数 |

`version` is per container, starts at 0, increases by exactly 1 on every publish and revoke, and never resets. `keyIndex` is not forced to increase; clients use `version` to detect change. If the NFT returns to the holder who published the current record, `usable` becomes true again without re-publishing.

> `version` 按容器计，从 0 开始，每次发布或吊销恰好加 1，永不重置。`keyIndex` 不强制递增；客户端用 `version` 探测变化。若 NFT 回到发布当前记录的持有人手中，无需重新发布，`usable` 即再次为 true。

**Events:**

> **事件：**

| Event | topic0 |
|---|---|
| `Sent(bytes32 indexed to, address indexed from, bytes32 indexed ref, uint256 inboxIndex, uint256 outboxIndex, bytes payload)` | `0xd75bb8082dd3ae8bb88682115ee1412a8e8051cc81d0e4c01dc3b06c0cf61020` |
| `KeyPublished(address indexed container, address indexed holder, uint8 suite, uint16 keyIndex, bytes32 key, uint32 version, uint64 chains)` | `0x3508619c70f595e587bda151c8e0d612b9b2bb7b2e9f7d35696ff38cbdf0f85d` |
| `KeyRevoked(address indexed container, address indexed holder, uint32 version)` | `0xd360cbf79f51b9effe9910886c31cb5727df68b64e1cadc0be214931a7fb84c9` |
| `Upgraded(address indexed implementation)` | `0xbc7cd75a20ee27fd9adebab32041f755214dbc6bffa90cc0225b39da2e5c2d3b` |
| `OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner)` | `0x38d16b8cac22d99fc7c124b9cd0de2d3fa1faef420bfe791d8c362d765e22700` |
| `OwnerChanged(address indexed previousOwner, address indexed newOwner)` | `0xb532073b38c83145e3e5135377a08bf9aab55bc0fd7c1179cd4fb995d2a5159c` |
| `HubSealed()` | `0xa38d24a530434d3ab8b3f3f3f3a54ea1f987dddceba505bd3bd1f05dfa2106ad` |

> （事件签名与 topic0 为语言中立内容，不重复翻译；`Sent` 事件中 topic1 = `to`、topic2 = `from`（低 20 字节）、topic3 = `ref`，`data` 为 `(uint256 inboxIndex, uint256 outboxIndex, bytes payload)` 的 ABI 编码——见下段原文。）

For `Sent`: topic1 = `to`, topic2 = `from` (low 20 bytes), topic3 = `ref`; `data` is the ABI encoding of `(uint256 inboxIndex, uint256 outboxIndex, bytes payload)`.

> 对 `Sent` 事件：topic1 = `to`，topic2 = `from`（低 20 字节），topic3 = `ref`；`data` 为 `(uint256 inboxIndex, uint256 outboxIndex, bytes payload)` 的 ABI 编码。

**Errors:** `BadEndpoint` `0xd98d0ab4`, `EmptyPayload` `0x2e3f1f34`, `PayloadTooLarge(uint256,uint256)` `0x04247564`, `BoxFull` `0x12b9de4e`, `BadSuite` `0xe9b6829d`, `EmptyKey` `0x3cd69fac`, `NoChains` `0xa41d7dc9`, `NoKey` `0x80246e7f`, `ContractHolder` `0xc21b8423`, `NotCPU` `0x853f2907`, `NotHolder` `0x7623fb52`, `NotOpened` `0x6d36408a`, `CircuitsChanged` `0x2ffa540a`, `RegistryFailed` `0x06215c9b`, `OutOfRange` `0x7db3aba7`, `WrongChain` `0x10dfc033` (constructor), `NotAContract` `0x09ee12d5`, `ZeroAddress` `0xd92e233d`, `NotProxy` `0xbf10dd3a`, `NotOwner` `0x30cd7471`, `NotPendingOwner` `0x1853971c`, `Sealed` `0x1b2d71eb`, `NotUUPS` `0xf2fc2b29`, `NotDelegated` `0x9ccd6d76`, `AlreadyInitialized` `0x0dc149f0`.

> **错误：**（错误名与选择子为语言中立内容，不重复翻译。）

### 13.6 Inbox and outbox 收件箱与发件箱

For each message, `send` stores:

> 对每条消息，`send` 存储：

```
Entry    { address from; uint56 blockNumber; uint40 timestamp; bytes32 digest }      in inbox[to][inboxIndex]
outbox[from][outboxIndex] = uint256(to) << 32 | inboxIndex
digest   = keccak256(ref ‖ keccak256(payload))
```

`outboxPage` returns `OutEntry { bytes32 to; uint32 inboxIndex; uint56 blockNumber; uint40 timestamp; bytes32 digest }`, joined with the inbox entry it points to. Both lists only grow; entries are never changed or removed.

> `outboxPage` 返回 `OutEntry { bytes32 to; uint32 inboxIndex; uint56 blockNumber; uint40 timestamp; bytes32 digest }`，并与其指向的收件箱条目拼接。两个列表只增不减；条目永不修改或删除。

`inboxPage` returns a static-struct array: `offset (= 0x20) ‖ length ‖ length × 4 words`; `outboxPage` uses 5 words per element. A client **MUST** reject a result whose length word exceeds 200, whose byte length does not match, or whose fields exceed their widths (addresses 160 bits, `blockNumber` 56, `timestamp` 40, `inboxIndex` 32).

> `inboxPage` 返回静态结构体数组：`offset (= 0x20) ‖ length ‖ length × 4 字`；`outboxPage` 每元素 5 字。客户端 **MUST** 拒绝 length 字超过 200、字节长度不符、或字段超出位宽（地址 160 位、`blockNumber` 56 位、`timestamp` 40 位、`inboxIndex` 32 位）的结果。

The payload itself is **not** stored; it is only in the `Sent` event. The digest binds the payload and `ref` to the entry; it does not bind sender, recipient or index, so a client **MUST NOT** match a log to an entry by digest alone (§18.3).

> 载荷本身**不**存储；只存在于 `Sent` 事件中。摘要把载荷与 `ref` 绑定到条目上；不绑定发送者、接收者或索引，因此客户端 **MUST NOT** 仅凭摘要把日志与条目配对（§18.3）。

### 13.7 Administration 管理

| Function | Selector | Behaviour |
|---|---|---|
| `owner()`, `pendingOwner()`, `isSealed()` | `0x8da5cb5b`, `0xe30c3978`, `0x631f9852` | Current values |
| `transferOwnership(address)` | `0xf2fde38b` | Owner only; `ZeroAddress` for 0; sets `pendingOwner` |
| `acceptOwnership()` | `0x79ba5097` | The pending owner only; `Sealed` after sealing |
| `upgradeToAndCall(address impl, bytes data)` | `0x4f1ef286` | Owner only and not sealed; `ZeroAddress`, `NotAContract`; `NotUUPS` if `impl` is the proxy itself, if `impl.proxiableUUID()` does not return exactly 32 bytes equal to the ERC-1967 slot, or if `impl.selfAddress()` does not return exactly 32 bytes equal to `impl`; sets the slot, emits `Upgraded`, then delegatecalls `data` if non-empty |
| `seal()` | `0x3fb27b85` | Owner only; clears `pendingOwner` and `owner`, sets `sealed`; emits `OwnerChanged(owner, 0)` and `HubSealed()`. Irreversible. The boot implementation cannot be sealed |
| `proxiableUUID()` | `0x52d1902d` | The ERC-1967 slot when called on an implementation; reverts `NotDelegated` through a proxy |
| `selfAddress()` | `0x12e905b0` | The implementation's own address, also through the proxy |

> | 函数 | 选择子 | 行为 |
> |---|---|---|
> | `owner()`、`pendingOwner()`、`isSealed()` | `0x8da5cb5b`、`0xe30c3978`、`0x631f9852` | 当前值 |
> | `transferOwnership(address)` | `0xf2fde38b` | 仅所有者；传 0 则 `ZeroAddress`；设置 `pendingOwner` |
> | `acceptOwnership()` | `0x79ba5097` | 仅待任所有者；封印后为 `Sealed` |
> | `upgradeToAndCall(address impl, bytes data)` | `0x4f1ef286` | 仅所有者且未封印；`ZeroAddress`、`NotAContract`；若 `impl` 是代理本身、`impl.proxiableUUID()` 未恰好返回等于 ERC-1967 槽的 32 字节、或 `impl.selfAddress()` 未恰好返回等于 `impl` 的 32 字节，则 `NotUUPS`；设置槽、发出 `Upgraded`，随后若 `data` 非空则 delegatecall |
> | `seal()` | `0x3fb27b85` | 仅所有者；清空 `pendingOwner` 与 `owner`，置 `sealed`；发出 `OwnerChanged(owner, 0)` 与 `HubSealed()`。不可逆。引导实现不可封印 |
> | `proxiableUUID()` | `0x52d1902d` | 在实现上调用返回 ERC-1967 槽；经代理调用 revert `NotDelegated` |
> | `selfAddress()` | `0x12e905b0` | 实现自身的地址，经代理调用亦然 |

Every future implementation **MUST** satisfy the two checks above and keep the storage of §13.3. Because v2 and the boot implementation lack `selfAddress`, the hub cannot be downgraded from v3.

> 每个未来实现 **MUST** 满足上述两项检查并保留 §13.3 的存储。由于 v2 与引导实现没有 `selfAddress`，hub 无法从 v3 降级。

`seal()` does not itself check that the TapeOut factory is sealed. The factory **MUST** be sealed first (§13.8); otherwise a later lasting change of the processor implementation stops the sealed hub for good.

> `seal()` 本身不检查 TapeOut 工厂是否已封印。工厂 **MUST** 先封印（§13.8）；否则此后处理器实现的持久变更会让已封印的 hub 永久停摆。

### 13.8 Seal status and trust 封印状态与信任

At the pinned block and under strict agreement, a client **MUST** read:

> 在锚定区块、严格一致性下，客户端 **MUST** 读取：

1. **Factory:** `factory.isSealed()`, the factory's ERC-1967 implementation slot, `circuitBeacon.owner()` and `circuitBeacon.implementation()`. The factory seal is in effect only when `isSealed()` returns exactly 1, the factory implementation is the one listed for that chain under Deployments, the beacon's owner is the factory, and the beacon's implementation is `circuitImplementation`;
2. **Hub:** `hub.isSealed()`, `hub.owner()` and the hub's ERC-1967 implementation slot. The hub is **accepted** only when the slot holds the implementation listed as current for that chain under Deployments (`hub-changed` otherwise). The hub seal is in effect only when, in addition, `isSealed()` is 1 and `owner()` is 0.

> 1. **工厂：** `factory.isSealed()`、工厂的 ERC-1967 实现槽、`circuitBeacon.owner()` 与 `circuitBeacon.implementation()`。仅当 `isSealed()` 恰好返回 1、工厂实现为 Deployments 中该链所列、信标 owner 为工厂、且信标实现为 `circuitImplementation` 时，工厂封印生效；
> 2. **Hub：** `hub.isSealed()`、`hub.owner()` 与 hub 的 ERC-1967 实现槽。仅当槽中为 Deployments 中该链所列当前实现时，hub 才被**接受**（否则 `hub-changed`）。在此基础上 `isSealed()` 为 1 且 `owner()` 为 0 时，hub 封印才生效。

Any revert, any non-canonical word (upper 96 bits of an address word non-zero) or any other value counts as not in effect.

> 任何 revert、任何非规范字（地址字高 96 位非零）或任何其他取值，均视为未生效。

- If `circuitBeacon.implementation()` is not `circuitImplementation`, messaging on that hub has stopped (`circuits-changed`); the client **MUST NOT** send and **MUST** keep this status even if later reads show the pinned value again;
- If the hub is not accepted, the client **MUST NOT** send;
- While either seal is not in effect, whoever controls the factory or the hub owner can impersonate endpoints and replace keys. A client **SHOULD** indicate this wherever it shows sender identities or encrypts. A client that has once seen the factory seal in effect and later sees it not in effect at a block not earlier than the first **MUST** keep treating the seal as lost;
- An upgrade can rewrite storage within one transaction and restore an accepted implementation, leaving only an `Upgraded` log. When log-capable nodes are available, a client **SHOULD** read every `Upgraded` log of the hub and accept the hub only if every implementation it names is the boot implementation or listed under Deployments (current or replaced).

> - 若 `circuitBeacon.implementation()` 不为 `circuitImplementation`，该 hub 上的消息功能已停止（`circuits-changed`）；客户端 **MUST NOT** 发送，且即使之后的读取又显示锚定值，也 **MUST** 保持此状态（粘性）；
> - 若 hub 不被接受，客户端 **MUST NOT** 发送；
> - 任一封印未生效期间，控制工厂或 hub 所有者的人可以冒充端点、替换密钥。客户端 **SHOULD** 在一切展示发送者身份或加密之处作出指示。客户端一旦在某区块见过工厂封印生效、之后在不早于该区块处见到未生效，就 **MUST** 持续视为封印已丢失；
> - 升级可以在一笔交易内改写存储并恢复受接受的实现，只留下一条 `Upgraded` 日志。当节点支持日志时，客户端 **SHOULD** 读取 hub 的所有 `Upgraded` 日志，仅当日志中提到的每个实现都是引导实现或列于 Deployments（当前或已替换）时才接受 hub。

The seals are recorded per chain and per hub address; sticky statuses of one chain **MUST NOT** affect another.

> 封印按链、按 hub 地址记录；一条链的粘性状态 **MUST NOT** 影响另一条链。

## 14. Keys 密钥

### 14.1 Suite 密码套件

Suite `1`: X25519 (RFC 7748), HKDF-SHA256 (RFC 5869), XChaCha20-Poly1305 (32-byte key, 24-byte nonce, 16-byte tag), SHA-256. Public keys are the 32-byte RFC 7748 encoding, stored byte for byte in `bytes32 key`.

> 套件 `1`：X25519（RFC 7748）、HKDF-SHA256（RFC 5869）、XChaCha20-Poly1305（32 字节密钥、24 字节 nonce、16 字节认证标签）、SHA-256。公钥为 32 字节 RFC 7748 编码，逐字节存于 `bytes32 key`。

### 14.2 Deriving the key from the wallet 从钱包推导密钥

The private key is never stored on chain or on a server. It is derived from a wallet signature over a fixed text.

> 私钥从不存储在链上或服务器上。它由钱包对一段固定文本的签名推导而来。

1. Build the text `T` (EIP-4361 form): ASCII, exactly these 14 lines, single `0x0A` separators, no trailing newline. `<holder>`, `<container>` and `<hub>` are EIP-55 checksummed; numbers are decimal without leading zeros; `<chainId>` is the **home chain** of the container; `#<#ID>` is one `#` followed by the decimal #ID.

> 1. 构造文本 `T`（EIP-4361 格式）：ASCII，恰好以下 14 行，以单个 `0x0A` 分隔，无结尾换行。`<holder>`、`<container>`、`<hub>` 为 EIP-55 校验和格式；数字为无前导零的十进制；`<chainId>` 是容器的**主链**；`#<#ID>` 是一个 `#` 后跟十进制 #ID。

```
www.tapesend.com wants you to sign in with your Ethereum account:
<holder>

Create the TapeSend encryption key for #<#ID>@<processor number>. Anyone who obtains this signature can read your messages. Only sign this on www.tapesend.com or in the official TapeSend app.

URI: https://www.tapesend.com
Version: 1
Chain ID: <chainId>
Nonce: tapesendkey<k>
Issued At: 2026-09-17T00:00:00Z
Resources:
- tapesend:container:<container>
- tapesend:hub:<hub>
- tapesend:key-index:<k>
```

> （译注：签名文本为固定英文原文，逐字节参与密钥推导，**不得翻译或改动**。大意为："www.tapesend.com 请求你用以太坊账户登录：<holder>。为 #<#ID>@<处理器编号> 创建 TapeSend 加密密钥。任何获得此签名的人都能阅读你的消息。只应在 www.tapesend.com 或官方 TapeSend 应用中签名。"随后是 URI、版本、链 ID、nonce、签发时间与 Resources 列表。）

2. Ask the holder's wallet for `personal_sign` of `T` (EIP-191). The signature is 65 bytes `r ‖ s ‖ v`; `v` **MUST** be 0, 1, 27 or 28.
3. Reject if `r` or `s` is 0 or ≥ n (secp256k1 order). Recover the signer from the signature as given and require it to equal the holder.
4. If `s > n/2`, replace `s` with `n − s`. `v` is discarded.
5. ```
   seed = HKDF-SHA256(salt = "TAP-10/key/v2", IKM = r ‖ s,
                      info = endpointID(chainId, container) ‖ uint256(k) ‖ hub, L = 32)
   ```
6. The X25519 private key is `seed`; the public key is `X25519(seed, 9)`.

> 2. 请求持有人钱包对 `T` 做 `personal_sign`（EIP-191）。签名是 65 字节 `r ‖ s ‖ v`；`v` **MUST** 为 0、1、27 或 28。
> 3. 若 `r` 或 `s` 为 0 或 ≥ n（secp256k1 阶），拒绝。按签名原样恢复签名者，要求其等于持有人。
> 4. 若 `s > n/2`，以 `n − s` 替换 `s`。`v` 弃用。
> 5. （见上方代码块：`seed = HKDF-SHA256(salt = "TAP-10/key/v2", IKM = r ‖ s, info = endpointID(chainId, container) ‖ uint256(k) ‖ hub, L = 32)`）
> 6. X25519 私钥即 `seed`；公钥为 `X25519(seed, 9)`。

**The name in the fourth line never carries an area code**, on any chain: it is always `#<#ID>@<processor number>`. For a container on Base or X Layer it therefore looks like a BNB Smart Chain name; for example, the container displayed as `#1@2.344` signs `Create the TapeSend encryption key for #1@344.` The `Chain ID` line and the `tapesend:container:` resource identify the container exactly, and the derivation (step 5) binds the endpoint ID, so no two containers derive the same key. A client **MUST NOT** add an area code to this line: the text is fixed (§21), and a different text derives a different key.

> **第四行中的名字从不带区号**，无论在哪条链上：它总是 `#<#ID>@<处理器编号>`。因此 Base 或 X Layer 上的容器在这里看起来像 BNB Smart Chain 名字；例如展示为 `#1@2.344` 的容器，签名文本是 `Create the TapeSend encryption key for #1@344.`。`Chain ID` 行与 `tapesend:container:` 资源精确标识容器，且推导（第 5 步）绑定了端点 ID，因此没有两个容器会推导出同一密钥。客户端 **MUST NOT** 在此行添加区号：文本是固定的（§21），不同文本会推导出不同密钥。

The fixed domain makes EIP-4361-aware wallets warn when any other site asks for this signature. This protection is partial (not every wallet checks; WalletConnect origins are self-declared). Therefore the official web client **MUST** be served only from `https://www.tapesend.com`, that origin **MUST NOT** run any other EIP-4361 sign-in, and the signature and derived key **MUST NOT** leave the device.

> 固定域名使支持 EIP-4361 的钱包在任何其他站点请求此签名时发出警告。该保护是部分的（并非所有钱包都检查；WalletConnect 来源是自声明的）。因此官方 Web 客户端 **MUST** 只从 `https://www.tapesend.com` 提供，该源 **MUST NOT** 运行任何其他 EIP-4361 登录，签名与推导出的密钥 **MUST NOT** 离开设备。

**Determinism.** Derivation requires deterministic signatures (RFC 6979). Before publishing a new key a client **MUST** obtain two signatures of `T` with equal normalized `r ‖ s`. Whenever it derives a key while `keyFor` reports a usable key with the connected wallet as holder and the same `keyIndex`, it **MUST** compare the derived public key with the on-chain key and **MUST NOT** use or publish on a mismatch. A client **MAY** skip the second signature when that comparison succeeds. Smart-contract wallets cannot derive a key (§13.5 refuses them).

> **确定性。** 推导要求确定性签名（RFC 6979）。发布新密钥前，客户端 **MUST** 获取两份 `T` 的签名且归一化后的 `r ‖ s` 相同。当 `keyFor` 报告存在可用密钥、持有人为当前连接钱包且 `keyIndex` 相同，而客户端此时推导密钥，它 **MUST** 将推导出的公钥与链上密钥比较，不匹配则 **MUST NOT** 使用或发布。比较成功时客户端 **MAY** 省略第二次签名。智能合约钱包无法推导密钥（§13.5 拒绝它们）。

### 14.3 Publishing and receiving chains 发布与接收链

The holder calls `publishKey(processor contract, #ID, 1, k, publicKey, chains)` on the hub of the container's home chain. `chains` is the **receiving-chains bitmap**: bit `i` set means the holder reads its inbox on the chain whose bitmap bit is `i` in §2.1. It **MUST NOT** be 0. A client **SHOULD** publish all active chains and **SHOULD NOT** set bits of chains it does not read.

> 持有人在容器主链的 hub 上调用 `publishKey(processor contract, #ID, 1, k, publicKey, chains)`。`chains` 是**接收链位图**：第 `i` 位置位表示持有人在 §2.1 中位图位为 `i` 的链上读取其收件箱。它 **MUST NOT** 为 0。客户端 **SHOULD** 对所有活跃链置位，**SHOULD NOT** 置位不读取的链。

A client **SHOULD** skip the transaction when `keyFor` already reports the same key, `keyIndex` and bitmap as usable, and **SHOULD NOT** publish twice for one request (for example after a wallet timeout it **MUST** re-read `keyFor` before trying again).

> 当 `keyFor` 已报告相同的密钥、`keyIndex` 与位图且可用时，客户端 **SHOULD** 跳过该交易，且对一次请求 **SHOULD NOT** 发布两次（例如钱包超时后，重试前 **MUST** 重读 `keyFor`）。

When a chain becomes active, a client **SHOULD** offer holders whose bitmap lacks that chain's bit to publish the same key and `keyIndex` again with the bit added. This changes only `chains` and increments `version`.

> 新链激活时，客户端 **SHOULD** 主动提示位图中缺少该链位的持有人，以相同密钥与 `keyIndex` 加上该位后重新发布。这只改变 `chains` 并使 `version` 加一。

### 14.4 Using a recipient's key 使用收件人密钥

Before sealing to an endpoint, a client **MUST**:

> 向某端点密封（加密）之前，客户端 **MUST**：

1. resolve it (§12.2) on its home chain and read `keyFor` at a fresh pinned block under strict agreement;
2. require `suite == 1` and `usable == true`;
3. reject the key if byte 31 has its top bit set, if its little-endian value is ≥ 2^255 − 19, or if it is a low-order point (u = 0, 1, 325606250916557431795983626356110631294008115727848805560023387167927233504, 39382357235489614581723060781553021112529911719440698176882885853963445705823, or p − 1). Any X25519 error or an all-zero shared secret also means rejection;
4. require that the recipient's bitmap has the bit of the **sending chain** set, judged on the raw bitmap (an unknown bit does not count). Otherwise the recipient does not read that chain and the client **MUST NOT** send (`wrong-chain`).

> 1. 在其主链上解析它（§12.2），并在新的锚定区块、严格一致性下读取 `keyFor`；
> 2. 要求 `suite == 1` 且 `usable == true`；
> 3. 若第 31 字节最高位为 1、其小端值 ≥ 2^255 − 19、或其为低阶点（u = 0、1、325606250916557431795983626356110631294008115727848805560023387167927233504、39382357235489614581723060781553021112529911719440698176882885853963445705823 或 p − 1），拒绝该密钥。任何 X25519 错误或全零共享密钥同样意味着拒绝；
> 4. 要求收件人位图在**发送链**对应位上置位，以原始位图判断（未知位不算）。否则收件人不读取该链，客户端 **MUST NOT** 发送（`wrong-chain`）。

When an endpoint has no usable key, a client **MAY** send it a public message (§15.2) from any active chain, only after telling the sender in plain words that everyone can read it, and **MUST NOT** fall back silently. Step 4 does not apply: without a usable key there is no bitmap, and the recipient's client reads every active chain (§18.2).

> 当端点没有可用密钥时，客户端 **MAY** 从任何活跃链向其发送公开消息（§15.2），但必须先用明白的话告知发送者"所有人都读得到"，且 **MUST NOT** 静默降级。第 4 步此时不适用：没有可用密钥就没有位图，收件人的客户端会读取每条活跃链（§18.2）。

### 14.5 Key lifetime and rotation 密钥生命周期与轮换

- A key record is tied to the holder that published it; after a transfer `usable` is false until the new holder publishes;
- The same holder derives the same key for the same container, chain, hub and `k`;
- To rotate, publish with a higher `k`. Messages sealed to the old key remain readable by whoever holds it;
- `k` is 0..65535. A client **SHOULD** use `k = 0` first and, when rotating, `max(version, keyIndex + 1)` (using `keyIndex + 1` only when the current record is the holder's own usable key);
- A client opening older messages **MAY** try earlier `k` values of the same holder; a derived key is used only if its fingerprint matches a slot.

> - 密钥记录与发布它的持有人绑定；转让后 `usable` 为 false，直到新持有人发布；
> - 同一持有人对同一容器、链、hub 与 `k` 推导出同一密钥；
> - 轮换时用更高的 `k` 发布。用旧密钥密封的消息对持有旧密钥的人仍可读；
> - `k` 取值 0..65535。客户端 **SHOULD** 先用 `k = 0`，轮换时用 `max(version, keyIndex + 1)`（仅当当前记录是持有人自己的可用密钥时才用 `keyIndex + 1`）；
> - 打开旧消息时客户端 **MAY** 尝试同一持有人的更早 `k` 值；推导出的密钥仅在其指纹与某个槽匹配时才使用。

## 15. Payload 载荷

### 15.1 Header 头部

| Offset | Size | Field |
|---|---|---|
| 0 | 2 | Magic `0x54 0x53` (`TS`) |
| 2 | 1 | Format version `0x02` |
| 3 | 1 | Kind: `0x00` public, `0x01` sealed |

> | 偏移 | 大小 | 字段 |
> |---|---|---|
> | 0 | 2 | 魔数 `0x54 0x53`（`TS`） |
> | 2 | 1 | 格式版本 `0x02` |
> | 3 | 1 | 种类：`0x00` 公开，`0x01` 密封 |

A payload with another magic, version (including `0x01` of draft v0.5) or kind, shorter than 4 bytes or longer than 16,000 bytes is `unsupported` and **MUST NOT** be interpreted further.

> 魔数、版本（含草案 v0.5 的 `0x01`）或种类不符、短于 4 字节或长于 16,000 字节的载荷为 `unsupported`，**MUST NOT** 继续解释。

### 15.2 Public payload (kind `0x00`) 公开载荷（种类 `0x00`）

Bytes 4.. are the content (§16), in the clear.

> 第 4 字节起为内容（§16），明文。

### 15.3 Sealed payload (kind `0x01`) 密封载荷（种类 `0x01`）

| Offset | Size | Field |
|---|---|---|
| 4 | 32 | `E`: ephemeral X25519 public key |
| 36 | 24 | `N`: nonce |
| 60 | 32 | `D`: key commitment `SHA-256("TAP-10/commit/v2" ‖ K)` |
| 92 | 1 | `n`: number of key slots, 1 ≤ n ≤ 16 |
| 93 | 56·n | Slots, each `fingerprint (8) ‖ wrapped key (48)` |
| 93 + 56·n | rest | `C`: encrypted content including its 16-byte tag |

> | 偏移 | 大小 | 字段 |
> |---|---|---|
> | 4 | 32 | `E`：临时 X25519 公钥 |
> | 36 | 24 | `N`：nonce |
> | 60 | 32 | `D`：密钥承诺 `SHA-256("TAP-10/commit/v2" ‖ K)` |
> | 92 | 1 | `n`：密钥槽数，1 ≤ n ≤ 16 |
> | 93 | 56·n | 槽，每槽 `指纹 (8) ‖ 包裹密钥 (48)` |
> | 93 + 56·n | 其余 | `C`：加密内容，含 16 字节认证标签 |

Let `P` be the first 93 bytes and

> 设 `P` 为前 93 字节，且

```
X = "TAP-10/X/v2" ‖ endpointID(to) ‖ endpointID(from) ‖ ref ‖ hub
```

where `to` is the recipient endpoint ID given to `send`, `from` the sender's endpoint ID (its chain is the sending chain), `ref` the 32-byte `ref` and `hub` the hub address.

> 其中 `to` 是传给 `send` 的收件人端点 ID，`from` 是发送者端点 ID（其链即发送链），`ref` 是 32 字节 `ref`，`hub` 是 hub 地址。

**Sealing:**

> **密封（加密）：**

1. Generate `e` (32 bytes), `E = X25519(e, 9)`, `N` (24 bytes) and `K` (32 bytes) from a cryptographically secure generator, fresh for every message;
2. Key list: the recipient's usable key (§14.4), then **SHOULD** also the sender container's own usable key if it belongs to the connected wallet, so the sender can read its sent messages. Keys **MUST** be distinct and pass §14.4 step 3;
3. `D = SHA-256("TAP-10/commit/v2" ‖ K)`; `P = 0x54 ‖ 0x53 ‖ 0x02 ‖ 0x01 ‖ E ‖ N ‖ D ‖ n`;
4. For each key `R` in order: `ss = X25519(e, R)` (reject all zero); `kek = HKDF-SHA256(salt = "TAP-10/wrap/v2", IKM = ss, info = E ‖ R ‖ X, L = 32)`; `wrapped = XChaCha20-Poly1305-Encrypt(kek, N, K, aad = P ‖ X)`; slot = `SHA-256(R)[0..8) ‖ wrapped`;
5. `S` = the slots; `C = XChaCha20-Poly1305-Encrypt(K, N, content, aad = P ‖ S ‖ X)`;
6. Payload = `P ‖ S ‖ C`, at most 16,000 bytes (content up to 15,835 bytes with one slot, 15,779 with two).

> 1. 用密码学安全随机源为每条消息全新生成 `e`（32 字节）、`E = X25519(e, 9)`、`N`（24 字节）与 `K`（32 字节）；
> 2. 密钥列表：收件人的可用密钥（§14.4），随后 **SHOULD** 加入发送者容器自己的可用密钥（若其属于当前连接的钱包），使发送者能读到自己发出的消息。各密钥 **MUST** 互不相同且通过 §14.4 第 3 步；
> 3. `D = SHA-256("TAP-10/commit/v2" ‖ K)`；`P = 0x54 ‖ 0x53 ‖ 0x02 ‖ 0x01 ‖ E ‖ N ‖ D ‖ n`；
> 4. 对每个密钥 `R` 依次：`ss = X25519(e, R)`（全零则拒绝）；`kek = HKDF-SHA256(salt = "TAP-10/wrap/v2", IKM = ss, info = E ‖ R ‖ X, L = 32)`；`wrapped = XChaCha20-Poly1305-Encrypt(kek, N, K, aad = P ‖ X)`；槽 = `SHA-256(R)[0..8) ‖ wrapped`；
> 5. `S` = 各槽；`C = XChaCha20-Poly1305-Encrypt(K, N, content, aad = P ‖ S ‖ X)`；
> 6. 载荷 = `P ‖ S ‖ C`，至多 16,000 字节（内容至多 15,835 字节配一个槽，15,779 配两个）。

**Opening** (private key `r`, public key `R`; `to`, `from`, `ref` from the verified entry and event):

> **开启（解密）**（私钥 `r`，公钥 `R`；`to`、`from`、`ref` 来自已校验的条目与事件）：

1. `damaged` if shorter than 93 bytes, `n` outside 1..16, shorter than `93 + 56·n + 16`, or `E` fails §14.4 step 3;
2. For each slot whose fingerprint equals `SHA-256(R)[0..8)`: derive `kek` and decrypt `wrapped`; the slot yields `K` only if decryption succeeds and `SHA-256("TAP-10/commit/v2" ‖ K) = D`;
3. No slot yields `K`: `damaged` if some fingerprint matched, otherwise `not-for-key`;
4. Decrypt `C` with `aad = P ‖ S ‖ X`; failure is `damaged` and nothing may be shown.

> 1. 短于 93 字节、`n` 超出 1..16、短于 `93 + 56·n + 16`、或 `E` 未通过 §14.4 第 3 步，则为 `damaged`；
> 2. 对每个指纹等于 `SHA-256(R)[0..8)` 的槽：推导 `kek` 并解密 `wrapped`；仅当解密成功且 `SHA-256("TAP-10/commit/v2" ‖ K) = D` 时该槽才产出 `K`；
> 3. 无槽产出 `K`：有指纹匹配过则为 `damaged`，否则为 `not-for-key`；
> 4. 以 `aad = P ‖ S ‖ X` 解密 `C`；失败为 `damaged`，且不得展示任何内容。

A client holding several keys tries each: `ok` if any opens, else `damaged` if any gave `damaged`, else `not-for-key`.

> 持有多个密钥的客户端逐一尝试：任一成功即 `ok`；否则任一给出 `damaged` 则为 `damaged`；再否则为 `not-for-key`。

Because `to`, `from` (and so both chains), `ref` and the hub are bound into `X`, a payload does not open when replayed from another sender, to another recipient, with another `ref`, on another chain or through another hub. The commitment makes every reader obtain the same content. The sender can re-emit the same payload as a new message; clients show identical `(from, to, digest)` messages once (§18.4).

> 由于 `to`、`from`（及两条链）、`ref` 与 hub 都绑入 `X`，载荷在被换发送者重放、换收件人、换 `ref`、换链或换 hub 时都无法开启。密钥承诺使每个读者得到相同内容。发送者可将同一载荷作为新消息再次发出；客户端对相同的 `(from, to, digest)` 只显示一次（§18.4）。

## 16. Content 内容

Content is a UTF-8 JSON object (RFC 8259); surrounding whitespace is allowed.

> 内容是 UTF-8 编码的 JSON 对象（RFC 8259）；允许首尾空白。

| Field | Type | Required | Meaning |
|---|---|---|---|
| `v` | number | yes | `1` |
| `kind` | string | yes | `"message"` |
| `subject` | string | no | At most 200 code points |
| `body` | string | yes | May be empty |
| `ts` | number | no | Sender-claimed milliseconds since the Unix epoch; informational |
| `attachments` | array | no | At most 4 attachments (§16.1) |

> | 字段 | 类型 | 必填 | 含义 |
> |---|---|---|---|
> | `v` | 数值 | 是 | `1` |
> | `kind` | 字符串 | 是 | `"message"` |
> | `subject` | 字符串 | 否 | 至多 200 个码点 |
> | `body` | 字符串 | 是 | 可为空 |
> | `ts` | 数值 | 否 | 发送者自称的 Unix 纪元毫秒；仅供参考 |
> | `attachments` | 数组 | 否 | 至多 4 个附件（§16.1） |

**Decoding**, in this order:

> **解码**，按此顺序：

- `damaged` if not valid UTF-8, starts with `EF BB BF`, is not a JSON object, nests deeper than 32 levels, has a duplicate member name at any depth (after unescaping), or has an unpaired surrogate escape in any string or member name;
- `unsupported` if `v` is a number other than 1 or `kind` is a string other than `"message"`;
- `damaged` if `v` or `kind` is missing or of another type, `body` is missing or not a string, or `subject` is not a string;
- otherwise a message: `subject` is cut to 200 code points; a `ts` that is not an integer in 0..2^53−1 is ignored; unknown members are ignored.

> - 非合法 UTF-8、以 `EF BB BF` 开头、不是 JSON 对象、嵌套超过 32 层、任意深度存在重名成员（反转义后）、或任一字符串/成员名中有落单代理项转义，则为 `damaged`；
> - `v` 为非 1 数值或 `kind` 为非 `"message"` 字符串，则为 `unsupported`；
> - `v` 或 `kind` 缺失或类型不符、`body` 缺失或非字符串、或 `subject` 非字符串，则为 `damaged`；
> - 否则为一条消息：`subject` 截断到 200 码点；`ts` 不是 0..2^53−1 内的整数则忽略；未知成员忽略。

**Attachments** never make a message `damaged`. Only the first 4 elements of an `attachments` array are considered; each that fails §16.1 is dropped, and the client **MUST** tell the reader how many were dropped (elements beyond the fourth count as dropped; a non-array `attachments` counts as one).

> **附件**绝不会使消息变为 `damaged`。`attachments` 数组只考虑前 4 个元素；每个未通过 §16.1 的都被丢弃，且客户端 **MUST** 告知读者丢弃了多少（第四个之后的元素计入丢弃；`attachments` 非数组时按一个计）。

**Rendering:** `subject` and `body` **MUST** be rendered as plain text, never as HTML or markup. Bidirectional controls (U+061C, U+202A–U+202E, U+2066–U+2069), U+200B, U+200E, U+200F, U+2028, U+2029, U+2060–U+2064, U+FEFF, U+115F, U+180E, U+3164, U+FFA0 and C0/C1 controls other than line feed and tab **MUST** be made visible or removed. A client **MUST** show a full URL before opening it. The time of a message is its block time, not `ts`.

> **渲染：** `subject` 与 `body` **MUST** 按纯文本渲染，绝不作为 HTML 或标记语言。双向控制符（U+061C、U+202A–U+202E、U+2066–U+2069）、U+200B、U+200E、U+200F、U+2028、U+2029、U+2060–U+2064、U+FEFF、U+115F、U+180E、U+3164、U+FFA0 以及换行和制表以外的 C0/C1 控制符 **MUST** 显形或移除。客户端在打开完整 URL 前 **MUST** 先将其展示。消息的时间是区块时间，不是 `ts`。

### 16.1 Attachment formats 附件格式

| `type` | Fields | Rules |
|---|---|---|
| `image` | `mime`, `data`, `w`, `h` | `mime` is `image/webp`, `image/jpeg` or `image/png`; `data` is standard base64 with padding (length a multiple of 4) of 1..11,000 bytes whose leading bytes match the declared format; the **real** width and height read from the file header **MUST** be 1..2048 and **MUST** equal `w` and `h`. Rejected: animated PNG (an `acTL` chunk before `IDAT`), WebP `VP8X` with the animation flag (0x02), and JPEG other than baseline (the first SOF marker must be SOF0 or SOF1) |
| `native` | `chainId`, `amount`, `tx` | The chain's native coin sent to the recipient's container |
| `erc20` | `chainId`, `token`, `amount`, `tx` | A token transfer to the recipient's container |
| `erc721` | `chainId`, `token`, `tokenId`, `tx` | An NFT transfer to the recipient's container |

> | `type` | 字段 | 规则 |
> |---|---|---|
> | `image` | `mime`、`data`、`w`、`h` | `mime` 为 `image/webp`、`image/jpeg` 或 `image/png`；`data` 为带填充的标准 base64（长度为 4 的倍数）、1..11,000 字节且起始字节与声明格式相符；从文件头读出的**真实**宽高 **MUST** 在 1..2048 之间且 **MUST** 等于 `w` 与 `h`。拒绝：动画 PNG（`IDAT` 前出现 `acTL` 块）、带动画标志（0x02）的 WebP `VP8X`、非基线 JPEG（第一个 SOF 标记必须是 SOF0 或 SOF1） |
> | `native` | `chainId`、`amount`、`tx` | 发给收件人容器的链原生币 |
> | `erc20` | `chainId`、`token`、`amount`、`tx` | 发给收件人容器的代币转账 |
> | `erc721` | `chainId`、`token`、`tokenId`、`tx` | 发给收件人容器的 NFT 转账 |

`chainId` is a safe integer > 0; `tx` a 32-byte transaction hash; `token` a 20-byte address; `amount` a non-zero decimal string without leading zeros (at most 78 digits); `tokenId` a decimal string (0 allowed). Hex is compared in lowercase.

> `chainId` 为大于 0 的安全整数；`tx` 为 32 字节交易哈希；`token` 为 20 字节地址；`amount` 为无前导零的非零十进制字符串（至多 78 位）；`tokenId` 为十进制字符串（允许 0）。十六进制比较用小写。

An asset attachment is only a **claim**: the assets move in a separate transaction from the sender's wallet directly to the recipient's container; the hub never touches assets. The recipient's client verifies the claim (§19). A client **MUST NOT** offer a circuit NFT (a contract for which `factory.isCPU` is true, read under strict agreement; a failed read counts as true) as an attachment.

> 资产附件只是一项**声明**：资产在另一笔交易中由发送者钱包直接转给收件人容器；hub 从不接触资产。收件人的客户端核验该声明（§19）。客户端 **MUST NOT** 把电路 NFT（在严格一致性下读取 `factory.isCPU` 为 true 的合约；读取失败按 true 计）作为附件提供。

## 17. Message identity, order, replies and finality 消息身份、顺序、回复与最终性

- **Message ID** = `keccak256("TAP-10/msg/v2" ‖ uint256(chainId) ‖ hub ‖ endpointID(to) ‖ uint256(inboxIndex))`, where `chainId` is the chain whose hub holds the entry. It depends only on values read from storage under strict agreement;
- **Order:** by block time, then chain, then block number, then index;
- **Replies:** `ref` is chosen by the sender, public and unverified; a client **MUST NOT** assume the referenced message exists or involves the same parties, and groups conversations by the pair of endpoints, not by `ref`;
- **Finality:** a message is `pending` while its block is above the confirmed height `F` of its chain. `F` is obtained by asking every node for `eth_getBlockByNumber(<finality tag>)` with the chain's finality tag (§2.1), requiring answers from at least min(3, number of configured operators) different operators, and taking the **smallest**. When `F` cannot be obtained: on a chain whose tag is `finalized`, messages within 30 blocks of the pinned block are `pending`; on a chain whose tag is `safe`, every message is `pending`. A reorganization can change which message holds an inbox index, and therefore its ID. For a `pending` message a client **MUST NOT** verify attachments, record anything persistent about it, or offer it as a reply target. On a chain whose tag is `safe`, a client **MAY** leave out the `pending` indication when it shows a message, but **MUST** still apply these rules;
- `from` identifies a container, not a person; it proves only that the holder at that block, or a contract acting as holder (§13.4), controlled it.

> - **消息 ID** = `keccak256("TAP-10/msg/v2" ‖ uint256(chainId) ‖ hub ‖ endpointID(to) ‖ uint256(inboxIndex))`，其中 `chainId` 是其 hub 持有该条目的链。它只依赖在严格一致性下从存储读出的值；
> - **顺序：** 先按区块时间，再按链，再按区块号，再按索引；
> - **回复：** `ref` 由发送者选择，公开且未经验证；客户端 **MUST NOT** 假定被引用的消息存在或涉及相同双方，会话按端点对分组，不按 `ref`；
> - **最终性：** 消息所在区块高于其链已确认高度 `F` 时为 `pending`。`F` 的获取方式：以该链最终性标签（§2.1）向每个节点请求 `eth_getBlockByNumber(<finality tag>)`，要求至少 min(3, 已配置运营方数) 个不同运营方应答，取**最小值**。无法获取 `F` 时：标签为 `finalized` 的链上，距锚定区块 30 个区块以内的消息为 `pending`；标签为 `safe` 的链上，所有消息为 `pending`。重组可改变哪条消息占据某个收件箱索引，从而改变其 ID。对 `pending` 消息，客户端 **MUST NOT** 核验附件、记录任何持久信息、或将其作为回复目标。标签为 `safe` 的链上，客户端展示消息时 **MAY** 省略 `pending` 指示，但 **MUST** 仍执行上述规则；
> - `from` 标识的是容器而非个人；它只证明该区块时的持有人（或以持有人身份行事的合约，§13.4）曾控制它。

## 18. Reading 读取

### 18.1 Sources 来源

The only source of messages is the inbox and outbox storage of a hub at the configured address, read with `eth_call`, plus `Sent` logs of that same address for payloads. Logs of any other address are not messages. No indexer is used or needed.

> 消息的唯一来源是配置地址上 hub 的收件箱与发件箱存储（用 `eth_call` 读取），加上同一地址的 `Sent` 日志（用于载荷）。任何其他地址的日志都不是消息。不使用也不需要索引器。

### 18.2 Listing 列表

For its endpoint, on every active chain, a client reads under strict agreement at one pinned block per chain:

> 对其端点，在每条活跃链上，客户端在每链一个锚定区块、严格一致性下读取：

- `inboxCount(endpoint)` and `inboxPage(endpoint, start, n)`, newest page first;
- `outboxCount(container)` and `outboxPage(container, start, n)` for sent messages (on its home chain).

> - `inboxCount(endpoint)` 与 `inboxPage(endpoint, start, n)`，最新页在前；
> - `outboxCount(container)` 与 `outboxPage(container, start, n)` 读已发消息（在其主链上）。

A client **MUST** read its inbox at least on the chains whose bit is set in its own bitmap, and **SHOULD** read it on every active chain: public messages to an endpoint without a usable key may arrive from any active chain (§14.4). The reference client reads every active chain.

> 客户端 **MUST** 至少在自己位图置位的链上读取收件箱，并 **SHOULD** 在每条活跃链上读取：发给无可用密钥端点的公开消息可能来自任何活跃链（§14.4）。参考客户端读取每条活跃链。

Every entry **MUST** belong to the mailbox being read (the inbox entry's `to` is the reader's endpoint; the outbox entry's `from` is the reader's container); anything else is dropped and reported. A client **MAY** poll `inboxCount` and `outboxCount` with ordinary (non-strict) reads to detect new messages, but **MUST** reload through strict reads before showing anything, and **SHOULD** back off when counts keep changing.

> 每个条目 **MUST** 属于正在读取的邮箱（收件箱条目的 `to` 是读者端点；发件箱条目的 `from` 是读者容器）；其余一律丢弃并上报。客户端 **MAY** 用普通（非严格）读取轮询 `inboxCount` 与 `outboxCount` 以探测新消息，但展示任何内容前 **MUST** 经严格读取重新加载，且计数持续变化时 **SHOULD** 退避。

### 18.3 Fetching payloads 获取载荷

For an entry at block `b`, a client asks **any one** node for the `Sent` logs of the hub in block `b` (`eth_getLogs` with `fromBlock = toBlock = b`, address = hub, topics `[Sent, to]`), or, if that node does not serve logs, for `eth_getBlockReceipts(b)`. It accepts a log only if it decodes as `Sent` from the hub with the entry's `to`, `from` and `inboxIndex`, and `keccak256(ref ‖ keccak256(payload))` equals the entry's digest. Otherwise it tries the next node. Only `ref` and `payload` are taken from the node.

> 对区块 `b` 处的条目，客户端向**任意一个**节点请求 hub 在区块 `b` 的 `Sent` 日志（`eth_getLogs`，`fromBlock = toBlock = b`，address = hub，topics `[Sent, to]`）；若该节点不提供日志，则请求 `eth_getBlockReceipts(b)`。仅当日志能解码为来自 hub 的 `Sent`、带该条目的 `to`、`from`、`inboxIndex`，且 `keccak256(ref ‖ keccak256(payload))` 等于条目摘要时才接受。否则尝试下一节点。从节点只取 `ref` 与 `payload`。

The log's transaction hash is only a **hint** (`txHint`). Whoever uses it (§18.5, §19) **MUST** confirm it under strict agreement. A client **MUST NOT** cache a payload without a hint, and **MUST** drop a cached hint that failed confirmation, so that the next load asks another node.

> 日志的交易哈希只是一个**提示**（`txHint`）。使用它的一方（§18.5、§19）**MUST** 在严格一致性下确认。客户端 **MUST NOT** 缓存没有提示的载荷，且 **MUST** 丢弃确认失败的缓存提示，使下次加载询问别的节点。

### 18.4 Showing messages 展示消息

- Messages from muted senders are not fetched;
- Messages with the same `(from, to, digest)` are the same payload sent again; a client shows one and **MAY** show the count;
- If the inbox and outbox reads give the same message ID with different digests, a reorganization happened between them: the client keeps one, marks it `pending` and reloads;
- To limit flooding, a client **SHOULD** fetch at most a few messages per page (the reference: 3) from each sender it has never written to, count the rest as folded, and let the user show them.

> - 被静音发送者的消息不获取；
> - `(from, to, digest)` 相同的消息是同一载荷的重复发送；客户端展示一条，并 **MAY** 展示次数；
> - 若收件箱与发件箱读取给出相同消息 ID 但摘要不同，说明两者之间发生了重组：客户端保留一条、标记 `pending` 并重新加载；
> - 为限制灌水，客户端 **SHOULD** 对从未通信过的每个发送者每页最多取几条（参考实现：3 条），其余计入折叠，由用户自行展开。

### 18.5 The sending wallet 发送钱包

The wallet that sent a message is determined from the message's own transaction, never from the circuit's current holder:

> 发送消息的钱包由消息自身的交易确定，绝不来自电路的当前持有人：

1. Read the receipt of `txHint` under strict agreement; require status 1, its block equal to the entry's block, and a `Sent` log from the hub with the entry's `to`, `from`, `inboxIndex`, `ref` and payload;
2. If the same receipt contains any ERC-721 `Transfer` log (topic0 `0xddf252ad…`, 4 topics), the sender is **indirect**;
3. Read the transaction under strict agreement. If `tx.to` is the hub, or `tx.to == tx.from` (an EIP-7702 account calling itself), the sending wallet is `tx.from`; otherwise the sender is **indirect**.

> 1. 在严格一致性下读取 `txHint` 的回执；要求 status 为 1、区块等于条目区块、且存在来自 hub 的 `Sent` 日志带该条目的 `to`、`from`、`inboxIndex`、`ref` 与载荷；
> 2. 若同一回执含任何 ERC-721 `Transfer` 日志（topic0 `0xddf252ad…`，4 个 topic），发送者为**间接**；
> 3. 在严格一致性下读取交易。若 `tx.to` 是 hub，或 `tx.to == tx.from`（EIP-7702 账户自调用），发送钱包为 `tx.from`；否则发送者为**间接**。

An indirect message may have been written by a contract the holder approved (§13.4). A client **SHOULD** say so next to the message. When the sending wallet of a correspondent changes, or differs from the one recorded for that correspondent on first contact, a client **SHOULD** show that the circuit changed hands.

> 间接消息可能由持有人授权的合约写入（§13.4）。客户端 **SHOULD** 在消息旁说明。当联系人的发送钱包变化，或与首次联系时记录的不同，客户端 **SHOULD** 提示电路已易手。

### 18.6 Status codes 状态码

| Status | Meaning |
|---|---|
| `ok` | Public, or sealed and opened, and content decoded |
| `unsupported` | §15.1 or §16 unsupported |
| `damaged` | §15.3 or §16 damaged |
| `not-for-key` | No slot opens with any key the client holds |
| `pending` | Above the finalized height (§17) |
| `unavailable` | Answers disagreed, too few nodes answered, or no node returned a payload matching the digest; retry later |
| `stale-block`, `clock-skew` | §5.3 (`clock-skew` is no longer produced since v1.1) |
| `wrong-chain` | Nodes are not on the expected chain, the recipient does not read the sending chain (§14.4), or a name's area code denotes another chain (§4.1) |
| `ambiguous` | Input without chain information resolves on more than one chain (§4.1); the user must give a name with an area code |
| `hub-mismatch` | The hub's container or endpoint differs from the resolved one (§12.2) |
| `hub-missing` | No hub at the configured address |
| `hub-changed` | The hub implementation is not accepted (§13.8) |
| `circuits-changed` | The processor implementation changed (§13.8) |
| `no-key`, `key-stale`, `bad-key` | No key; key not usable; key fails §14.4 step 3 |
| `key-changed` | The recipient's key or holder differs from the last exchange (§20 step 3) |

> | 状态 | 含义 |
> |---|---|
> | `ok` | 公开消息，或已密封并成功开启，且内容解码成功 |
> | `unsupported` | §15.1 或 §16 不支持 |
> | `damaged` | §15.3 或 §16 损坏 |
> | `not-for-key` | 客户端持有的任何密钥都无法开启任何槽 |
> | `pending` | 高于最终性高度（§17） |
> | `unavailable` | 应答不一致、应答节点过少、或无节点返回与摘要相符的载荷；稍后重试 |
> | `stale-block`、`clock-skew` | §5.3（`clock-skew` 自 v1.1 起不再产生） |
> | `wrong-chain` | 节点不在预期链上、收件人不读发送链（§14.4）、或名字区号指别的链（§4.1） |
> | `ambiguous` | 不带链信息的输入在多条链上解析（§4.1）；用户须提供带区号的名字 |
> | `hub-mismatch` | hub 的容器或端点与解析结果不符（§12.2） |
> | `hub-missing` | 配置地址上没有 hub |
> | `hub-changed` | hub 实现不受接受（§13.8） |
> | `circuits-changed` | 处理器实现已变更（§13.8） |
> | `no-key`、`key-stale`、`bad-key` | 无密钥；密钥不可用；密钥未通过 §14.4 第 3 步 |
> | `key-changed` | 收件人密钥或持有人与上次交换时不同（§20 第 3 步） |

Status codes are only ever added.

> 状态码只增不减。

## 19. Asset attachment verification 资产附件核验

A client verifies every asset attachment of message `m` on the chain named by its `chainId`; an attachment for a chain the client does not read is shown as unverified (`other-chain`). All reads are under strict agreement. The checks run in this order and the first that applies is the result:

> 客户端在其 `chainId` 所指的链上核验消息 `m` 的每个资产附件；客户端不读取的链上的附件展示为未验证（`other-chain`）。所有读取都在严格一致性下。检查按此顺序执行，第一个命中的即结果：

1. `pending` — `m` is pending (§17);
2. `mismatch` — every node agrees that there is neither a receipt nor a transaction for `tx`;
3. `unavailable` — the receipt or the transaction could not be read under strict agreement;
4. `mismatch` — the receipt status is not 1;
5. `unverifiable` — `native` only: `tx.to` is not the recipient's container (an internal transfer from a contract wallet cannot be seen);
6. `mismatch` — no matching transfer: for `native`, `tx.value ≠ amount`; for `erc20`, no `Transfer` log emitted by `token` to the container with exactly 3 topics and data equal to `amount`; for `erc721`, no `Transfer` log emitted by `token` to the container with 4 topics and topic3 equal to `tokenId`;
7. `late` — the transfer's block is later than `m`'s block;
8. `unavailable` — the sending wallet of `m` (§18.5) could not be determined;
9. `indirect` — the sender of `m` is indirect (§18.5);
10. `third-party` — the payer is not the sending wallet. The payer is `tx.from` for `native` and the `Transfer` log's `from` for tokens; a transfer out of the sender's own container counts as paid by the sender only if `tx.from` is the sending wallet;
11. `unavailable` — the transfer's block time could not be read;
12. `stale` — the transfer's block time is more than 3,600 seconds before `m`'s block time;
13. `crowded` — walking the same inbox backwards from `m`, more than 60 entries lie at or after the transfer's block;
14. `not-first` — one of those earlier entries is from the same sending container, or its message (§18.5) has the same sending wallet (an earlier entry whose wallet cannot be determined makes the result `unavailable`);
15. `ok` — otherwise.

> 1. `pending` —— `m` 尚未最终（§17）；
> 2. `mismatch` —— 所有节点一致认为 `tx` 既无回执也无交易；
> 3. `unavailable` —— 回执或交易无法在严格一致性下读取；
> 4. `mismatch` —— 回执状态不为 1；
> 5. `unverifiable` —— 仅 `native`：`tx.to` 不是收件人容器（合约钱包的内部转账看不到）；
> 6. `mismatch` —— 无匹配转账：`native` 为 `tx.value ≠ amount`；`erc20` 为 `token` 未向容器发出恰好 3 个 topic、data 等于 `amount` 的 `Transfer` 日志；`erc721` 为 `token` 未向容器发出 4 个 topic、topic3 等于 `tokenId` 的 `Transfer` 日志；
> 7. `late` —— 转账所在区块晚于 `m` 的区块；
> 8. `unavailable` —— 无法确定 `m` 的发送钱包（§18.5）；
> 9. `indirect` —— `m` 的发送者是间接的（§18.5）；
> 10. `third-party` —— 付款人不是发送钱包。`native` 的付款人是 `tx.from`，代币是 `Transfer` 日志的 `from`；从发送者自己容器转出的，仅当 `tx.from` 是发送钱包才算发送者支付；
> 11. `unavailable` —— 转账区块时间无法读取；
> 12. `stale` —— 转账区块时间比 `m` 的区块时间早超过 3,600 秒；
> 13. `crowded` —— 从 `m` 向后回溯同一收件箱，转账区块之上（含）有超过 60 条条目；
> 14. `not-first` —— 其中某条更早的条目来自同一发送容器，或其消息（§18.5）的发送钱包相同（更早条目无法确定钱包时结果为 `unavailable`）；
> 15. `ok` —— 否则。

Only `ok` proves that the sender paid this recipient for this message. A client **SHOULD** show `ok` as positive only for tokens on its list of known contracts; any other token is shown neutrally, and a token whose symbol contains non-ASCII characters or imitates a known symbol **SHOULD** be flagged as a possible fake. Within one message, a second attachment with the same `tx` is a repeat and **MUST NOT** be counted again. `mismatch`, `not-first` and repeats **SHOULD** be shown as warnings.

> 只有 `ok` 才证明发送者为这条消息向这位收件人付了款。客户端 **SHOULD** 仅对已知合约列表中的代币把 `ok` 显示为正面；其他代币中性显示；符号含非 ASCII 字符或仿冒已知符号的代币 **SHOULD** 标记为疑似假币。同一消息内 `tx` 相同的第二个附件是重复，**MUST NOT** 重复计数。`mismatch`、`not-first` 与重复 **SHOULD** 作为警告显示。

## 20. Sending 发送

1. Resolve the recipient (§12.2) on its home chain at a fresh pinned block and apply §14.4. The hub of the recipient's home chain **MUST** be accepted (§13.8), otherwise the client **MUST NOT** send;
2. Resolve the sender's own endpoint; require `opened` and `holder` equal to the connected wallet; require the hub to be accepted and the processor implementation unchanged (§13.8);
3. If the client has exchanged messages with this recipient before, compare the recipient's key, `keyIndex` and holder with what it recorded; on any difference show `key-changed` and require confirmation. After a successful exchange, record them;
4. If attaching assets: send each transfer from the holder's wallet directly to the recipient's container and record its hash locally **immediately**, before waiting for inclusion. A recorded transfer **MUST NOT** be sent again; it is removed only when every node agrees the transaction reverted, or that it was cancelled (a different transaction with the same nonce was included). If the wallet speeds it up, the replacement's hash replaces the recorded one. Recorded transfers go with the next message to the same recipient, and **SHOULD** be sent within an hour (§19 `stale`);
5. Build the content (§16) and payload (§15) with `to` = the recipient's endpoint ID, `from` = the sender's endpoint ID and the `ref` passed to `send`;
6. Immediately before signing, read the recipient's `keyFor` again; if `version` changed, go back to step 1;
7. Call `send(sender processor contract, sender #ID, recipient endpoint ID, ref, payload)` from the holder's wallet on the sender's home chain; the message is written to that chain's hub whatever the recipient's chain. A client **SHOULD** ask the wallet to switch to that chain first and **MUST NOT** submit the transaction on any other chain;
8. If the outcome is unknown (timeout, wallet error), record the transaction hash and **MUST NOT** allow another send from the same container and wallet until the transaction is confirmed or every node agrees it will not be included.

> 1. 在收件人主链上以新的锚定区块解析收件人（§12.2）并执行 §14.4。收件人主链的 hub **MUST** 被接受（§13.8），否则客户端 **MUST NOT** 发送；
> 2. 解析发送者自己的端点；要求 `opened` 且 `holder` 等于所连接的钱包；要求 hub 被接受且处理器实现未变（§13.8）；
> 3. 若此前与该收件人交换过消息，比较其密钥、`keyIndex` 与持有人同记录；有任何差异则显示 `key-changed` 并要求确认。交换成功后记录之；
> 4. 若附带资产：每笔转账从持有人钱包直接发给收件人容器，并在等待上链之前**立即**在本地记录其哈希。已记录的转账 **MUST NOT** 再次发送；仅当所有节点一致认为交易已 revert 或已被取消（同 nonce 的另一笔交易上链）时才移除。钱包加速时，替换交易的哈希覆盖原记录。已记录的转账随下一条发给同一收件人的消息发出，且 **SHOULD** 在一小时内发出（§19 `stale`）；
> 5. 以 `to` = 收件人端点 ID、`from` = 发送者端点 ID、以及传给 `send` 的 `ref`，构造内容（§16）与载荷（§15）；
> 6. 签名前一刻重读收件人的 `keyFor`；若 `version` 变化，回到第 1 步；
> 7. 由持有人钱包在发送者主链上调用 `send(发送者处理器合约, 发送者 #ID, 收件人端点 ID, ref, payload)`；无论收件人在哪条链，消息都写入该链的 hub。客户端 **SHOULD** 先请钱包切换到该链，且 **MUST NOT** 在其他任何链提交交易；
> 8. 若结果未知（超时、钱包错误），记录交易哈希，并 **MUST NOT** 允许同一容器和钱包再次发送，直到交易被确认或所有节点一致认为它不会被收录。

## 21. Change rules 变更规则

This section answers: if I build on TAP-10, what will change, what will not, and how will I find out.

> 本节回答：如果我基于 TAP-10 开发，什么会变、什么不会变、我如何得知。

**Never changes.** Changing any of these would make a different standard:

> **永不改变。** 改变其中任何一项都等于另一个标准：

1. The on-chain names of §3.1, including the `.tape` suffix, and the rule that the URL host is the complete on-chain name (§3.2);
2. The processor number (the index in `factory.cpuAt`, from 0, append-only) and the #ID (the circuit's token ID);
3. The bitmap bits and area codes of §2.1; new chains are only appended;
4. The derivation of a container from a processor contract and #ID; a client never accepts a container someone reports (§4);
5. The verification rule of §7.1: a length or SHA-256 mismatch means the file is not displayed;
6. Agreement (§5.2): disagreement means rejection, never a majority vote;
7. The names and meanings of status codes (§4.4, §6.4, §18.6, §19); codes are only ever added;
8. For payload format `0x02`: the endpoint ID of §12.1; the text, labels and steps of §14.2; the payload layout, labels and steps of §15; the message ID of §17; the hub's write interface, events, storage layout and authorization rule (§13). Anything else that must differ gets a new format version, suite or hub, and clients keep reading the old ones.

> 1. §3.1 的链上名字（含 `.tape` 后缀），以及 URL 主机为完整链上名字的规则（§3.2）；
> 2. 处理器编号（`factory.cpuAt` 中的索引，从 0 起、只增）与 #ID（电路 token ID）；
> 3. §2.1 的位图位与区号；新链只追加；
> 4. 由处理器合约与 #ID 推导容器的规则；客户端绝不接受任何人报告的容器（§4）；
> 5. §7.1 的校验规则：长度或 SHA-256 不匹配即不展示文件；
> 6. 一致性（§5.2）：不一致即拒绝，绝不多数投票；
> 7. 状态码的名字与含义（§4.4、§6.4、§18.6、§19）；状态码只增；
> 8. 对载荷格式 `0x02`：§12.1 的端点 ID；§14.2 的文本、标签与步骤；§15 的载荷布局、标签与步骤；§17 的消息 ID；hub 的写接口、事件、存储布局与授权规则（§13）。其他必须不同的内容一律启用新的格式版本、套件或 hub，客户端继续读取旧的。

**What changes, and how:**

> **会变的内容与方式：**

| What | Who changes it | How it is announced | What clients do |
|---|---|---|---|
| Accepted implementations (Deployments) | The contract owner upgrades; the TAP editors merge the new list into this TAP | A pull request to this TAP and a release of each reference implementation, stating old and new addresses and where the review is | Update. A client that has not updated returns `store-changed` or `hub-changed` for a new implementation (fail-closed); this is by design |
| A new chain | The same, plus a new row in §2.1 | The same | Update to use it |
| Default node lists | Each implementation | Its release notes | Optional; users can use their own nodes |
| The payment fee (`monthlyFee`) | The contract owner | The on-chain `FeeChanged` event | Nothing; clients read it from the chain |
| Input forms (§3.4), shell requirements (§8), caching (§11) | This TAP | A new version | A new version may only loosen input forms and tighten security requirements |
| A new site store version | The contract owner and this TAP | A new version; old store addresses stay listed | Look up in order, first hit wins (§6.1) |

> | 内容 | 谁改 | 如何公布 | 客户端做什么 |
> |---|---|---|---|
> | 受接受的实现（Deployments） | 合约所有者升级；TAP 编辑者把新列表合入本 TAP | 对本 TAP 的 pull request 与各参考实现的发布，说明新旧地址及评审所在 | 更新。未更新的客户端对新实现返回 `store-changed` 或 `hub-changed`（fail-closed）；这是设计使然 |
> | 新链 | 同上，外加 §2.1 新行 | 同上 | 更新以使用 |
> | 默认节点列表 | 各实现 | 其发布说明 | 可选；用户可用自己的节点 |
> | 支付费用（`monthlyFee`） | 合约所有者 | 链上 `FeeChanged` 事件 | 无需动作；客户端从链上读取 |
> | 输入形式（§3.4）、外壳要求（§8）、缓存（§11） | 本 TAP | 新版本 | 新版本只能放宽输入形式、收紧安全要求 |
> | 新站点存储版本 | 合约所有者与本 TAP | 新版本；旧存储地址保留在列表中 | 按序查找，先中先用（§6.1） |

Versions follow TAP-01 §6.3. Contract addresses are not tied to versions of this TAP.

> 版本号遵循 TAP-01 §6.3。合约地址与本 TAP 的版本号不绑定。

## Rationale 设计理由

- **One TAP for both layers.** A name must mean the same container whether a user opens its site or writes to it. The reference implementations already share one identity core (`kernel/src/identity.js`) for this reason; one text keeps the rules from drifting apart. The messaging layer keeps the number TAP-10 because the labels `TAP-10/key/v2`, `TAP-10/wrap/v2`, `TAP-10/commit/v2`, `TAP-10/X/v2` and `TAP-10/msg/v2` are inside deployed key derivation, encryption and message IDs.
- **Processor numbers and area codes in names.** #IDs repeat across processors and processor numbers repeat across chains. Names use numbers rather than processor names (not unique) or addresses (long, error-prone). BNB Smart Chain keeps names without an area code so that every existing name stays valid and each of its containers keeps exactly one name.
- **The key text keeps names without area codes** (§14.2). The text is part of key derivation; adding an area code would change every key already derived on Base and X Layer. The `Chain ID` line, the container resource and the endpoint ID in the derivation already identify the container exactly.
- **No majority vote.** A vote lets a majority of colluding or misconfigured nodes win silently. Rejecting on any disagreement turns such an attack into unavailability, which users notice, and counting operators instead of URLs stops one operator from counting several times.
- **Freshness by block lag, not by clock.** A clock check fails on devices with a wrong clock and cannot be fixed by the user in the moment; a block-lag check compares only numbers reported by the nodes. What it cannot detect is discussed under Security Considerations.
- **Pinned implementations, fail-closed.** The site and hub contracts are upgradeable until sealed. Pinning the accepted implementations in the client means an upgrade takes effect only after the new code is reviewed and the list is updated in public.
- **Off-chain data allowed, off-chain code not** (§8.5). SPEC.md v0.2 blocked all off-chain requests in preview mode. Sites that connect wallets through relays, stream video or call public APIs cannot work that way, so the reference shells changed on 2026-09-19 (TapeKit `489956e`) to allow off-chain data while recording it, and to keep code on chain. The "100% on-chain" indication (§9) keeps the difference visible.
- **Public messages to any chain** (§14.4). An endpoint without a key has no bitmap saying which chains it reads; the reference client reads every active chain, so allowing public messages from any chain matches what recipients actually see.
- **Deployments in the TAP.** Clients must pin addresses and implementations; putting them in the TAP gives every implementation the same list and a public history of changes.

> - **两层合一篇 TAP。** 无论用户打开站点还是写信，同一个名字必须指同一个容器。参考实现因此已共用一个身份核心（`kernel/src/identity.js`）；一份文本可防止两套规则漂移。消息层保留 TAP-10 编号，是因为 `TAP-10/key/v2`、`TAP-10/wrap/v2`、`TAP-10/commit/v2`、`TAP-10/X/v2`、`TAP-10/msg/v2` 这些标签已嵌入已部署的密钥推导、加密与消息 ID 之中。
> - **名字中的处理器编号与区号。** #ID 跨处理器重复，处理器编号跨链重复。名字用数字而不用处理器名（不唯一）或地址（长、易错）。BNB Smart Chain 名字不带区号，使既有名字全部保持有效，其每个容器恰好一个名字。
> - **密钥文本中的名字不带区号**（§14.2）。文本参与密钥推导；加区号会改变 Base 与 X Layer 上已推导的全部密钥。`Chain ID` 行、容器资源与推导中的端点 ID 已精确标识容器。
> - **不搞多数投票。** 投票会让串通或配置错误的多数节点静默获胜。任何不一致即拒绝，把这类攻击变成用户能察觉的不可用；按运营方而非 URL 计数，防止一个运营方重复计票。
> - **以区块滞后而非时钟保证新鲜度。** 时钟检查在时钟错误的设备上失败，用户当场无法修复；区块滞后检查只比较节点报告的数字。它检测不到的情况见 Security Considerations。
> - **锚定实现、fail-closed。** 站点与 hub 合约在封印前可升级。客户端锚定受接受的实现，意味着升级只有在新代码经评审、列表公开更新之后才生效。
> - **允许链下数据、不允许链下代码**（§8.5）。SPEC.md v0.2 在预览模式屏蔽一切链下请求。通过中继连钱包、看视频、调公共 API 的站点无法那样工作，因此参考外壳在 2026-09-19（TapeKit `489956e`）改为允许链下数据并记录之，代码仍只来自链上。"100% 链上"指示（§9）保持这一差异可见。
> - **公开消息可来自任何链**（§14.4）。无密钥的端点没有位图说明读哪些链；参考客户端读取每条活跃链，因此允许任何链发来公开消息与收件人实际所见一致。
> - **Deployments 写进 TAP。** 客户端必须锚定地址与实现；写进 TAP 使每个实现拿到同一份列表，并留下公开的变更历史。

## Backwards Compatibility 向后兼容

This TAP replaces two documents. Both were drafts.

> 本 TAP 取代两份文档。二者均为草案。

**From tape:// specification v0.2** (TapeKit `SPEC.md`, 2026-09-13; BNB Smart Chain only):

> **相对 tape:// 规范 v0.2**（TapeKit `SPEC.md`，2026-09-13；仅 BNB Smart Chain）：

- Names on Base and X Layer carry an area code (§3.1); names on BNB Smart Chain are unchanged;
- Input without chain information is resolved on every active chain, with the new outcome `ambiguous` (§4.1);
- Pinning counts operators, and a stale pinned block is rejected (§5.3);
- Off-chain data may be allowed and recorded instead of blocked; scripts must still come from the chain (§8.5). A gateway no longer claims "100% on-chain" (§9);
- Cached files are re-hashed before use, and resolution results are no longer stored where site code can write (§8.3, §11). v0.2 said cached files need not be verified again;
- Gateways no longer let users set nodes on the status page, because site code could change those settings (§5.1, §8.3);
- The test vector for `4246.0.tape` changed because the site owner updated the file (Test Cases).

> - Base 与 X Layer 的名字带区号（§3.1）；BNB Smart Chain 名字不变；
> - 不带链信息的输入在每条活跃链上解析，新增结果 `ambiguous`（§4.1）；
> - 锚定按运营方计数，锚定区块过期即拒绝（§5.3）；
> - 链下数据可允许并记录而非屏蔽；脚本仍须来自链上（§8.5）。网关不再声称"100% 链上"（§9）；
> - 缓存文件使用前重算哈希，解析结果不再存到站点代码可写之处（§8.3、§11）。v0.2 曾说缓存文件无需再次校验；
> - 网关不再让用户在状态页设置节点，因为站点代码可能改动这些设置（§5.1、§8.3）；
> - `4246.0.tape` 的测试向量改变，因站点所有者更新了文件（见 Test Cases）。

Clients built for v0.2 resolve BNB Smart Chain names exactly as before. They reject names with an area code as unknown input.

> 为 v0.2 构建的客户端解析 BNB Smart Chain 名字与从前完全一致。它们把带区号的名字当作未知输入拒绝。

**From TAP-10 v1.0** (TapeKit `9a7d25a`, 2026-09-18, withdrawn the same day):

> **相对 TAP-10 v1.0**（TapeKit `9a7d25a`，2026-09-18，同日撤回）：

- Base and X Layer are active; names use area codes instead of the v1.0 suffix form (`#15324@30.base`);
- Finality uses each chain's finality tag and counts operators; freshness uses block lag and `clock-skew` is no longer produced;
- A public message to an endpoint without a usable key may come from any active chain; clients should read their inbox on every active chain;
- The hub contracts, interface, storage, key derivation, payload format `0x02`, content, message IDs and attachment verification are unchanged, so every message and key written under v1.0 remains valid.

> - Base 与 X Layer 已激活；名字用区号取代 v1.0 的后缀形式（`#15324@30.base`）；
> - 最终性用各链最终性标签并按运营方计数；新鲜度用区块滞后，不再产生 `clock-skew`；
> - 发给无可用密钥端点的公开消息可来自任何活跃链；客户端应在每条活跃链上读收件箱；
> - hub 合约、接口、存储、密钥推导、载荷格式 `0x02`、内容、消息 ID 与附件核验均未变，v1.0 下写入的每条消息与密钥仍然有效。

Appendix C lists the changes in detail.

> 详细变更见附录 C。

## Test Cases 测试用例

### Access layer 访问层

Resolved with the reference kernel at TapeKit `f1831a4` against mainnet, read-only, on 2026-09-27 between 19:30 and 19:35 UTC (BNB Smart Chain blocks 124389066–124389111, Base 51874039–51874048, X Layer 71768388–71768407). Every implementation **MUST** give the same results at those blocks. Results that depend on later chain state (payment expiry, file updates) are marked.

> 由参考内核在 TapeKit `f1831a4`、2026-09-27 19:30–19:35 UTC 以只读方式对主网解析（BNB Smart Chain 区块 124389066–124389111，Base 51874039–51874048，X Layer 71768388–71768407）。每个实现在这些区块上 **MUST** 给出相同结果。依赖其后链上状态的结果（付费到期、文件更新）已作标注。

| Input | Expected |
|---|---|
| `4246.0.tape`, `4246.0`, `#4246@0`, `tape://4246.0/`, `0x50A994E71615474b55559fF4F500928fbc339DD9#4246` | BNB Smart Chain, processor 0 (`Genesis CPU`, `0x50A994E71615474b55559fF4F500928fbc339DD9`), #4246, container `0x86DDaEF00401E3F10418398D67D7189fc458eA95`, opened. `ok`, paid through the container, until 2026-10-08T14:34:51Z |
| `0x86DDaEF00401E3F10418398D67D7189fc458eA95` | Reverse-resolves to `4246.0.tape` |
| File list of `4246.0.tape` | Only `index.html`; fallback `index.html` |
| `index.html` of `4246.0.tape` | 19,770 bytes, SHA-256 `0x275c896aa347670b19e8ed11256165dbabadb0f9e3c947370b591130acb507b8`, updated 2026-09-21T09:00:31Z; `ok` |
| `tape://4246.0.tape/some/route` | Lands on `index.html` (§7.2 step 4c) |
| `tape://4246.0.tape/missing.png` | Not found (has an extension) |
| `1.3.1`, `#1@3.1`, `0x4591b393399452eA24ECB10424CdBA194F1c4E64` | Base, processor 1 (`0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b`), #1, container `0x4591b393399452eA24ECB10424CdBA194F1c4E64`, opened, `unpaid` |
| `1.3.5` | Base, processor 5, #1, container `0xa1a56711bE1B3DdfbB5384C025a17C435B8DFff7`, `not-opened` |
| `#1@2.1` | X Layer, processor 1 (`0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b`), #1, container `0x374fa57399f356030847Eb0c56851bE9a1194E5D`, `not-opened` |
| `0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b#1` | `ambiguous` (the processor exists on Base and X Layer) |
| `1.2.344` | `no-such-cpu` on X Layer |
| `1.999999` | `no-such-cpu` |
| `999999999.0` | `no-such-token` |
| `0x000000000000000000000000000000000000dEaD` | `not-tapeout` |
| `04246.0`, `0.0.tape`, `4246`, `1.0.5`, `1.1.5`, `1.4.5` | Input error |
| Accepted implementations | Every site store and payment contract of §2.2 is accepted on all three chains |

> | 输入 | 预期 |
> |---|---|
> | `4246.0.tape`、`4246.0`、`#4246@0`、`tape://4246.0/`、`0x50A994E71615474b55559fF4F500928fbc339DD9#4246` | BNB Smart Chain，0 号处理器（`Genesis CPU`，`0x50A994E71615474b55559fF4F500928fbc339DD9`），#4246，容器 `0x86DDaEF00401E3F10418398D67D7189fc458eA95`，已开启。`ok`，经容器付费至 2026-10-08T14:34:51Z |
> | `0x86DDaEF00401E3F10418398D67D7189fc458eA95` | 反向解析为 `4246.0.tape` |
> | `4246.0.tape` 的文件列表 | 仅 `index.html`；fallback 为 `index.html` |
> | `4246.0.tape` 的 `index.html` | 19,770 字节，SHA-256 `0x275c896aa347670b19e8ed11256165dbabadb0f9e3c947370b591130acb507b8`，更新于 2026-09-21T09:00:31Z；`ok` |
> | `tape://4246.0.tape/some/route` | 落到 `index.html`（§7.2 第 4c 步） |
> | `tape://4246.0.tape/missing.png` | 未找到（有扩展名） |
> | `1.3.1`、`#1@3.1`、`0x4591b393399452eA24ECB10424CdBA194F1c4E64` | Base，1 号处理器（`0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b`），#1，容器 `0x4591b393399452eA24ECB10424CdBA194F1c4E64`，已开启，`unpaid` |
> | `1.3.5` | Base，5 号处理器，#1，容器 `0xa1a56711bE1B3DdfbB5384C025a17C435B8DFff7`，`not-opened` |
> | `#1@2.1` | X Layer，1 号处理器（`0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b`），#1，容器 `0x374fa57399f356030847Eb0c56851bE9a1194E5D`，`not-opened` |
> | `0x0565EA48CA41Ae559d8d491dbb0a9ec945DB551b#1` | `ambiguous`（该处理器在 Base 与 X Layer 上都存在） |
> | `1.2.344` | X Layer 上 `no-such-cpu` |
> | `1.999999` | `no-such-cpu` |
> | `999999999.0` | `no-such-token` |
> | `0x000000000000000000000000000000000000dEaD` | `not-tapeout` |
> | `04246.0`、`0.0.tape`、`4246`、`1.0.5`、`1.1.5`、`1.4.5` | 输入错误 |
> | 受接受的实现 | 三条链上 §2.2 的每个站点存储与支付合约均被接受 |

`kernel/test/unit.test.mjs` in TapeKit covers the name, URL, host-label and path rules offline, including every input form of §3.4 with area codes; `kernel/test/mainnet.test.mjs` covers the BNB Smart Chain cases above (its file vector is the older 756-byte `index.html` of 2026-09-13 and has to be updated with this table).

> TapeKit 的 `kernel/test/unit.test.mjs` 离线覆盖名字、URL、主机标签与路径规则（含 §3.4 全部输入形式与区号）；`kernel/test/mainnet.test.mjs` 覆盖上述 BNB Smart Chain 用例（其文件向量还是 2026-09-13 的 756 字节旧 `index.html`，须随本表更新）。

### Messaging layer 消息层

`send/module/test/vectors.json` in TapeKit (unchanged from v1.0 to commit `f1831a4`) contains, and every implementation **MUST** reproduce:

> TapeKit 的 `send/module/test/vectors.json`（自 v1.0 至 `f1831a4` 未变）包含以下内容，每个实现 **MUST** 复现：

1. §14.2 for `#4246@0`, container `0x86DDaEF00401E3F10418398D67D7189fc458eA95`, a fixed test wallet and a test hub, with `k = 0` and `k = 1`: the text, its bytes, length and SHA-256, the signed hash, the signature, normalized `r ‖ s`, the HKDF info, the seed and the public key;
2. §15.3 with fixed `e`, `N`, `K`, two recipient keys, `to`, `from`, `ref` and hub: `E`, `D`, `X`, `P`, per slot the shared secret, `kek`, fingerprint and wrapped key, `C` and the payload;
3. §15.2 for the same content;
4. §17 message IDs, including one for a chain other than 56;
5. §16 decoding cases (valid; duplicate member, plain and escaped; invalid UTF-8; byte order mark; unpaired surrogate in a value and in a member name; missing `v`; `v` as a string; future `v`; other `kind`; missing `body`; depth 32 and 33; surrounding whitespace; long `subject`);
6. §15.3 opening results, including an old version-1 payload (`unsupported`);
7. §14.4 rejected keys and §14.2 signature variants.

> 1. §14.2 对 `#4246@0`、容器 `0x86DDaEF00401E3F10418398D67D7189fc458eA95`、固定测试钱包与测试 hub，`k = 0` 与 `k = 1`：文本、其字节、长度与 SHA-256、签名哈希、签名、归一化 `r ‖ s`、HKDF info、种子与公钥；
> 2. §15.3 以固定 `e`、`N`、`K`、两个收件人密钥、`to`、`from`、`ref` 与 hub：`E`、`D`、`X`、`P`、每槽的共享密钥、`kek`、指纹与包裹密钥、`C` 与载荷；
> 3. 同一内容的 §15.2；
> 4. §17 消息 ID，含一条非 56 链的；
> 5. §16 解码用例（合法；重名成员——普通与转义；非法 UTF-8；字节顺序标记；值与成员名中的落单代理项；缺 `v`；`v` 为字符串；未来版本 `v`；其他 `kind`；缺 `body`；深度 32 与 33；首尾空白；长 `subject`）；
> 6. §15.3 开启结果，含旧版本 1 载荷（`unsupported`）；
> 7. §14.4 被拒密钥与 §14.2 签名变体。

`send/module/test/crypto.test.mjs` additionally covers attachment rules (§16.1) including image headers for PNG, WebP (VP8, VP8L, VP8X) and JPEG, animated and progressive rejection, and endpoint validation; since 2026-09-19 it also covers display labels with area codes, the chain an input belongs to, and per-chain client instances.

> `send/module/test/crypto.test.mjs` 另外覆盖附件规则（§16.1），含 PNG、WebP（VP8、VP8L、VP8X）与 JPEG 的图像头、动画与渐进式拒绝、端点校验；自 2026-09-19 起还覆盖带区号的展示标签、输入所属链、按链的客户端实例。

## Reference Implementation 参考实现

All in [TapeOutProtocol/TapeKit](https://github.com/TapeOutProtocol/TapeKit) at commit `f1831a44160e7a5a31385c05f1cdf64f25619516` (2026-09-20), MIT licensed. The later commit `da14c93` (2026-09-27) changes only a gateway end-to-end test.

> 全部位于 [TapeOutProtocol/TapeKit](https://github.com/TapeOutProtocol/TapeKit) 提交 `f1831a44160e7a5a31385c05f1cdf64f25619516`（2026-09-20），MIT 许可。其后提交 `da14c93`（2026-09-27）仅改动一个网关端到端测试。

| Component | Location | Covers |
|---|---|---|
| Chain parameters | `kernel/src/config.js` | Per chain: nodes and their operators, area code, finality tag, max pin lag, addresses and accepted implementations (§2, Deployments) |
| Identity core | `kernel/src/identity.js`, `kernel/src/name.js` | §3, §4; shared by both layers |
| Node client | `kernel/src/rpc.js` | §5: default and strict agreement, operator counting, pinned block and pin lag |
| Kernel | `kernel/` | §6, §7, §11: multi-chain routing, implementation pinning, activation, file verification, paths, caching |
| Web viewer | `viewer/` | Preview-mode shell (§8.1 opaque origin) |
| Browser extension | `extension/` | Address-bar keyword `tape`, sandboxed rendering |
| Service Worker gateway | `sw-gateway/` | §8.8, §9, §10 |
| Hub contracts | `send/contracts/` | §13: `DeWebHub`, `DeWebAdmin`, `DeWebProxy`, `DeWebBoot`; unit, fuzz, invariant, fork and pinned-address tests for all three chains |
| Messaging module | `send/module/` | §12, §14–§19: keys, payload, content and attachments, strict chain reads, finality; test vectors |
| Messaging client | `apps/tapesend/` | §18–§20: web, desktop (Electron) and mobile (Capacitor); reads the inbox on every active chain, switches the wallet to the sender's chain, blocks sending when a hub is not accepted |

> | 组件 | 位置 | 覆盖 |
> |---|---|---|
> | 链参数 | `kernel/src/config.js` | 每链的节点与运营方、区号、最终性标签、最大锚定滞后、地址与受接受实现（§2、Deployments） |
> | 身份核心 | `kernel/src/identity.js`、`kernel/src/name.js` | §3、§4；两层共用 |
> | 节点客户端 | `kernel/src/rpc.js` | §5：默认与严格一致性、运营方计数、锚定区块与锚定滞后 |
> | 内核 | `kernel/` | §6、§7、§11：多链路由、实现锚定、激活、文件校验、路径、缓存 |
> | 网页查看器 | `viewer/` | 预览模式外壳（§8.1 不透明源） |
> | 浏览器扩展 | `extension/` | 地址栏关键词 `tape`、沙盒渲染 |
> | Service Worker 网关 | `sw-gateway/` | §8.8、§9、§10 |
> | Hub 合约 | `send/contracts/` | §13：`DeWebHub`、`DeWebAdmin`、`DeWebProxy`、`DeWebBoot`；三链的单元、模糊、不变量、分叉与锚定地址测试 |
> | 消息模块 | `send/module/` | §12、§14–§19：密钥、载荷、内容与附件、严格链读取、最终性；测试向量 |
> | 消息客户端 | `apps/tapesend/` | §18–§20：Web、桌面（Electron）与移动（Capacitor）；读取每条活跃链的收件箱、把钱包切到发送者链、hub 不受接受时阻止发送 |

Known gaps between this text and the reference implementation at that commit:

> 该提交下本文与参考实现之间的已知差距：

- `chainIdOfInput` in `send/module/src/chain.js` resolves input without chain information on BNB Smart Chain only; §4.1 requires every active chain;
- The tape:// kernel does not make the `eth_chainId` check that §5.4 recommends for shells;
- `send/README.md` still describes Base and X Layer as planned;
- The test vectors do not yet include a Base or X Layer container for §14.2, and `kernel/test/mainnet.test.mjs` still expects the 756-byte `index.html`.

> - `send/module/src/chain.js` 的 `chainIdOfInput` 只在 BNB Smart Chain 上解析无链信息的输入；§4.1 要求每条活跃链；
> - tape:// 内核未做 §5.4 建议外壳执行的 `eth_chainId` 检查；
> - `send/README.md` 仍把 Base 与 X Layer 描述为计划中；
> - 测试向量尚未包含 §14.2 的 Base 或 X Layer 容器，`kernel/test/mainnet.test.mjs` 仍期望 756 字节的 `index.html`。

## Deployments 部署

Read back on mainnet on 2026-09-27 at 19:34 UTC, read-only, from two operators per chain at one pinned block: BNB Smart Chain block 124389612, Base block 51874173, X Layer block 71768710. Every value below matched on both operators, and no hub or factory was sealed. Anyone can repeat the check with `eth_getCode`, `eth_getStorageAt` and `eth_call` (the ERC-1967 implementation slot is `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc`), or recompute the hub addresses from source (§13.2).

> 于 2026-09-27 19:34 UTC 以只读方式在主网读回：每链两个运营方、同一锚定区块——BNB Smart Chain 区块 124389612、Base 区块 51874173、X Layer 区块 71768710。下列每个值在两个运营方处一致；无任何 hub 或工厂被封印。任何人可用 `eth_getCode`、`eth_getStorageAt`、`eth_call`（ERC-1967 实现槽为 `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc`）重复检查，或按 §13.2 从源码重算 hub 地址。

### TapeOut and site contracts TapeOut 与站点合约

> （下表为地址与代码哈希，语言中立，保留原文不译。）

| Contract | BNB Smart Chain (56) | Base (8453) and X Layer (196) |
|---|---|---|
| Processor factory (UUPS proxy) | `0x68224F668083c29e9800Be2a646d42d18cedF7e2` | `0x1f09DAeFA827f02CBb40967cc91b259763760761` |
| Factory implementation (seal constant, §13.8) | `0xa68cCF4931d98ad0A4BE15eE40542eDc0DEc6422` | `0x74956236Ab64eD143933040B4137E8A352e4d17b` |
| Circuit beacon | `0xf8D6d8EB894d6971c8976Ad8b4971cbEFE028156` | `0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C` |
| Circuit implementation | `0x8E1D125Def6d3826C278299273a0760D47626068` | `0x977f217887E085D298Cb3819cDAD5A0ee35F29B2` |
| Processor proxy code hash | `0xd8c4b0216e0aadd615fbd134465b6af060a11769edc7c844d8f14d1b8a783992` | `0x57aa306fd0be97087da3534e03398f5ff4efd533b5be4e45a405ce86fa6717d5` |
| Container opener | `0x021745DE2f42A7839d96f2d3634d0294487D81F1` | `0x536adD8F30f03b69f6fbF29d425A816A0dC50106` |
| ERC-6551 registry | `0x000000006551c19487814612e58FE06813775758` | the same |
| Container implementation | `0xAf4E78a2257C9c5480c2F8310E3b00437260751d` | `0xAC4F791353eE9F06e2C50Ae4C34680D28Ea52a57` |
| Container payments table | `0xc0C643eb9820eF208Ea38bb2c8E8377047D9fa4c` | `0x13b8AFa4Fd1b29B09D23A57A75ba8D3078d44858` |
| Site store `SiteRegistry` (UUPS proxy) | `0xd006ffdd5Ae313B17729621A00999cD3C71CE5e6` | `0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6` |
| Accepted site store implementations | `0x1d279D138A4D803378a7d4557c056f1beD53c261` | `0xa85c4143d1D4A77f54b8e4ecC9E6D1418Afea45f` |
| Payment contract `DomainBinding` (UUPS proxy) | `0x861EE183de2BBE4a6ecf9D15812C123b566a3DB7` | `0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9` |
| Accepted payment contract implementations | `0xaa226181a6588d3f9AC0035e5f3dBaF311039bCE` (current since 2026-09-13), `0x4E8684EaEA48b524245B2191DeE451eAa1c1cA94` (previous, kept for rollback) | `0x5eBF29b80789e548907C707530C3C7607C4347Df` |

（合约名对照：Processor factory 处理器工厂；Factory implementation 工厂实现（封印常量）；Circuit beacon 电路信标；Circuit implementation 电路实现；Processor proxy code hash 处理器代理代码哈希；Container opener 容器开启器；ERC-6551 registry ERC-6551 注册表；Container implementation 容器实现；Container payments table 容器付费表；Site store 站点存储 `SiteRegistry`；Accepted site store implementations 受接受的站点存储实现；Payment contract 支付合约 `DomainBinding`；Accepted payment contract implementations 受接受的支付合约实现。）

The TapeOut and site contracts on Base and X Layer were deployed by the same deployer in the same order, so their addresses are equal on both chains; the constructor arguments and the fee constants differ. Their processor code hash differs from BNB Smart Chain's because the Layer 2 factory was compiled separately.

> Base 与 X Layer 上的 TapeOut 与站点合约由同一部署者按同一顺序部署，因此两条链上地址相同；构造参数与费用常量不同。其处理器代码哈希与 BNB Smart Chain 不同，因为 Layer 2 工厂是单独编译的。

### DeWEB hub DeWEB hub

> （下表为地址，语言中立，保留原文；条目含义：hub 代理地址（每链相同）、引导实现（每链相同）、所有者（封印前，每链相同）。）

| Item | Value |
|---|---|
| Hub (proxy), every chain | `0xe61A9C7213a6Aa616C246a2B569e555B417b25ee` |
| Boot implementation, every chain | `0xC0D28CA8689248B0bed26cC0aa328CF16Aa4401e` |
| Owner, every chain (until sealed) | `0x571d447f4f24688eC35Ccf07f1D6993655F6aF15` |

Hub implementations (a client accepts only the current one on each chain, §13.8):

> Hub 实现（客户端每链只接受当前实现，§13.8）：

| Chain | Version | Address | State |
|---|---|---|---|
| BNB Smart Chain | v3 | `0x80aFE7B77F2dFD08e9feab7675780baC34a7EE85` | **Current**, since block 122623031 (2026-09-18) |
| BNB Smart Chain | v2 | `0x7dF03218910E0F37FC3A8DA8792831ab7580340F` | Replaced; not accepted (it allowed an upgrade to a proxy still in its boot phase) |
| BNB Smart Chain | v1 | `0xf5f18e3fe811b9b382C90539d14440654E789d92` | Replaced the same day; not accepted |
| Base | v3 | `0x38A2d320b8984Bbac9b0a2691B6c0FD829A23867` | **Current**, since 2026-09-19 |
| X Layer | v3 | `0xdCC57797089eBD9f26e686379A4323f353a3F9C6` | **Current**, since 2026-09-19 |

> | 链 | 版本 | 地址 | 状态 |
> |---|---|---|---|
> | BNB Smart Chain | v3 | `0x80aFE7B77F2dFD08e9feab7675780baC34a7EE85` | **当前**，自区块 122623031（2026-09-18） |
> | BNB Smart Chain | v2 | `0x7dF03218910E0F37FC3A8DA8792831ab7580340F` | 已替换；不受接受（它允许升级到仍处引导期的代理） |
> | BNB Smart Chain | v1 | `0xf5f18e3fe811b9b382C90539d14440654E789d92` | 同日替换；不受接受 |
> | Base | v3 | `0x38A2d320b8984Bbac9b0a2691B6c0FD829A23867` | **当前**，自 2026-09-19 |
> | X Layer | v3 | `0xdCC57797089eBD9f26e686379A4323f353a3F9C6` | **当前**，自 2026-09-19 |

Their immutable constructor arguments are the chain's own values from the table above: `expectedChainId` (56, 8453 or 196), `registry` (the ERC-6551 registry), `accountImplementation` (the container implementation), `factory`, `payments` (the container payments table), `circuitBeacon`, `circuitImplementation` and `circuitCodehash` (the processor proxy code hash).

> 其不可变构造参数即上表该链自身的值：`expectedChainId`（56、8453 或 196）、`registry`（ERC-6551 注册表）、`accountImplementation`（容器实现）、`factory`、`payments`（容器付费表）、`circuitBeacon`、`circuitImplementation` 与 `circuitCodehash`（处理器代理代码哈希）。

### Seal status 封印状态

As of the reads above: the hub is **not sealed** on any chain (`isSealed()` 0, owner as listed), and the processor factory is **not sealed** on any chain (`isSealed()` 0). The factory implementation, the beacon's owner (the factory) and the beacon's implementation match the seal constants on every chain. The site store and the payment contract are upgradeable proxies. Until every contract this TAP depends on is sealed or no longer upgradeable, TAP-10 cannot become Final (TAP-01 §5.1), and the trust described under Security Considerations applies.

> 截至上述读取：hub 在任何链上都**未封印**（`isSealed()` 为 0，owner 如表所列）；处理器工厂在任何链上都**未封印**（`isSealed()` 为 0）。工厂实现、信标 owner（工厂）与信标实现在每条链上都与封印常量一致。站点存储与支付合约是可升级代理。在本 TAP 依赖的每个合约被封印或不再可升级之前，TAP-10 无法成为 Final（TAP-01 §5.1），Security Considerations 所述的信任模型适用。

## Security Considerations 安全考量

### Both layers 两层共用

- **Colluding nodes.** Agreement defeats a single lying node, not all configured operators lying together. Clients seeking stronger guarantees **SHOULD** support self-hosted nodes, or verify state proofs against block headers with `eth_getProof`;
- **Few operators.** Agreement is only as independent as the configured operators. The reference client's default nodes for X Layer belong to two operators, one of which (OKX) also runs the X Layer sequencer; there, strict agreement requires both, and either one can make reads `unavailable`. Users can add their own nodes;
- **Freshness without a clock.** The pin-lag check (§5.3) works on devices with a wrong clock, but it cannot notice when every configured operator is behind at the same time; like agreement, it assumes the configured operators are not all wrong together;
- **Upgradeable contracts.** Until sealed, the owners of the site store, the payment contract, the processor factory and the hub can change what those contracts do. Pinned implementations (§6.1, §13.8) make a lasting change visible and fail-closed, but an upgrade can rewrite storage within one transaction and restore an accepted implementation (§13.8);
- **Look-alike names and endpoints.** Names are digits only, but `4246.0` and `4264.0`, or two area codes, are easy to confuse. Clients **MUST** always show the complete name, including the area code, and **SHOULD** show the processor name and the holder.

> - **串通节点。** 一致性能击败单个说谎节点，不能击败所有已配置运营方一起说谎。追求更强保证的客户端 **SHOULD** 支持自建节点，或用 `eth_getProof` 对照区块头验证状态证明；
> - **运营方过少。** 一致性的独立程度取决于所配置的运营方。参考客户端在 X Layer 的默认节点分属两个运营方，其中之一（OKX）同时运行 X Layer 排序器；在那里严格一致性需要两者，任一方都能使读取 `unavailable`。用户可添加自己的节点；
> - **无时钟的新鲜度。** 锚定滞后检查（§5.3）在时钟错误的设备上也能工作，但无法察觉所有已配置运营方同时落后；与一致性一样，它假设已配置运营方不会全部同时出错；
> - **可升级合约。** 封印之前，站点存储、支付合约、处理器工厂与 hub 的所有者都能改变这些合约的行为。锚定实现（§6.1、§13.8）使持久变更可见且 fail-closed，但升级可以在一笔交易内改写存储并恢复受接受的实现（§13.8）；
> - **形近名字与端点。** 名字全为数字，但 `4246.0` 与 `4264.0`、或两个区号，容易混淆。客户端 **MUST** 始终展示完整名字（含区号），并 **SHOULD** 展示处理器名字与持有人。

### Access layer 访问层

- **A malicious site owner.** "Verified" means only that the bytes match the chain, not that the site is trustworthy. That is why the name must always be visible (§8.7) and wallet requests must show it (§8.4);
- **Off-chain data.** A shell that allows off-chain data (§8.5) lets a site send whatever it learns to any server, and load content that is not on chain and not verified. Scripts stay on chain, and recording makes the traffic visible, but a shell that allows off-chain data cannot promise privacy from the site;
- **Site code on the gateway's origin.** Under a Service Worker gateway, site code shares an origin with the gateway's storage. §8.3 and §11 exist because site scripts were shown (audit, 2026-09-20) to plant cached bytes and resolution results that the gateway would otherwise have vouched for;
- **Listing freeze.** While a circuit is listed on the market its owner cannot change the site, so buyers get what they saw. Reading is unaffected;
- **The fee can be bypassed** (§6.3); state it plainly.

> - **恶意站点所有者。** "已验证"只意味着字节与链上一致，不代表站点可信。因此名字必须始终可见（§8.7），钱包请求必须展示它（§8.4）；
> - **链下数据。** 允许链下数据的外壳（§8.5）使站点能把学到的一切发给任何服务器，并加载不在链上、未经校验的内容。脚本仍在链上，记录使流量可见，但允许链下数据的外壳无法对站点承诺隐私；
> - **网关源上的站点代码。** 在 Service Worker 网关下，站点代码与网关存储共享源。§8.3 与 §11 的存在，是因为已证明（审计，2026-09-20）站点脚本可以植入缓存字节与解析结果，让网关替它们背书；
> - **挂单冻结。** 电路挂在市场期间其所有者无法更改站点，买家看到什么就得到什么。读取不受影响；
> - **费用可以被绕过**（§6.3）；请直说。

### Messaging layer 消息层

- **Metadata is public and permanent.** Who wrote to whom, when, how much, and which chains are used are visible to everyone. Only sealed content is protected; lengths are not padded; slot fingerprints reveal which key a message was sealed to;
- **No forward secrecy.** Whoever later obtains a private key, or the signature it came from, can open every message sealed to it;
- **The signature is the key.** Anyone holding the §14.2 signature holds the key. Shells that inject a wallet refuse to produce it (§8.4). The official client **MUST NOT** be served from a domain that serves user sites;
- **Hub owner until sealed.** The owner can replace the implementation and, within one upgrade transaction, rewrite key records or inbox entries and restore an accepted implementation (§13.8). Checking the implementation address alone cannot prove storage was untouched. Seal as early as the protocol allows, after the factory;
- **Factory until sealed.** Whoever controls the factory can temporarily replace the processor implementation, write as any container and revoke keys without a trace the hub can see. State planted before the factory seal can still move circuits later, as ordinary transfers;
- **Approved contracts.** A contract approved for a circuit NFT can write as its container within one transaction and revoke its key (§13.4). Clients flag such messages (§18.5). Holders **SHOULD** approve only single tokens and revoke approvals after use;
- **Flooding.** Anyone with an opened container can append to any inbox, and entries are never removed; a message costs its sender only gas. Clients rely on stranger limits and muting (§18.4); a full scan of a flooded inbox costs one `eth_call` per 200 entries;
- **Layer 2 finality.** On Base and X Layer a single sequencer produces the latest blocks, and they can still be rewritten until they are posted to Ethereum; this is why §17 uses `safe` there. Reads are pinned near the latest block for responsiveness (§5.3), so a message a client shows can still disappear, or move to another inbox index, before it is confirmed;
- **Strict reads.** Identity, keys, inbox entries, receipts and seal status use strict agreement, so forging them requires every answering node. A single node can only make reads `unavailable` or withhold a payload;
- **Asset claims.** An attachment proves a transfer, not intent. §19 binds it to the wallet that sent the message, in time and to the first message; it cannot prove what the payment was for, and it does not cover payments made by contract wallets;
- **Transfers of circuits.** A buyer inherits the container and its correspondents. §20 step 3 and §18.5 make the change visible; a message sealed just before a sale can still be readable by the seller;
- **Rendering and randomness.** Content is attacker-controlled (§16). Reusing `(kek, N)` or `(K, N)` breaks confidentiality.

> - **元数据公开且永久。** 谁在何时给谁写了什么、金额多少、用了哪些链，人人可见。只有密封的内容受保护；长度未做填充；槽指纹会暴露消息密封给了哪个密钥；
> - **无前向保密。** 日后获得私钥（或产生它的签名）的人，可以打开用它密封的所有消息；
> - **签名即密钥。** 持有 §14.2 签名即持有密钥。注入钱包的外壳拒绝产生该签名（§8.4）。官方客户端 **MUST NOT** 从任何同时提供用户站点的域名提供服务；
> - **封印前的 hub 所有者。** 所有者可替换实现，并在一笔升级交易内改写密钥记录或收件箱条目、再恢复受接受的实现（§13.8）。仅检查实现地址无法证明存储未被碰过。在协议允许时尽早封印——在工厂之后；
> - **封印前的工厂。** 控制工厂的人可临时替换处理器实现、以任何容器身份写入、吊销密钥，hub 完全无迹可查。工厂封印前植入的状态之后仍可作为普通转账移动电路；
> - **被授权的合约。** 被授权电路 NFT 的合约可在一笔交易内以容器身份写入并吊销其密钥（§13.4）。客户端会标记此类消息（§18.5）。持有人 **SHOULD** 只做单币授权并在用后撤销；
> - **灌水。** 任何有已开启容器的人都能向任何收件箱追加条目，且条目永不删除；发消息只花发送者的 gas。客户端依靠陌生人限制与静音（§18.4）；全量扫描被灌的收件箱每 200 条花一次 `eth_call`；
> - **Layer 2 最终性。** Base 与 X Layer 的最新区块由单一排序器产出，在被提交到 Ethereum 之前仍可改写；这就是 §17 在那里用 `safe` 的原因。读取为响应性锚定在最新区块附近（§5.3），因此客户端展示的消息在确认前仍可能消失或移到别的收件箱索引；
> - **严格读取。** 身份、密钥、收件箱条目、回执与封印状态都使用严格一致性，伪造它们需要每个应答节点参与。单个节点只能使读取 `unavailable` 或扣留载荷；
> - **资产声明。** 附件证明的是一笔转账，不是意图。§19 把它绑定到发消息的钱包、时间与首条消息；它无法证明付款目的，也不覆盖合约钱包的付款；
> - **电路转让。** 买家继承容器及其联系人。§20 第 3 步与 §18.5 使变化可见；恰在出售前密封的消息卖家可能仍能读；
> - **渲染与随机性。** 内容是攻击者可控的（§16）。重用 `(kek, N)` 或 `(K, N)` 会破坏机密性。

## Copyright 版权

Copyright and related rights waived via [CC0](../LICENSE).

> 版权及相关权利通过 [CC0](../LICENSE) 放弃。

## Appendix A. Access-layer contract interfaces 附录 A：访问层合约接口

A kernel needs only the read-only functions below. Addresses are under Deployments; the interfaces are the same on every chain. Selectors are the first 4 bytes of `keccak256(signature)`; the reference kernel lists them in `kernel/src/selectors.js`, and its unit tests recompute them.

> 内核只需要下列只读函数。地址见 Deployments；接口在每条链上相同。选择子为 `keccak256(签名)` 的前 4 字节；参考内核列于 `kernel/src/selectors.js`，其单元测试会重算。

**Processor factory:** `cpuCount() → uint256`; `cpuAt(uint256 i) → address` (reverts when `i ≥ cpuCount()`); `isCPU(address) → bool`.

> **处理器工厂：** `cpuCount() → uint256`；`cpuAt(uint256 i) → address`（`i ≥ cpuCount()` 时 revert）；`isCPU(address) → bool`。

**Container opener:** `accountOf(address circuits, uint256 tokenId) → address` (deterministic ERC-6551 address, valid before the container is deployed); `isOpened(address circuits, uint256 tokenId) → bool`.

> **容器开启器：** `accountOf(address circuits, uint256 tokenId) → address`（确定性 ERC-6551 地址，容器部署前即有效）；`isOpened(address circuits, uint256 tokenId) → bool`。

**Processor contract (ERC-721):** `ownerOf(uint256 tokenId) → address` (reverts when the #ID does not exist); `name() → string` (display only).

> **处理器合约（ERC-721）：** `ownerOf(uint256 tokenId) → address`（#ID 不存在时 revert）；`name() → string`（仅展示）。

**Container (ERC-6551 account):** `token() → (uint256 chainId, address tokenContract, uint256 tokenId)`; the result must be recomputed with `accountOf` and compared (§4.3).

> **容器（ERC-6551 账户）：** `token() → (uint256 chainId, address tokenContract, uint256 tokenId)`；结果必须用 `accountOf` 重算并比较（§4.3）。

**Site store `SiteRegistry`:**

> **站点存储 `SiteRegistry`：**

| Function | Returns | Notes |
|---|---|---|
| `fileInfo(address container, string path)` | `(uint32 size, string contentType, bytes32 sha256Hash, uint40 updatedAt, uint256 chunkCount)` | `chunkCount == 0`: no such file; all-zero `sha256Hash`: no hash declared |
| `read(address container, string path)` | `bytes` | Whole file; reverts `NoSuchFile()` if absent |
| `readRange(address container, string path, uint256 offset, uint256 len)` | `bytes` | Empty when `offset ≥ size`; `len` is clipped to the end of the file |
| `pathCount(address container)` | `uint256` | |
| `pathsRange(address container, uint256 from, uint256 n)` | `string[]` | Paged list |
| `paths(address container)` | `string[]` | All paths; avoid on large sites |
| `fallbackPath(address container)` | `string` | §7.2 step 4c |
| `isOpenedContainer(address container)` | `bool` | |
| `implementation()` | `address` | **Not** for pinning (§6.1) |

> | 函数 | 返回 | 说明 |
> |---|---|---|
> | `fileInfo(address container, string path)` | `(uint32 size, string contentType, bytes32 sha256Hash, uint40 updatedAt, uint256 chunkCount)` | `chunkCount == 0`：无此文件；`sha256Hash` 全零：未声明哈希 |
> | `read(address container, string path)` | `bytes` | 整个文件；不存在则 revert `NoSuchFile()` |
> | `readRange(address container, string path, uint256 offset, uint256 len)` | `bytes` | `offset ≥ size` 时为空；`len` 截到文件尾 |
> | `pathCount(address container)` | `uint256` | |
> | `pathsRange(address container, uint256 from, uint256 n)` | `string[]` | 分页列表 |
> | `paths(address container)` | `string[]` | 全部路径；大站点避免使用 |
> | `fallbackPath(address container)` | `string` | §7.2 第 4c 步 |
> | `isOpenedContainer(address container)` | `bool` | |
> | `implementation()` | `address` | **不**用于锚定（§6.1） |

Writes (for site owners; the holder, or an operator set with `setOperator`): `putFile(address container, string path, string contentType, bytes32 sha256Hash, bytes data)` writes the first chunk (at most 24,000 bytes) and replaces an existing file; `appendChunk(address container, string path, uint256 expectIndex, bytes data)` appends a chunk when `expectIndex` equals the current chunk count; `removeFile(address container, string path)`; `setFallback(address container, string path)`; `setOperator(address container, address op, uint256 ttl)`. A file has at most 350 chunks. Events: `FileSet(address indexed container, string path, uint32 size, bytes32 sha256Hash, string contentType)`, `FileRemoved(address indexed container, string path)`, `FallbackSet(address indexed container, string path)`, `OperatorSet(address indexed container, address operator, address setBy, uint40 until)`.

> 写操作（面向站点所有者；持有人，或经 `setOperator` 设置的操作者）：`putFile(address container, string path, string contentType, bytes32 sha256Hash, bytes data)` 写入第一个分块（至多 24,000 字节）并替换已有文件；`appendChunk(address container, string path, uint256 expectIndex, bytes data)` 在 `expectIndex` 等于当前分块数时追加分块；`removeFile(address container, string path)`；`setFallback(address container, string path)`；`setOperator(address container, address op, uint256 ttl)`。一个文件至多 350 个分块。事件：`FileSet(address indexed container, string path, uint32 size, bytes32 sha256Hash, string contentType)`、`FileRemoved(address indexed container, string path)`、`FallbackSet(address indexed container, string path)`、`OperatorSet(address indexed container, address operator, address setBy, uint40 until)`。

**Payment contract `DomainBinding`:**

> **支付合约 `DomainBinding`：**

| Function | Returns | Notes |
|---|---|---|
| `isLive(string name, address container)` | `bool` | This name for this container is paid and not expired |
| `paidUntil(bytes32 nameHash, address container)` | `uint40` | `nameHash = keccak256(name)` |
| `isContainerLive(address container)` | `bool` | Any name or domain of this container is paid and not expired; reverts on implementations that lack it |
| `containerPaidUntil(address container)` | `uint40` | |
| `monthlyFee()` | `uint256` | Fee per 30 days, in the chain's native coin (wei) |
| `bind(string name, address container, uint256 months)` payable | — | §6.3. Only the container's effective holder may call (holds the circuit NFT, container opened, not listed on the market); `months` 1–120, at most ten years ahead; non-refundable; the name must be lowercase and contain a dot. As described in the tape:// specification v0.2, Appendix B.6 |
| `syncContainer(string name, address container)` | — | Anyone; can only raise `containerPaidUntil` |
| `unbind(string name, address container)` | — | Stops this name; no refund; does not lower the container-level expiry |

> | 函数 | 返回 | 说明 |
> |---|---|---|
> | `isLive(string name, address container)` | `bool` | 此名字为此容器已付费且未过期 |
> | `paidUntil(bytes32 nameHash, address container)` | `uint40` | `nameHash = keccak256(name)` |
> | `isContainerLive(address container)` | `bool` | 此容器的任一名字或域名已付费且未过期；缺少此函数的实现会 revert |
> | `containerPaidUntil(address container)` | `uint40` | |
> | `monthlyFee()` | `uint256` | 每 30 天费用，以链原生币计（wei） |
> | `bind(string name, address container, uint256 months)` payable | — | §6.3。仅容器的有效持有人可调用（持有电路 NFT、容器已开启、未挂单）；`months` 1–120，最多预付十年；不退款；名字须为小写且含点。如 tape:// 规范 v0.2 附录 B.6 所述 |
> | `syncContainer(string name, address container)` | — | 任何人可调用；只能提高 `containerPaidUntil` |
> | `unbind(string name, address container)` | — | 停用此名字；不退款；不降低容器级到期时间 |

Events: `Bound(bytes32 indexed domainHash, string domain, address indexed container, uint40 paidUntil, uint256 paid)`, `ContainerPaid(address indexed container, uint40 paidUntil)`, `Unbound(bytes32 indexed domainHash, address indexed container)`, `FeeChanged(uint256 monthlyFee)`.

> 事件：`Bound(bytes32 indexed domainHash, string domain, address indexed container, uint40 paidUntil, uint256 paid)`、`ContainerPaid(address indexed container, uint40 paidUntil)`、`Unbound(bytes32 indexed domainHash, address indexed container)`、`FeeChanged(uint256 monthlyFee)`。

## Appendix B. Shell compliance checklist 附录 B：外壳合规清单

- [ ] Accepts the input forms of §3.4, including area codes, and displays the on-chain name
- [ ] Resolves input without chain information on every active chain and reports `ambiguous`
- [ ] Adopts reads only when two operators agree; any disagreement is rejected
- [ ] Pins all reads of one site open to one block and rejects a stale pinned block
- [ ] Pins the site contract implementations per chain; a mismatch is `store-changed`
- [ ] Verifies every file's length and SHA-256, including cached files
- [ ] Displays only sites in state `ok`
- [ ] One independent origin per site, or an opaque origin for preview; sites cannot be framed by other origins
- [ ] Site code never runs in a privileged context
- [ ] No wallet in preview mode; wallet requests show the on-chain name; the TapeSend key signature is refused
- [ ] Scripts only from the chain; off-chain requests recorded and listed; "100% on-chain" only when §9 holds
- [ ] Resolution results, blocklists and node settings are out of reach of site code
- [ ] Blocklist consulted on every resolution; reporting supported
- [ ] (Service Worker gateways) open-source bootstrap without external resources; script-free, frame-proof gateway pages that echo nothing; `/sw.js` and `/.tape/` reserved; domain on the Public Suffix List

> - [ ] 接受 §3.4 的输入形式（含区号），并展示链上名字
> - [ ] 在每条活跃链上解析无链信息的输入，并报告 `ambiguous`
> - [ ] 仅当两个运营方一致时采纳读取；任何不一致即拒绝
> - [ ] 一次站点打开的全部读取锚定同一区块；锚定区块过期即拒绝
> - [ ] 按链锚定站点合约实现；不匹配为 `store-changed`
> - [ ] 校验每个文件的长度与 SHA-256（含缓存文件）
> - [ ] 只展示状态为 `ok` 的站点
> - [ ] 每站点一个独立源，或预览用不透明源；站点不能被其他源嵌入
> - [ ] 站点代码绝不运行在特权上下文
> - [ ] 预览模式无钱包；钱包请求展示链上名字；拒绝 TapeSend 密钥签名
> - [ ] 脚本只来自链上；链下请求被记录并列出；仅在 §9 成立时称"100% 链上"
> - [ ] 解析结果、屏蔽列表与节点设置在站点代码够不到的地方
> - [ ] 每次解析查询屏蔽列表；支持举报
> - [ ] （Service Worker 网关）开源引导文件且无外部资源；网关页面无脚本、防嵌入、不回显任何内容；`/sw.js` 与 `/.tape/` 为保留路径；域名在 Public Suffix List 上

## Appendix C. History 附录 C：历史

**Access layer.** tape:// specification v0.1 and v0.2 (TapeKit `SPEC.md`, 2026-09-13): names, resolution, verification and shell isolation for BNB Smart Chain. This TAP replaces v0.2; the changes are under Backwards Compatibility.

> **访问层。** tape:// 规范 v0.1 与 v0.2（TapeKit `SPEC.md`，2026-09-13）：BNB Smart Chain 的名字、解析、校验与外壳隔离。本 TAP 取代 v0.2；变更见 Backwards Compatibility。

**Messaging layer, draft v0.5 (2026-09-17) to v1.0 (2026-09-18):**

> **消息层，草案 v0.5（2026-09-17）至 v1.0（2026-09-18）：**

- The single-chain `TapeSendHub` with an address `to` is replaced by the DeWEB hub: endpoint IDs carry the chain ID; the hub keeps an on-chain inbox and outbox; `send` returns the inbox index; `publishKey` takes a receiving-chains bitmap; `keyFor` returns the endpoint and bitmap and zeroes key fields when unusable;
- The hub has the same address on every chain (boot implementation + proxy) and is upgradeable until sealed, with `selfAddress` and `proxiableUUID` checks;
- Payload format `0x02`: all labels are `v2`, and `X` binds endpoint IDs instead of addresses and a separate chain ID;
- Key derivation binds the endpoint ID; `Chain ID` in the text is the container's home chain;
- Message ID is computed from storage (`chainId`, hub, `to`, inbox index) instead of the transaction hash and log index;
- Content gains `attachments` (images and asset claims) with the verification rules of §19;
- Finality, the sending wallet, indirect senders and stranger folding are specified;
- The indexer and notification interfaces (v0.5 §10, §11) are removed.

> - 以地址为 `to` 的单链 `TapeSendHub` 被 DeWEB hub 取代：端点 ID 自带链 ID；hub 维护链上收件箱与发件箱；`send` 返回收件箱索引；`publishKey` 接收接收链位图；`keyFor` 返回端点与位图，不可用时密钥字段清零；
> - hub 在每条链上地址相同（引导实现 + 代理），封印前可升级，带 `selfAddress` 与 `proxiableUUID` 检查；
> - 载荷格式 `0x02`：所有标签为 `v2`，`X` 绑定端点 ID 而非地址加单独的链 ID；
> - 密钥推导绑定端点 ID；文本中的 `Chain ID` 为容器主链；
> - 消息 ID 由存储（`chainId`、hub、`to`、收件箱索引）计算，而非交易哈希与日志索引；
> - 内容新增 `attachments`（图片与资产声明）及 §19 的核验规则；
> - 规定了最终性、发送钱包、间接发送者与陌生人折叠；
> - 移除索引器与通知接口（v0.5 §10、§11）。

**Messaging layer, v1.0 (2026-09-18) to this version:**

> **消息层，v1.0（2026-09-18）至本版本：**

- **Chains:** Base (8453) and X Layer (196) are active (§2.1), with their hub implementations, constructor arguments and factory seal constants (Deployments). The chain table gains area codes, finality tags and max pin lag;
- **Names:** on chains other than BNB Smart Chain, names and display forms carry an area code (`#1@2.344`, `1.2.344`, `1.2.344.tape`) instead of the short-name suffix of v1.0 (`#15324@30.base`); a name with an area code resolves only on its own chain (§3.1, §4.1);
- **Keys:** the signed text keeps the name without an area code on every chain (§14.2, stated explicitly, not changed); clients offer to re-publish a key when a chain becomes active (§14.3); a public message to an endpoint without a usable key may be sent from any active chain (§14.4);
- **Finality:** uses each chain's finality tag (`finalized` or `safe`), counts operators instead of nodes, and has no fallback height on `safe` chains; clients may hide the `pending` indication there (§17);
- **Pinned block:** pinning counts operators, and freshness is checked by block lag instead of the client clock (§5.3); `clock-skew` is no longer produced (§18.6);
- **Resolution:** input without chain information is resolved on every active chain, with the new status `ambiguous` (§4.1, §18.6);
- **Reading and sending:** clients should read the inbox on every active chain (§18.2); sending checks the hub on the recipient's home chain and writes on the sender's home chain (§20);
- **Security Considerations:** freshness without a clock, Layer 2 finality and few operators;
- **Document:** type `Standards` as defined in TAP-01 (v1.0: `Standards Track`); RFC 8174 added; references point to TapeKit at a fixed commit;
- **Unchanged:** the hub contracts, interface, storage and authorization (§13.1, §13.3–§13.7), key derivation (§14.1, §14.2), payload format `0x02` (§15), content and attachments (§16), message IDs (§17), asset attachment verification (§19) and the test vectors (Test Cases).

> - **链：** Base（8453）与 X Layer（196）激活（§2.1），含各自的 hub 实现、构造参数与工厂封印常量（Deployments）。链表新增区号、最终性标签与最大锚定滞后；
> - **名字：** BNB Smart Chain 以外的链，名字与展示形式带区号（`#1@2.344`、`1.2.344`、`1.2.344.tape`），取代 v1.0 的短名后缀（`#15324@30.base`）；带区号的名字只在自己链上解析（§3.1、§4.1）；
> - **密钥：** 签名文本在所有链上保持不带区号的名字（§14.2，为明确表述，非规则变更）；新链激活时客户端主动提示重新发布密钥（§14.3）；发给无可用密钥端点的公开消息可来自任何活跃链（§14.4）；
> - **最终性：** 用各链最终性标签（`finalized` 或 `safe`），按运营方而非节点计数，`safe` 链上无回退高度；客户端可在该处隐藏 `pending` 指示（§17）；
> - **锚定区块：** 锚定按运营方计数，新鲜度以区块滞后而非客户端时钟检查（§5.3）；不再产生 `clock-skew`（§18.6）；
> - **解析：** 无链信息的输入在每条活跃链上解析，新增状态 `ambiguous`（§4.1、§18.6）；
> - **读取与发送：** 客户端应在每条活跃链上读收件箱（§18.2）；发送时检查收件人主链的 hub，写在发送者主链上（§20）；
> - **安全考量：** 无时钟的新鲜度、Layer 2 最终性与运营方过少；
> - **文档：** 类型为 TAP-01 定义的 `Standards`（v1.0 为 `Standards Track`）；新增 RFC 8174；引用指向固定提交的 TapeKit；
> - **未变：** hub 合约、接口、存储与授权（§13.1、§13.3–§13.7），密钥推导（§14.1、§14.2），载荷格式 `0x02`（§15），内容与附件（§16），消息 ID（§17），资产附件核验（§19）与测试向量（Test Cases）。
