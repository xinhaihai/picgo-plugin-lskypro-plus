# PicGo 兰空图床 Pro+ 上传插件

`picgo-plugin-lskypro-plus` 只支持**兰空图床付费版 Lsky Pro+ API v2**，不支持开源版的 `/api/upload` 或 `/api/v1/upload`。可与 `picgo-plugin-lankong` 同时安装；不会读取或修改旧插件的配置。

## 第一步：准备图床配置

| PicGo 配置项 | 怎么填 |
| --- | --- |
| API 地址 | `https://img.example.com/api/v2`，也可填可信的 HTTPS 站点根地址。不要填到 `/upload`。 |
| Token | 在图床账户的 Token 管理中创建个人访问令牌，只授予 `upload:write`。填写完整令牌，可带 `Bearer ` 前缀。 |
| 储存 ID | 桌面版 3.x 可先留空，刷新列表后在这里下拉选择；CLI 和旧版桌面端可手填。上传前须选定储存。 |
| 相册 ID | 选填。不指定相册时留空。 |
| 可见性 | 默认「不公开」，即向图床发送 `is_public=0`；这不等于图片链接必须登录才能访问，链接权限以图床为准。 |

## 在 PicGo 里选择储存

1. 在「图床列表 → 兰空图床 Pro+」填写 API 地址和 Token，点「确定」。储存 ID 可以先不选。有多份兰空配置时，先把要查询的那一份设为兰空的默认配置，插件菜单会读取它。
2. 点左侧「插件」，找到 `lskypro-plus`，点卡片上的小齿轮，选择 **刷新储存列表**。
3. 看到「储存列表已刷新」后，返回「图床列表 → 兰空图床 Pro+」，打开 **储存 ID** 下拉框，选 **本地储存（ID: 1，local）** 等选项，再点「确定」保存。刷新列表本身不会更改配置。

列表只在 PicGo 本次运行期间保留。重启后已保存的 ID 仍有效；要重新查看完整列表，再点一次「刷新储存列表」。也可以在下拉框选择「手动输入储存 ID」，然后填写下方的「手动储存 ID」。

CLI 或没有该菜单的环境，可以在图床上传页核对所选储存，或自行查询 [`GET /api/v2/group`](https://lsky-pro.apifox.cn/api-188594598)，填写 `data.storages` 中对应的 `id`。如果图床只返回游客组，请先检查 Token；不要用游客组的储存 ID 代替账号的储存 ID。

Token 输入框会遮蔽内容，但 PicGo 配置文件可能保存明文。不要分享配置文件、日志或截图中的令牌；已泄露的令牌请撤销并新建。

## 第二步：安装到 PicGo

### 桌面版（推荐）

**从 npm 安装：** 在 PicGo 左侧点「插件」，搜索 `lskypro-plus`，找到 `picgo-plugin-lskypro-plus` 后点击安装。

**有源码：** PicGo 2.3.0+ 可在「插件设置」选择「导入本地插件」，并选中包含 `package.json` 的 `picgo-plugin-lskypro-plus` 文件夹，不要选外层工作区或旧插件目录。参见 [PicGo 本地插件测试说明](https://docs.picgo.app/zh/core/dev-guide/deploy#gui%E6%8F%92%E4%BB%B6)。

**有 `.tgz` 安装包（Windows）：** 将 `install-picgo.bat` 和 `picgo-plugin-lskypro-plus-0.3.1.tgz` 放在同一文件夹，从系统托盘完全退出 PicGo，再双击 `install-picgo.bat`。两个文件可以一起移动，不用改路径。脚本需要已安装 Node.js 和 npm，并且能从 `PATH` 找到 `npm.cmd`。

如果 PicGo 尚未初始化，请先打开一次 PicGo，再从系统托盘完全退出。看到安装成功的提示后，重启 PicGo，在「图床设置」找到 **兰空图床 Pro+（付费版 API v2）**。覆盖安装同名插件不需要重新填写配置。

### CLI

安装了 PicGo CLI 后，可直接从 npm 安装插件：`picgo install lskypro-plus`。也可以在 **CLI 的配置目录**安装本地包。PowerShell 示例：

```powershell
Set-Location "$HOME\.picgo"
npm.cmd install "D:\picgo-plugin-lskypro-plus\picgo-plugin-lskypro-plus-0.3.1.tgz"
picgo set uploader lskypro-plus
picgo use uploader lskypro-plus
picgo upload "D:\path\to\test.png"
```

如果用 `picgo -c` 指定了配置文件，本地包要安装到该配置文件所在的目录，配置和上传命令也要使用同一个 `-c`。

## 接口与排查

插件向 [`POST /api/v2/upload`](https://lsky-pro.apifox.cn/api-186096346) 发送 multipart 表单，使用 `data.public_url` 作为 PicGo 图片链接。即使 HTTP 是 200，图床也可能返回 `status: "error"`，此时 PicGo 会显示失败提示。

- **HTTP 401 / 403**：检查 Token 是否过期，是否拥有 `upload:write`。
- **找不到储存驱动**：确认储存 ID 属于当前账号所在组。
- **HTTP 413**：检查图床及反向代理的上传大小限制。
- **返回重定向**：直接填写最终的 HTTPS API 地址，插件不会跟随跳转或重发 Token。
- **批量上传中途失败**：插件会停止后续上传；此前成功的图片可能已经在图床里，请先核对再重试。

## 开发

插件为 CommonJS，无运行时依赖，不需要编译。在插件目录中用 Node.js 18+ 运行 `npm test`，用 `npm pack` 生成本地安装包。该安装包只包含入口、`package.json`、README 和 LICENSE。

实现参考 [picgo-plugin-lankong](https://github.com/hellodk34/picgo-plugin-lankong) 的 PicGo 上传器结构和付费版适配。保留原项目的 [MIT 许可与版权声明](./LICENSE)。源码和更新见 [GitHub 仓库](https://github.com/xinhaihai/picgo-plugin-lskypro-plus)。
