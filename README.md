# 次元漫游

次元漫游把动画片单、人物专题、情报站、活动地图和日历放在同一个网站。漫游助手提供路线、图像整理和识别工具。游戏大厅内有原创网页游戏。动画片单、专题、推荐和游戏记录分别保存在使用者自己的浏览器中。

## 本机启动

需要 Python 3.10 或以上版本。Windows PowerShell 可运行：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe server.py --open
```

在 macOS 或 Linux 上，用 `python3 -m venv .venv` 创建环境，再用 `.venv/bin/python` 安装和启动。浏览器打开 `http://127.0.0.1:4174/`。搜索、公告和活动刷新需要能够访问对应公开来源。游戏的三维场景需要 WebGL。

## 固定地址与自己的在线服务

完整部署需要运行 Python，GitHub Pages 可托管静态网页。固定外网地址可用 [Cloudflare 命名隧道](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/create-local-tunnel/)。先通过官方客户端给专用子域名绑定隧道，然后运行：

```powershell
.\.venv\Scripts\python.exe server.py --share --hostname roam.example.com --tunnel-id 你的隧道UUID
```

将域名和 UUID 换为自己的配置。程序会验证 HTTPS 请求到达本次启动的访客网关，电脑和进程保持运行时访客可使用该链接。仅临时演示时，可运行 `python server.py --share` 使用官方 Cloudflare 客户端创建临时入口。站点不要求访客登录。

HTTPS 下的「站点设置 → 在线服务」允许访客填入自己的百度地图浏览器 AK 和武大 AI 密钥。地图 AK 需要在百度控制台允许当前域名。凭据在分享服务内存中按会话保存，最长一小时，也可从同一页清除。本机模式读取私有运行环境的 `BAIDU_MAP_JS_AK` 与 `ROAM_WHU_API_KEY`，Windows 也可使用凭据管理器中的 `AnimeRoam/WHU-MaaS`。密钥通过运行环境或官方配置页面管理。

## 复现更多素材与模型

程序与原创美术保留在此仓库。官方动画图、课程原件、带第三方素材的演示图，以及授权待确认的训练产物通过 [素材说明](ASSETS.md) 按需补齐。合法取得的文件可以放到清单所列目录，或从独立素材目录导入：

```powershell
python tools/import_optional_assets.py <你的授权素材目录>
```

素材目录保留 `assets/` 和 `insights/` 下的相对路径。导入只补齐缺少的清单文件。线上检索和游戏规则可独立运行，需要专用影像样本、浏览器模型或人物图集的功能在补齐对应资源后恢复。使用公开内容和来源服务时，遵守各提供方的使用条件。

## 验证与许可

```powershell
python -m unittest discover -s tests
node --test tests/test_map_language.cjs tests/test_recommendations.cjs tests/test-map-dates.cjs tests/test-map-venue-stream.cjs
node --test tests/test-game-decisions.cjs tests/test-factory-grain.cjs tests/test-tiles-bridge.cjs tests/test-tiles-practice.cjs
```

部分扩展前端测试使用完整的本地图像、模型或活动快照。MIT 许可覆盖项目原创部分，第三方组件的许可及素材出处见 [素材说明](ASSETS.md)。
