# Shimmer Tools - 多工具自动化平台

这是一个集成多个自动化工具的 Electron 应用程序。

## 包含的工具

### 1. LXP 自动化工具 📦
自动化处理 LXP 系统的入库和出库操作，支持批量处理订单。

**功能特性：**
- 支持 Excel 文件批量导入订单
- 自动登录 LXP 系统
- 批量处理入库/出库操作
- 实时日志显示
- 失败订单统计

### 2. iCodent 自动化工具 🦷
自动化上传文件到 iCodent 系统并标记订单为完成状态。

**支持的分公司：**
- CO - iCodent (labzona.net)
- CO-1 - Crystal Smile Lab (labzona.com)
- CO-2 - iCodent Dental Group (labzona.com)
- CO-3 - iCodent Lab Tech (seazona.cloud) - 默认
- CO-4 - Crystal Smile NY (seazona.cloud)
- CO-5/CO-8/CO-9 - DSO Dent (seazona.cloud)
- CO-7 - iCodent DMV (seazona.cloud)

**功能特性：**
- 支持多分公司选择（不同域名，相同系统）
- 选择 Excel 文件批量导入订单号
- 选择文件夹批量上传文件
- 支持一个订单多个文件（如：订单号-1.jpg, 订单号-2.jpg）
- 自动验证订单文件完整性
- 自动登录 iCodent 系统
- 批量上传文件并标记订单完成
- 实时日志显示
- 失败订单统计

## 使用方法

### 启动应用
```bash
npm start
```

### 开发模式（带开发者工具）
```bash
npm start -- --dev
```

### 打包应用
```bash
npm run build
```

## 工作流程

1. **启动应用** - 看到工具选择页面
2. **选择工具** - 点击需要使用的工具卡片
3. **配置登录** - 输入用户名和密码（会自动保存到 localStorage）
4. **准备数据**：
   - **LXP**：上传 Excel 文件（需包含 case_number 和 tracking_number 列）
   - **iCodent**：
     - 选择分公司（不同的 iCodent 网站）
     - 选择包含订单号的 Excel 文件（单列）
     - 选择包含图片的文件夹
5. **开始处理** - 点击"开始处理"按钮
6. **查看结果** - 在日志和失败订单标签页查看处理结果

## iCodent 工具说明

### 分公司配置
系统支持以下分公司，每个分公司使用相同的系统但不同的域名和数据库：

| 代码 | 名称 | 域名 |
|------|------|------|
| CO | iCodent | icodent.labzona.net |
| CO-1 | Crystal Smile Lab | crystalsmilelab.labzona.com |
| CO-2 | iCodent Dental Group | icodentalgroup.labzona.com |
| CO-3 | iCodent Lab Tech | icodentlabtech.seazona.cloud |
| CO-4 | Crystal Smile NY | crystalsmileny.seazona.cloud |
| CO-5/8/9 | DSO Dent | dsodent.seazona.cloud |
| CO-7 | iCodent DMV | icodentdmv.seazona.cloud |

**注意：** CO-5、CO-8、CO-9 使用同一个域名和数据库。

### Excel 文件要求
Excel 文件应包含一列订单号（只读取第一列），例如：
```
ABC123
DEF456
GHI789
```

### 文件夹结构要求
```
选择的文件夹/
├── 12345.jpg          → 订单号: 12345
├── 67890.pdf          → 订单号: 67890
├── ORDER-ABC.png      → 订单号: ORDER-ABC
└── ...
```

### 支持的文件格式
- 图片：.jpg, .jpeg, .png, .gif
- 文档：.pdf
- 压缩包：.zip

### 处理流程
1. 选择分公司（自动保存，下次无需重新选择）
2. 登录到对应的 iCodent 系统
3. 读取 Excel 文件中的订单列表
4. 验证所有订单在文件夹中都有对应文件
5. 对每个订单：
   - 搜索订单
   - 上传所有文件（如有多个）
   - 标记订单为完成
6. 显示处理结果

## 技术栈

- **Electron** - 桌面应用框架
- **Node.js** - 后端运行时
- **Axios** - HTTP 客户端
- **Cheerio** - HTML 解析
- **XLSX** - Excel 文件处理

## 配置说明

用户配置存储在浏览器的 localStorage 中：
- **LXP 配置**：`lxp_username`, `lxp_password`
- **iCodent 配置**：
  - `icodent_company` - 当前选择的分公司
  - `icodent_credentials` - JSON 对象，存储所有分公司的用户名和密码
    ```json
    {
      "https://icodentlabtech.seazona.cloud": {
        "username": "user1",
        "password": "pass1"
      },
      "https://dsodent.seazona.cloud": {
        "username": "user2",
        "password": "pass2"
      }
    }
    ```

**特性：**
- 每个分公司都有独立的用户名和密码保存
- 切换分公司时，自动加载该分公司的凭据
- 不会相互覆盖

## 注意事项

1. **分公司选择**：首次使用需要选择正确的分公司
2. 首次使用需要输入登录凭据
3. 登录凭据和分公司选择会自动保存，下次使用无需重新输入
4. 不同分公司的账号不能互通，请确保选择正确的分公司
5. 处理过程中请勿关闭应用
6. 建议在处理大量数据前先小批量测试
7. 如遇到登录失败，请检查：
   - 是否选择了正确的分公司
   - 用户名和密码是否正确
   - 该账号是否有权访问选择的分公司系统

## 开发指南

### 添加新工具

1. 创建工具的 HTML 页面（如 `new-tool.html`）
2. 创建渲染进程脚本（如 `new-tool-renderer.js`）
3. 创建自动化核心逻辑（如 `new-tool-automation.cjs`）
4. 在 `electron-main.cjs` 中添加 IPC 处理
5. 在 `preload.cjs` 中暴露 API
6. 在 `tool-selection.html` 中添加工具卡片

## 许可证

私有项目
