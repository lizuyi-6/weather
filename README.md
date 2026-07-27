---
domain: multi-modal
tags:
  - low-altitude-weather
  - digital-twin
  - weather-decision
datasets:
  evaluation:
  test:
  train:
models:
license: Apache License 2.0
---

# 天隙 SkyWindow

> 工程代号：WeatherOps

WeatherOps 定位为 **城市低空数字孪生决策平台**。平台把任务约束、逐时气象风险、连续作业窗口、三维场景和可追溯证据组织在同一工作台中，面向低空巡检、复检和应急巡查的计划辅助。

当前仓库同时支持 **中科天机实时数值预报** 和可复现的 **演示快照**。实时模式聚合航空气象与多高度风场两项订阅；演示模式用于确定性销售演示和自动化验收。真实 GIS、3D Tiles、设备遥测和现场气象实况仍待接入。

> **安全与真实性声明**：中科天机数据是每日两次更新的数值预报，不是现场分钟级实况；三维内容不是实景或真实比例，航路不是算法规划结果，也不构成飞行许可、安全保证或现场放飞指令。执行人员必须复核现场天气、设备状态、空间数据、空域许可和当地监管要求。

## 产品场景

| 垂直场景 | 当前演示任务 | 决策故事 | 程序化三维资产 |
| --- | --- | --- | --- |
| 光伏 | 雄安新区光伏园区组件巡检 | 在晨间较稳定风况中选择连续低风险窗口 | 光伏阵列、检修通道、逆变器、箱变、升压站构件和起降点 |
| 风场 | 张家口山地风场叶片复检 | 原定时段阵风超过轻载设备限制，搜索后续窗口 | 山脊地形、风机、检修道路和平台；叶片转速受当前风速切片驱动 |
| 湿地 | 白洋淀河道汛后巡查 | 降水、阵风和低能见度持续阻断，不生成推荐窗口 | 水道、岛屿、芦苇、堤岸和巡护节点 |

三类场景均由固定种子和固定配置生成，用于重复演示；其设施位置、数量、比例和地理坐标不代表上述真实地点。

## 当前已实现

### 决策工作台

- React 19 + TypeScript + Vite 单页三栏工作台。
- 自然语言任务参数提取、完整参数编辑和变更后强制重新确认。
- 持续风、阵风、降水、温度、能见度和天气现象的确定性规则。
- `safe / caution / blocked / unknown` 四级逐小时风险和阈值证据。
- 将任务时长、起飞前缓冲和返航缓冲纳入连续覆盖检查。
- 主窗口和最多两个备选窗口的稳定排序；不满足时返回 NO-GO 和阻断摘要。
- 当前结果的摘要复制、版本化 JSON 导出和浏览器打印任务卡。

### 中科天机气象接入

- 默认通过 WeatherOps 同源服务端代理请求中科天机 API，API key 不进入浏览器 bundle、URL、日志或 Git 仓库。
- 并发聚合中国区域航空气象 15 分钟包和中国区域多高度风场 15 分钟包。
- 航空气象覆盖阵风、10/100 米风、温湿度、气压、降水、分层云量、反射率、CAPE、沙尘、降冰和降雪。
- 风场订阅提供 10、30、50、70、100、150 米风速/风向；风险引擎采用这些高度层中的最大风速进行保守判断。
- 供应商当前套餐未提供水平能见度，因此实时风险结论对能见度保持 `unknown`，不会据此生成绿色安全窗口。
- 同源代理提供超时保护、上游错误归一化和十分钟内存缓存，减少试用额度消耗。
- `?weather=demo` 可强制使用固定快照；默认模式为实时天气。

### 时间导演台

- 合并并排序天气/风险时间戳，展示未来 24 小时；演示模式为 24 个逐时切片，实时模式最多为 96 个 15 分钟切片。
- 支持播放/暂停、前后帧、逐帧点击、滑杆定位和 `1x / 2x` 演示速度。
- 同步展示主窗口、备选窗口、风险轨道和当前时刻天气摘要。
- 选择时间切片会联动风险证据、天气趋势和三维航路状态。
- 尊重系统“减少动态效果”偏好；自动播放只用于快照浏览，不表示真实时间流逝或连续物理仿真。

### 三维场景与航路表达

- Three.js + React Three Fiber 程序化构建光伏、风场和湿地三类行业示意场景。
- 提供“行业总览 / 航路追踪 / 气象场”镜头，支持旋转和缩放。
- 当前天气切片控制风迹速度、降雨粒子和低能见度雾化。
- WebGL 不可用或用户偏好减少动态效果时，切换到静态 SVG 等轴测沙盘；领域计算不依赖图形引擎。
- 图形层只消费任务、天气、风险和窗口结果，不修改领域规则。

### 空间数据接入骨架

- 已定义城市模型/3D Tiles、GeoJSON GIS 图层、遥测和天气网格的 TypeScript 契约与 Provider 接口。
- 已实现 source、freshness、license、accuracy、CRS、bounds、时间戳、GeoJSON 几何、遥测位置和天气数组校验。
- 过期、越界、缺元数据或冒充微尺度实时天气的数据会被拒绝。
- `public/demo-data/` 仅包含 synthetic 小样例，且不参与当前主界面运行。

### 自动化验收

- Vitest 覆盖风险规则、分钟级窗口搜索、天气 Adapter、任务解析、MissionPlan、时间导演台、图形质量分级和空间数据 fail-closed 校验。
- Playwright 在 1440 x 900 Chromium 中覆盖光伏推荐、风场改期、湿地 NO-GO、任务参数抽屉、时间联动、沉浸模式和静态 SVG 降级。
- CI 先运行 Lint、单元/契约测试和生产构建，再安装 Chromium 执行浏览器验收；失败时保留截图与 trace。

## 三维航路规则

当前航路是每个场景预先定义的三维曲线，**不是**依据地形、障碍物或空域自动规划的航线：

| 风险状态 | 三维表达 | 业务含义 |
| --- | --- | --- |
| 未确认/`unknown` | 灰色虚线 | 仅为待核验走向，不得解释为获批航路 |
| `safe` 且落入已校核窗口保护区间 | 实线 | 仅表示当前快照、参数和规则下未触发阻断，并与主/备选窗口关联 |
| `caution` 且落入已校核窗口保护区间 | 虚线 | 需结合阈值证据和现场条件复核 |
| `blocked` | 截断警示段 + 停止标记 | 不展示完整可执行航路，不生成绿色暗示 |

窗口外的 `safe/caution` 小时只表示逐时天气判断，不代表完整任务窗口已通过，沙盘会保持灰色未分配航路。时间导演台切换时只改变所选天气/风险切片及航路状态；路径几何不会重算。生产级自动航路必须进一步纳入空域有效期、保护区、地形/障碍物净空、垂直基准、设备性能、链路、续航和完整任务保护时段，并在任一关键数据缺失或过期时 fail-closed。

## 当前未实现

- 未加载真实底图、地形、GeoJSON 业务图层或 3D Tiles 城市/园区模型。
- 未接入无人机、传感器、站点、雷达或设备遥测流。
- 未接入水平能见度、云底高度、自动站实况、雷达短临、闪电定位和官方预警；中科天机当前订阅是每日两次更新的数值预报，不等同于现场实时观测。
- 未实现 WebSocket/MQTT/消息总线、生产数据仓、时空索引、账号权限或多租户。
- 未实现坐标转换、垂直基准统一、天气降尺度、地图匹配、自动航路规划和避障。
- 未引入 CesiumJS、Cesium ion、Cesium for Unreal 或 Unreal Pixel Streaming。
- 未进行供应商联调、现场影子运行、监管验收、安全认证或生产 SLA 验证。

因此，当前版本可称为“15 分钟数值预报决策辅助”或“固定快照演示”，不能称为“实时城市数据”“实时无人机态势”“现场实况”或“实时微尺度天气场”。

## 演示快照诚信边界

- 地点、日期、逐小时气象值和来源元数据均为固定夹具，不是当前天气、历史实测或供应商响应证据。
- `requestedAt`、`issuedAt`、`capturedAt` 和 `freshness = valid` 只描述夹具内部的一致性，不证明外部服务曾在该时刻返回数据。
- 演示模式中的供应商兼容文字仅表示 Adapter 数据结构目标；只有实时模式中的中科天机来源标签代表实际 API 响应。
- 浏览器中的风迹、雨滴、风机旋转和时间播放是视觉联动，不是遥测、雷达回波或实时仿真。
- 修改地点、日期或设备阈值后，旧结果会失效；快照绑定范围之外不得继续解释旧结论。
- 正式环境不得静默降级到 demo；生产数据失败时应显示 unavailable/unknown，并停止生成无法支撑的建议。

## 本地运行

Vite 8 要求 Node.js `^20.19.0 || >=22.12.0`，推荐 Node.js 22 LTS。仓库包含 lockfile，请使用 `npm ci`：

```bash
npm ci
npm run dev
```

复制环境变量模板，并在仅供服务端读取的 `.env.local` 中配置两项订阅：

```bash
cp .env.example .env.local
```

```env
TJWEATHER_API_KEY=replace-with-server-side-key
TJWEATHER_AVIATION_SUBSCRIPTION_ID=replace-with-aviation-subscription-id
TJWEATHER_WIND_SUBSCRIPTION_ID=replace-with-wind-subscription-id
TJWEATHER_CACHE_TTL_SECONDS=600
```

`.env.local` 已被 Git 忽略。禁止使用 `VITE_` 前缀保存 API key，因为该前缀会将变量暴露到浏览器代码。

浏览器访问 Vite 输出的地址，通常为 `http://127.0.0.1:5173/`。

生产构建预览：

```bash
npm run check
npm start
```

`npm start` 同时提供 `dist/` 静态应用和 `/api/weather/forecast` 同源天气代理。纯静态托管无法安全保存供应商 key，因此实时模式需要 Node 服务或等价的 Serverless API 路由。

浏览器级完整验收：

```bash
npx playwright install chromium
npm run check:full
```

`npm run check` 按 `lint -> test -> build` 串行执行；`npm run check:full` 在此基础上增加 Playwright 浏览器验收。静态子路径部署可在构建前设置 `VITE_BASE_PATH`：

```powershell
$env:VITE_BASE_PATH = '/weatherops/'
npm run build
```

## 关键目录

```text
src/
├─ adapters/                  # 快照天气 Adapter 与请求策略
├─ application/               # 任务解析和版本化任务方案
├─ components/
│  ├─ CitySandbox.tsx         # WebGL 行业示意沙盘
│  ├─ IndustrySceneAssets.tsx # 光伏、风场、湿地资产和固定航路
│  ├─ SandboxFallback.tsx     # 静态 SVG 降级沙盘
│  ├─ TimeDirector.tsx        # 24 小时时间导演台
│  └─ WeatherVisuals.tsx      # 气象趋势图
├─ domain/                    # 风险引擎、窗口搜索和领域模型
├─ hooks/                     # 浏览器图形能力检测
└─ spatial/                   # 空间数据契约、规范化和校验
public/demo-data/             # synthetic 空间数据小样例
docs/                         # 演示、接入与路线文档
```

## 文档

- [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md)：5 分钟销售演示脚本、故障处置和三场景验收清单。
- [`docs/SPATIAL_DATA_INTEGRATION.md`](docs/SPATIAL_DATA_INTEGRATION.md)：真实 GIS/3D Tiles/遥测/天气场数据清单、CRS、精度、license、freshness 与 fail-closed 规则。
- [`docs/PRODUCT_ROADMAP.md`](docs/PRODUCT_ROADMAP.md)：产品阶段路线、生产航路目标以及 Cesium/Unreal Pixel Streaming 选择原则。

## 快照验收基线

建议使用最新版 Chrome 或 Edge，在 1440 x 900、100% 缩放下复验：

- 光伏“正常执行”：预期主窗口为当地时间 `09:10-09:50`。
- 风场“自动改期”：原定 `08:00` 时段受阻，预期主窗口为 `10:10-11:10`。
- 湿地“禁止执行”：未来 24 小时无可用窗口，不得出现绿色推荐卡。

这些结果只对仓库内固定快照和默认参数成立。
