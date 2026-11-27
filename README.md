# dsh-reveal-links

DSH Web GUI 插件：把智能体消息里的 Windows 绝对路径变成可右键的链接，右键即在资源管理器中打开所在文件夹并选中该文件。

## 功能

- 智能体正文里的绝对路径（`C:\...`、`\\server\share\...`）自动识别，先向后台确认路径存在才加下划线；路径后紧跟说明文字时会逐级缩短试探。
- 右键以下对象 → 资源管理器打开所在文件夹并选中：
  - 识别出的路径链接
  - DSH 自带的文件引用链接
  - 交付文件卡片
  - 智能体插入的图片（URL 中带真实路径时）
- 左键行为不变；用户自己发的消息和附件不处理；识别不到路径时保留浏览器默认右键菜单。

## 限制

- **只支持 Windows**（调用 `explorer.exe`）。
- 提示文字只有中文。
- 浏览器侧依赖 DSH 前端的 DOM 结构（`data-chat-flow-kind`、`data-presented-file`、`class*="fileMention"`、`.agy-image-*` 等），这些不是公开 API，DSH 升级后可能失效。
- 测试环境：DSH 0.2.2-rc5、Node.js 24、Windows 11。

## 安装

1. 把本目录放到 `%USERPROFILE%\.dsh\plugins\dsh-reveal-links`。
2. 在 DSH profile 的 `package.json` 里把 `dsh-reveal-links` 加入依赖和 bundle（与其他本地插件写法相同），然后在 profile 目录运行 `pnpm install`，或手动建 junction 指向本目录。
3. 重启 dsh，刷新 Web GUI 页面。

## 配置

见 `cordis.patch.yml`：

```yaml
config:
  allowAnyPath: true   # 默认 true
  verbose: false       # true 时记录每次 reveal
```

### 关于 `allowAnyPath`（请务必阅读）

默认 `true`，因为智能体输出的路径经常不在用户目录下（其他盘、项目目录等），这是最常用的场景。开启时：

- 右键可在资源管理器中定位本机**任意存在的路径**；
- 后台接口 `POST /reveal-links/api` 的 `probe` 动作会回答**任意路径是否存在**。

因此请确保 DSH Web GUI **只监听 `127.0.0.1`**，不要暴露到局域网或公网。接口沿用 DSH 自身的连接校验（`connection.requestRejection`）。

想收紧时改为 `false`：只允许用户主目录（`%USERPROFILE%`）下的路径。

无论该开关如何，后台都会：

- 以参数数组方式启动 `explorer.exe`，不经过 shell；
- 规范化为绝对路径并检查存在；
- 拒绝设备路径（`\\.\`、`\\?\`）和含引号、控制字符的路径；
- `imageSrc` 只接受 `file:` URL，或带 `path`/`file`/`filePath`/`target` 查询参数的 http(s)、`dsh-app:` 或相对地址。

## 与 dsh-path-links 的关系

两者都会改写消息里的路径，同时启用会冲突，请只保留一个。

## 卸载

从 profile 的 `package.json` 中移除依赖和 bundle，删除本目录，重启 dsh。

## 开发

```
node --test test/index.test.js
```

## 许可证

MIT
