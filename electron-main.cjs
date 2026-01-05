const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const os = require('os');
const xlsx = require('xlsx');
const axios = require('axios');
const cheerio = require('cheerio');
const { CookieJar } = require('tough-cookie');
const { wrapper } = require('axios-cookiejar-support');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs')
    },
    title: 'LXP 自动化工具',
    autoHideMenuBar: true
  });

  // 加载工具选择页面
  mainWindow.loadFile('tool-selection.html');

  // 开发模式打开开发者工具
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// ==================== LXP 相关处理 ====================

// 选择 Excel 文件
ipcMain.handle('select-excel-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Excel Files', extensions: ['xlsx', 'xls'] }
    ]
  });

  if (result.canceled) {
    return { canceled: true };
  }

  return { canceled: false, filePath: result.filePaths[0] };
});

// 解析 Excel 文件
ipcMain.handle('parse-excel-file', async (event, filePath) => {
  try {
    const workbook = xlsx.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    
    // 转换为 JSON，使用第一行作为表头
    const data = xlsx.utils.sheet_to_json(worksheet, { 
      raw: false,
      defval: ''
    });

    // 验证数据
    const validationResult = validateExcelData(data);
    
    if (!validationResult.valid) {
      return {
        success: false,
        error: validationResult.error,
        errors: validationResult.errors
      };
    }

    return {
      success: true,
      data: validationResult.cleanedData,
      totalCount: validationResult.cleanedData.length
    };
  } catch (error) {
    return {
      success: false,
      error: `解析文件失败: ${error.message}`
    };
  }
});

// 验证 Excel 数据
function validateExcelData(data) {
  const errors = [];
  const cleanedData = [];
  const caseNumberSet = new Set();
  
  if (data.length === 0) {
    return {
      valid: false,
      error: '文件中没有数据',
      errors: ['Excel 文件为空或格式不正确']
    };
  }

  data.forEach((row, index) => {
    const rowNum = index + 2; // Excel 行号（第1行是表头）
    
    // 获取并清理数据
    let caseNumber = (row.case_number || row.Case_Number || row['Case Number'] || '').toString().trim();
    let trackingNumber = (row.tracking_number || row.Tracking_Number || row['Tracking Number'] || '').toString().trim();

    // 检查必填字段
    if (!caseNumber) {
      errors.push(`第 ${rowNum} 行: case_number 不能为空`);
      return;
    }

    if (!trackingNumber) {
      errors.push(`第 ${rowNum} 行: tracking_number 不能为空`);
      return;
    }

    // 检查重复的 case_number
    if (caseNumberSet.has(caseNumber)) {
      errors.push(`第 ${rowNum} 行: case_number "${caseNumber}" 重复`);
      return;
    }

    caseNumberSet.add(caseNumber);
    
    cleanedData.push({
      case_number: caseNumber,
      tracking_number: trackingNumber
    });
  });

  if (errors.length > 0) {
    return {
      valid: false,
      error: `发现 ${errors.length} 个错误`,
      errors: errors
    };
  }

  return {
    valid: true,
    cleanedData: cleanedData,
    errors: []
  };
}

// 开始处理 - 直接在主进程中运行自动化逻辑
ipcMain.handle('start-processing', async (event, options) => {
  const { operation, data, config } = options;
  
  try {
    // 发送开始消息
    event.sender.send('processing-log', {
      type: 'info',
      message: `========== 开始执行 ${operation === 'inbound' ? '入库' : '出库'} 操作 ==========`
    });

    // 导入自动化逻辑
    const { LXPAutomation, Logger } = require('./automation-core.cjs');
    
    // 设置日志回调
    Logger.setCallback((type, message) => {
      event.sender.send('processing-log', { type, message });
    });
    
    // 创建自动化实例
    const automation = new LXPAutomation(config, data);
    
    // 设置进度回调
    automation.setProgressCallback((current, total) => {
      event.sender.send('processing-progress', { current, total });
    });
    
    // 执行自动化流程
    const result = await automation.run(operation);
    
    event.sender.send('processing-log', {
      type: 'success',
      message: '✓ 处理完成！'
    });
    
    return {
      success: true,
      successCount: result.successCount,
      failedCases: result.failedCases
    };

  } catch (error) {
    event.sender.send('processing-log', {
      type: 'error',
      message: `处理失败: ${error.message}`
    });
    
    console.error('详细错误:', error);
    
    return {
      success: false,
      error: error.message
    };
  }
});

// ==================== iCodent 相关处理 ====================

// 选择文件夹
ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });

  if (result.canceled) {
    return { canceled: true };
  }

  const folderPath = result.filePaths[0];
  
  try {
    // 读取文件夹中的所有文件
    const files = await fs.readdir(folderPath);
    
    // 过滤出图片文件，并提取订单号
    // 支持两种命名格式：订单号.jpg 和 订单号-1.jpg
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.pdf', '.zip'];
    const fileList = [];
    
    for (const file of files) {
      const ext = path.extname(file).toLowerCase();
      if (imageExtensions.includes(ext)) {
        const baseName = path.basename(file, ext);
        const fullPath = path.join(folderPath, file);
        
        // 提取订单号：支持 "订单号" 或 "订单号-数字" 格式
        let orderNumber = baseName;
        const match = baseName.match(/^(.+)-\d+$/);
        if (match) {
          orderNumber = match[1]; // 提取订单号部分（去除 -数字）
        }
        
        fileList.push({
          orderNumber: orderNumber,
          fileName: file,
          filePath: fullPath
        });
      }
    }
    
    return {
      canceled: false,
      folderPath: folderPath,
      files: fileList
    };
  } catch (error) {
    return {
      canceled: false,
      folderPath: folderPath,
      files: [],
      error: error.message
    };
  }
});

// 解析 iCodent Excel 文件（只有一列订单号）
ipcMain.handle('parse-icodent-excel', async (event, filePath) => {
  try {
    const workbook = xlsx.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    
    // 转换为 JSON
    const data = xlsx.utils.sheet_to_json(worksheet, { 
      header: 1, // 使用数组格式，不使用表头
      raw: false,
      defval: ''
    });

    // 提取所有非空的订单号
    const orders = [];
    const orderSet = new Set();
    
    data.forEach((row, index) => {
      if (!row || row.length === 0) return;
      
      // 取第一列作为订单号
      const orderNumber = String(row[0] || '').trim();
      
      if (orderNumber && !orderSet.has(orderNumber)) {
        orders.push(orderNumber);
        orderSet.add(orderNumber);
      }
    });

    if (orders.length === 0) {
      return {
        success: false,
        error: 'Excel 文件中没有找到订单号'
      };
    }

    return {
      success: true,
      orders: orders,
      totalCount: orders.length
    };
  } catch (error) {
    return {
      success: false,
      error: `解析文件失败: ${error.message}`
    };
  }
});

// 开始 iCodent 处理
ipcMain.handle('start-icodent-processing', async (event, options) => {
  const { config, orders } = options;
  
  try {
    event.sender.send('icodent-log', {
      type: 'info',
      message: '========== 开始执行 iCodent 自动化处理 =========='
    });

    // 导入 iCodent 自动化逻辑
    const { ICodentAutomation, Logger } = require('./icodent-automation.cjs');
    
    // 设置日志回调
    Logger.setCallback((type, message) => {
      event.sender.send('icodent-log', { type, message });
    });
    
    // 构建订单数据：每个订单可能有多个文件
    const ordersData = {
      orders: orders.map(order => ({
        orderNumber: order.orderNumber,
        files: order.files // 文件路径数组
      }))
    };
    
    // 创建自动化实例
    const automation = new ICodentAutomation(config, ordersData);
    
    // 设置进度回调
    automation.setProgressCallback((progressData) => {
      event.sender.send('icodent-progress', progressData);
    });
    
    // 执行自动化流程
    const result = await automation.run();
    
    event.sender.send('icodent-log', {
      type: 'success',
      message: '✓ 处理完成！'
    });
    
    return {
      success: true,
      successCount: result.success.length,
      failedCases: result.failed.map(f => ({
        orderNumber: f.orderNumber,
        error: f.error
      }))
    };

  } catch (error) {
    event.sender.send('icodent-log', {
      type: 'error',
      message: `处理失败: ${error.message}`
    });
    
    console.error('详细错误:', error);
    
    return {
      success: false,
      error: error.message
    };
  }
});

// 

// 注: 不再使用 config.json，配置改为由前端 localStorage 管理
