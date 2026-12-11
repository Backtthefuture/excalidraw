# Excalidraw「导演演示模式」产品需求文档（PRD）

| 项 | 内容 |
| --- | --- |
| 版本 | v0.1（调研 + 方案稿，未进入开发） |
| 日期 | 2026-12-11 |
| 仓库 | `Backtthefuture/excalidraw`（fork），默认分支 `master` |
| 调研基线 | 本地 `/workspace/excalidraw-frofcbkr`，HEAD `02fbf77` |
| 范围 | 仅调研、PRD 与原型；**未修改任何生产代码** |
| 配套原型 | `director-mode/prototype/index.html`（单文件、离线可开） |

> 说明：本仓库是 fork，元素层被拆成独立包 `@excalidraw/element`（`packages/element`），编辑器在 `packages/excalidraw`，应用壳在 `excalidraw-app`。下文所有路径均以仓库根为基准。

---

## 1. 背景与问题

原生 Excalidraw 面向「画」：Frame 只是分组/裁剪容器（可命名、可裁剪、可单独导出），没有「讲」的链路：

- 没有镜头概念：切到某个 Frame 只能靠 `Shift+2/3`（zoom to selection）或手动平移缩放，无法按顺序自动推进；
- 没有分镜顺序：Frame 在场景里只是普通元素，没有「第几镜」的语义；
- 没有聚焦：无法把当前区域以外的内容压暗，观众注意力无处安放；
- 没有提词：备注只能写在画布外（外部文档），无法与某个 Frame 绑定；
- 没有交付物：导出只有 PNG / SVG / JSON / 剪贴板，拿到的是「图」，不是「演示」。

「导演演示模式」要补的就是这条链路：**Frame → 分镜时间轴 → 镜头推进 + 聚光灯 → 提词 → 一键导出独立演示网页**。

---

## 2. 目标用户与使用场景

| 用户 | 场景 | 核心痛点 |
| --- | --- | --- |
| 技术分享者 / 讲师 | 用 Excalidraw 画架构图、流程图，讲课时按步骤推进 | 讲的时候要来回拖拽缩放，容易丢位置；观众看不清重点 |
| 产品 / 设计评审主持人 | 评审方案时逐屏走查 | 需要「讲到哪亮到哪」，需要备注提醒自己讲什么 |
| 售前 / 解决方案工程师 | 画完方案后发一个可离线打开的网页给客户 | 只能发图，客户无法自己按顺序看 |
| 团队文档维护者 | 在 `.excalidraw` 文件里维护一套「可讲解」的图 | 希望备注随文件走，而不是散落在外部文档 |

典型路径：**画图（Frame 分好）→ 进入导演模式 → 拖拽排序/补提词 → 试播 → 导出网页发出去**。

---

## 3. 调研结论（仓库事实）

### 3.1 Frame 数据结构

- Frame 是普通元素：`ExcalidrawFrameElement = _ExcalidrawElementBase & { type: "frame"; name: string | null }`（`packages/element/src/types.ts:220-223`）；AI 生成的 `magicframe` 同构，二者合称 `ExcalidrawFrameLikeElement`（同文件 `225-232`）。
- 基类字段（`packages/element/src/types.ts:60-103`）与本需求相关的：`id / x / y / width / height / angle / frameId / groupIds / index / isDeleted / version / versionNonce / updated / created / link / locked / customData?: Record<string, any>`。
- **归属关系**：子元素用 `element.frameId` 指向父 Frame（`types.ts:90`）；查询用 `getFrameChildren(allElements, frameId)`（`packages/element/src/frameChildren.ts:5-16`）。
- **顺序**：元素在场景数组中的顺序即 z 序，由 fractional `index` 维护；`getFrameLikeElements()` 返回的就是数组顺序（`packages/element/src/frame.ts:268-274`）。**仓库中不存在任何「分镜顺序」概念**（全仓 grep `presentation|slide|storyboard|speaker|director` 无相关功能）。
- 常用工具函数（`packages/element/src/frame.ts`）：`getFrameLikeElements`、`getRootElements`、`groupByFrameLikes`、`getElementsOverlappingFrame`（导出单 Frame 时用）、`getFrameLikeTitle`（`name ?? "Frame"/"AI Frame"`，`1108-1116`）、`getElementsCompletelyInFrame`、`shouldApplyFrameClip`、`isFrameClippable`（箭头不裁剪，`468-479`）。
- Frame 渲染开关：`appState.frameRendering = { enabled, clip, name, outline }`，默认全开（`packages/excalidraw/appState.ts:173`）；API `updateFrameRendering`（`packages/excalidraw/components/App.tsx:4722`）与 action `updateFrameRendering`（`packages/excalidraw/actions/actionFrame.ts:132-150`）。
- Frame 相关 action：`selectAllElementsInFrame` / `removeAllElementsFromFrame` / `wrapSelectionInFrame`（`actions/actionFrame.ts`）；Frame 名称编辑态 `appState.editingFrame`（`packages/excalidraw/types.ts:365`）。

### 3.2 视口 / 相机（scrollX / scrollY / zoom）

- 状态：`AppState.scrollX / scrollY / zoom: { value }`（默认 `0 / 0 / 1`，`appState.ts:158-182`），另有 `scrollConstraints`（`types.ts:279-307`）。
- **公开的相机 API（本需求的地基）**：`ExcalidrawImperativeAPI.setViewport`（`types.ts:1513`）→ `AppViewport.setViewport`（`packages/excalidraw/components/App.viewport.ts:747-845`），参数 `SetViewportOptions`（`packages/excalidraw/viewport.ts:60-108`）：
  - `target`：`Bounds` | `{x,y,width?,height?}` | 元素 | 元素数组 | 元素 id | element-link URL；
  - `fit`：`"scale-down"`（不超过 100%）/ `"contain"`（撑满视口）/ `"none"`（只平移）；
  - `lock`：`{ scroll, zoom, overscroll }` 视口锁定（带橡皮筋回弹）；
  - `animation`：`boolean | { duration }`，默认 500ms（`App.viewport.ts:59`）；
  - `offsets`：按边内缩（静态像素或 `ui: true` 取当前 UI 遮挡）。
- 动画实现：`animateToViewport` 走共享 `AnimationController`（`App.viewport.ts:332-367`）；`interpolateViewport`（`270-330`）对 zoom 做几何插值、对 pan 做仿射插值，**保证屏幕上所有点走直线**——正是「镜头平滑推进/缩放」需要的效果；动画期间置 `shouldCacheIgnoreZoom: true`。
- 纯函数：`zoomToFitBounds`（`viewport.ts:282-361`，已从 `packages/excalidraw/index.tsx:541` 公开导出）、`centerScrollOn`（`398-425`）、`constrainScrollState`（`146-202`）、`getScrollToContentState`（`484-519`）、`scrollBoundsIntoView`（`434-482`）。
- 现有缩放 action：`zoomIn / zoomOut / resetZoom / zoomToFit / zoomToFitSelection / zoomToFitSelectionInViewport`（`packages/excalidraw/actions/actionCanvas.tsx`），均标注 `viewMode: true` + `navigation: true`，受 `app.isNavigationEnabled()` 约束。
- 事件与测量：`onScrollChange(scrollX, scrollY, zoom)`（`types.ts:1584`）、`getViewportOffsets()`、带 `data-viewport-ui` 属性的节点会被计入视口内缩（`types.ts:1514`；选项与类型见 `types.ts:1669-1733`）。
- 状态徽标：`props.viewportStatusFrame = { label, border }` 可在视口边缘画边框 + 底部居中徽标（`types.ts:577-593`），可用于「放映中」提示。
- 注意：`setViewport` 会调用 `app.requestUnfollow()`（停止跟随协作者）；用户手势会通过 `translate()` 打断进行中的镜头动画（`App.viewport.ts:782`、`848-903`）。

### 3.3 现有导出实现路径

- 统一入口：`exportScene({ data: { elements, appState, files }, type: "canvas" | "png" | "jpeg" | "svg", config })`（`packages/excalidraw/scene/export.ts:1434-1476`，公开导出 `index.tsx:449`）。
- 关键配置（`scene/export.ts:372-380` 等）：`theme`、`canvasBackgroundColor`（`false` = 透明）、`padding`、`scale`（数值或函数）、`frames: { name, outline, clip }`、**`exportingFrame`**（导出单个 Frame：裁剪到该 Frame、去掉名称与描边、padding 归零）、尺寸选项 `width/height/fit/position/x/y/origin/maxWidthOrHeight/widthOrHeight`、`environment`（createCanvas/createImage/createPath/document/textMetrics/loadFonts）、`fontResolvers`。
- 配套：`serializeSvg()`（`1478-1479`）、`getExportContentSize` / `getExportSize`（`1303-1348`）、`getExportConfigFromAppState`（`547-565`）、`encodeSvgBase64Payload`（`1250-1275`，SVG 内嵌场景）、`exportToClipboard`（`1485-1505`）。
- 应用层：`prepareElementsForExport()`（选中单个 Frame 时走 `getElementsOverlappingFrame`，`packages/excalidraw/data/index.ts:54-102`）、`exportCanvas()`（落盘/剪贴板，`104-236`）、`fileSave`（`data/filesystem.ts`）。
- UI：`ImageExportDialog`（PNG / SVG / 复制到剪贴板，含背景、深色、嵌入场景、缩放，`components/ImageExportDialog.tsx`）、`JSONExportDialog`，由 `appState.openDialog` 驱动（`types.ts:410`），实际执行在 `app.onExportImage`（`App.tsx:2699`）。
- SVG 细节：图片以 `fileData.dataURL` 内嵌（`renderer/staticSvgScene.ts:617`）；字体通过 `Fonts.generateFontFaceDeclarations` 内联为 `@font-face`（可用 `skipInliningFonts: true` 关闭）；embeddable/iframe 默认渲染为占位/链接，`renderEmbeddables: true` 时才渲染 `foreignObject` + `iframe`（`staticSvgScene.ts:374` 起）；每个 Frame 生成一个 `<clipPath id="{frame.id}">`（`scene/export.ts:1129-1154`）。

### 3.4 主界面 UI 入口

- `LayerUI`（`packages/excalidraw/components/LayerUI.tsx`）是 3×3 区域布局：左上（主菜单 + 样式面板）、顶部居中（工具栏）、右上（协作者 / 侧栏触发器）、右下（帮助）、左下（缩放 / 撤销重做 / 小地图）、**底部居中（`FooterCenterTunnel`）**、状态浮层 `FloatingStatusStack`（toast / 回到内容 / 视口徽标）。
- 主菜单项：`components/main-menu/DefaultItems.tsx`（LoadScene、SaveToActiveFile、SaveAsImage、Export、CommandPalette、SearchMenu、Help、ClearCanvas、Preferences…）；应用壳另有 `excalidraw-app/components/AppMainMenu.tsx`。
- Action 机制：`register()`（`actions/register.ts`）把 action 推入全局列表；`ActionName` 是**闭联合类型**（`actions/types.ts:46-149`），新增 action 必须扩展该联合；`ActionManager.registerAction` / API `registerAction`（`App.tsx:724`）可注册；action 可声明 `viewMode`（视图模式下可用）、`navigation`、`predicate`、`keyTest`、`PanelComponent`。
- 宿主的扩展点：`MainMenu`、`Footer`、`Sidebar`、`Region`（区域不含 `top-center` 与 `bottom-center`，`components/regions/RegionRegistry.ts:4-5`）、`CommandPalette`、`renderTopLeftUI / renderTopRightUI`、`UIOptions.canvasActions`。
- 模式开关：`viewModeEnabled`、`zenModeEnabled`、`interaction`（非交互编辑器，可保留 `navigation / links / embeds`，`types.ts:761-802`）、`ui`（隐藏默认 UI）。
- 键盘：`App.onKeyDown`（`App.tsx:5062`）+ `ActionManager.handleKeyDown`（**必须恰好命中一个** action 的 `keyTest`，`actions/manager.tsx:92+`）；输入框焦点由 `isWritableElement` 保护。

### 3.5 其它可用能力

- **瞬时渲染覆盖**：`setElementRenderOverrides(overrides | null)`（`App.tsx:4956-4975`，类型 `packages/element/src/types.ts:793-810`）可按元素 id 设置 `opacity`（0–100）与 `offset`；**不写历史、不触发 onChange、导出仍用文档值**；Frame 的 opacity 会乘到子元素。→ 可用于「非当前分镜元素淡出」，但它是「变淡」不是「压暗」。
- 持久化约束：`.excalidraw` 文件只保存 elements + **白名单内的 appState**（`APP_STATE_STORAGE_CONF`，`appState.ts:214-354`；仅 `gridSize / gridStep / gridModeEnabled / viewBackgroundColor / lockedMultiSelections`）。**任何放进 appState 的演示状态都不会随文件保存**；而元素上的 `customData` 会随 `serializeAsJSON` 原样写出（`data/json.ts:47-70`）并在 `restore` 时保留（`data/restore.ts:553-555`）。
- 国际化：文案走 `t()`，键在 `packages/excalidraw/locales/en.json`；按 `AGENTS.md`，**其余语言由 Crowdin 同步，禁止直接改其它 locale 文件**。

---

## 4. 产品目标与非目标

**目标**

1. 把「一组 Frame」一键变成「一条可播放的分镜时间轴」；
2. 播放时镜头**平滑推进/缩放**到当前分镜，并把其余画面**压暗聚焦**；
3. 每个分镜可写**提词（备注）**，随文件保存；
4. 一键导出**可离线打开的独立演示网页**；
5. 完全复用原生 Frame，不引入新的图形概念，不破坏现有编辑/导出/协作行为。

**非目标（本期不做）**

- 分镜内逐元素动画（逐步出现）、旁白录音、激光笔轨迹录制；
- 多人同步放映（主持控制观众视角）；
- 云端托管演示链接、服务端渲染；
- 演示过程中的实时编辑。

---

## 5. 功能范围与优先级

| 优先级 | 功能 | 说明 |
| --- | --- | --- |
| **P0** | 分镜时间轴自动生成 | 扫描场景中的 Frame，按规则排序，生成缩略图序列 |
| **P0** | 镜头推进 | 切镜时用 `setViewport` 动画（缩放 + 平移）聚焦当前 Frame |
| **P0** | 聚光灯 | 当前 Frame 以外的画面压暗（可调强度、可关） |
| **P0** | 播放控制 | 播放/暂停、上一镜/下一镜、进度指示、键盘操作、退出 |
| **P0** | 提词 | 每个分镜一段备注，编辑态可写，播放态可看（可切换显示） |
| **P0** | 导出独立演示网页 | 单文件 HTML，离线可开，含镜头推进/聚光灯/提词 |
| **P1** | 时间轴拖拽排序 | 手动顺序写入 Frame 的 `customData` |
| **P1** | 分镜缩略图与跳转 | 点击缩略图直接跳镜；当前镜高亮 |
| **P1** | 镜头参数覆盖 | 每个分镜可单独设置留白、fit 方式、停留时长（自动播放） |
| **P1** | 自动播放（按停留时长） | 计时推进，可与提词联动 |
| **P2** | 画中画 / 双屏提词 | 演讲者视图（备注单独窗口） |
| **P2** | 导出带只读编辑器的播放器 | 1:1 还原编辑器内效果（含 embed 交互），体积更大 |
| **P2** | 演讲者备注富文本 / Markdown | 当前 P0 仅纯文本 |

---

## 6. 交互流程

### 6.1 进入模式

入口（按优先级）：

1. 主菜单新增「导演演示模式」项（`DefaultItems` + `excalidraw-app/AppMainMenu`）；
2. 命令面板（`CommandPalette`）搜索「演示 / 放映 / present」；
3. 快捷键建议 `Ctrl/Cmd + Alt + P`（待确认不与现有快捷键冲突）。

进入时：

- 读取全部未删除的 `type === "frame"`（默认排除 `magicframe`）→ 生成时间轴；
- 若场景中**没有 Frame**：提示「先用 Frame 工具把内容分镜」，并提供「打开 Frame 工具」按钮，不进入模式；
- 记录进入前的视口（`scrollX / scrollY / zoom`）、`viewModeEnabled`、`openSidebar`；
- 切到只读（`viewModeEnabled: true`），关闭侧栏，隐藏与放映无关的浮层；
- 镜头推进到第 1 镜；底部出现时间轴 + 播放控制条。

### 6.2 时间轴与编辑提词

- 时间轴（底部居中，`FooterCenterTunnel` 区域）：每个分镜一个缩略图 + 序号 + Frame 名称；当前镜高亮；点击跳转。
- 提词面板（右侧，侧栏形态）：显示当前分镜的备注；**编辑态**下为可编辑文本域，失焦即写回该 Frame 的 `customData.director.notes`（走 `mutateElement`，可撤销、可协作同步）。
- 「编辑提词」与「播放」可并存：编辑态下画布仍是只读的，仅允许改备注与排序；需要改图时退出模式。
- 排序：拖拽缩略图 → 写入 `customData.director.order`（从 1 递增），此后以手动顺序为准；提供「恢复自动顺序」。

### 6.3 播放

- 控制条：`⏮ 上一镜`、`▶/⏸ 播放`、`⏭ 下一镜`、`聚光灯开关 + 强度`、`提词显示开关`、`进度（3 / 8）`、`退出`。
- 快捷键：`→ / Space / PageDown` 下一镜，`← / PageUp` 上一镜，`Home / End` 首尾，`N` 提词显示，`S` 聚光灯，`Esc` 退出。
- 切镜动作：`setViewport({ target: frame, fit: "contain", animation: { duration: 700 }, offsets })`；聚光灯遮罩订阅 `onScrollChange` 逐帧跟随，过渡与镜头动画同步（同一时长、同一缓动）。
- 播放中用户手动平移/缩放：视为「自由视角」，暂停自动播放并显示「回到当前分镜」按钮（因为 `translate()` 会打断镜头动画）。
- 循环：最后一镜的「下一镜」不自动回到第一镜（避免误触），播放键在末镜时从头开始。

### 6.4 退出

- `Esc` 或控制条「退出」：停止动画、清除聚光灯遮罩、还原进入前的 `viewModeEnabled / openSidebar / 视口`；
- 若播放期间改过提词或顺序，数据已写入元素，无需额外保存；给出 toast「已保存到当前文件」。

### 6.5 状态机（简化）

```
[编辑画布] --进入--> [导演·编辑态]（只读画布 + 时间轴 + 提词可编辑）
                        |  点播放 / 空格
                        v
                   [导演·播放态]（只读 + 镜头推进 + 聚光灯 + 提词只读）
                        |  Esc / 退出
                        v
                   [编辑画布]（恢复进入前状态）
```

---

## 7. 分镜数据结构设计

### 7.1 存储位置（关键决策）

**每个分镜的数据挂在对应 Frame 元素的 `customData` 上**，理由：

- 随元素一起被 `.excalidraw` 序列化（`data/json.ts`）、`restore` 保留（`data/restore.ts:553-555`）、参与协作增量与撤销重做；
- 不需要新增元素类型、不需要改 `APP_STATE_STORAGE_CONF` 白名单、不影响现有导出；
- 其它工具（原生导出、Excalidraw+）会忽略未知 `customData`，**向后兼容**。

### 7.2 类型定义（建议）

```ts
/** 挂在 frame.customData.director 上；字段全部可选，缺省即默认行为 */
export type DirectorShot = {
  /** schema 版本，便于将来迁移 */
  v: 1;
  /** 演讲提词（纯文本；P2 再考虑 Markdown） */
  notes?: string;
  /** 手动排序权重（升序）。缺省 → 走自动顺序规则 */
  order?: number;
  /** 镜头参数覆盖 */
  camera?: {
    /** 目标框外扩的留白（场景单位），默认取全局设置 */
    padding?: number;
    /** 默认 "contain" */
    fit?: "contain" | "scale-down";
  };
  /** 聚光灯覆盖 */
  spotlight?: {
    /** 压暗强度 0–100，缺省取全局设置 */
    dim?: number;
  };
  /** 自动播放时在本镜停留的秒数（未设置 → 手动翻页） */
  duration?: number;
};

/** 读取：frame.customData?.director ?? {}；写入：mutateElement(frame, { customData: { ...prev, director: next } }) */
```

### 7.3 顺序规则

1. 若**所有**分镜都有 `order` → 按 `order` 升序（手动顺序）；
2. 否则按 Frame 名称中的**首个数字串做自然排序**（`"1. 开场" < "2. 问题" < "10. 总结"`）；名称不含数字的排在含数字之后；
3. 名称相同或全为默认名（`"Frame"`）→ 回退到**场景顺序**（元素数组顺序 / fractional `index`，通常等于创建顺序）；
4. 时间轴上拖拽后写入 `order`，即进入规则 1；「恢复自动顺序」清空所有 `order`。

### 7.4 演示级（deck）设置

演示级设置（默认转场时长、默认压暗强度、是否包含 magicframe、主题）**不进 appState**（白名单会丢弃），P0 方案：

- 默认值 + 浏览器本地缓存（按文件 handle / 文件名 key，参考 `data/EditorLocalStorage.ts`）；
- 导出网页时把这些设置写进导出 JSON；
- P1 再评估：是否扩展 `APP_STATE_STORAGE_CONF`（需评估对 `.excalidraw` 兼容性与协作同步的影响）。

### 7.5 边界情况

| 情况 | 处理 |
| --- | --- |
| 空 Frame（无子元素） | 仍算一个分镜，缩略图显示占位与「空分镜」提示 |
| 嵌套 Frame（Frame 在 Frame 内） | 默认只把**顶层 Frame** 作为分镜；提供「展开嵌套」开关（P2） |
| 跨 Frame 的箭头 | 镜头聚焦时仍按 `getElementsOverlappingFrame` 规则参与渲染；聚光灯按当前 Frame 矩形挖洞，箭头会被遮罩压暗一部分 |
| Frame 被删除 | 时间轴实时移除；`order` 保留但不参与排序 |
| 名称重复 | 以场景顺序兜底，并在时间轴上提示「名称重复」 |
| magicframe | 默认排除（AI 生成区），可在设置中包含 |

---

## 8. 与原生 Frame 的兼容方式

| 维度 | 兼容策略 |
| --- | --- |
| 数据 | 不新增元素类型；分镜数据放 `customData.director`；原生读取方忽略未知字段 |
| 渲染 | 播放时保留 Frame 裁剪语义（`frameRendering.clip`），仅额外叠加一层 DOM 遮罩；不改 `renderStaticScene` |
| 编辑 | 导演模式下画布只读（`viewModeEnabled`），退出后完全恢复；提词/排序通过 `mutateElement` 写入 → 可撤销、可协作 |
| 导出 | 原生 PNG/SVG/JSON 导出不受影响（`customData` 不参与渲染）；新增的「导出演示网页」是独立入口 |
| 协作 | 分镜数据随元素增量同步；播放是**本地视角**，通过 `requestUnfollow` 停止跟随，不影响他人 |
| 撤销/重做 | 提词与排序属于元素变更，进入历史栈 |
| 降级 | 老版本/其它客户端打开带 `customData.director` 的文件：正常显示，忽略备注 |

---

## 9. 镜头与聚光灯的技术方案（编辑器内）

### 9.1 镜头推进

直接复用 `AppViewport.setViewport`：

```ts
api.setViewport({
  target: frame,                 // 元素 → 自动取其 bounds
  fit: "contain",                // 撑满可用视口
  animation: { duration: 700 },  // easeOut + 仿射插值，屏幕轨迹为直线
  offsets: { ui: true, bottom: timelineHeight, right: notesPanelWidth },
});
```

- 优点：与 `zoomToFit` 等现有 action 同源、受 `scrollConstraints` 约束、支持 UI 遮挡内缩、动画走共享 `AnimationController` 不掉帧；
- 可选：播放时 `lock: { scroll: true, zoom: true }` 把视口锁在当前 Frame 内（带橡皮筋回弹），防止误触跑偏。

### 9.2 聚光灯（三选一，推荐 A）

| 方案 | 做法 | 评价 |
| --- | --- | --- |
| **A. DOM 遮罩（推荐，P0）** | 画布上方一个 `pointer-events: none` 的绝对定位层，用「当前 Frame 的视口矩形」挖洞（`box-shadow: 0 0 0 100vmax rgba(0,0,0,α)` 或 `clip-path` + `evenodd`），订阅 `onScrollChange` 逐帧更新 | 不改渲染器、不进历史、导出不受影响；需处理圆角/羽化与 UI 遮挡 |
| B. 元素级变暗 | `setElementRenderOverrides` 把非当前分镜元素 `opacity` 调到 20–30% | 实现最简单，但视觉是「变淡发白」而非「压暗」；可作为 A 的补充（分镜间淡入淡出） |
| C. 渲染器内遮罩 | 在 `renderStaticScene` 画一层半透明遮罩 | 最精确、可随导出走，但要改渲染管线（缓存 / 导出 / 协作一致性），P2 |

遮罩矩形换算：视口坐标 = `(scene + scroll) * zoom`（与 `centerScrollOn` / `frameClip` 的换算一致），因此订阅 `onScrollChange(scrollX, scrollY, zoom)` 即可逐帧同步。

---

## 10. 导出独立演示网页

### 10.1 形态对比

| 方案 | 产物 | 体积 | 还原度 | 离线 | 交互内容（embed） |
| --- | --- | --- | --- | --- | --- |
| **A. 静态播放器（推荐 P0）** | 单个 `.html`：内联 CSS + 原生 JS 播放器 + 每个分镜一个内联 SVG + 一份 JSON（顺序/提词/相机参数） | 小～中（图片与字体内嵌） | 高（矢量、可缩放） | ✅ | ❌（占位/链接） |
| B. 只读编辑器播放器（P2） | 单个 `.html` 或小目录：Excalidraw 包 + 场景 JSON，`viewModeEnabled` + `interaction.enabled.navigation` | 大（编辑器 bundle） | 1:1（同一 `setViewport`） | ✅（需内联资源） | ✅ |
| C. 服务端预渲染 | 需后端 | — | 高 | — | ❌ |

**推荐方案 A**：与「一键导出、离线可开、发给客户就能看」的目标最契合，且完全基于现有 `exportScene({ type: "svg", config: { exportingFrame } })` 能力。

### 10.2 方案 A 的生成流程

1. 读取分镜列表（按第 7 节规则排序）；
2. 对每个分镜：`exportScene({ type: "svg", data: { elements, appState, files }, config: { exportingFrame: frame, theme, canvasBackgroundColor, scale } })` → `serializeSvg(svg)`；
3. 组装 HTML：播放器脚本（镜头 = CSS `transform: translate/scale` + `transition`；聚光灯 = 与编辑器同一套遮罩；提词 = 侧栏）+ 分镜数据 JSON；
4. 落盘：`fileSave(blob, { extension: "html" })`（`data/filesystem.ts`），不支持 File System Access API 时退化为 Blob 下载。

### 10.3 技术限制（必须写进产品说明）

- **embeddable / iframe**：SVG 导出默认只画占位与链接（`renderEmbeddables: false`）；开启 `renderEmbeddables: true` 会渲染 `foreignObject` + `iframe`，但在 `file://` 下第三方嵌入（视频、白板等）常因 origin / CSP 受限而无法播放 → 方案 A 默认不承诺交互式嵌入。
- **字体**：默认内联 `@font-face`（`Fonts.generateFontFaceDeclarations`），体积随字体增长；可 `skipInliningFonts: true` 后在 HTML 头部统一放一份以去重。
- **图片**：以 `dataURL` 内嵌（`staticSvgScene.ts`），体积随图片线性增长；大图需提示「导出体积」或提供压缩选项。
- **裁剪语义**：`exportingFrame` 模式下 padding 归零、无名称/描边、按 Frame 裁剪；跨 Frame 箭头按 `getElementsOverlappingFrame` 处理。
- **快照**：导出的是某一时刻的静态内容，不含后续编辑、不含协作、不含实时链接状态。
- **SVG id 冲突**：每个 Frame 的 `clipPath` id 为 `frame.id`，多个 SVG 内联到同一 HTML 时需保证 id 唯一（必要时加前缀）。
- **浏览器限制**：超大 SVG / 大量内联资源可能触发性能问题；`file://` 下部分 API（如剪贴板、全屏）受限。
- **移动端**：导出页需自适应；全屏与键盘操作在移动端不可用，需提供点击/滑动翻页。

---

## 11. 验收标准

> 以「可测试的观察结果」表述；括号内为验证方式建议。

**时间轴**

1. 场景含 N 个未删除 Frame 时，进入导演模式后时间轴恰好显示 N 个分镜，序号从 1 连续。（手工/自动化：读取 DOM 缩略图数量）
2. Frame 名称为 `1. A / 2. B / 10. C` 时顺序为 A → B → C；名称全为默认 `Frame` 时顺序等于场景数组顺序。
3. 拖拽调整顺序后刷新页面，顺序保持；点击「恢复自动顺序」后回到自动顺序。

**镜头推进**

4. 切镜时视口从上一镜平滑过渡到当前镜（动画期间 `zoom` 与 `scroll` 连续变化，无跳变），结束后当前 Frame 完整落在可用视口内（不被时间轴/提词面板遮挡）。
5. 播放中手动拖动画布后，自动播放暂停，出现「回到当前分镜」按钮，点击后镜头回到当前分镜。

**聚光灯**

6. 播放态下，当前 Frame 区域保持原亮度，区域外画面被压暗；镜头动画过程中遮罩与 Frame 保持对齐（无滞后一帧以上的错位）。
7. 关闭聚光灯后画面无遮罩；调整强度在 0–100% 间连续生效。

**提词**

8. 编辑态修改备注后，退出模式并保存 `.excalidraw`，重新打开文件备注仍在（验证 `customData.director.notes` 持久化）。
9. 切换分镜时提词面板内容同步切换；提词可隐藏，隐藏后不占用画面。
10. 提词修改可通过撤销（Ctrl/Cmd+Z）回退。

**导出**

11. 点击「导出演示网页」得到单个 `.html`，断网、`file://` 直接打开可播放：翻页、镜头推进、聚光灯、提词均可用。
12. 导出页的镜头与聚光灯行为与编辑器内一致（同一组参数下目标框与遮罩位置一致）。
13. 导出页不依赖任何外部网络资源（无 CDN、无外链脚本/字体）。
14. 场景含 embeddable 时，导出页显示占位/链接而非空白。

**退出与兼容**

15. `Esc` 退出后，画布恢复可编辑，进入前的视口与侧栏状态被还原。
16. 导演模式下的所有变更（提词、排序）都不会改变原生 PNG/SVG/JSON 导出的像素与内容。
17. 协作者在其它客户端打开同一文件时，不会看到本地播放造成的视角变化。

---

## 12. 风险与未决问题

| # | 风险 / 问题 | 影响 | 应对 / 待决 |
| --- | --- | --- | --- |
| 1 | `ActionName` 是闭联合类型（`actions/types.ts:46-149`），新增 action 必须改生产代码 | 需要改动类型与注册 | 评估：作为编辑器内置功能直接扩展；或作为宿主层（`registerAction`）先验证 |
| 2 | 新增 UI 文案需写入 `locales/en.json`，其余语言走 Crowdin（`AGENTS.md` 规定流程，禁止直接改其它 locale） | 多语言上线节奏 | 先英文 + 中文策略需确认；Crowdin 上传需 `--preserve-hierarchy` 等参数 |
| 3 | 演示级设置无法随 `.excalidraw` 保存（appState 白名单） | 跨设备体验不一致 | P0 走默认值 + 本地缓存；是否扩展 `APP_STATE_STORAGE_CONF` 待评估 |
| 4 | `setViewport` 会 `requestUnfollow()`；用户手势会打断镜头动画 | 播放稳定性 | 播放时可选 `lock` 视口；打断后进入「自由视角」并提示 |
| 5 | 聚光灯遮罩与 UI 遮挡、圆角、羽化的视觉细节 | 观感 | 原型中验证；需处理 `data-viewport-ui` 区域与滚动条 |
| 6 | 键盘冲突：`→/←/Space/Esc` 等在编辑器中已有语义 | 误触 | 导演模式下由模式层优先拦截；需确认 `handleKeyDown` 的唯一命中规则（`ActionManager.handleKeyDown` 要求恰好一个 action 命中） |
| 7 | 导出体积（图片 dataURL + 内联字体） | 大文件打不开 | 提供体积预估与压缩/去重选项；必要时降级为多文件目录 |
| 8 | embeddable 在导出页不可交互 | 功能缺口 | 文档明示；P2 评估方案 B |
| 9 | 手机/平板布局（`LayerUI` 有独立 phone 分支、`MobileMenu`） | 移动端可用性 | P0 仅保证桌面；移动端先只读播放 |
| 10 | 嵌套 Frame、跨 Frame 箭头、空 Frame 的语义 | 分镜正确性 | 见 7.5；需要产品确认默认行为 |
| 11 | 无障碍与动效偏好（`prefers-reduced-motion`） | 合规 | 镜头动画在减少动效时降级为瞬切 |
| 12 | 性能：超大场景下逐分镜导出 SVG 的耗时 | 导出体验 | 导出进度 toast（可复用 `OnExportProgress`），分批生成 |

---

## 13. 附录：关键 API 速查

```ts
// 1) 列出分镜（按场景顺序）
import { getFrameLikeElements, getFrameChildren } from "@excalidraw/element";
const frames = getFrameLikeElements(scene.getElementsIncludingDeleted())
  .filter((f) => !f.isDeleted && f.type === "frame");

// 2) 读/写分镜数据
const shot = frame.customData?.director ?? {};
api.mutateElement(frame, { customData: { ...frame.customData, director: { ...shot, notes } } });

// 3) 镜头推进
api.setViewport({ target: frame, fit: "contain", animation: { duration: 700 }, offsets: { ui: true } });

// 4) 跟随视口（聚光灯遮罩）
const off = api.onScrollChange((scrollX, scrollY, zoom) => { /* 更新遮罩 */ });

// 5) 非当前元素变暗（可选）
api.setElementRenderOverrides(new Map(otherElements.map((el) => [el.id, { opacity: 25 }])));

// 6) 导出单个分镜为 SVG
const svg = await exportScene({ type: "svg", data: { elements, appState, files }, config: { exportingFrame: frame } });
const markup = serializeSvg(svg);
```

**参考实现位置**：视口 `packages/excalidraw/viewport.ts`、`packages/excalidraw/components/App.viewport.ts`；导出 `packages/excalidraw/scene/export.ts`、`packages/excalidraw/data/index.ts`；Frame `packages/element/src/frame.ts`、`packages/element/src/frameChildren.ts`；UI `packages/excalidraw/components/LayerUI.tsx`、`packages/excalidraw/components/main-menu/DefaultItems.tsx`；Action `packages/excalidraw/actions/{register,types,manager}.tsx`。
