/**
 * iCodent 工具渲染进程脚本
 */

// 全局状态
let selectedFolder = null;
let selectedFiles = [];
let selectedExcelPath = null;
let excelOrders = [];
let isProcessing = false;

// 从 localStorage 加载配置
function loadConfig() {
  const company = localStorage.getItem('icodent_company') || 'https://icodentlabtech.seazona.cloud';
  
  // 先设置分公司
  document.getElementById('company').value = company;
  
  // 加载该分公司的用户名和密码
  loadCredentialsForCompany(company);
}

// 加载指定分公司的凭据
function loadCredentialsForCompany(company) {
  if (!company) {
    document.getElementById('username').value = '';
    document.getElementById('password').value = '';
    return;
  }
  
  // 从 localStorage 读取所有分公司的凭据
  const allCredentials = JSON.parse(localStorage.getItem('icodent_credentials') || '{}');
  const credentials = allCredentials[company] || { username: '', password: '' };
  
  document.getElementById('username').value = credentials.username;
  document.getElementById('password').value = credentials.password;
}

// 保存配置到 localStorage
function saveConfig() {
  const company = document.getElementById('company').value.trim();
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();
  
  // 保存当前选择的分公司
  localStorage.setItem('icodent_company', company);
  
  // 保存该分公司的凭据
  saveCredentialsForCompany(company, username, password);
}

// 保存指定分公司的凭据
function saveCredentialsForCompany(company, username, password) {
  if (!company) return;
  
  // 读取所有分公司的凭据
  const allCredentials = JSON.parse(localStorage.getItem('icodent_credentials') || '{}');
  
  // 更新当前分公司的凭据
  allCredentials[company] = { username, password };
  
  // 保存回 localStorage
  localStorage.setItem('icodent_credentials', JSON.stringify(allCredentials));
}

// 选择 Excel 文件
async function selectExcel() {
  if (isProcessing) return;
  
  const result = await window.electronAPI.selectExcelFile();
  
  if (!result.canceled && result.filePath) {
    selectedExcelPath = result.filePath;
    
    // 解析 Excel
    const parseResult = await window.electronAPI.parseICodentExcel(selectedExcelPath);
    
    if (parseResult.success) {
      excelOrders = parseResult.orders || [];
      
      // 更新UI
      const uploadArea = document.getElementById('excelUploadArea');
      const placeholder = document.getElementById('excelPlaceholder');
      const excelInfo = document.getElementById('excelInfo');
      
      uploadArea.classList.add('has-folder');
      placeholder.style.display = 'none';
      excelInfo.style.display = 'block';
      excelInfo.innerHTML = `
        <strong>已选择:</strong> ${selectedExcelPath.split('\\').pop()}<br>
        <strong>订单数量:</strong> ${excelOrders.length} 个
      `;
      
      // 检查是否可以开始处理
      updateStartButton();
    } else {
      alert(`解析 Excel 失败: ${parseResult.error}`);
    }
  }
}

// 选择文件夹
async function selectFolder() {
  if (isProcessing) return;
  
  const result = await window.electronAPI.selectFolder();
  
  if (!result.canceled && result.folderPath) {
    selectedFolder = result.folderPath;
    selectedFiles = result.files || [];
    
    // 更新UI
    const uploadArea = document.getElementById('folderUploadArea');
    const placeholder = document.getElementById('folderPlaceholder');
    const folderInfo = document.getElementById('folderInfo');
    const fileList = document.getElementById('fileList');
    
    uploadArea.classList.add('has-folder');
    placeholder.style.display = 'none';
    folderInfo.style.display = 'block';
    folderInfo.innerHTML = `
      <strong>已选择:</strong> ${selectedFolder}<br>
      <strong>文件数量:</strong> ${selectedFiles.length} 个
    `;
    
    // 显示文件列表
    if (selectedFiles.length > 0) {
      fileList.style.display = 'block';
      
      // 按订单号分组显示文件
      const filesByOrder = {};
      selectedFiles.forEach(file => {
        const orderNumber = file.orderNumber;
        if (!filesByOrder[orderNumber]) {
          filesByOrder[orderNumber] = [];
        }
        filesByOrder[orderNumber].push(file.fileName);
      });
      
      fileList.innerHTML = Object.keys(filesByOrder).sort().map(orderNumber => {
        const files = filesByOrder[orderNumber];
        if (files.length === 1) {
          return `<div class="file-item">📄 订单号: ${orderNumber} → ${files[0]}</div>`;
        } else {
          return `<div class="file-item">📄 订单号: ${orderNumber} → ${files.length} 个文件</div>`;
        }
      }).join('');
    }
    
    // 检查是否可以开始处理
    updateStartButton();
  }
}

// 更新开始按钮状态
function updateStartButton() {
  const company = document.getElementById('company').value.trim();
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();
  const startBtn = document.getElementById('startBtn');
  
  const canStart = company && username && password && excelOrders.length > 0 && selectedFiles.length > 0 && !isProcessing;
  startBtn.disabled = !canStart;
}

// 切换标签页
function switchTab(tabName) {
  // 更新标签按钮状态
  document.querySelectorAll('.tab').forEach(tab => {
    tab.classList.remove('active');
  });
  event.target.classList.add('active');
  
  // 更新标签内容显示
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.remove('active');
  });
  
  if (tabName === 'logs') {
    document.getElementById('logsTab').classList.add('active');
  } else if (tabName === 'failed') {
    document.getElementById('failedTab').classList.add('active');
  }
}

// 添加日志
function addLog(type, message) {
  const logContainer = document.getElementById('logContainer');
  const logEntry = document.createElement('div');
  logEntry.className = `log-entry ${type}`;
  
  const timestamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  logEntry.textContent = `[${timestamp}] ${message}`;
  
  logContainer.appendChild(logEntry);
  logContainer.scrollTop = logContainer.scrollHeight;
}

// 更新进度
function updateProgress(current, total) {
  const progressSection = document.getElementById('progressSection');
  const progressBar = document.getElementById('progressBar');
  const progressText = document.getElementById('progressText');
  
  progressSection.style.display = 'block';
  
  const percentage = Math.round((current / total) * 100);
  progressBar.style.width = `${percentage}%`;
  progressText.textContent = `处理进度: ${current} / ${total} (${percentage}%)`;
}

// 显示失败订单
function displayFailedCases(failedCases) {
  const container = document.getElementById('failedCasesContainer');
  
  if (!failedCases || failedCases.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M8 14s1.5 2 4 2 4-2 4-2"></path>
          <line x1="9" y1="9" x2="9.01" y2="9"></line>
          <line x1="15" y1="9" x2="15.01" y2="9"></line>
        </svg>
        <div>太棒了！所有订单都处理成功</div>
      </div>
    `;
    return;
  }
  
  container.innerHTML = failedCases.map(item => `
    <div class="failed-item">
      <div class="failed-item-header">
        <span class="case-info">订单号: ${item.orderNumber}</span>
        <span class="badge badge-error">失败</span>
      </div>
      <div class="failed-item-detail">
        <strong>错误信息:</strong> ${item.error || '未知错误'}
      </div>
    </div>
  `).join('');
}

// 开始处理
async function startProcessing() {
  if (isProcessing) return;
  
  // 保存配置
  saveConfig();
  
  const company = document.getElementById('company').value.trim();
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value.trim();
  
  if (!company) {
    alert('请选择分公司');
    return;
  }
  
  if (!username || !password) {
    alert('请填写用户名和密码');
    return;
  }
  
  if (excelOrders.length === 0) {
    alert('请选择包含订单号的 Excel 文件');
    return;
  }
  
  if (selectedFiles.length === 0) {
    alert('请选择包含文件的文件夹');
    return;
  }
  
  // 验证：检查 Excel 中的订单在文件夹中是否存在
  const filesByOrder = {};
  selectedFiles.forEach(file => {
    const orderNumber = file.orderNumber;
    if (!filesByOrder[orderNumber]) {
      filesByOrder[orderNumber] = [];
    }
    filesByOrder[orderNumber].push(file);
  });
  
  const missingOrders = [];
  excelOrders.forEach(orderNumber => {
    if (!filesByOrder[orderNumber] || filesByOrder[orderNumber].length === 0) {
      missingOrders.push(orderNumber);
    }
  });
  
  if (missingOrders.length > 0) {
    const missingList = missingOrders.slice(0, 10).join('\n');
    const moreText = missingOrders.length > 10 ? `\n... 还有 ${missingOrders.length - 10} 个订单` : '';
    const userChoice = confirm(
      `⚠️ 发现 ${missingOrders.length} 个订单在文件夹中找不到对应的文件:\n\n${missingList}${moreText}\n\n` +
      `这些订单将会被跳过，无法上传文件。\n\n` +
      `点击"确定"忽略并继续执行\n` +
      `点击"取消"停止执行并检查文件`
    );
    
    if (!userChoice) {
      // 用户选择取消，停止执行
      return;
    }
    
    // 用户选择继续，记录警告信息
    addLog('warning', `⚠️ 检测到 ${missingOrders.length} 个订单缺少文件，用户选择继续执行`);
    missingOrders.forEach(orderNum => {
      addLog('warning', `  - 订单 ${orderNum} 没有对应的文件`);
    });
  }
  
  // 切换到日志标签
  const logsTab = document.querySelector('.tab');
  logsTab.click();
  
  // 清空之前的日志和失败订单
  document.getElementById('logContainer').innerHTML = '';
  displayFailedCases([]);
  
  // 开始处理
  isProcessing = true;
  updateStartButton();
  
  addLog('info', '========== 开始执行 iCodent 自动化处理 ==========');
  addLog('info', `共有 ${excelOrders.length} 个订单需要处理`);
  
  try {
    // 构建订单文件映射
    const ordersWithFiles = excelOrders.map(orderNumber => {
      const files = filesByOrder[orderNumber] || [];
      return {
        orderNumber: orderNumber,
        files: files.map(f => f.filePath)
      };
    });
    
    const result = await window.electronAPI.startICodentProcessing({
      config: { 
        baseUrl: company,
        username, 
        password 
      },
      orders: ordersWithFiles
    });
    
    if (result.success) {
      addLog('success', `✓ 处理完成！成功: ${result.successCount}, 失败: ${result.failedCases.length}`);
      
      // 显示失败订单
      if (result.failedCases && result.failedCases.length > 0) {
        displayFailedCases(result.failedCases);
      }
    } else {
      addLog('error', `× 处理失败: ${result.error}`);
    }
  } catch (error) {
    addLog('error', `× 处理过程出错: ${error.message}`);
  } finally {
    isProcessing = false;
    updateStartButton();
  }
}

// 监听处理日志
window.electronAPI.onICodentLog((data) => {
  addLog(data.type, data.message);
});

// 监听处理进度
window.electronAPI.onICodentProgress((data) => {
  // data 包含 { current, total, orderNumber, status }
  updateProgress(data.current, data.total);
});

// 监听输入变化
document.getElementById('company').addEventListener('change', (e) => {
  const company = e.target.value;
  // 切换分公司时，自动加载该分公司的凭据
  loadCredentialsForCompany(company);
  updateStartButton();
});
document.getElementById('username').addEventListener('input', updateStartButton);
document.getElementById('password').addEventListener('input', updateStartButton);

// 页面加载时加载配置
window.addEventListener('DOMContentLoaded', () => {
  loadConfig();
  updateStartButton();
});
