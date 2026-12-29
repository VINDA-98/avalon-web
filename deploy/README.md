# 联机版运行手册

## 源码与边界

本项目是同桌游戏辅助网页。生产入口为 `web/dist`，原型 HTML 仅为离线评审资料。游戏阶段和角色视野在 `game.go` 中计算。已验证的玩家可读取 `View` 或本人的 `Secret`。独立观战会话只读，使用 `Me=0` 和 `Spectating=true` 的视图。仅当前控制页可读取全桌角色和阵营，不能读取 `Secret`。处理请求时按房间行加锁，在同一事务中完成校验、计票、阶段迁移与席位变更。

| 地址 | 作用 |
|---|---|
| GET /api/v1/view | 建立浏览器会话，返回当前绑定房间、公共记录、本人操作状态与防伪令牌 |
| POST /api/v1/action | 入口、房间管理及游戏动作。携带控制页凭据、操作号、当前阶段号和房间版本 |
| POST /api/v1/peek | 限本人控制页按需查看身份、查验结果和任务选项 |
| WSS /api/v1/events | 仅发送更新提示和心跳。断线时客户端降级为轮询 |
| /admin/api/v1 | 独立监听，仅允许经本机隧道访问。密码与 TOTP 验证后提供运维摘要和受审计的处置 |
| /livez、/readyz | 内部存活和就绪检查。前者不包含数据库状态 |

与技术稿相比，房间接口合并到四个玩家入口。客户端以当前席位和阶段的已收票状态核对提交结果。房间关闭后清除成员和对局数据，短号仍保留在已使用号表。一个会话同时只绑定一个房间。观战与玩家共用会话索引，分开存放在房间 JSON 内，无需变更表结构。回退到不支持观战的版本前需确认已没有观战席位。所有成员连续离线一小时后可回收。

## 本地验证

需要 Go、Node.js 及独立的 PostgreSQL 测试库。不要指向已有业务库。前端用 npm 的锁文件安装，Playwright 用本机 Chrome。根目录执行以下步骤。

```sh
go test -race ./...
go vet ./...
go build -o .local/local-api .
cd web
npm ci
npm run build
```

本地测试时，设置 `SECRET_DIR` 指向仅本人可访问的目录。准备下表文件，使用测试库连接串。在隔离测试库中才可设置 `LOCAL_INIT=1` 自动建表。生产数据库初始化依赖下节的 SQL 文件。

| 文件 | 内容 |
|---|---|
| db_url | pgx 连接串，使用本项目专用账号 |
| session_key | 独立生成的随机会话签名密钥，至少 32 随机字节 |
| create_hash | 通过可执行文件的 `hash` 子命令从标准输入生成的带盐 Argon2id 校验值 |
| admin_hash | 用相同方式单独生成的管理口令校验值 |
| admin_otp | 身份验证器配置的 Base32 密钥 |

```sh
# 第一个终端，在根目录运行。测试口令仅匹配本地自动化用例。
export SECRET_DIR="$PWD/.local/test/secrets"
printf '%s' 'local-fixture-only' | .local/local-api hash > "$SECRET_DIR/create_hash"
LOCAL_INIT=1 LISTEN=127.0.0.1:18181 PUBLIC_ORIGIN=http://127.0.0.1:5197 ADMIN_LISTEN=127.0.0.1:18182 .local/local-api
# 第二个终端
cd web && npm run dev
# 第三个终端
cd web && npm test && python3 tests/roundtrip.py
```

并发数据库测试额外读取 `AVALON_TEST_SOCKET`，仅接受本地隔离库的 Unix socket 目录，端口 55439，用户与数据库均为 postgres。未配置时跳过该用例。此测试模拟末票并发重试，真实数据库内只创建并删除用例自己的临时房间。

## 仅更新前端

后端接口和数据库不变时，在本机执行前端构建和联机测试。将 `web/dist` 的首页和带内容指纹的资源上传至独立版本目录，逐文件校验摘要。保留上一版资源供未刷新的页面继续访问。确认当前版本未变后，在同一文件系统内原子替换 `current` 软链。无需重启容器或重载 Nginx。验证 HTTPS 首页、脚本和媒体文件、玩家接口和内部就绪检查。回退同样只替换本站软链。

## 完整发布

1. 在本机执行 `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o .local/avalon .`，并在 web 目录执行 `npm ci && npm run build`。用静态二进制制作包含 `/avalon` 的只读镜像，入口为 `/avalon`，用户为 65532。镜像与静态包均采用唯一版本，校验后再传输。
2. 在部署目录放置 `compose.yaml`、`schema.sql`、`grants.sql`。使用私有的 `version.env` 设置 `APP_IMAGE`、`PG_IMAGE`、`PUBLIC_ORIGIN`。约定 PostgreSQL 16 的官方镜像，先确认镜像已在本机，清单禁止隐式拉取。应用的公开来源应为 HTTPS 地址且无末尾斜杠。
3. 凭据文件只在宿主机受限目录 `/etc/avalon/secrets` 存放。除上表之外，额外为独立数据库生成 `root_pass` 和 `app_pass`，数据库连接使用应用账号 table_app 和 app_pass、主机 db、库名 avalon。只有数据库初次初始化使用超级用户凭据。父目录仅 root 可遍历，确保挂载文件可被对应容器内用户读取。
4. 始终使用项目名 avalon，确认端口、网络名、卷名和镜像摘要。首次启动先启动 db，通过健康检查再启动 app，访问宿主机回环地址的就绪检查。应用和数据库不与其他项目共享网络或数据卷。后续版本的 SQL 变更须单独执行迁移，避免对既有卷重复初始化。
5. 将静态文件放置于独立的版本目录，使用 `/srv/avalon/current` 指向当前版本。替换 Nginx 模板中的域名标记，按主机现有方式单独签发证书。仅加载本应用站点文件，通过 `nginx -t` 后平滑加载。验证 HTTPS、WebSocket、登录及原有站点响应。
6. 回退时保留数据库卷。兼容版本只切换前端软链与应用镜像。升级前先停止新开房间并等候活跃局结束。数据库灾难恢复时从加密备份恢复已使用短号、审计与设置，重新建立权限。不得恢复旧房间和会话。缺失的退役号码须从独立发号记录核对后再开放。
7. `backup.sh` 依赖宿主机的接收方公钥证书。只保留加密归档，解密私钥须异机保管。定时任务、异机复制、轮转和恢复演练需结合部署主机核实。
