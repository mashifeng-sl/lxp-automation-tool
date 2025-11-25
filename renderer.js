// 全局状态
let selectedFile = null;
let parsedData = null;
let isProcessing = false;
let failedCases = [];

// DOM 元素
const elements = {
  username: document.getElementById('username'),
  password: document.getElementById('password'),
  operation: document.getElementById('operation'),
  fileUploadArea: document.getElementById('file-upload-area'),
  fileInput: document.getElementById('file-input'),
  uploadPrompt: document.getElementById('upload-prompt'),
  fileInfo: document.getElementById('file-info'),
  validationStatus: document.getElementById('validation-status'),
  startBtn: document.getElementById('start-btn'),
  progressBar: document.getElementById('progress-bar'),
  progressText: document.getElementById('progress-text'),
  logContainer: document.getElementById('log-container'),
  failedCasesContainer: document.getElementById('failed-cases-container'),
  tabs: document.querySelectorAll('.tab'),
  tabContents: document.querySelectorAll('.tab-content')
};

// 初始化
async function init() {
  // 从 localStorage 加载配置
  const savedUsername = localStorage.getItem('lxp_username');
  const savedPassword = localStorage.getItem('lxp_password');
  
  if (savedUsername) elements.username.value = savedUsername;
  if (savedPassword) elements.password.value = savedPassword;

  // 监听处理日志
  window.electronAPI.onProcessingLog((data) => {
    addLog(data.type, data.message);
  });

  // 监听处理进度
  window.electronAPI.onProcessingProgress((data) => {
    updateProgress(data.current, data.total);
  });

  // 监听标签页切换
  elements.tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      switchTab(tab.dataset.tab);
    });
  });

  // 文件上传区域点击
  elements.fileUploadArea.addEventListener('click', async () => {
    // 使用 Electron 的文件选择对话框
    const result = await window.electronAPI.selectExcelFile();
    if (result && !result.canceled && result.filePath) {
      await loadExcelFile(result.filePath);
    }
  });

  // 也支持直接点击 input（虽然隐藏了）
  elements.fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (file) {
      // Electron 中文件对象有 path 属性
      const filePath = file.path || file.name;
      if (file.path) {
        await loadExcelFile(file.path);
      } else {
        alert('无法获取文件路径，请使用文件选择对话框');
      }
    }
  });
}

// 切换标签页
function switchTab(tabName) {
  elements.tabs.forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  
  elements.tabContents.forEach(content => {
    content.classList.toggle('active', content.id === `${tabName}-content`);
  });
}

// 加载 Excel 文件
async function loadExcelFile(filePath) {
  selectedFile = filePath;
  
  // 显示文件信息
  elements.uploadPrompt.style.display = 'none';
  elements.fileInfo.style.display = 'block';
  elements.fileInfo.textContent = `📄 ${filePath.split('\\').pop()} - 解析中...`;
  elements.validationStatus.style.display = 'none';
  
  // 解析文件
  const result = await window.electronAPI.parseExcelFile(filePath);
  
  if (result.success) {
    parsedData = result.data;
    
    // 显示成功状态
    elements.fileInfo.textContent = `📄 ${filePath.split('\\').pop()} - ${result.totalCount} 条记录`;
    elements.fileUploadArea.classList.add('has-file');
    
    elements.validationStatus.style.display = 'block';
    elements.validationStatus.className = 'validation-status success';
    elements.validationStatus.textContent = `✓ 验证通过，共 ${result.totalCount} 条数据`;
    
    elements.startBtn.disabled = false;
  } else {
    parsedData = null;
    
    // 显示错误状态
    elements.fileInfo.textContent = `📄 ${filePath.split('\\').pop()} - 验证失败`;
    elements.fileUploadArea.classList.remove('has-file');
    
    elements.validationStatus.style.display = 'block';
    elements.validationStatus.className = 'validation-status error';
    
    if (result.errors && result.errors.length > 0) {
      elements.validationStatus.innerHTML = `
        <div style="font-weight: 600; margin-bottom: 8px;">✗ 验证失败</div>
        <ul style="margin: 0; padding-left: 20px; font-size: 12px;">
          ${result.errors.map(err => `<li>${err}</li>`).join('')}
        </ul>
      `;
    } else {
      elements.validationStatus.textContent = `✗ ${result.error}`;
    }
    
    elements.startBtn.disabled = true;
  }
}

// 开始处理
elements.startBtn.addEventListener('click', async () => {
  if (isProcessing || !parsedData) return;

  // 验证配置
  const username = elements.username.value.trim();
  const password = elements.password.value.trim();
  
  if (!username || !password) {
    alert('请先填写用户名和密码');
    return;
  }

  const operation = elements.operation.value;

  try {
    // 开始处理
    isProcessing = true;
    failedCases = [];
    elements.startBtn.disabled = true;
    elements.startBtn.textContent = '处理中...';
    elements.logContainer.innerHTML = '';
    
    // 切换到日志标签页
    switchTab('logs');
    
    // 重置进度
    updateProgress(0, parsedData.length);
    addLog('info', `开始处理 ${operation === 'inbound' ? '入库' : '出库'} 操作...`);
    addLog('info', `共 ${parsedData.length} 条数据`);

    // 转换数据格式
    const cases = parsedData.map(item => ({
      tracking_number: item.tracking_number,
      case_number: item.case_number
    }));

    // 调用主进程
    const result = await window.electronAPI.startProcessing({
      operation: operation,
      data: { cases: cases },
      config: { username, password }
    });

    if (result.success) {
      addLog('success', '\n========== 处理完成 ==========');
      addLog('info', `成功: ${result.successCount} 条`);
      
      // 显示失败数据
      if (result.failedCases && result.failedCases.length > 0) {
        addLog('warning', `失败: ${result.failedCases.length} 条`);
        failedCases = result.failedCases;
        displayFailedCases(result.failedCases);
        
        // 保存凭证到 localStorage（只有在至少部分成功时）
        if (result.successCount > 0) {
          localStorage.setItem('lxp_username', username);
          localStorage.setItem('lxp_password', password);
          addLog('info', '登录凭证已保存');
        }
      } else {
        addLog('success', '全部成功！');
        
        // 保存凭证到 localStorage
        localStorage.setItem('lxp_username', username);
        localStorage.setItem('lxp_password', password);
        addLog('info', '登录凭证已保存');
        
        // 清空失败记录显示
        displayFailedCases([]);
      }
    } else {
      addLog('error', `处理失败: ${result.error}`);
    }
  } catch (error) {
    console.error('处理过程中发生错误:', error);
    addLog('error', `处理异常: ${error.message || '未知错误'}`);
    addLog('error', '请检查网络连接或重试');
  } finally {
    // 确保无论成功还是失败都重置按钮状态
    isProcessing = false;
    elements.startBtn.disabled = false;
    elements.startBtn.textContent = '开始处理';
  }
});

// 更新进度
function updateProgress(current, total) {
  const percent = total > 0 ? Math.round((current / total) * 100) : 0;
  elements.progressBar.style.width = `${percent}%`;
  elements.progressText.textContent = `进度: ${current}/${total} (${percent}%)`;
}

// 添加日志
function addLog(type, message) {
  const logEntry = document.createElement('div');
  logEntry.className = `log-entry ${type}`;
  
  const timestamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  logEntry.textContent = `[${timestamp}] ${message}`;
  
  elements.logContainer.appendChild(logEntry);
  elements.logContainer.scrollTop = elements.logContainer.scrollHeight;
}

// 显示失败记录
function displayFailedCases(cases) {
  const container = elements.failedCasesContainer;
  
  if (!cases || cases.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/>
        </svg>
        <p>所有数据处理成功！</p>
      </div>
    `;
    return;
  }

  let html = '';
  cases.forEach((item, index) => {
    html += `
      <div class="failed-item">
        <div class="failed-item-header">
          <div class="case-info">
            #${index + 1} - Case: ${item.case_number || 'N/A'}
          </div>
          <span class="badge badge-error">失败</span>
        </div>
        <div class="failed-item-detail">
          <div><strong>Tracking Number:</strong> ${item.tracking_number || 'N/A'}</div>
          <div style="margin-top: 4px; color: #ff4d4f;"><strong>错误:</strong> ${item.error || '未知错误'}</div>
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

// 初始化应用
init();
