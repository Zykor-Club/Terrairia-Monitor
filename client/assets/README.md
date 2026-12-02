# assets/

这里放从本机 Terraria 安装导出的 PNG（方块/墙/液体/背景/云/实体等），**不入 Git**：

- 版权属 Re-Logic，随仓库分发不合适；
- 都是可从 `Content/Images/*.xnb` 无损导出的派生物，几十 MB，没必要进版本库。

## 生成

```bat
node tools/build-assets.mjs "D:/Steam/steamapps/common/Terraria/Content/Images"
```

或设置环境变量后直接运行：

```bat
set TERRARIA_IMAGES=D:/Steam/steamapps/common/Terraria/Content/Images
node tools/build-assets.mjs
```

各子命令（可单独跑）：

| 脚本 | 产物 |
| --- | --- |
| `tools/build-sprites.cjs` | `tiles/` `walls/` `treetops/` `treebranches/` |
| `tools/build-entity-sprites.cjs` | `npc/` `projectile/` `item/` |
| `tools/build-liquids.cjs` | `liquid/` `liquid-slope/` |
| `tools/build-backgrounds.cjs` | `background/` `underworld/` |
| `tools/build-clouds.cjs` | `cloud/` |
| `tools/build-depth-backgrounds.mjs` | `background/`（深层群系） |
| `tools/build-animation-assets.mjs` | `extra/` `flames/` |

1.4.5.8 与 1.4.6.1 的方块/墙/物品/NPC 编号一致，两个版本的素材都能用。
