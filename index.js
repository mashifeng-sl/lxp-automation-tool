#!/usr/bin/env node
/**
 * Bayshore Dental Studio LXP 自动化工具
 * 自动登录并处理 tracking cases (Node.js 版本 - 无浏览器)
 */

import axios from 'axios';
import * as cheerio from 'cheerio';
import { CookieJar } from 'tough-cookie';
import { wrapper } from 'axios-cookiejar-support';
import fs from 'fs/promises';
import { existsSync } from 'fs';

// 创建带 cookie 支持的 axios 实例
const jar = new CookieJar();
const client = wrapper(axios.create({
  jar,
  timeout: 30000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  }
}));

/**
 * 日志工具类
 */
class Logger {
  static info(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - INFO - ${message}`;
    console.log(logMessage);
    this.writeToFile(logMessage);
  }

  static error(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - ERROR - ${message}`;
    console.error(logMessage);
    this.writeToFile(logMessage);
  }

  static warning(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - WARNING - ${message}`;
    console.warn(logMessage);
    this.writeToFile(logMessage);
  }

  static async writeToFile(message) {
    try {
      await fs.appendFile('automation.log', message + '\n', 'utf-8');
    } catch (error) {
      // 忽略写入日志文件的错误
    }
  }
}

/**
 * LXP 自动化类
 */
class LXPAutomation {
  constructor(config = null, data = null) {
    this.baseUrl = 'https://lxp.bayshoredentalstudio.com';
    this.config = config;
    this.data = data;
    this.viewState = null;
    this.viewStateGenerator = null;
    this.eventValidation = null;
  }

  /**
   * 加载 JSON 配置文件
   */
  async loadJson(filePath) {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(content);
    } catch (error) {
      Logger.error(`读取文件失败: ${filePath} - ${error.message}`);
      throw error;
    }
  }

  /**
   * 初始化配置
   */
  async init() {
    Logger.info('初始化配置...');
    
    if (!this.config || !this.config.username || !this.config.password) {
      throw new Error('配置中缺少用户名或密码');
    }
    
    if (!this.data || !this.data.cases) {
      throw new Error('数据中缺少 cases 数组');
    }
    
    Logger.info('配置加载成功');
  }

  /**
   * 提取 ASP.NET ViewState 等隐藏字段
   */
  extractViewState(html) {
    const $ = cheerio.load(html);
    
    this.viewState = $('input[name="__VIEWSTATE"]').val() || '';
    this.viewStateGenerator = $('input[name="__VIEWSTATEGENERATOR"]').val() || '';
    this.eventValidation = $('input[name="__EVENTVALIDATION"]').val() || '';
    
    Logger.info('提取到 ViewState 信息');
    return {
      __VIEWSTATE: this.viewState,
      __VIEWSTATEGENERATOR: this.viewStateGenerator,
      __EVENTVALIDATION: this.eventValidation
    };
  }

  /**
   * 登录到 LXP 系统
   */
  async login() {
    try {
      Logger.info('开始登录流程...');
      
      // 1. 获取登录页面，提取 ViewState
      Logger.info('访问登录页面...');
      const loginPageResponse = await client.get(`${this.baseUrl}/login.aspx`);
      this.extractViewState(loginPageResponse.data);
      
      // 2. 分析登录表单字段
      const $ = cheerio.load(loginPageResponse.data);
      
      // 实际字段名称（从网站分析得出）
      const usernameField = 'ctl00$ContentPlaceHolder1$docLogin$C$txtUserName';
      const passwordField = 'ctl00$ContentPlaceHolder1$docLogin$C$txtPassword';
      const rememberField = 'ctl00$ContentPlaceHolder1$docLogin$C$chkRemember';
      
      Logger.info(`使用字段: 用户名=${usernameField}, 密码=${passwordField}`);
      Logger.info(`Username field value: ${this.config.username}`);
      Logger.info(`Password field set: ${!!this.config.password}`);
      Logger.info(`ViewState length: ${this.viewState ? this.viewState.length : 0}`);
      
      // 3. 构建登录请求数据（ASP.NET 表单）
      const formData = new URLSearchParams({
        __EVENTTARGET: 'ctl00$ContentPlaceHolder1$docLogin$C$btnLogin',
        __EVENTARGUMENT: '',
        __VIEWSTATE: this.viewState,
        __VIEWSTATEGENERATOR: this.viewStateGenerator,
        __EVENTVALIDATION: this.eventValidation,
        ctl00_ScriptManager_TSM: '',
        [usernameField]: this.config.username,
        [passwordField]: this.config.password,
        [rememberField]: 'on'
      });
      
      Logger.info(`表单数据字段数: ${Array.from(formData.entries()).length}`);
      
      // 4. 提交登录请求
      Logger.info('提交登录请求...');
      const loginResponse = await client.post(`${this.baseUrl}/login.aspx`, formData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': `${this.baseUrl}/login.aspx`,
          'Origin': this.baseUrl
        },
        maxRedirects: 5,
        validateStatus: () => true // 接受所有状态码
      });
      
      // 5. 检查是否登录成功
      const finalUrl = loginResponse.request?.res?.responseUrl || loginResponse.config?.url || '';
      const responseText = loginResponse.data || '';
      
      Logger.info(`登录响应状态: ${loginResponse.status}`);
      Logger.info(`响应内容长度: ${responseText.length}`);
      Logger.info(`最终 URL: ${finalUrl}`);
      
      // 检查是否跳转到非登录页面
      if (!finalUrl.toLowerCase().includes('login')) {
        Logger.info('登录成功！已跳转到主页面');
        return true;
      }
      
      // 检查响应内容是否包含登录失败的提示
      const hasError = responseText.includes('Invalid') || 
                      responseText.includes('incorrect') ||
                      responseText.includes('failed') ||
                      responseText.includes('error') ||
                      responseText.toLowerCase().includes('密码') ||
                      responseText.toLowerCase().includes('用户名');
      
      if (hasError) {
        Logger.error('登录失败: 用户名或密码错误');
        // 保存错误页面以便调试
        await fs.writeFile('login_error.html', responseText, 'utf-8');
        Logger.info('错误页面已保存到 login_error.html');
        return false;
      }
      
      // 如果仍在登录页面且没有错误提示，可能是登录成功但没有跳转
      // 检查是否有会话 cookie
      const cookies = await jar.getCookies(this.baseUrl);
      Logger.info(`当前 cookies 数量: ${cookies.length}`);
      
      // 检查是否有会话 cookie 或认证 cookie
      const hasAuthCookie = cookies.some(c => {
        const isSessionCookie = c.key.includes('ASP.NET') || c.key.includes('Session');
        const isLabCookie = c.key.includes('labconnexportal');
        if (isSessionCookie || isLabCookie) {
          Logger.info(`找到会话 cookie: ${c.key}`);
          return true;
        }
        return false;
      });
      
      if (hasAuthCookie) {
        Logger.info('登录成功！检测到认证 cookie');
        return true;
      }
      
      // 保存当前登录页面用于分析
      await fs.writeFile('login_page.html', responseText, 'utf-8');
      Logger.info('登录响应页面已保存到 login_page.html');
      
      // 详细输出所有 cookies
      cookies.forEach((cookie, index) => {
        Logger.info(`Cookie: ${cookie.key} = ${cookie.value.substring(0, 20)}...`);
      });
      
      Logger.error('登录失败: 无法确认登录状态');
      return false;
      
    } catch (error) {
      Logger.error(`登录时发生错误: ${error.message}`);
      return false;
    }
  }

  /**
   * 测试登录并保存tracking页面（用于分析）
   */
  async testLoginAndSavePage(operation = 'inbound') {
    try {
      Logger.info(`========== 测试登录模式 (${operation.toUpperCase()}) ==========`);
      
      // 1. 初始化配置
      await this.init();
      
      // 2. 登录
      const loginSuccess = await this.login();
      if (!loginSuccess) {
        Logger.error('登录失败，终止执行');
        return false;
      }
      
      // 3. 访问 tracking 页面并保存
      Logger.info(`访问 tracking 页面 (${operation})...`);
      const trackingPageResponse = await client.get(
        `${this.baseUrl}/tracking.aspx?op=${operation}`,
        {
          validateStatus: () => true
        }
      );
      
      // 调试信息：输出响应状态和cookies
      Logger.info(`Tracking页面响应状态: ${trackingPageResponse.status}`);
      const cookies = await jar.getCookies(this.baseUrl);
      Logger.info(`当前 cookies 数量: ${cookies.length}`);
      cookies.forEach((cookie, index) => {
        Logger.info(`Cookie: ${cookie.key} = ${cookie.value.substring(0, 20)}...`);
      });
      
      // 保存页面用于分析
      const filename = `tracking_page_${operation}.html`;
      await fs.writeFile(filename, trackingPageResponse.data, 'utf-8');
      Logger.info(`✓ Tracking 页面已保存到: ${filename}`);
      Logger.info('请查看该文件，找到输入框和按钮的字段名称');
      
      // 分析并输出字段信息
      const $ = cheerio.load(trackingPageResponse.data);
      
      Logger.info('\n--- Tracking 页面输入框 ---');
      $('input[type="text"]').each((i, input) => {
        const id = $(input).attr('id') || '';
        const name = $(input).attr('name') || '';
        const placeholder = $(input).attr('placeholder') || '';
        if (name) {
          Logger.info(`  ${i + 1}. Name: ${name}, ID: ${id}, Placeholder: ${placeholder}`);
        }
      });
      
      Logger.info('\n--- Tracking 页面按钮 ---');
      $('input[type="button"], input[type="submit"], button').each((i, btn) => {
        const id = $(btn).attr('id') || '';
        const name = $(btn).attr('name') || '';
        const value = $(btn).attr('value') || '';
        if (name || value) {
          Logger.info(`  ${i + 1}. Name: ${name}, ID: ${id}, Value: ${value}`);
        }
      });
      
      return true;
      
    } catch (error) {
      Logger.error(`测试登录时发生错误: ${error.message}`);
      Logger.error(error.stack);
      return false;
    }
  }

  /**
   * 解析结果网格，提取CaseNumber和Status
   */
  parseResultGrid(html) {
    const $ = cheerio.load(html);
    const results = [];
    
    // 查找结果表格中的所有行
    $('#ctl00_ContentPlaceHolder1_doc3_C_gridResults tbody tr').each((i, row) => {
      const cells = $(row).find('td');
      if (cells.length >= 2) {
        const caseNumber = $(cells[0]).text().trim();
        const status = $(cells[1]).text().trim();
        if (caseNumber && status) {
          results.push({ caseNumber, status });
        }
      }
    });
    
    return results;
  }

  /**
   * 访问 tracking 页面并处理所有 cases
   * @param {string} operation - 操作类型: 'inbound' 或 'outbound'
   */
  async processAllCases(operation = 'inbound') {
    try {
      Logger.info(`========== 开始处理所有 Cases (${operation.toUpperCase()}) ==========`);
      
      // 1. 访问 tracking 页面
      Logger.info(`访问 tracking 页面 (${operation})...`);
      const trackingPageResponse = await client.get(
        `${this.baseUrl}/tracking.aspx?op=${operation}`
      );
      
      // 2. 提取 ViewState（ASP.NET 页面需要）
      this.extractViewState(trackingPageResponse.data);
      
      Logger.info(`Tracking页面响应状态: ${trackingPageResponse.status}`);
      
      // 3. 字段名
      const trackingField = 'ctl00$ContentPlaceHolder1$doc1$C$txtTrackingNumber';
      const caseField = 'ctl00$ContentPlaceHolder1$doc1$C$txtCaseNumber';
      const scanCaseButton = 'ctl00$ContentPlaceHolder1$btnScanCase';
      const processButton = 'ctl00$ContentPlaceHolder1$doc3$C$btnProcess';
      
      const cases = this.data.cases || [];
      Logger.info(`共有 ${cases.length} 个 cases 需要处理\n`);
      
      const failedToAdd = []; // 未成功添加到列表的cases
      const addedCases = [];  // 成功添加到列表的cases
      
      // 4. 逐个添加 case 到列表
      for (const [index, caseItem] of cases.entries()) {
        const trackingNumber = caseItem.tracking_number || '';
        const caseNumber = caseItem.case_number || '';
        
        if (!trackingNumber || !caseNumber) {
          Logger.warning(`[${index + 1}/${cases.length}] 跳过无效 case: ${JSON.stringify(caseItem)}`);
          failedToAdd.push({ trackingNumber, caseNumber, reason: '数据无效' });
          continue;
        }
        
        Logger.info(`[${index + 1}/${cases.length}] 添加 Tracking: ${trackingNumber}, Case: ${caseNumber}`);
        
        // 构建表单数据 - 触发btnScanCase按钮
        const formData = new URLSearchParams({
          __VIEWSTATE: this.viewState,
          __VIEWSTATEGENERATOR: this.viewStateGenerator,
          __EVENTVALIDATION: this.eventValidation,
          __EVENTTARGET: scanCaseButton,
          __EVENTARGUMENT: '',
          ctl00_ScriptManager_TSM: '',
          [trackingField]: trackingNumber,
          [caseField]: caseNumber
        });
        
        try {
          // 提交单个 case
          const response = await client.post(
            `${this.baseUrl}/tracking.aspx?op=${operation}`,
            formData.toString(),
            {
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Referer': `${this.baseUrl}/tracking.aspx?op=${operation}`,
                'Origin': this.baseUrl
              },
              validateStatus: () => true
            }
          );
          
          // 更新 ViewState（ASP.NET 每次响应都会更新）
          this.extractViewState(response.data);
          
          // 解析结果网格，检查case是否添加成功
          const gridResults = this.parseResultGrid(response.data);
          const addedCase = gridResults.find(r => r.caseNumber === caseNumber);
          
          if (addedCase) {
            Logger.info(`  ✓ 成功添加到列表，状态: ${addedCase.status}`);
            addedCases.push({ trackingNumber, caseNumber, status: addedCase.status });
          } else {
            Logger.warning(`  ✗ 未在列表中找到，可能添加失败`);
            failedToAdd.push({ 
              tracking_number: trackingNumber, 
              case_number: caseNumber, 
              error: '未出现在列表中' 
            });
          }
          
          // 延迟避免过快
          await this.sleep(100);
          
        } catch (error) {
          Logger.error(`  ✗ 处理失败: ${error.message}`);
          failedToAdd.push({ 
            tracking_number: trackingNumber, 
            case_number: caseNumber, 
            error: error.message 
          });
        }
      }
      
      Logger.info(`\n========== 添加阶段完成 ==========`);
      Logger.info(`成功添加到列表: ${addedCases.length} 个`);
      Logger.info(`添加失败: ${failedToAdd.length} 个`);
      
      if (failedToAdd.length > 0) {
        Logger.warning('\n添加失败的 Cases:');
        failedToAdd.forEach(item => {
          Logger.warning(`  - Tracking: ${item.tracking_number}, Case: ${item.case_number}, 原因: ${item.error}`);
        });
      }
      
      // 5. 如果有成功添加的cases，点击Process Cases按钮
      if (addedCases.length > 0) {
        Logger.info(`\n========== 开始处理 Cases (Process) ==========`);
        
        // 构建Process请求
        const processFormData = new URLSearchParams({
          __VIEWSTATE: this.viewState,
          __VIEWSTATEGENERATOR: this.viewStateGenerator,
          __EVENTVALIDATION: this.eventValidation,
          __EVENTTARGET: processButton,
          __EVENTARGUMENT: '',
          ctl00_ScriptManager_TSM: '',
          [trackingField]: '',
          [caseField]: ''
        });
        
        try {
          Logger.info('点击 Process Cases 按钮...');
          const processResponse = await client.post(
            `${this.baseUrl}/tracking.aspx?op=${operation}`,
            processFormData.toString(),
            {
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Referer': `${this.baseUrl}/tracking.aspx?op=${operation}`,
                'Origin': this.baseUrl
              },
              validateStatus: () => true
            }
          );
          
          Logger.info(`Process 响应状态: ${processResponse.status}`);
          
          // 解析处理后的结果
          const finalResults = this.parseResultGrid(processResponse.data);
          Logger.info(`\n========== 最终处理结果 ==========`);
          
          const processedOk = [];
          const processedFailed = [];
          
          finalResults.forEach(result => {
            if (result.status.toLowerCase().includes('ok')) {
              processedOk.push(result);
              Logger.info(`  ✓ Case ${result.caseNumber}: ${result.status}`);
            } else {
              processedFailed.push(result);
              Logger.warning(`  ✗ Case ${result.caseNumber}: ${result.status}`);
            }
          });
          
          // 汇总统计
          Logger.info(`\n========== 处理统计 (${operation.toUpperCase()}) ==========`);
          Logger.info(`总共提交: ${cases.length} 个`);
          Logger.info(`成功添加到列表: ${addedCases.length} 个`);
          Logger.info(`未能添加到列表: ${failedToAdd.length} 个`);
          Logger.info(`处理成功(OK状态): ${processedOk.length} 个`);
          Logger.info(`处理失败(非OK状态): ${processedFailed.length} 个`);
          
          // 保存失败记录供 Electron 使用
          const failedReport = {
            operation: operation,
            timestamp: new Date().toISOString(),
            total: cases.length,
            failedToAdd: failedToAdd,
            processedFailed: processedFailed
          };
          
          const failedFilename = `failed_cases_${operation}.json`;
          await fs.writeFile(failedFilename, JSON.stringify(failedReport, null, 2), 'utf-8');
          
        } catch (error) {
          Logger.error(`处理 Process Cases 时发生错误: ${error.message}`);
          throw error;
        }
      } else {
        Logger.warning('\n没有成功添加的 cases，跳过 Process 步骤');
      }
      
    } catch (error) {
      Logger.error(`处理所有 cases 时发生错误: ${error.message}`);
      throw error;
    }
  }

  /**
   * 睡眠函数
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 运行自动化流程
   * @param {string} operation - 操作类型: 'inbound' 或 'outbound'
   */
  async run(operation = 'inbound') {
    try {
      Logger.info(`========== 开始执行自动化流程 (${operation.toUpperCase()}) ==========`);
      
      // 1. 初始化配置
      await this.init();
      
      // 2. 登录
      const loginSuccess = await this.login();
      if (!loginSuccess) {
        Logger.error('登录失败，终止执行');
        throw new Error('登录失败');
      }
      
      // 3. 处理所有 cases
      await this.processAllCases(operation);
      
      Logger.info(`========== 自动化流程执行完毕 (${operation.toUpperCase()}) ==========`);
      
    } catch (error) {
      Logger.error(`运行时发生错误: ${error.message}`);
      Logger.error(error.stack);
      throw error; // 重新抛出错误，让 main() 捕获并设置正确的退出码
    }
  }
}

/**
 * 主函数
 */
async function main() {
  // 解析命令行参数
  const args = process.argv.slice(2);
  let configPath = 'config.json';
  let dataPath = 'data.json';
  let testMode = false;
  let operation = 'inbound'; // 默认为入库
  let useStdin = false;
  
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--stdin') {
      useStdin = true;
    } else if (args[i] === '--config' && args[i + 1]) {
      configPath = args[i + 1];
      i++;
    } else if (args[i] === '--data' && args[i + 1]) {
      dataPath = args[i + 1];
      i++;
    } else if (args[i] === '--test') {
      testMode = true;
    } else if (args[i] === '--op' && args[i + 1]) {
      operation = args[i + 1].toLowerCase();
      if (operation !== 'inbound' && operation !== 'outbound') {
        console.error(`错误: 操作类型必须是 'inbound' 或 'outbound'`);
        process.exit(1);
      }
      i++;
    } else if (args[i] === '--operation' && args[i + 1]) {
      operation = args[i + 1].toLowerCase();
      i++;
    } else if (args[i] === '--inbound') {
      operation = 'inbound';
    } else if (args[i] === '--outbound') {
      operation = 'outbound';
    } else if (args[i] === '--help' || args[i] === '-h') {
      console.log(`
LXP 自动化工具 (Node.js 版本)

用法:
  node index.js [选项]

选项:
  --stdin           从标准输入读取配置和数据 (JSON 格式)
  --config <path>   指定配置文件路径 (默认: config.json)
  --data <path>     指定数据文件路径 (默认: data.json)
  --op <type>       指定操作类型: inbound 或 outbound (默认: inbound)
  --inbound         入库操作 (等同于 --op inbound)
  --outbound        出库操作 (等同于 --op outbound)
  --test            测试模式: 仅登录并保存 tracking 页面用于分析
  --help, -h        显示帮助信息

示例:
  node index.js --test                              # 测试入库页面
  node index.js --test --outbound                   # 测试出库页面
  node index.js                                     # 运行入库流程
  node index.js --outbound                          # 运行出库流程
  node index.js --op outbound                       # 运行出库流程
  node index.js --config my.json --data my.json     # 使用自定义配置
  echo '{"config":{...},"data":{...}}' | node index.js --stdin
      `);
      process.exit(0);
    }
  }
  
  // 加载配置和数据
  let config = null;
  let data = null;
  
  if (useStdin) {
    // 从 stdin 读取 JSON 数据
    const stdinData = await new Promise((resolve, reject) => {
      let input = '';
      process.stdin.setEncoding('utf-8');
      process.stdin.on('data', chunk => input += chunk);
      process.stdin.on('end', () => resolve(input));
      process.stdin.on('error', reject);
    });
    
    try {
      const parsed = JSON.parse(stdinData);
      config = parsed.config;
      data = parsed.data;
      operation = parsed.operation || operation;
    } catch (err) {
      console.error('错误: 无法解析 stdin JSON 数据');
      process.exit(1);
    }
  } else {
    // 从文件读取
    if (existsSync(configPath)) {
      const configContent = await fs.readFile(configPath, 'utf-8');
      config = JSON.parse(configContent);
    }
    
    if (existsSync(dataPath)) {
      const dataContent = await fs.readFile(dataPath, 'utf-8');
      data = JSON.parse(dataContent);
    }
  }
  
  // 运行自动化
  const automation = new LXPAutomation(config, data);
  
  if (testMode) {
    // 测试模式：仅登录并保存页面
    await automation.testLoginAndSavePage(operation);
  } else {
    // 正常模式
    await automation.run(operation);
  }
}

// 修复 axios-cookiejar-support 的导入问题
// 如果上面的导入失败，使用以下替代方案
if (!wrapper) {
  // 手动实现 cookie jar 支持
  client.interceptors.request.use(async (config) => {
    const cookies = await jar.getCookieString(config.url);
    if (cookies) {
      config.headers.Cookie = cookies;
    }
    return config;
  });

  client.interceptors.response.use(async (response) => {
    const setCookie = response.headers['set-cookie'];
    if (setCookie) {
      for (const cookie of setCookie) {
        await jar.setCookie(cookie, response.config.url);
      }
    }
    return response;
  });
}

// 执行主函数
main().catch(error => {
  Logger.error(`程序异常退出: ${error.message}`);
  process.exit(1);
});
