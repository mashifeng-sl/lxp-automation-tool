# 🚀 LXP 自动化工具

基于 Electron 的 LXP (Lab Connex Portal) 自动化处理工具，用于批量处理 Bayshore Dental Studio 的 Tracking Cases（入库/出库操作）。

## ✨ 功能特性

- 🎨 **现代化 GUI 界面** - 基于 Electron 的桌面应用，无需安装 Node.js
- 📊 **Excel 文件导入** - 支持 .xlsx/.xls 格式，自动解析和验证数据
- 🔄 **双向操作** - 支持入库 (Inbound) 和出库 (Outbound) 操作
- 📈 **实时进度显示** - 可视化进度条和详细日志输出
- ❌ **失败记录展示** - 失败的 case 直接在界面展示，无需查看文件
- 💾 **自动保存凭证** - 使用 localStorage 保存登录信息
- 🔍 **数据验证** - 自动验证 Excel 数据格式和必填字段

## 📋 系统要求

- Windows 10/11 (64-bit)
- 系统已安装 Node.js v20+ (用于命令行模式)
- 网络连接到 LXP 服务器

## 🚀 快速开始

### 安装依赖

```bash
npm install
```

### 启动 Electron GUI 应用

```bash
npm run electron
```

### 命令行模式（可选）

```bash
# 入库操作
node index.js --operation inbound --config config.json --data data.json

# 出库操作
node index.js --operation outbound --config config.json --data data.json
```

## 📖 使用说明

### GUI 模式使用步骤

1. **启动应用**
   ```bash
   npm run electron
   ```

2. **配置登录信息**
   - 输入 LXP 系统用户名
   - 输入 LXP 系统密码
   - 首次成功处理后自动保存凭证

3. **选择操作类型**
   - 入库 (Inbound)：接收新的 cases
   - 出库 (Outbound)：发送完成的 cases

4. **导入 Excel 文件**
   - 点击上传区域选择文件
   - 系统自动验证数据格式
   - 必须包含 `case_number` 和 `tracking_number` 列

5. **开始处理**
   - 点击"开始处理"按钮
   - 查看实时日志和进度
   - 处理完成后查看失败记录

### Excel 文件格式

文件必须包含以下列：

| case_number | tracking_number |
|-------------|-----------------|
| 791257      | digital         |
| 12345       | express         |

**支持的 tracking_number 值：**
- `digital` - 数字化案例
- `express` - 快递案例
- `regular` - 常规案例
- 等其他服务器支持的类型

## 🎯 界面功能说明

### 左侧配置面板

- **登录配置** - 用户名和密码输入
- **操作设置** - 选择入库/出库类型
- **数据文件** - Excel 文件上传和验证
- **开始处理** - 启动批量处理按钮

### 右侧结果面板

- **处理日志** 标签页
  - 实时进度条显示
  - 详细处理日志（彩色分类）
  - 支持滚动查看历史记录

- **失败记录** 标签页
  - 显示处理失败的 cases
  - 包含错误原因
  - 便于重新处理或分析

## 🛠️ 项目结构

```
shimmer-tools/
├── electron-main.cjs      # Electron 主进程（应用入口）
├── preload.cjs           # Electron 预加载脚本（安全桥接）
├── renderer.js           # Electron 渲染进程（前端逻辑）
├── index.html            # GUI 界面（现代化设计）
├── index.js              # 核心自动化逻辑（命令行/子进程）
├── package.json          # 项目配置和依赖
├── .gitignore           # Git 忽略规则
├── 出货进货模板.xlsx      # Excel 模板文件
└── README.md            # 项目说明文档
```

## 🔧 技术栈

### 前端技术
- **Electron** v39.2.3 - 桌面应用框架
- **HTML5/CSS3** - 现代化界面设计
- **JavaScript** - 原生 ES6+ 语法

### 后端技术
- **Node.js** v20+ - 运行时环境
- **axios** v1.4.0 - HTTP 请求库
- **tough-cookie** v4.1.3 - Cookie 管理
- **cheerio** v1.0.0-rc.12 - HTML 解析
- **xlsx** v0.18.5 - Excel 文件处理

### 核心特性
- **ASP.NET ViewState** 处理 - 维护服务器会话状态
- **Cookie 持久化** - 保持登录会话
- **多进程架构** - 主进程 + 渲染进程分离
- **IPC 通信** - 进程间消息传递



## 📝 日志说明

### 日志级别

- 🔵 **INFO** - 一般信息（蓝色）
- ✅ **SUCCESS** - 成功操作（绿色）
- ⚠️ **WARNING** - 警告信息（黄色）
- ❌ **ERROR** - 错误信息（红色）

### 处理流程

1. 登录验证（Cookie + 页面检查）
2. 逐个添加 cases 到列表
3. 点击 Process Cases 按钮批量处理
4. 解析结果并生成报告

## ⚡ 性能优化

- **延迟控制** - 每个 case 处理间隔 800ms，防止服务器过载
- **进度优化** - 精确匹配日志模式，避免重复计数
- **内存管理** - 失败数据仅在内存中传递，不保存文件
- **错误恢复** - 自动重置按钮状态，支持重试

## 🐛 常见问题

### 1. 登录失败

**原因：** 用户名或密码错误
**解决：** 检查凭证，确保在 LXP 网站可以正常登录

### 2. Excel 验证失败

**原因：** 文件格式不正确或缺少必需列
**解决：** 使用提供的模板文件，确保包含 `case_number` 和 `tracking_number`

### 3. 处理卡住

**原因：** 网络连接问题或服务器超时
**解决：** 
- 检查网络连接
- 刷新页面重试
- 查看失败记录标签页

### 4. 按钮一直显示"处理中"

**原因：** 之前版本的 bug（已修复）
**解决：** 更新到最新版本，错误处理已完善

## 🔒 安全说明

- ✅ 登录凭证保存在浏览器 localStorage（加密存储）
- ✅ 不再保存敏感信息到 `config.json`
- ✅ 临时文件在处理完成后自动删除
- ✅ 使用 HTTPS 连接到 LXP 服务器
- ⚠️ 请勿将包含凭证的文件提交到 Git

## 📦 打包发布

详细构建说明请查看 [BUILD.md](BUILD.md)

### 快速构建

```bash
# 安装构建工具
npm install --save-dev electron-builder

# 打包应用
npm run build
```

打包后的文件：
- **安装器版**: `dist/LXP 自动化工具 Setup 1.0.0.exe`
- **便携版**: `dist/LXP-Automation-Tool-Portable-1.0.0.exe`

用户无需安装 Node.js，双击即可使用。

## 🤝 贡献指南

1. Fork 本项目
2. 创建特性分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 开启 Pull Request

## 📄 许可证

本项目仅供内部使用，未经授权不得分发。

## 📞 支持

如有问题或建议，请联系开发团队。

---

**最后更新：** 2025年11月25日
**版本：** 1.0.0
