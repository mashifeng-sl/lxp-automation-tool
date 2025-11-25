const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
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
  }
});
