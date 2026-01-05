const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ==================== LXP 相关 API ====================
  // 选择 Excel 文件
  selectExcelFile: () => ipcRenderer.invoke('select-excel-file'),
  
  // 解析 Excel 文件
  parseExcelFile: (filePath) => ipcRenderer.invoke('parse-excel-file', filePath),
  
  // 开始处理
  startProcessing: (options) => ipcRenderer.invoke('start-processing', options),
  
  // 监听处理日志
  onProcessingLog: (callback) => {
    ipcRenderer.on('processing-log', (event, data) => callback(data));
  },
  
  // 监听处理进度
  onProcessingProgress: (callback) => {
    ipcRenderer.on('processing-progress', (event, data) => callback(data));
  },

  // ==================== iCodent 相关 API ====================
  // 选择文件夹
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  
  // 解析 iCodent Excel 文件
  parseICodentExcel: (filePath) => ipcRenderer.invoke('parse-icodent-excel', filePath),
  
  // 开始 iCodent 处理
  startICodentProcessing: (options) => ipcRenderer.invoke('start-icodent-processing', options),
  
  // 监听 iCodent 处理日志
  onICodentLog: (callback) => {
    ipcRenderer.on('icodent-log', (event, data) => callback(data));
  },
  
  // 监听 iCodent 处理进度
  onICodentProgress: (callback) => {
    ipcRenderer.on('icodent-progress', (event, data) => callback(data));
  }
});
