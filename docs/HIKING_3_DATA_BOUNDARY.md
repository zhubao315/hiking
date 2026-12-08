# HIKING 3.0 — Mountain & Trail Explorer 数据边界勘察

勘察日期：2026-12-08 · 数据源：`src/static/activities.json`（344 条，2013–2026）

## 一、字段覆盖（实测）

| 字段 | 覆盖 | 年度分布要点 |
|---|---|---|
| altitude_max | 232/344（67%） | 2013–2015 全有；**2019–2022 几乎全缺**；2023+ 大部分有 |
| climb_terrain | 231/344 | 与 altitude_max 同源年份 |
| elevation_gain | 180/344（52%） | 2017–2022 大量缺失；2013–2014 与 2023+ 有 |
| summary_polyline | 244/344 | 100 条无轨迹 |
| location_resolved | 169/344 | — |
| location_country | 76/344 | — |
| average_heartrate | 26/344 | 基本视为缺失 |
| 3D 场景（scenes.json） | 232 个 | 与 altitude_max 数量一致（同源自带海拔的 GPS 轨迹） |

最高到达海拔实测 top5：1423.8 / 1280.7 / 1246.0 / 1221.1 / 1149.6 m。

## 二、结论（对照任务书逐条）

1. **Mountain Milestones 可行但必须分年份口径**：
   - 最高到达海拔：只用 232 条真实 altitude_max；2019–2022 缺失年份**不估算**，
     UI 明示「该年份无海拔记录」（任务书 §四红线）。
   - 累计爬升：只用 180 条真实 elevation_gain；缺失不补。
   - 最长距离/时间/省份/四季：全量 344 条可用。
2. **3D↔剖面联动**：232 个场景有真实海拔序列，联动只在有场景的 run 上启用；
   无场景 run 明示「无 3D/剖面无数据」。
3. **Route Gallery**：polyline 244 条可画缩略；3D 可用性列 = scenes.json 命中。
4. **不引入跑步配速体系**（任务书 §六）——评价轴用爬升/地形/海拔。
5. 344 条小数据量：维持不迁移 Summary-First 的既有决定（activities chunk 仅 19KB），
   地图/3D 懒加载保持现状。

## 三、实施映射（R5/R6）

- R5：Mountain Explorer 地图主体化（年/季/省/距离/爬升/最高海拔筛选，全部 scope 到
  run_id 关联）+ Mountain Milestones 卡片（可点击回溯原始活动）。
- R6：剖面↔3D 联动（最高点/最低点/当前海拔/局部坡度/上下坡区段，缺失点不补线）
  + Route Gallery（地区/年份/距离/爬升/3D 可用性筛选）+ 每公里爬升/上升速度派生指标
  （标注算法来源，不作专业评级）+ 移动端（地图高度/控件不遮挡/无横向溢出/触屏 3D）。
