const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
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

    // 设置 Cloudflare 人机验证回调
    automation.setChallengeCallback(async (baseUrl, username, password) => {
      event.sender.send('icodent-log', {
        type: 'warning',
        message: '检测到 Cloudflare 人机验证，请在弹出的窗口中完成验证...'
      });
      return await openChallengeWindow(baseUrl, username, password);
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

/**
 * 打开 Cloudflare 人机验证窗口
 * @param {string} baseUrl - 网站基础 URL
 * @param {string} username - 用户名
 * @param {string} password - 密码
 * @returns {Promise<Array>} - 返回 cookies 数组
 */
async function openChallengeWindow(baseUrl, username, password) {
  return new Promise((resolve, reject) => {
    // 创建可见的浏览器窗口
    const challengeWindow = new BrowserWindow({
      width: 800,
      height: 700,
      show: true, // 显示窗口让用户完成验证
      title: '请完成人机验证 - 登录后自动关闭',
      parent: mainWindow,
      modal: true, // 模态窗口
      closable: true, // 允许关闭但会有提示
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true
      }
    });

    const loginUrl = `${baseUrl}/Login.aspx?ReturnUrl=%2fDashboard.aspx`;
    let checkInterval = null;
    let loginAttempted = false;
    let loginSubmitted = false; // 标记登录是否已提交
    let loginCompleted = false; // 标记登录是否完成
    let resolveOrRejectCalled = false; // 防止重复调用

    console.log(`[Challenge] 打开验证窗口，加载 URL: ${loginUrl}`);

    // 安全的 resolve/reject 包装
    const safeResolve = (cookies) => {
      if (resolveOrRejectCalled) return;
      resolveOrRejectCalled = true;
      clearInterval(checkInterval);
      resolve(cookies);
    };
    
    const safeReject = (error) => {
      if (resolveOrRejectCalled) return;
      resolveOrRejectCalled = true;
      clearInterval(checkInterval);
      reject(error);
    };

    // 监听页面加载完成
    challengeWindow.webContents.on('did-finish-load', () => {
      const currentUrl = challengeWindow.webContents.getURL();
      console.log(`[Challenge] 页面加载完成: ${currentUrl}`);
    });

    // 监听页面导航
    challengeWindow.webContents.on('did-navigate', (event, url) => {
      console.log(`[Challenge] 页面导航到: ${url}`);
      
      // 检查是否导航到了非登录页面（表示登录成功）
      try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname.toLowerCase();
        // 如果不在登录页面，说明登录成功
        if (!pathname.includes('login') && loginSubmitted) {
          console.log(`[Challenge] ✓ 检测到导航离开登录页，到达: ${pathname}`);
          loginCompleted = true;
        }
      } catch (e) {
        // URL 解析失败，忽略
      }
    });

    // 监听页面内导航
    challengeWindow.webContents.on('did-navigate-in-page', (event, url) => {
      console.log(`[Challenge] 页面内导航: ${url}`);
    });

    // 轮询检测页面状态
    checkInterval = setInterval(async () => {
      if (challengeWindow.isDestroyed()) {
        console.log('[Challenge] 窗口已销毁，停止检测');
        clearInterval(checkInterval);
        return;
      }

      try {
        // 检查页面状态
        const pageState = await challengeWindow.webContents.executeJavaScript(`
          ({
            title: document.title,
            url: location.href,
            hasPasswordField: !!document.querySelector('input[type="password"]'),
            hasViewState: !!document.querySelector('input[name="__VIEWSTATE"]'),
            hasChallenge: document.title.includes('moment') || 
                          document.title.includes('Just a') ||
                          !!document.querySelector('[class*="cf-turnstile"]') ||
                          !!document.querySelector('iframe[src*="challenge"]') ||
                          !!document.querySelector('#challenge-running') ||
                          document.body.innerText.includes('确认您是真人') ||
                          document.body.innerText.includes('Verify you are human') ||
                          document.body.innerText.includes('Checking your browser') ||
                          document.body.innerText.includes('Enable JavaScript'),
            hasCfClearance: document.cookie.includes('cf_clearance'),
            bodyLength: document.body.innerText.length
          })
        `);

        console.log(`[Challenge] 状态: url="${pageState.url}", hasPassword=${pageState.hasPasswordField}, hasChallenge=${pageState.hasChallenge}, loginSubmitted=${loginSubmitted}`);

        // 如果是挑战页面，等待用户完成验证
        if (pageState.hasChallenge) {
          loginAttempted = false; // 重置登录状态
          loginSubmitted = false;
          console.log('[Challenge] 检测到 Cloudflare 挑战，等待用户完成验证...');
          return;
        }

        // 检查是否已登录成功 - 只要不在登录页面，就认为登录成功
        try {
          const urlObj = new URL(pageState.url);
          const pathname = urlObj.pathname.toLowerCase();
          
          // 如果不在登录页面，且登录已提交，说明登录成功
          // 可能跳转到 Dashboard、Tasks、Orders 等任何页面
          if (!pathname.includes('login') && loginSubmitted) {
            console.log(`[Challenge] ✓ 已跳转到 ${pathname}，登录成功！`);
            loginCompleted = true;
            const cookies = await session.defaultSession.cookies.get({ url: baseUrl });
            console.log(`[Challenge] 获取到 ${cookies.length} 个 cookies:`);
            cookies.forEach(c => console.log(`  - ${c.name}: ${c.value.substring(0, 20)}...`));
            if (!challengeWindow.isDestroyed()) {
              challengeWindow.close();
            }
            safeResolve(cookies);
            return;
          }
        } catch (e) {
          // URL 解析失败，继续检测
        }

        // 如果登录已提交但仍在登录页，等待响应
        if (loginSubmitted) {
          console.log('[Challenge] 登录已提交，等待页面跳转...');
          return;
        }

        // 如果有密码框和 ViewState，说明是正常的登录页面，自动填充并提交
        if (pageState.hasPasswordField && pageState.hasViewState && !loginAttempted) {
          loginAttempted = true;
          console.log('[Challenge] 检测到登录表单，准备自动填充...');
          console.log(`[Challenge] 用户名: ${username}, 密码长度: ${password?.length || 0}`);
          
          // 等待表单完全加载
          await new Promise(r => setTimeout(r, 800));

          // 填充表单
          const fillResult = await challengeWindow.webContents.executeJavaScript(`
            (function() {
              let result = { username: false, password: false, button: false };
              
              // 查找用户名输入框
              const usernameInput = document.querySelector('input[type="text"]');
              if (usernameInput) {
                usernameInput.value = ${JSON.stringify(username)};
                usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
                usernameInput.dispatchEvent(new Event('change', { bubbles: true }));
                result.username = true;
              }

              // 查找密码输入框
              const passwordInput = document.querySelector('input[type="password"]');
              if (passwordInput) {
                passwordInput.value = ${JSON.stringify(password)};
                passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
                passwordInput.dispatchEvent(new Event('change', { bubbles: true }));
                result.password = true;
              }

              // 查找提交按钮
              const submitBtn = document.querySelector('input[type="submit"]') 
                             || document.querySelector('button[type="submit"]');
              result.button = !!submitBtn;
              
              return result;
            })();
          `);
          
          console.log(`[Challenge] 表单填充结果: username=${fillResult.username}, password=${fillResult.password}, button=${fillResult.button}`);
          
          if (!fillResult.username || !fillResult.password || !fillResult.button) {
            console.log('[Challenge] 表单填充不完整，等待下次检测...');
            loginAttempted = false;
            return;
          }
          
          // 等待一下再点击提交
          await new Promise(r => setTimeout(r, 500));
          
          // 点击提交按钮
          await challengeWindow.webContents.executeJavaScript(`
            (function() {
              const submitBtn = document.querySelector('input[type="submit"]') 
                             || document.querySelector('button[type="submit"]');
              if (submitBtn) {
                submitBtn.click();
                return true;
              }
              return false;
            })();
          `);
          
          loginSubmitted = true;
          console.log('[Challenge] ✓ 登录表单已提交，等待响应（可能触发 Cloudflare）...');
        }

      } catch (err) {
        // 页面可能还在加载中，忽略错误
        console.log(`[Challenge] 检测错误 (可忽略): ${err.message}`);
      }
    }, 2000); // 每2秒检查一次，给更多时间

    // 窗口关闭事件
    challengeWindow.on('closed', async () => {
      console.log(`[Challenge] 窗口被关闭, loginCompleted=${loginCompleted}`);
      
      // 只有登录完成才 resolve
      if (loginCompleted) {
        try {
          const cookies = await session.defaultSession.cookies.get({ url: baseUrl });
          console.log(`[Challenge] 登录完成，获取到 ${cookies.length} 个 cookies`);
          safeResolve(cookies);
        } catch (err) {
          safeResolve([]);
        }
      } else {
        safeReject(new Error('验证窗口被关闭，登录未完成'));
      }
    });

    // 阻止窗口被意外关闭（用户可以手动关闭但会提示）
    challengeWindow.on('close', (e) => {
      if (!loginCompleted && !resolveOrRejectCalled) {
        console.log('[Challenge] ⚠ 尝试关闭窗口，但登录未完成！');
        // 打印调用栈帮助诊断
        console.log('[Challenge] 调用栈:', new Error().stack);
      }
    });

    // 监听渲染进程崩溃
    challengeWindow.webContents.on('render-process-gone', (event, details) => {
      console.log(`[Challenge] 渲染进程崩溃: ${details.reason}`);
    });

    // 监听页面加载失败
    challengeWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
      console.log(`[Challenge] 页面加载失败: ${errorCode} - ${errorDescription}`);
    });

    // 监听新窗口请求（可能是页面尝试打开新窗口）
    challengeWindow.webContents.setWindowOpenHandler(({ url }) => {
      console.log(`[Challenge] 页面尝试打开新窗口: ${url}`);
      return { action: 'deny' };
    });

    // 超时处理（3分钟）
    setTimeout(() => {
      if (!challengeWindow.isDestroyed() && !resolveOrRejectCalled) {
        console.log('[Challenge] 验证超时，关闭窗口');
        challengeWindow.close();
        safeReject(new Error('人机验证超时'));
      }
    }, 180000);

    // 加载登录页面
    challengeWindow.loadURL(loginUrl);
  });
}

// 

// 注: 不再使用 config.json，配置改为由前端 localStorage 管理
