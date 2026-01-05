/**
 * iCodent 自动化工具测试脚本
 * 使用方法:
 * 1. 复制 icodent-data.example.json 为 icodent-data.json
 * 2. 在 icodent-data.json 中填入订单号
 * 3. 设置环境变量或修改下面的配置
 * 4. 运行: node icodent-test.js
 */

const { ICodentAutomation, Logger } = require('./icodent-automation.cjs');
const fs = require('fs');
const path = require('path');

// 配置（也可以从环境变量读取）
const config = {
  baseUrl: process.env.ICODENT_BASE_URL || 'https://icodentlabtech.seazona.cloud', // 默认 CO-3
  username: process.env.ICODENT_USERNAME || 'your-username',
  password: process.env.ICODENT_PASSWORD || 'your-password'
};

// 读取数据文件
const dataFilePath = path.join(__dirname, 'icodent-data.json');
let data;

try {
  if (!fs.existsSync(dataFilePath)) {
    console.error('错误: 找不到 icodent-data.json 文件');
    console.error('请复制 icodent-data.example.json 为 icodent-data.json 并填入实际数据');
    process.exit(1);
  }
  
  const dataContent = fs.readFileSync(dataFilePath, 'utf-8');
  data = JSON.parse(dataContent);
} catch (error) {
  console.error('读取数据文件失败:', error.message);
  process.exit(1);
}

// 运行自动化
async function main() {
  try {
    console.log('iCodent 自动化工具');
    console.log('====================');
    
    // 检查配置
    if (config.username === 'your-username' || config.password === 'your-password') {
      console.error('错误: 请先配置用户名和密码');
      console.error('方法1: 设置环境变量 ICODENT_USERNAME 和 ICODENT_PASSWORD');
      console.error('方法2: 修改本文件中的 config 对象');
      process.exit(1);
    }
    
    // 创建自动化实例
    const automation = new ICodentAutomation(config, data);
    
    // 设置进度回调（可选）
    automation.setProgressCallback((progress) => {
      console.log(`进度: ${progress.current}/${progress.total} - ${progress.orderNumber} - ${progress.status}`);
    });
    
    // 运行
    const results = await automation.run();
    
    console.log('\n最终结果:');
    console.log(JSON.stringify(results, null, 2));
    
  } catch (error) {
    console.error('执行失败:', error.message);
    process.exit(1);
  }
}

// 执行
main();
