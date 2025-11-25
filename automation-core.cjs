/**
 * LXP 自动化核心逻辑 (CommonJS 版本，供 Electron 使用)
 */
const axios = require('axios');
const cheerio = require('cheerio');
const { CookieJar } = require('tough-cookie');
const { wrapper } = require('axios-cookiejar-support');

/**
 * 日志工具类
 */
class Logger {
  static logCallback = null;

  static setCallback(callback) {
    this.logCallback = callback;
  }

  static info(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - INFO - ${message}`;
    console.log(logMessage);
    if (this.logCallback) {
      this.logCallback('info', message);
    }
  }

  static error(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - ERROR - ${message}`;
    console.error(logMessage);
    if (this.logCallback) {
      this.logCallback('error', message);
    }
  }

  static warning(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - WARNING - ${message}`;
    console.warn(logMessage);
    if (this.logCallback) {
      this.logCallback('warning', message);
    }
  }

  static success(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `${timestamp} - SUCCESS - ${message}`;
    console.log(logMessage);
    if (this.logCallback) {
      this.logCallback('success', message);
    }
  }
}

/**
 * LXP 自动化类
 */
class LXPAutomation {
  constructor(config, data) {
    this.baseUrl = 'https://lxp.bayshoredentalstudio.com';
    this.config = config;
    this.data = data;
    this.viewState = null;
    this.viewStateGenerator = null;
    this.eventValidation = null;
    this.progressCallback = null;
    
    // 为每个实例创建独立的 cookie jar 和 http client
    this.jar = new CookieJar();
    this.client = wrapper(axios.create({
      jar: this.jar,
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      }
    }));
  }

  setProgressCallback(callback) {
    this.progressCallback = callback;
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
      const loginPageResponse = await this.client.get(`${this.baseUrl}/login.aspx`);
      this.extractViewState(loginPageResponse.data);
      
      // 2. 实际字段名称（从网站分析得出）
      const usernameField = 'ctl00$ContentPlaceHolder1$docLogin$C$txtUserName';
      const passwordField = 'ctl00$ContentPlaceHolder1$docLogin$C$txtPassword';
      const rememberField = 'ctl00$ContentPlaceHolder1$docLogin$C$chkRemember';
      
      Logger.info(`使用字段: 用户名=${usernameField}, 密码=${passwordField}`);
      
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
      
      // 4. 提交登录请求
      Logger.info('提交登录请求...');
      const loginResponse = await this.client.post(`${this.baseUrl}/login.aspx`, formData.toString(), {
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
      Logger.info(`最终 URL: ${finalUrl}`);
      
      // 检查是否跳转到非登录页面
      if (!finalUrl.toLowerCase().includes('login')) {
        Logger.success('✓ 登录成功');
        return true;
      }
      
      // 检查响应内容是否包含登录失败的提示
      const hasError = responseText.includes('Invalid') || 
                      responseText.includes('incorrect') ||
                      responseText.includes('failed');
      
      if (hasError || finalUrl.toLowerCase().includes('login')) {
        Logger.error('× 登录失败：用户名或密码错误');
        throw new Error('登录失败：用户名或密码错误');
      }
      
      Logger.success('✓ 登录成功');
      return true;
      
    } catch (error) {
      if (error.message.includes('登录失败')) {
        throw error;
      }
      Logger.error(`登录过程出错: ${error.message}`);
      throw new Error(`登录失败: ${error.message}`);
    }
  }

  /**
   * 访问 Tracking Cases 页面
   */
  async getTrackingPage(operation = 'inbound') {
    Logger.info(`访问 tracking 页面 (${operation})...`);
    const response = await this.client.get(`${this.baseUrl}/tracking.aspx?op=${operation}`);
    this.extractViewState(response.data);
    Logger.success(`✓ Tracking页面响应状态: ${response.status}`);
    return response.data;
  }

  /**
   * 解析结果网格，提取CaseNumber和Status
   */
  parseResultGrid(html) {
    const cheerio = require('cheerio');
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
   * 添加单个 Tracking Case
   */
  async addTrackingCase(trackingNumber, caseNumber, operation = 'inbound') {
    const trackingField = 'ctl00$ContentPlaceHolder1$doc1$C$txtTrackingNumber';
    const caseField = 'ctl00$ContentPlaceHolder1$doc1$C$txtCaseNumber';
    const scanCaseButton = 'ctl00$ContentPlaceHolder1$btnScanCase';
    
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
    
    // 提交单个 case
    const response = await this.client.post(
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
      return { success: true, status: addedCase.status };
    } else {
      return { success: false, message: '未出现在列表中' };
    }
  }

  /**
   * 暂停函数
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 处理所有 cases
   */
  async processAllCases(operation = 'inbound') {
    const cases = this.data.cases || [];
    const total = cases.length;
    
    Logger.info(`共有 ${total} 个 cases 需要处理`);

    const failedToAdd = [];
    const addedCases = [];

    // 逐个添加 case 到列表
    for (let i = 0; i < cases.length; i++) {
      const caseData = cases[i];
      const trackingNumber = caseData.tracking_number;
      const caseNumber = caseData.case_number;
      
      try {
        Logger.info(`[${i + 1}/${total}] 添加 Tracking: ${trackingNumber}, Case: ${caseNumber}`);
        
        if (this.progressCallback) {
          this.progressCallback(i + 1, total);
        }

        const result = await this.addTrackingCase(trackingNumber, caseNumber, operation);
        
        if (result.success) {
          Logger.success(`  ✓ 成功添加到列表，状态: ${result.status}`);
          addedCases.push({ trackingNumber, caseNumber, status: result.status });
        } else {
          Logger.warning(`  ✗ ${result.message}`);
          failedToAdd.push({
            tracking_number: trackingNumber,
            case_number: caseNumber,
            error: result.message
          });
        }

        // 延迟避免过快
        await this.sleep(100);

      } catch (error) {
        Logger.error(`× [${i + 1}/${total}] 错误: ${error.message}`);
        failedToAdd.push({
          tracking_number: trackingNumber,
          case_number: caseNumber,
          error: error.message
        });
      }
    }

    Logger.info(`========== 添加阶段完成 ==========`);
    Logger.info(`成功添加到列表: ${addedCases.length} 个`);
    Logger.info(`添加失败: ${failedToAdd.length} 个`);

    if (failedToAdd.length > 0) {
      Logger.warning('\n添加失败的 Cases:');
      failedToAdd.forEach(f => {
        Logger.warning(`  - Tracking: ${f.tracking_number}, Case: ${f.case_number}, 原因: ${f.error}`);
      });
    }

    // 如果没有成功添加的cases，直接返回
    if (addedCases.length === 0) {
      Logger.warning('\n没有成功添加的 cases，跳过 Process 步骤');
      return {
        total,
        successCount: 0,
        failedCases: failedToAdd
      };
    }

    // Process 步骤
    Logger.info(`\n========== 开始 Process 步骤 ==========`);
    Logger.info(`准备处理 ${addedCases.length} 个已添加的 cases`);

    const processButton = 'ctl00$ContentPlaceHolder1$doc3$C$btnProcess';
    const processFormData = new URLSearchParams({
      __VIEWSTATE: this.viewState,
      __VIEWSTATEGENERATOR: this.viewStateGenerator,
      __EVENTVALIDATION: this.eventValidation,
      __EVENTTARGET: processButton,
      __EVENTARGUMENT: '',
      ctl00_ScriptManager_TSM: ''
    });

    try {
      const processResponse = await this.client.post(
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

      Logger.success(`✓ Process 请求已提交，状态: ${processResponse.status}`);

      // 延迟800ms确保服务器处理完成
      await this.sleep(800);

      // 检查处理结果
      const resultGridAfterProcess = this.parseResultGrid(processResponse.data);
      const processedFailed = [];
      
      Logger.info(`\n========== 最终处理结果 ==========`);

      addedCases.forEach(addedCase => {
        const resultCase = resultGridAfterProcess.find(r => r.caseNumber === addedCase.caseNumber);
        if (resultCase && resultCase.status.toLowerCase().includes('ok')) {
          Logger.success(`  ✓ ${addedCase.caseNumber} - ${resultCase.status}`);
        } else if (resultCase) {
          Logger.warning(`  ✗ ${addedCase.caseNumber} - ${resultCase.status}`);
          processedFailed.push({
            tracking_number: addedCase.trackingNumber,
            case_number: addedCase.caseNumber,
            error: resultCase.status
          });
        } else {
          Logger.warning(`  ⚠ ${addedCase.caseNumber} - 未找到处理结果`);
          processedFailed.push({
            tracking_number: addedCase.trackingNumber,
            case_number: addedCase.caseNumber,
            error: '未找到处理结果'
          });
        }
      });

      const allFailed = [...failedToAdd, ...processedFailed];
      const successCount = total - allFailed.length;
      
      Logger.info(`\n========== 处理统计 (${operation.toUpperCase()}) ==========`);
      Logger.info(`总共提交: ${total} 个`);
      Logger.info(`成功添加到列表: ${addedCases.length} 个`);
      Logger.info(`未能添加到列表: ${failedToAdd.length} 个`);
      Logger.info(`处理成功(OK状态): ${successCount} 个`);
      Logger.info(`处理失败(非OK状态): ${processedFailed.length} 个`);

      return {
        total,
        successCount,
        failedCases: allFailed
      };

    } catch (error) {
      Logger.error(`Process 步骤失败: ${error.message}`);
      return {
        total,
        successCount: addedCases.length,
        failedCases: failedToAdd
      };
    }
  }

  /**
   * 运行完整流程
   */
  async run(operation = 'inbound') {
    await this.init();
    await this.login();
    await this.getTrackingPage(operation);
    return await this.processAllCases(operation);
  }
}

module.exports = { LXPAutomation, Logger };
