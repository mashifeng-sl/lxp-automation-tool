# 构建和打包说明

## 安装构建工具

```bash
npm install --save-dev electron-builder
```

如果遇到网络问题，可以尝试：

```bash
# 使用淘宝镜像
npm config set registry https://registry.npmmirror.com
npm install --save-dev electron-builder

# 恢复默认源
npm config set registry https://registry.npmjs.org
```

## 构建命令

### 开发测试
```bash
# 启动应用（开发模式）
npm run electron
```

### 打包发布

```bash
# 完整打包（安装器 + 便携版）
npm run build

# 仅打包 Windows 版本
npm run build:win

# 仅生成文件夹（不打包，用于测试）
npm run build:dir
```

## 输出文件

打包后的文件位于 `dist/` 目录：

- **安装器版本**: `dist/LXP 自动化工具 Setup 1.0.0.exe`
  - 标准安装程序
  - 支持选择安装路径
  - 创建桌面和开始菜单快捷方式
  - 支持卸载

- **便携版**: `dist/LXP-Automation-Tool-Portable-1.0.0.exe`
  - 绿色版，无需安装
  - 双击即可运行
  - 适合 U 盘或临时使用

## 应用图标

在 `assets/` 目录放置 `icon.ico` 文件（256x256 像素）。

如果没有图标文件：
1. 可以暂时使用 Electron 默认图标
2. 或修改 `package.json` 删除 icon 配置项

详见 `assets/README.md`

## 打包配置

所有打包配置在 `package.json` 的 `build` 字段：

```json
{
  "build": {
    "appId": "com.bayshore.lxp-automation",
    "productName": "LXP 自动化工具",
    "files": [...],
    "win": {
      "target": ["nsis", "portable"]
    }
  }
}
```

## 首次构建

首次构建会下载 Electron 二进制文件（约 100MB），请确保网络畅通。

## 测试打包

在正式发布前，建议先使用 `npm run build:dir` 测试，这会快很多。

## 分发

将 `dist/` 目录中的安装器或便携版分发给用户即可。

用户无需安装 Node.js 或其他依赖，双击即可使用。

## 故障排除

### 1. 构建失败
- 检查网络连接
- 确保所有依赖已安装
- 查看错误日志

### 2. 缺少图标
- 暂时注释掉 package.json 中的 icon 配置
- 或添加 icon.ico 文件

### 3. 文件体积过大
- 检查 `files` 配置，确保不包含不必要的文件
- node_modules 会自动优化

## 版本更新

修改 `package.json` 中的 `version` 字段，然后重新构建。
