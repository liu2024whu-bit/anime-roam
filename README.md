# 次元漫游

从一部动画出发，查角色和播出平台，找附近的展览，再把想去的场馆排成行程。地图可以按城市、月份和巡展顺序查看活动。网站也支持自建专题、个人片单、日历、图片分类和四款小游戏。

## 在本机打开

1. 安装 [Python](https://www.python.org/downloads/) 3.11 或更高版本，推荐 3.12。Windows 安装时勾选加入 PATH。Linux 请同时安装对应版本的 venv 组件。
2. 在仓库首页点 **Code → Download ZIP**，完整解压到可写目录。也可以直接克隆仓库。
3. **Windows** 双击「启动预览.cmd」。**macOS 和 Linux** 在有 `start.py` 的目录执行 `python3 start.py`。

首次运行会在项目内建立 `.venv-roam`，下载并校验四项依赖。以后启动会复用这个环境。无需安装 Node.js 或构建前端。浏览器默认打开 [本机首页](http://127.0.0.1:4174/)，端口被占用时以窗口里打印的地址为准。演示期间保持窗口打开，结束时按 Ctrl+C。

> 首页能打开却没有数据时，请确认按上面的方式启动。作品检索、统计和在线服务都要用到 Python 后端。双击 HTML、静态文件服务器或只用 GitHub Pages 会缺少这些接口。

## 第一次体验

- 在首页搜“斗破苍穹”，从作品页查看系列、人物和公开播出入口。点右上角的问号可以跟着气泡操作。
- 从「线下活动」找一座城市，选活动加入行程。打开「统计」可以查看活动分布和时间变化。巡展连线表示开幕顺序，出行时请看路线规划。
- 打开「漫游助手」，在「地点与路线」试用示例，看看一段文字如何变成行程站点。

| 功能 | 运行条件 |
| --- | --- |
| 站内片名与角色索引、专题、片单、活动统计、游戏 | 装好依赖即可体验。收藏和偏好保存在当前浏览器，换地址、端口或浏览器后需分别设置。 |
| 在线补查、最新排期、部分封面和平台链接 | 依赖来源站点和网络。外部请求失败时可继续查站内索引。播放权限以平台为准。 |
| 百度在线底图、路线服务、武大 AI | 需要对应服务的授权和网络。各项服务可分别配置。 |
| 角色识图 | 在「站点设置 → 角色模型」导入有权使用的模型包。角色名字可检索的范围和模型可识别的范围可能不同。 |

## 启动选项和排错

下列命令都在项目根目录执行。macOS 和 Linux 将 `python` 换成 `python3`。

```sh
python start.py --check
python start.py --no-open --port 4180
```

第一条检查依赖和本机接口后退出。第二条在指定端口启动，适合手动打开浏览器。默认仅本机可访问。

- 下载慢时可以为当前终端指定可信的软件源，例如在 PowerShell 执行 `$env:PIP_INDEX_URL = "https://pypi.tuna.tsinghua.edu.cn/simple"`，再运行 `python start.py`。若提示校验失败，切回官方源重试，保留哈希校验。
- 复制项目到另一台电脑时，在新目录重新解压源码。虚拟环境与本机 Python 路径有关，不要跨机器搬运。
- 若已在维护独立的 Python 虚拟环境，可以激活后执行 `python -m pip install --require-hashes -r requirements.lock`，再运行 `python server.py --open`。
- 在可信局域网内预览公开内容，可用已安装依赖的 Python 执行 `python server.py --lan <本机局域网IPv4地址> --port 4175`。将尖括号及其内容替换成实际地址，同网设备访问对应地址的 4175 端口。局域网预览会限制个人服务。
- 在云端运行需支持常驻 Python 进程，并由 HTTPS 入口转发整个站点。设置 `ROAM_CLOUD_ORIGIN` 为站点的 HTTPS 源地址，用 `python tools/check_cloud.py --start` 检查并启动。对外开放前请核对素材许可、服务配额和访问范围。

## 可选服务与素材

如果想在本机的「关于我们」里留下联系方式，可以创建 `private/site-contact.txt`，只填写一个邮箱地址。页面支持直接写信和复制邮箱。这个文件由本机服务读取，局域网和共享预览不显示它。发布源码时请保留 `private/` 的忽略规则。

本机运行时，百度地图浏览器端应用可通过 `BAIDU_MAP_JS_AK` 配置，武大 AI 通过 `ROAM_WHU_API_KEY` 配置。请使用系统凭据管理或由运行环境注入，按服务商要求设置可用来源和额度。浏览器端仅使用为网页应用申请的凭据。不要把私钥、配置文件、缓存或个人数据提交到仓库。

公开版保留站内检索数据、原创页面和游戏资源，省去授权范围未确认的动画剧照、训练图集和模型权重。部分内容以题字或片名展示。可用 `python tools/import_optional_assets.py --help` 查看本地图集导入方式，图像处理需另装 Pillow。

<details>
<summary>用自己的图片训练角色模型</summary>

在单独的训练环境安装 NumPy、Pillow 和 PyTorch。把获授权的图片放在 `private/images` 中，在 `private/roles.json` 的 `characters` 数组中为每个角色填写 `id`、`name` 和 `images`。每个角色都要有独立的 `train`、`validation`、`test` 三组图片。每组为样本列表，单个样本写作 `["sample.jpg", [0, 0, 1, 1]]`，四个数依次为相对图片宽高的左、上、右、下边界。

```sh
python tools/remote_sensing/train_characters.py --dataset private/roles.json --samples private/images --package private/role-model.json
```

在站点设置中导入输出的 JSON。训练资料请保存在已忽略的 `private/` 目录中。

</details>

## 开发与验证

后端入口为 `server.py`，数据服务位于 `backend/`。前端代码位于 `js/`、`styles/` 和 `insights/`。在装有依赖的 Python 环境中运行第一条命令。JavaScript 测试另需 Node.js 22 或更高版本，缺少可选模型时会跳过对应测试。

```sh
python -B -m unittest discover -s tests
node --test tests/*.cjs
```

需要检查外部来源时再运行 `python tools/check_sources.py --online`。该命令使用固定的公开检索词，结果会随时间和网络变化。

原创代码采用 [MIT 许可](LICENSE)。字体、数据、模型、插画及第三方组件的来源和使用范围见[素材与许可](ASSETS.md)。
