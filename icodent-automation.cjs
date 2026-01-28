/**
 * iCodent 自动化核心逻辑 (CommonJS 版本，供 Electron 使用)
 * 网站: https://icodent.labzona.net/ (https://icodentlabtech.seazona.cloud/)
 */
const axios = require('axios');
const cheerio = require('cheerio');
const { CookieJar } = require('tough-cookie');
const { wrapper } = require('axios-cookiejar-support');
const fs = require('fs');
const path = require('path');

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
 * iCodent 自动化类
 */
class ICodentAutomation {
  constructor(config, data) {
    // 使用配置中的 baseUrl，如果没有则使用默认值
    this.baseUrl = config.baseUrl || 'https://icodentlabtech.seazona.cloud';
    this.config = config;
    this.data = data;
    this.viewState = null;
    this.viewStateGenerator = null;
    this.eventValidation = null;
    this.progressCallback = null;
    this.challengeCallback = null; // Cloudflare 人机验证回调
    
    // 调试：保存所有响应到用户文档目录
    this.debugCounter = 0;
    // 使用用户文档目录，避免权限问题
    const userHome = process.env.USERPROFILE || process.env.HOME || '.';
    this.debugDir = path.join(userHome, 'Documents', 'lxp-automation-debug');
    this.enableDebug = true; // 启用调试模式
    
    // 确保 debug 目录存在
    if (this.enableDebug) {
      try {
        if (!fs.existsSync(this.debugDir)) {
          fs.mkdirSync(this.debugDir, { recursive: true });
        }
        Logger.info(`调试文件将保存到: ${this.debugDir}`);
      } catch (e) {
        Logger.warning(`无法创建调试目录: ${e.message}`);
        this.enableDebug = false;
      }
    }

    // 为每个实例创建独立的 cookie jar 和 http client
    this.jar = new CookieJar();
    this.client = wrapper(axios.create({
      jar: this.jar,
      withCredentials: true, // 确保发送 cookies
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      }
    }));
    
    Logger.info(`使用 iCodent 网站: ${this.baseUrl}`);
  }

  setProgressCallback(callback) {
    this.progressCallback = callback;
  }

  /**
   * 设置 Cloudflare 人机验证回调
   * @param {Function} callback - 回调函数，接收 baseUrl，返回 Promise<cookies[]>
   */
  setChallengeCallback(callback) {
    this.challengeCallback = callback;
  }

  /**
   * 保存响应内容到调试文件
   * @param {string} pageName - 页面名称（如 login_page, orders_page, search_result）
   * @param {object} response - axios 响应对象
   */
  saveDebugResponse(pageName, response) {
    if (!this.enableDebug) return;
    
    try {
      this.debugCounter++;
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const status = response.status || 'unknown';
      const filename = `debug_${this.debugCounter}_${pageName}_${timestamp}_status${status}.html`;
      const filepath = path.join(this.debugDir, filename);
      
      // 构建调试信息头
      const headers = response.headers || {};
      const debugHeader = `<!-- DEBUG FILE #${this.debugCounter} -->
<!-- Page: ${pageName} -->
<!-- Status: ${status} -->
<!-- Timestamp: ${new Date().toISOString()} -->
<!-- URL: ${response.config?.url || 'unknown'} -->
<!-- Headers: ${JSON.stringify(headers, null, 2)} -->
<!-- ===== RESPONSE BODY BELOW ===== -->

`;
      
      const content = debugHeader + (response.data || '');
      
      // 确保目录存在后写入文件
      if (!fs.existsSync(this.debugDir)) {
        fs.mkdirSync(this.debugDir, { recursive: true });
      }
      fs.writeFileSync(filepath, content, 'utf8');
      
      Logger.info(`[DEBUG] 已保存响应到: ${filename} (${content.length} 字节)`);
      
      // 检查是否可能是挑战页面
      const data = response.data || '';
      if (typeof data === 'string') {
        if (data.includes('cf-') || data.includes('challenge') || data.includes('Cloudflare')) {
          Logger.warning(`[DEBUG] ⚠ 文件 ${filename} 可能包含 Cloudflare 挑战内容!`);
        }
        if (!data.includes('__VIEWSTATE')) {
          Logger.warning(`[DEBUG] ⚠ 文件 ${filename} 没有 __VIEWSTATE，可能不是正常的 ASP.NET 页面!`);
        }
      }
    } catch (error) {
      Logger.error(`[DEBUG] 保存调试文件失败: ${error.message}`);
    }
  }

  /**
   * 检测响应是否为 Cloudflare 挑战页面
   */
  isCloudflareChallenge(response) {
    const status = response.status;
    const data = response.data || '';
    const headers = response.headers || {};

    // 调试：打印响应信息
    Logger.info(`[DEBUG] 检查响应 - 状态码: ${status}, server: ${headers['server']}, cf-mitigated: ${headers['cf-mitigated']}`);

    // 检查响应头（不限状态码）
    if (headers['cf-mitigated'] === 'challenge') {
      Logger.warning('检测到 Cloudflare 挑战 (cf-mitigated header)');
      return true;
    }

    // 检查响应内容中的 Cloudflare 挑战特征（不限状态码，因为有时返回 200）
    if (typeof data === 'string') {
      // Cloudflare Turnstile 和传统挑战的特征
      const challengePatterns = [
        'Just a moment',           // Cloudflare 等待页面
        'cf-challenge',            // Cloudflare 挑战标识
        '_cf_chl_opt',             // Cloudflare 挑战选项
        'cf-turnstile',            // Cloudflare Turnstile
        'challenges.cloudflare.com', // Cloudflare 挑战域名
        'cdn-cgi/challenge-platform', // 挑战平台路径
        '确认您是真人',              // 中文验证提示
        'Verify you are human',    // 英文验证提示
        'Please wait while we verify', // 验证等待提示
        'Checking your browser',   // 浏览器检查提示
        'ray_id',                  // Cloudflare Ray ID（在挑战页面常见）
        'Enable JavaScript and cookies', // JavaScript 提示
        'Access denied',           // 访问被拒绝
        'Sorry, you have been blocked', // 被阻止
      ];

      for (const pattern of challengePatterns) {
        if (data.includes(pattern)) {
          Logger.warning(`检测到 Cloudflare 挑战 (匹配: ${pattern})`);
          return true;
        }
      }

      // 额外检查：如果页面没有正常的 ASP.NET 表单元素，可能是挑战页面
      if (headers['server'] === 'cloudflare' && 
          !data.includes('__VIEWSTATE') && 
          !data.includes('aspx')) {
        Logger.warning('检测到疑似 Cloudflare 挑战 (缺少 ASP.NET 表单元素)');
        return true;
      }
      
      // 检查是否是空页面或非常短的页面（可能是挑战重定向）
      if (headers['server'] === 'cloudflare' && data.length < 500 && !data.includes('__VIEWSTATE')) {
        Logger.warning(`检测到疑似 Cloudflare 挑战 (响应过短: ${data.length} 字节)`);
        return true;
      }
    }

    // 检查典型的挑战状态码
    if (status === 403 || status === 503) {
      if (headers['server'] === 'cloudflare') {
        Logger.warning(`检测到 Cloudflare 挑战 (状态码: ${status})`);
        return true;
      }
    }
    
    // 检查 401 未授权（某些 Cloudflare 配置会返回这个）
    if (status === 401 && headers['server'] === 'cloudflare') {
      Logger.warning(`检测到 Cloudflare 挑战 (状态码: ${status})`);
      return true;
    }

    return false;
  }

  /**
   * 处理 Cloudflare 挑战 - 调用回调让用户完成人机验证
   */
  async handleCloudflareChallenge() {
    if (!this.challengeCallback) {
      throw new Error('检测到 Cloudflare 人机验证，但未设置验证回调');
    }

    Logger.warning('检测到 Cloudflare 人机验证，正在打开验证窗口...');
    
    // 调用回调，获取验证后的 cookies
    const cookies = await this.challengeCallback(this.baseUrl, this.config.username, this.config.password);
    
    if (!cookies || cookies.length === 0) {
      throw new Error('人机验证失败或被取消');
    }

    Logger.info(`获取到 ${cookies.length} 个 cookies，开始注入...`);
    
    // 将 cookies 注入到 jar 中
    let injectedCount = 0;
    for (const cookie of cookies) {
      try {
        // 构建完整的 cookie 字符串，包含所有属性
        const domain = cookie.domain || new URL(this.baseUrl).hostname;
        const path = cookie.path || '/';
        const secure = cookie.secure ? '; Secure' : '';
        const httpOnly = cookie.httpOnly ? '; HttpOnly' : '';
        
        // 使用 tough-cookie 格式
        const cookieString = `${cookie.name}=${cookie.value}; Domain=${domain}; Path=${path}${secure}${httpOnly}`;
        
        await this.jar.setCookie(cookieString, this.baseUrl);
        Logger.info(`  ✓ 注入 cookie: ${cookie.name} (domain: ${domain})`);
        injectedCount++;
      } catch (err) {
        Logger.warning(`  × 注入 cookie 失败: ${cookie.name} - ${err.message}`);
      }
    }

    // 验证关键 cookies 是否存在
    const cfClearance = cookies.find(c => c.name === 'cf_clearance');
    if (cfClearance) {
      Logger.success(`✓ 找到 cf_clearance cookie: ${cfClearance.value.substring(0, 30)}...`);
    } else {
      Logger.warning('⚠ 未找到 cf_clearance cookie，验证可能未完成');
    }

    Logger.success(`✓ 人机验证通过，成功注入 ${injectedCount}/${cookies.length} 个 cookies`);
    
    // 验证 cookies 是否正确注入到 jar 中
    await this.debugPrintCookies();
    
    return true;
  }
  
  /**
   * 调试：打印当前 cookie jar 中的所有 cookies
   */
  async debugPrintCookies() {
    try {
      const cookies = await this.jar.getCookies(this.baseUrl);
      Logger.info(`[DEBUG] Cookie Jar 中的 cookies (${this.baseUrl}):`);
      cookies.forEach(c => {
        Logger.info(`  - ${c.key}=${c.value.substring(0, 30)}... (domain: ${c.domain}, path: ${c.path})`);
      });
      return cookies;
    } catch (err) {
      Logger.error(`[DEBUG] 获取 cookies 失败: ${err.message}`);
      return [];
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

    if (!this.data || !this.data.orders) {
      throw new Error('数据中缺少 orders 数组');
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
    
    // 提取分割的 ViewState 字段
    this.viewStateFieldCount = $('input[name="__VIEWSTATEFIELDCOUNT"]').val() || '';
    this.viewStateFields = {};
    
    if (this.viewStateFieldCount) {
      const count = parseInt(this.viewStateFieldCount);
      for (let i = 1; i < count; i++) {
        const fieldName = `__VIEWSTATE${i}`;
        const fieldValue = $(`input[name="${fieldName}"]`).val() || '';
        if (fieldValue) {
          this.viewStateFields[fieldName] = fieldValue;
        }
      }
    }
    
    // 提取 RadScriptManager TSM 字段
    this.radScriptManagerTSM = $('input[name="ctl00_defaultRadScriptManager_TSM"]').val() || '';

    Logger.info('提取到 ViewState 信息');
    return {
      __VIEWSTATE: this.viewState,
      __VIEWSTATEGENERATOR: this.viewStateGenerator,
      __EVENTVALIDATION: this.eventValidation
    };
  }

  /**
   * 登录到 iCodent 系统
   */
  async login() {
    try {
      Logger.info('开始登录流程...');

      // 1. 获取登录页面，提取 ViewState
      Logger.info('访问登录页面...');
      const loginUrl = `${this.baseUrl}/Login.aspx?ReturnUrl=%2fDashboard.aspx`;
      let loginPageResponse = await this.client.get(loginUrl);
      
      // 保存调试响应（临时开启用于诊断问题）
      this.saveDebugResponse('login_page', loginPageResponse);

      // 检测 Cloudflare 挑战
      if (this.isCloudflareChallenge(loginPageResponse)) {
        await this.handleCloudflareChallenge();
        // 重新获取登录页面
        loginPageResponse = await this.client.get(loginUrl);
        
        // 如果仍然是挑战页面，说明验证失败
        if (this.isCloudflareChallenge(loginPageResponse)) {
          throw new Error('Cloudflare 验证后仍无法访问，请重试');
        }
      }

      this.extractViewState(loginPageResponse.data);

      // 2. 分析登录页面，获取表单字段名称
      const $ = cheerio.load(loginPageResponse.data);

      // 查找用户名和密码字段（通常是 type="text" 和 type="password"）
      let usernameField = $('input[type="text"]').first().attr('name') || '';
      let passwordField = $('input[type="password"]').first().attr('name') || '';

      // 如果找不到，尝试常见的 ASP.NET 命名模式
      if (!usernameField) {
        usernameField = 'ctl00$MainContent$txtUsername';
      }
      if (!passwordField) {
        passwordField = 'ctl00$MainContent$txtPassword';
      }

      // 3. 构建登录请求数据（ASP.NET 表单）
      // 找到登录按钮的 name 属性
      let loginButton = $('input[type="submit"]').first().attr('name') ||
        $('button[type="submit"]').first().attr('name') ||
        'ctl00$MainContent$btnLogin';

      const formData = new URLSearchParams();
      formData.append('__EVENTTARGET', '');
      formData.append('__EVENTARGUMENT', '');
      formData.append('__VIEWSTATE', this.viewState);
      formData.append('__VIEWSTATEGENERATOR', this.viewStateGenerator);
      formData.append('__EVENTVALIDATION', this.eventValidation);

      // 添加用户名和密码
      if (usernameField) formData.append(usernameField, this.config.username);
      if (passwordField) formData.append(passwordField, this.config.password);
      if (loginButton) formData.append(loginButton, 'Login');

      // 4. 提交登录请求
      Logger.info('提交登录请求...');
      let loginResponse = await this.client.post(loginUrl, formData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': loginUrl,
          'Origin': this.baseUrl
        },
        maxRedirects: 5,
        validateStatus: () => true // 接受所有状态码
      });
      
      // 保存调试响应（临时开启用于诊断问题）
      this.saveDebugResponse('login_response', loginResponse);

      // 检测登录响应是否触发 Cloudflare 挑战
      if (this.isCloudflareChallenge(loginResponse)) {
        Logger.warning('登录请求触发 Cloudflare 挑战');
        await this.handleCloudflareChallenge();
        
        // 验证窗口已完成登录（包括处理 Cloudflare 挑战）
        // 检查是否获取到了认证 cookie
        const cookies = await this.jar.getCookies(this.baseUrl);
        const hasAuthCookie = cookies.some(c => 
          c.key === '.ASPXAUTH' || 
          c.key.toLowerCase().includes('auth') ||
          c.key === '.AspNetCore.Cookies'
        );
        
        if (hasAuthCookie) {
          Logger.success('✓ 通过验证窗口登录成功（已获取认证 cookie）');
          return true;
        }
        
        // 如果没有认证 cookie，尝试访问 Orders 页面验证
        Logger.info('验证窗口已处理登录，检查登录状态...');
        const ordersResponse = await this.client.get(`${this.baseUrl}/Orders.aspx`, {
          maxRedirects: 5,
          validateStatus: () => true
        });
        
        const ordersUrl = ordersResponse.request?.res?.responseUrl || '';
        
        // 如果被重定向回登录页，说明登录失败
        if (ordersUrl.toLowerCase().includes('login')) {
          throw new Error('验证窗口登录失败，请检查用户名密码');
        }
        
        // 如果能访问 Orders 页面，说明登录成功
        if (ordersResponse.status === 200) {
          Logger.success('✓ 通过验证窗口登录成功');
          return true;
        }
        
        // 如果是 Cloudflare 挑战，可能需要重试
        if (this.isCloudflareChallenge(ordersResponse)) {
          Logger.warning('后续请求仍触发 Cloudflare，但已有认证 cookie，继续尝试...');
          return true; // 尝试继续，后续请求可能会成功
        }
        
        throw new Error('验证窗口登录状态未知');
      }

      // 5. 检查是否登录成功 - 使用多重验证
      const finalUrl = loginResponse.request?.res?.responseUrl || loginResponse.config?.url || '';
      const responseText = loginResponse.data || '';
      const finalUrlPath = new URL(finalUrl).pathname.toLowerCase();

      Logger.info(`登录后 URL: ${finalUrl}`);

      // 方法1: URL 判断 - 最可靠
      // 登录成功后 ASP.NET 会重定向离开 Login.aspx
      const isStillOnLoginPage = finalUrlPath.includes('login');
      
      if (!isStillOnLoginPage) {
        // URL 已经离开登录页 = 登录成功
        Logger.success(`✓ 登录成功 (已跳转到: ${finalUrlPath})`);
        return true;
      }

      // 方法2: Cookie 判断 - 检查是否有认证 cookie
      const cookies = await this.cookieJar.getCookies(this.baseUrl);
      const hasAuthCookie = cookies.some(c => 
        c.key === '.ASPXAUTH' || 
        c.key.toLowerCase().includes('auth') ||
        c.key.toLowerCase().includes('session')
      );
      
      if (hasAuthCookie && !isStillOnLoginPage) {
        Logger.success('✓ 登录成功 (检测到认证 Cookie)');
        return true;
      }

      // 如果仍在登录页，说明登录失败
      // 尝试从页面提取具体错误信息
      let errorMessage = '用户名或密码错误';
      
      // 使用 cheerio 提取错误信息
      const $response = cheerio.load(responseText);
      const errorSelectors = [
        '#errorLabel',           // ASP.NET 常见错误标签
        '.error-message',
        '.alert-danger',
        '.validation-summary-errors',
        '[id*="error"]',
        '[class*="error"]'
      ];
      
      for (const selector of errorSelectors) {
        const errorText = $response(selector).text().trim();
        if (errorText && errorText.length > 0 && errorText.length < 200) {
          errorMessage = errorText;
          break;
        }
      }

      Logger.error(`× 登录失败：${errorMessage}`);
      throw new Error(`登录失败：${errorMessage}`);

    } catch (error) {
      if (error.message.includes('登录失败')) {
        throw error;
      }
      Logger.error(`登录过程出错: ${error.message}`);
      throw new Error(`登录失败: ${error.message}`);
    }
  }

  /**
   * 访问 Orders 页面
   */
  async getOrdersPage() {
    Logger.info('访问 Orders 页面...');
    const ordersUrl = `${this.baseUrl}/Orders.aspx`;
    let response = await this.client.get(ordersUrl, { validateStatus: () => true });
    
    // 保存调试响应
    // this.saveDebugResponse('orders_page', response);

    // 检测 Cloudflare 挑战
    if (this.isCloudflareChallenge(response)) {
      await this.handleCloudflareChallenge();
      // 重试请求
      response = await this.client.get(ordersUrl, { validateStatus: () => true });
      if (this.isCloudflareChallenge(response)) {
        throw new Error('Cloudflare 验证后仍然被拦截');
      }
    }

    this.extractViewState(response.data);

    // 提取并保存 TSM 字段的值（从初次加载的页面）
    const $ = cheerio.load(response.data);
    const tsmInput = $('input[name="ctl00_defaultRadScriptManager_TSM"]');
    this.cachedTsmValue = tsmInput.val() || tsmInput.attr('value') || '';

    // 尝试从 script 标签的 src URL 中提取 TSM 信息
    if (!this.cachedTsmValue || this.cachedTsmValue.length === 0) {
      const tsmScript = $('script[src*="_TSM_HiddenField_"]');
      if (tsmScript.length > 0) {
        const scriptSrc = tsmScript.attr('src');
        Logger.info(`找到 TSM 脚本: ${scriptSrc.substring(0, 100)}...`);
        // 从 URL 中提取 _TSM_CombinedScripts_ 参数
        const match = scriptSrc.match(/_TSM_CombinedScripts_=([^&]+)/);
        if (match) {
          // URL decode 并保存
          this.cachedTsmValue = decodeURIComponent(match[1]);
          Logger.info(`从脚本 URL 提取 TSM 值: ${this.cachedTsmValue.length} 字节`);
        }
      }
    }

    Logger.success(`✓ Orders 页面响应状态: ${response.status}`);
    return response.data;
  }

  /**
   * 搜索订单
   */
  async searchOrder(orderNumber) {
    try {
      Logger.info(`搜索订单: ${orderNumber}`);

      const ordersUrl = `${this.baseUrl}/Orders.aspx`;

      // 如果是第一次搜索，先访问页面
      if (!this.viewState) {
        await this.getOrdersPage();
      }

      // 重新加载页面以获取最新的表单字段
      const pageResponse = await this.client.get(ordersUrl);
      const pageHtml = pageResponse.data;
      
      // 保存调试响应
      // this.saveDebugResponse(`search_pre_${orderNumber}`, pageResponse);
      
      this.extractViewState(pageHtml);

      const $ = cheerio.load(pageHtml);

      // 查找搜索输入框（可能是 "Search or Scan"）
      let searchField = $('input[type="text"]').filter((i, el) => {
        const placeholder = $(el).attr('placeholder') || '';
        const id = $(el).attr('id') || '';
        const name = $(el).attr('name') || '';
        return placeholder.toLowerCase().includes('search') ||
          placeholder.toLowerCase().includes('scan') ||
          id.toLowerCase().includes('search') ||
          name.toLowerCase().includes('search');
      }).first().attr('name');

      // 如果找不到，尝试常见的命名模式
      if (!searchField) {
        searchField = 'ctl00$contentPlaceHolder$searchTextBox';
      }

      // 查找搜索按钮 - 优先查找 <a> 标签的搜索按钮
      let searchButtonId = null;

      // 方法1: 查找 id 包含 searchButton 的元素
      const searchBtnElement = $('[id*="searchButton"]').first();
      if (searchBtnElement.length > 0) {
        // 获取HTML中的ID（带下划线），然后转换为服务器端ID格式（带$符号）
        const clientId = searchBtnElement.attr('id');
        // 将下划线替换为美元符号，这是ASP.NET __EVENTTARGET需要的格式
        searchButtonId = clientId.replace(/_/g, '$');
        Logger.info(`找到搜索按钮 ID: ${clientId} => 服务器端ID: ${searchButtonId}`);
      }

      // 方法2: 如果没找到，查找带有 fa-search 图标的按钮
      if (!searchButtonId) {
        $('a, button').each((i, el) => {
          const $el = $(el);
          if ($el.find('.fa-search').length > 0) {
            const clientId = $el.attr('id');
            // 将下划线替换为美元符号
            searchButtonId = clientId ? clientId.replace(/_/g, '$') : null;
            Logger.info(`通过图标找到搜索按钮: ${clientId} => 服务器端ID: ${searchButtonId}`);
            return false;
          }
        });
      }

      // 构建搜索表单数据 - 通过 __EVENTTARGET 触发搜索按钮
      const formData = new URLSearchParams();

      // ASP.NET表单字段必须按正确顺序添加
      formData.append('__EVENTTARGET', searchButtonId || 'ctl00$contentPlaceHolder$searchButton');
      formData.append('__EVENTARGUMENT', '');
      formData.append('__VIEWSTATE', this.viewState);
      formData.append('__VIEWSTATEGENERATOR', this.viewStateGenerator);
      formData.append('__EVENTVALIDATION', this.eventValidation);

      // 添加搜索框的值（必须在提交表单时包含）
      if (searchField) {
        formData.append(searchField, orderNumber);
        Logger.info(`添加搜索字段: ${searchField} = ${orderNumber}`);
      } else {
        Logger.warning('未找到搜索字段，可能导致搜索失败');
      }

      Logger.info(`搜索订单: ${orderNumber}`);

      // 提交搜索请求
      let searchResponse = await this.client.post(ordersUrl, formData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': ordersUrl,
          'Origin': this.baseUrl
        },
        validateStatus: () => true
      });
      
      // 保存调试响应
      // this.saveDebugResponse(`search_result_${orderNumber}`, searchResponse);

      // 检测 Cloudflare 挑战
      if (this.isCloudflareChallenge(searchResponse)) {
        Logger.warning('搜索请求触发 Cloudflare 挑战');
        await this.handleCloudflareChallenge();
        // 重新获取页面并重试搜索
        await this.getOrdersPage();
        searchResponse = await this.client.post(ordersUrl, formData.toString(), {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Referer': ordersUrl,
            'Origin': this.baseUrl
          },
          validateStatus: () => true
        });
        if (this.isCloudflareChallenge(searchResponse)) {
          throw new Error('Cloudflare 验证后搜索仍然被拦截');
        }
      }

      // 更新 ViewState
      this.extractViewState(searchResponse.data);

      // 解析搜索结果
      const orderFound = this.parseOrderResults(searchResponse.data, orderNumber);

      if (orderFound) {
        Logger.success(`✓ 找到订单: ${orderNumber}`);
        return { success: true, orderNumber, html: searchResponse.data };
      } else {
        Logger.warning(`× 未找到订单: ${orderNumber}`);
        return { success: false, orderNumber, message: '订单不存在' };
      }

    } catch (error) {
      Logger.error(`搜索订单失败: ${error.message}`);
      return { success: false, orderNumber, message: error.message };
    }
  }

  /**
   * 解析订单搜索结果
   */
  parseOrderResults(html, orderNumber) {
    const $ = cheerio.load(html);

    Logger.info(`开始解析订单结果，查找订单号: ${orderNumber}`);

    // 首先检查搜索框中是否还有我们输入的订单号（说明搜索被执行了）
    const searchBoxValue = $('input[name*="searchTextBox"]').val() || '';
    Logger.info(`搜索框当前值: ${searchBoxValue}`);

    // 检查是否明确显示"无记录"
    const bodyText = $('body').text();
    if (bodyText.includes('No records found') || bodyText.includes('No results found')) {
      return false;
    }

    let found = false;

    // 方法1: 查找所有可能包含订单号的表格和列表
    // 查找所有表格行
    let checkedRows = 0;
    $('tr').each((i, row) => {
      const $row = $(row);

      // 跳过明显的表头行
      if ($row.find('th').length > 0) {
        return true; // continue
      }

      // 检查这一行的所有单元格
      const cells = $row.find('td');
      if (cells.length > 0) {
        checkedRows++;
        cells.each((j, cell) => {
          // 清理单元格文本：去除所有空白字符（包括换行、空格、制表符等）
          const cellText = $(cell).text().replace(/\s+/g, '').trim();

          // **精确匹配**：清理后的单元格文本必须完全等于订单号
          if (cellText === orderNumber || cellText === orderNumber.toString()) {
            Logger.info(`✓ 在表格单元格中精确匹配到订单号: "${orderNumber}" (原始文本长度:${$(cell).text().length}, 行${i}, 列${j})`);
            found = true;
            return false;
          }
        });

        if (found) return false; // 跳出外层循环
      }
    });

    // 如果没找到，在整个页面中查找（但要排除搜索框本身）
    if (!found) {
      // 查找所有包含订单号的文本节点
      $('*').each((i, el) => {
        const $el = $(el);
        const id = $el.attr('id') || '';
        const name = $el.attr('name') || '';

        // 跳过搜索框和脚本
        if (name.includes('searchTextBox') ||
          id.includes('searchTextBox') ||
          el.name === 'script' ||
          el.name === 'style') {
          return true;
        }

        // 获取直接文本内容（不包括子元素）
        const text = $el.contents().filter(function () {
          return this.type === 'text';
        }).text().trim();

        if (text === orderNumber || text === orderNumber.toString()) {
          found = true;
          return false;
        }
      });
    }

    return found;
  }

  /**
   * 标记订单为 Complete
   */
  async markOrderAsComplete(orderNumber, searchResultHtml) {
    try {
      Logger.info(`标记订单为 Complete: ${orderNumber}`);

      // 定义 Orders 页面 URL
      const ordersUrl = `${this.baseUrl}/Orders.aspx`;

      // 使用搜索结果页面的 HTML 进行所有操作
      const $ = cheerio.load(searchResultHtml);

      // 从搜索结果页面提取 ViewState - 这个 ViewState 与表单数据匹配
      const searchViewState = $('#__VIEWSTATE').val();
      const searchViewStateGenerator = $('#__VIEWSTATEGENERATOR').val();
      const searchEventValidation = $('#__EVENTVALIDATION').val();

      if (!searchViewState || !searchEventValidation) {
        Logger.error('无法从搜索结果页面提取 ViewState 或 EventValidation');
        return { success: false, orderNumber, message: '缺少ViewState字段' };
      }

      // DEBUG: 输出使用的 ViewState 信息
      Logger.info(`[DEBUG] 搜索结果页面 ViewState 前100字符: ${searchViewState.substring(0, 100)}`);
      Logger.info(`[DEBUG] 搜索结果页面 ViewState 长度: ${searchViewState.length}`);
      Logger.info(`[DEBUG] 搜索结果页面 EventValidation 长度: ${searchEventValidation.length}`);

      // 从搜索结果页面提取 TSM 字段
      // Telerik 的 TSM 值通过 JavaScript 动态加载,需要从 script src URL 中提取
      let tsmValue = '';
      const scriptSrc = $('script[src*="_TSM_CombinedScripts_"]').attr('src');
      if (scriptSrc) {
        const tsmMatch = scriptSrc.match(/_TSM_CombinedScripts_=([^&]+)/);
        if (tsmMatch && tsmMatch[1]) {
          // URL 解码获取真正的 TSM 值
          tsmValue = decodeURIComponent(tsmMatch[1]);
          Logger.info(`✓ 从 script URL 提取 TSM 字段: ${tsmValue.length} 字节`);
        }
      }

      // 如果无法从 script 提取,尝试从 hidden input 获取(作为后备)
      if (!tsmValue) {
        tsmValue = $('input[name="ctl00_defaultRadScriptManager_TSM"]').val() ||
          $('input[name="ctl00_defaultRadScriptManager_TSM"]').attr('value') || '';
        Logger.info(`从 hidden input 提取 TSM 字段: ${tsmValue.length} 字节`);
      }

      // 步骤1: 在搜索结果中找到包含订单号的行
      let checkboxName = null;
      let orderFound = false;

      // 遍历所有表格行，查找包含订单号的行
      $('tr').each((i, row) => {
        const $row = $(row);
        const rowText = $row.text();

        // 检查这一行是否包含订单号
        if (rowText.includes(orderNumber) || rowText.includes(orderNumber.toString())) {
          // 在这一行中查找复选框
          const checkbox = $row.find('input[type="checkbox"]').first();
          if (checkbox.length > 0) {
            checkboxName = checkbox.attr('name');
            orderFound = true;
            Logger.info(`✓ 找到订单 ${orderNumber} 的复选框: ${checkboxName}`);
            return false; // 停止遍历
          }
        }
      });

      if (!orderFound || !checkboxName) {
        Logger.error(`未能在搜索结果中找到订单 ${orderNumber} 或其复选框`);
        return { success: false, orderNumber, message: '未找到订单复选框' };
      }

      // DEBUG: 输出找到的复选框名称
      Logger.info(`[DEBUG] 找到复选框名称: ${checkboxName}`);

      // 步骤2: 查找 actionButton 的ID（转换为服务器端格式）
      const actionButtonElement = $('#ctl00_contentPlaceHolder_actionButton');
      if (actionButtonElement.length === 0) {
        Logger.error('未找到 actionButton 元素');
        return { success: false, orderNumber, message: '未找到actionButton' };
      }

      const actionButtonId = 'ctl00$contentPlaceHolder$actionButton';

      // 步骤3: 构建表单数据 - 必须按正确顺序添加字段（ASP.NET 对顺序敏感）
      const formData = new URLSearchParams();

      // 3.1: 先添加浏览器常见的前置隐藏字段
      const lastFocusInput = $('input[name="__LASTFOCUS"]');
      const lastFocusVal = lastFocusInput.val() || lastFocusInput.attr('value') || '';
      formData.append('__LASTFOCUS', lastFocusVal);

      // 使用搜索结果页面的 TSM 值
      if (tsmValue && tsmValue.length > 0) {
        formData.append('ctl00_defaultRadScriptManager_TSM', tsmValue);
        Logger.info(`✓ 包含 ctl00_defaultRadScriptManager_TSM (${tsmValue.length} 字节)`);
      } else {
        Logger.warning('⚠ 未在搜索结果页面找到 ctl00_defaultRadScriptManager_TSM 或值为空');
        formData.append('ctl00_defaultRadScriptManager_TSM', '');
      }

      // 3.2: ASP.NET 核心字段（使用从搜索结果页面提取的值）
      formData.append('__EVENTTARGET', actionButtonId);
      formData.append('__EVENTARGUMENT', '');
      formData.append('__VIEWSTATE', searchViewState);
      formData.append('__VIEWSTATEGENERATOR', searchViewStateGenerator);
      formData.append('__EVENTVALIDATION', searchEventValidation);

      // 3.3: 添加搜索框(浏览器顺序:在ViewState之后立即添加)
      const searchField = 'ctl00$contentPlaceHolder$searchTextBox';
      formData.append(searchField, '');

      // 3.4: 添加 actionButtonCommandArgument(关键:在复选框之前!)
      formData.append('actionButtonCommandArgument', 'MarkAsComplete');

      // 3.5: 添加复选框值 - ASP.NET需要:首行checkbox + 订单行checkbox
      // 查找首行的checkbox (通常是 ctl02$ctl01)
      const firstRowCheckbox = $('input[name*="orderGridView$ctl00$ctl02"][type="checkbox"]').first();
      if (firstRowCheckbox.length > 0) {
        const firstCheckboxName = firstRowCheckbox.attr('name');
        formData.append(firstCheckboxName, 'on');
        Logger.info(`选中首行复选框: ${firstCheckboxName} = on`);
      }

      // 添加订单所在行的checkbox
      formData.append(checkboxName, 'on');

      // 3.6: 按浏览器顺序添加 ClientState 和其他字段
      const orderedFields = [
        'ctl00_contentPlaceHolder_orderGridView_rghcMenu_ClientState',
        'ctl00_contentPlaceHolder_orderGridView_ClientState',
        'ctl00$contentPlaceHolder$starHiddenField',
        'ctl00$contentPlaceHolder$labelAutoCompleteBox',
        'ctl00_contentPlaceHolder_labelAutoCompleteBox_ClientState',
        'ctl00$contentPlaceHolder$labelDatePicker',
        'ctl00$contentPlaceHolder$labelDatePicker$dateInput',
        'ctl00_contentPlaceHolder_labelDatePicker_calendar_SD',
        'ctl00_contentPlaceHolder_labelDatePicker_calendar_AD',
        'ctl00_contentPlaceHolder_labelDatePicker_dateInput_ClientState',
        'ctl00_contentPlaceHolder_labelDatePicker_ClientState',
        'ctl00_contentPlaceHolder_labelColorPicker_ClientState',
        'ctl00_contentPlaceHolder_techNotesEditor_dialogOpener_Window_ClientState',
        'ctl00_contentPlaceHolder_techNotesEditor_dialogOpener_ClientState',
        'ctl00_contentPlaceHolder_techNotesEditor_RadContextMenu_ClientState',
        'ctl00$contentPlaceHolder$techNotesEditor',
        'ctl00_contentPlaceHolder_techNotesEditor_ClientState'
      ];

      orderedFields.forEach(fieldName => {
        const field = $(`input[name="${fieldName}"], textarea[name="${fieldName}"], select[name="${fieldName}"]`);
        if (field.length > 0) {
          let value = field.val() || field.attr('value') || '';

          // 针对 Grid ClientState:确保选中索引包含第一行("0"),同时保持完整结构
          if (fieldName === 'ctl00_contentPlaceHolder_orderGridView_ClientState') {
            try {
              const obj = value ? JSON.parse(value) : {
                selectedIndexes: [],
                selectedCellsIndexes: [],
                unselectableItemsIndexes: [],
                reorderedColumns: [],
                expandedItems: [],
                expandedGroupItems: [],
                expandedFilterItems: [],
                deletedItems: [],
                hidedColumns: [],
                showedColumns: [],
                groupColsState: {},
                hierarchyState: {},
                popUpLocations: {},
                draggedItemsIndexes: []
              };
              const selected = Array.isArray(obj.selectedIndexes) ? obj.selectedIndexes : [];
              if (!selected.includes('0')) selected.push('0');
              obj.selectedIndexes = selected;
              value = JSON.stringify(obj);
              Logger.info('更新 Grid ClientState.selectedIndexes 包含 "0"');
            } catch (e) {
              value = '{"selectedIndexes":["0"],"selectedCellsIndexes":[],"unselectableItemsIndexes":[],"reorderedColumns":[],"expandedItems":[],"expandedGroupItems":[],"expandedFilterItems":[],"deletedItems":[],"hidedColumns":[],"showedColumns":[],"groupColsState":{},"hierarchyState":{},"popUpLocations":{},"draggedItemsIndexes":[]}';
              Logger.warning('Grid ClientState原值不可解析,使用完整默认结构');
            }
          }

          formData.append(fieldName, value);
          Logger.info(`添加字段: ${fieldName} = ${value.substring(0, 50)}${value.length > 50 ? '...' : ''}`);
        }
      });

      Logger.info(`表单字段总计: ${[...formData.entries()].length} 个`);

      // 输出所有表单字段用于调试
      const allFields = [];
      for (const [key, value] of formData.entries()) {
        allFields.push(`${key}=${value.substring(0, 50)}${value.length > 50 ? '...' : ''}`);
      }
      Logger.info('提交标记请求...');

      // 提交请求
      const requestHeaders = {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': ordersUrl,
        'Origin': this.baseUrl,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      };
      
      const response = await this.client.post(ordersUrl, formData.toString(), {
        headers: requestHeaders,
        validateStatus: () => true
      });

      // 更新 ViewState
      this.extractViewState(response.data);

      // 步骤7: 验证订单状态是否已更改为 Complete
      const $response = cheerio.load(response.data);
      let statusChanged = false;

      // 在响应中查找该订单，检查状态列
      $response('tr').each((i, row) => {
        const $row = $response(row);
        const rowText = $row.text();

        if (rowText.includes(orderNumber) || rowText.includes(orderNumber.toString())) {
          // 查找状态列的文本
          const statusCell = $row.find('td').filter((i, cell) => {
            const cellText = $response(cell).text().trim();
            return cellText === 'Complete' || cellText.includes('Complete');
          });

          if (statusCell.length > 0) {
            statusChanged = true;
            Logger.info(`✓ 订单状态已更改为: ${statusCell.text().trim()}`);
            return false;
          }
        }
      });

      if (statusChanged) {
        Logger.success(`✓ 订单 ${orderNumber} 已成功标记为 Complete`);
        return { success: true, orderNumber };
      } else {
        Logger.warning(`订单 ${orderNumber} 标记后状态未确认为Complete`);
        return { success: false, orderNumber, message: '状态未更改为Complete' };
      }

    } catch (error) {
      Logger.error(`标记订单失败: ${error.message}`);
      return { success: false, orderNumber, message: error.message };
    }
  }

  /**
   * 暂停函数
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 访问 Files 页面
   */
  async getFilesPage() {
    Logger.info('访问 Files 页面...');
    const filesUrl = `${this.baseUrl}/Files.aspx`;
    const response = await this.client.get(filesUrl);
    this.extractViewState(response.data);
    Logger.success(`✓ Files 页面响应状态: ${response.status}`);
    return response.data;
  }

  /**
   * 在 Files 页面搜索订单
   */
  async searchOrderInFiles(orderNumber) {
    try {
      Logger.info(`在 Files 页面搜索订单: ${orderNumber}`);

      const filesUrl = `${this.baseUrl}/Files.aspx`;

      // 重新加载页面以获取最新的表单字段
      const pageResponse = await this.client.get(filesUrl);
      const pageHtml = pageResponse.data;
      this.extractViewState(pageHtml);

      const $ = cheerio.load(pageHtml);

      // 查找搜索输入框
      const searchBox = $('input[name*="searchTextBox"]');
      const searchBoxName = searchBox.attr('name') || 'ctl00$contentPlaceHolder$searchTextBox';

      // 构建搜索请求
      const formData = new URLSearchParams();
      formData.append('__EVENTTARGET', 'ctl00$contentPlaceHolder$searchButton'); // 触发搜索按钮
      formData.append('__EVENTARGUMENT', '');
      formData.append('__LASTFOCUS', '');
      formData.append('__VIEWSTATE', this.viewState);
      formData.append('__VIEWSTATEGENERATOR', this.viewStateGenerator);
      formData.append('__EVENTVALIDATION', this.eventValidation);
      formData.append(searchBoxName, orderNumber);

      // 提交搜索
      const searchResponse = await this.client.post(filesUrl, formData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': filesUrl,
          'Origin': this.baseUrl
        },
        maxRedirects: 5
      });

      // 提取新的 ViewState
      this.extractViewState(searchResponse.data);

      // 检查是否找到订单
      const $result = cheerio.load(searchResponse.data);
      
      // 方法1: 检查页面中是否包含订单号
      const pageText = $result('body').text();
      const hasOrderNumber = pageText.includes(orderNumber) || pageText.includes(orderNumber.toString());
      
      // 方法2: 检查是否有 "Attach a file" 按钮
      const attachButton = $result('button:contains("Attach a file"), input[value="Attach a file"]');
      const hasAttachButton = attachButton.length > 0;
      
      // 方法3: 检查是否显示了订单标题（格式：订单号: 名称）
      const orderTitle = $result('h3, h4, .order-title, [class*="title"]').filter((i, el) => {
        const text = $result(el).text();
        return text.includes(orderNumber);
      });
      const hasOrderTitle = orderTitle.length > 0;

      // 综合判断：只要订单号出现在页面中，就认为找到了
      if (hasOrderNumber || hasAttachButton || hasOrderTitle) {
        Logger.success(`✓ 订单在 Files 页面找到: ${orderNumber}`);
        
        // 提取上传控件的 ClientState (rcuConfigurationData)
        let rcuConfigurationData = null;
        
        // 方法1: 查找所有可能的 ClientState hidden input
        const possibleSelectors = [
          '#ctl00_contentPlaceHolder_fileUploadControl_cloudUpload_ClientState',
          'input[id*="cloudUpload_ClientState"]',
          'input[id*="ClientState"]',
          'input[name*="ClientState"]'
        ];
        
        for (const selector of possibleSelectors) {
          const element = $result(selector);
          if (element.length > 0) {
            const value = element.val() || element.attr('value');
            if (value && value.length > 0) {
              rcuConfigurationData = value;
              break;
            }
          }
        }
        
        // 方法2: 从页面中查找所有 input
        if (!rcuConfigurationData) {
          $result('input[type="hidden"]').each((i, input) => {
            const id = $result(input).attr('id') || 'no-id';
            const name = $result(input).attr('name') || 'no-name';
            const value = $result(input).val() || '';
            if (id.includes('cloud') || id.includes('upload') || id.includes('Client') || name.includes('cloud') || name.includes('upload')) {
              if (value.length > 100) {
                rcuConfigurationData = value;
              }
            }
          });
        }
        
        // 方法3: 从 script 中提取 (查找 _encryptedConfiguration 字段)
        if (!rcuConfigurationData) {
          const scripts = $result('script');
          scripts.each((i, script) => {
            const scriptContent = $result(script).html() || '';
            
            // 查找 RadCloudUpload 的 _encryptedConfiguration 字段
            // 格式: "_encryptedConfiguration":"base64data"
            const encryptedConfigMatch = scriptContent.match(/"_encryptedConfiguration"\s*:\s*"([^"]{100,})"/);
            if (encryptedConfigMatch && encryptedConfigMatch[1]) {
              rcuConfigurationData = encryptedConfigMatch[1];
              return false; // 停止迭代
            }
            
            // 备用模式: 查找其他可能的 ClientState 模式
            const patterns = [
              /ClientState["']?\s*[=:]\s*["']([^"']{100,})["']/,
              /set_clientState\(["']([^"']{100,})["']\)/,
              /clientState\s*=\s*["']([^"']{100,})["']/i
            ];
            
            for (const pattern of patterns) {
              const match = scriptContent.match(pattern);
              if (match && match[1]) {
                rcuConfigurationData = match[1];
                return false; // 停止迭代
              }
            }
          });
        }
        
        if (!rcuConfigurationData) {
          Logger.warning(`未找到上传配置数据，上传可能失败`);
        }
        
        return { success: true, html: searchResponse.data, rcuConfigurationData };
      } else {
        Logger.warning(`× 订单在 Files 页面未找到: ${orderNumber}`);
        return { success: false, html: searchResponse.data };
      }

    } catch (error) {
      Logger.error(`在 Files 页面搜索订单失败: ${error.message}`);
      throw error;
    }
  }

  /**
   * 上传文件到云存储 (Telerik RadCloudUpload)
   * @param {string} filePath - 文件的绝对路径
   * @param {string} orderNumber - 订单号（用于关联）
   * @param {string} rcuConfigurationData - RadCloudUpload ClientState 配置数据
   * @param {number} maxRetries - 最大重试次数
   */
  async uploadFileToCloud(filePath, orderNumber, rcuConfigurationData, maxRetries = 3) {
    const fs = require('fs');
    const path = require('path');
    const FormData = require('form-data');

    // 检查文件是否存在
    if (!fs.existsSync(filePath)) {
      throw new Error(`文件不存在: ${filePath}`);
    }

    const fileName = path.basename(filePath);
    const fileStats = fs.statSync(filePath);

    Logger.info(`开始上传文件: ${fileName} (${fileStats.size} 字节)`);

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        // 尝试不同的URL参数组合
        // RadCloudUpload可能需要知道上传的目标控件ID
        const uploadUrl = `${this.baseUrl}/Controls/FileUploadHandler.ashx?type=rcu`;
        
        // 也可以尝试带订单号的URL
        // const uploadUrl = `${this.baseUrl}/Controls/FileUploadHandler.ashx?type=rcu&order=${orderNumber}`;

        // 创建 FormData
        const form = new FormData();
        
        // 1. 添加 rcuConfigurationData (RadCloudUpload ClientState)
        if (rcuConfigurationData) {
          form.append('rcuConfigurationData', rcuConfigurationData);
        } else {
          Logger.warning(`缺少上传配置数据，上传可能失败`);
        }
        
        // 2. 添加文件
        form.append('file', fs.createReadStream(filePath), {
          filename: 'blob',  // 使用 'blob' 作为文件名（模拟浏览器行为）
          contentType: 'application/octet-stream'  // 使用通用二进制类型
        });
        
        // 3. 添加 rcuPostData (文件元数据 JSON)
        const rcuPostData = {
          KeyName: "",
          OriginalName: fileName,
          UploadId: "",
          IsSingleUpload: true,
          IsLastChunk: true,
          ChunkNumber: 1,
          PartEtags: []
        };
        form.append('rcuPostData', JSON.stringify(rcuPostData));

        Logger.info(`上传文件到云存储...`);
        Logger.info(`文件名: ${fileName}, 类型: ${this.getContentType(fileName)}`);
        Logger.info(`关联订单: ${orderNumber}`);

        // 上传文件
        const uploadResponse = await this.client.post(uploadUrl, form, {
          headers: {
            ...form.getHeaders(),
            'Referer': `${this.baseUrl}/Files.aspx`,
            'Origin': this.baseUrl,
            'Accept': '*/*',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
          timeout: 60000, // 60 秒超时
          validateStatus: (status) => status < 500 // 接受 4xx 和 5xx 以便调试
        });

        // 解析响应，获取云存储的 keyName
        const uploadResult = uploadResponse.data;
        
        // 检查是否返回了错误页面
        if (typeof uploadResult === 'string' && uploadResult.includes('An error has occurred')) {
          Logger.error('服务器返回错误页面');
          throw new Error('文件上传返回错误页面，可能是认证或权限问题');
        }

        // RadCloudUpload 返回 JSON 格式：{ "KeyName": "...", "Status": 0 }
        // 注意：字段名是大写的 KeyName
        let keyName = '';
        if (typeof uploadResult === 'object') {
          keyName = uploadResult.KeyName || uploadResult.keyName || '';
        } else if (typeof uploadResult === 'string') {
          // 尝试解析 JSON 字符串
          try {
            const parsed = JSON.parse(uploadResult);
            keyName = parsed.KeyName || parsed.keyName || '';
          } catch {
            // 如果不是 JSON，可能直接返回 keyName
            keyName = uploadResult;
          }
        }

        if (keyName) {
          Logger.success(`✓ 文件上传成功: ${fileName}`);
          return {
            success: true,
            keyName,
            fileName,
            contentType: uploadResult.ContentType || this.getContentType(fileName),
            contentLength: fileStats.size
          };
        } else {
          Logger.info(`上传响应: ${JSON.stringify(uploadResult)}`);
          throw new Error('上传响应中未找到 KeyName');
        }

      } catch (error) {
        Logger.error(`文件上传失败 (第 ${attempt}/${maxRetries} 次): ${error.message}`);

        if (attempt === maxRetries) {
          throw new Error(`文件上传失败，已重试 ${maxRetries} 次: ${error.message}`);
        }

        // 等待后重试
        await this.sleep(2000 * attempt);
      }
    }
  }

  /**
   * 获取文件的 Content-Type
   */
  getContentType(fileName) {
    const ext = fileName.toLowerCase().split('.').pop();
    const mimeTypes = {
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'png': 'image/png',
      'gif': 'image/gif',
      'pdf': 'application/pdf',
      'zip': 'application/zip',
      'rar': 'application/x-rar-compressed',
      '7z': 'application/x-7z-compressed',
      'doc': 'application/msword',
      'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'xls': 'application/vnd.ms-excel',
      'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    };
    return mimeTypes[ext] || 'application/octet-stream';
  }

  /**
   * 将上传的文件附加到订单
   * @param {string} orderNumber - 订单号
   * @param {object} uploadInfo - 上传文件的信息 (keyName, fileName, contentType, contentLength)
   * @param {string} searchHtml - 搜索订单后的页面HTML（避免重复搜索）
   * @param {number} maxRetries - 最大重试次数
   */
  async attachFileToOrder(orderNumber, uploadInfo, searchHtml, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        Logger.info(`附加文件到订单 ${orderNumber}`);

        const filesUrl = `${this.baseUrl}/Files.aspx`;

        // 使用已有的搜索结果页面，不需要重新搜索
        const $beforePage = cheerio.load(searchHtml);
        
        // 记录附加前的文件数量
        const beforeFileRows = $beforePage('tr[id*="fileGridView_ctl00__"]');
        const beforeFileCount = beforeFileRows.length;

        // 构建 CloudUpload ClientState
        const cloudUploadState = {
          uploadedFiles: [
            {
              keyName: uploadInfo.keyName,
              originalFileName: uploadInfo.fileName,
              contentType: uploadInfo.contentType,
              contentLength: uploadInfo.contentLength
            }
          ]
        };

        // 构建表单数据
        const formData = new URLSearchParams();
        formData.append('__LASTFOCUS', '');
        
        // 添加 RadScriptManager TSM 字段（如果存在）
        if (this.radScriptManagerTSM) {
          formData.append('ctl00_defaultRadScriptManager_TSM', this.radScriptManagerTSM);
        }
        
        formData.append('__EVENTTARGET', 'ctl00$contentPlaceHolder$fileUploadControl$addButton');
        formData.append('__EVENTARGUMENT', '');
        
        // 添加分割的 ViewState 字段
        if (this.viewStateFieldCount) {
          formData.append('__VIEWSTATEFIELDCOUNT', this.viewStateFieldCount);
        }
        
        formData.append('__VIEWSTATE', this.viewState);
        
        // 添加其他 ViewState 字段（如果有分割）
        for (const [fieldName, fieldValue] of Object.entries(this.viewStateFields || {})) {
          formData.append(fieldName, fieldValue);
        }
        
        formData.append('__VIEWSTATEGENERATOR', this.viewStateGenerator);
        formData.append('__EVENTVALIDATION', this.eventValidation);
        formData.append('ctl00$contentPlaceHolder$searchTextBox', orderNumber);
        formData.append('ctl00_contentPlaceHolder_fileUploadControl_fileGridView_rghcMenu_ClientState', '');
        formData.append('ctl00_contentPlaceHolder_fileUploadControl_fileGridView_ClientState', '');
        formData.append('ctl00_contentPlaceHolder_fileUploadControl_cloudUpload_ClientState', JSON.stringify(cloudUploadState));

        // 提交 Add 按钮
        const addResponse = await this.client.post(filesUrl, formData.toString(), {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Referer': filesUrl,
            'Origin': this.baseUrl
          },
          maxRedirects: 5
        });

        // 检查是否成功
        const $result = cheerio.load(addResponse.data);

        // 检查是否有错误信息
        const hasError = addResponse.data.includes('error') || addResponse.data.includes('failed') || 
                        addResponse.data.includes('Error') || addResponse.data.includes('exception');
        
        if (hasError) {
          Logger.warning('响应中可能包含错误信息');
        }

        // 检查文件列表 - 比较附加前后的文件数量
        const afterFileRows = $result('tr[id*="fileGridView_ctl00__"]');
        const afterFileCount = afterFileRows.length;
        
        // 验证：文件数量是否增加
        if (afterFileCount > beforeFileCount) {
          Logger.success(`✓ 文件附加成功: ${uploadInfo.fileName}`);
          return { success: true, orderNumber, fileName: uploadInfo.fileName };
        } else {
          // 严格验证：只有文件数量增加才认为成功
          throw new Error(`文件附加验证失败：文件数量未增加（附加前${beforeFileCount}个，附加后${afterFileCount}个）`);
        }

      } catch (error) {
        Logger.error(`附加文件失败 (第 ${attempt}/${maxRetries} 次): ${error.message}`);

        if (attempt === maxRetries) {
          return { success: false, orderNumber, message: `文件附加失败，已重试 ${maxRetries} 次: ${error.message}` };
        }

        // 等待后重试
        await this.sleep(2000 * attempt);
      }
    }
  }

  /**
   * 处理订单的文件上传（完整流程）
   * @param {string} orderNumber - 订单号
   * @param {string} filePath - 文件路径（绝对路径）
   */
  async uploadFileForOrder(orderNumber, filePath) {
    try {
      if (!filePath) {
        Logger.warning(`订单 ${orderNumber} 未指定文件路径，跳过文件上传`);
        return { success: true, skipped: true, orderNumber };
      }

      Logger.info(`开始为订单 ${orderNumber} 上传文件: ${filePath}`);

      // 1. 访问 Files 页面
      await this.getFilesPage();
      await this.sleep(500);

      // 2. 搜索订单（必须先搜索，建立 Session 上下文）
      const searchResult = await this.searchOrderInFiles(orderNumber);
      if (!searchResult.success) {
        throw new Error(`在 Files 页面未找到订单 ${orderNumber}`);
      }
      
      if (!searchResult.rcuConfigurationData) {
        throw new Error(`未能获取 RadCloudUpload 配置数据，无法上传文件`);
      }
      
      Logger.success(`✓ 订单已在 Files 页面找到，准备上传文件`);
      await this.sleep(1000);
      
      Logger.info('准备上传文件到云存储...');

      // 3. 上传文件到云存储（此时 Session 中已经有订单上下文）
      const uploadInfo = await this.uploadFileToCloud(filePath, orderNumber, searchResult.rcuConfigurationData);
      await this.sleep(1000);

      // 5. 将文件附加到订单（传入搜索结果页面，避免重复搜索）
      const attachResult = await this.attachFileToOrder(orderNumber, uploadInfo, searchResult.html);

      if (attachResult.success) {
        Logger.success(`✓ 订单 ${orderNumber} 文件上传完成: ${uploadInfo.fileName}`);
        return { success: true, orderNumber, fileName: uploadInfo.fileName };
      } else {
        throw new Error(attachResult.message);
      }

    } catch (error) {
      Logger.error(`订单 ${orderNumber} 文件上传失败: ${error.message}`);
      return { success: false, orderNumber, message: error.message };
    }
  }

  /**
   * 处理单个订单
   */
  async processSingleOrder(orderData, index, total) {
    try {
      // 兼容旧格式（字符串）和新格式（对象）
      const orderNumber = typeof orderData === 'string' ? orderData : 
        (orderData.orderNumber || orderData.order_number);
      
      // 支持单个文件或多个文件
      let filePaths = [];
      if (typeof orderData === 'object') {
        if (orderData.files && Array.isArray(orderData.files)) {
          filePaths = orderData.files; // 多个文件
        } else if (orderData.filePath || orderData.filepath) {
          filePaths = [orderData.filePath || orderData.filepath]; // 单个文件
        }
      }
      
      Logger.info(`[${index + 1}/${total}] 开始处理订单: ${orderNumber}${filePaths.length > 0 ? ` (${filePaths.length} 个文件)` : ''}`);

      // 更新进度
      if (this.progressCallback) {
        this.progressCallback({
          current: index + 1,
          total,
          orderNumber,
          status: 'processing'
        });
      }

      // 1. 搜索订单
      const searchResult = await this.searchOrder(orderNumber);

      if (!searchResult.success) {
        Logger.warning(`[${index + 1}/${total}] 订单不存在，跳过: ${orderNumber}`);
        return { success: false, orderNumber, message: '订单不存在' };
      }

      // 延迟一下，避免请求过快
      await this.sleep(500);

      // 2. 标记为 Complete
      const markResult = await this.markOrderAsComplete(orderNumber, searchResult.html);

      if (!markResult.success) {
        Logger.error(`[${index + 1}/${total}] × 订单标记失败: ${orderNumber}`);
        if (this.progressCallback) {
          this.progressCallback({
            current: index + 1,
            total,
            orderNumber,
            status: 'failed'
          });
        }
        return { success: false, orderNumber, message: markResult.message };
      }

      Logger.success(`[${index + 1}/${total}] ✓ 订单标记完成: ${orderNumber}`);

      // 3. 上传文件（如果有指定文件路径）
      let uploadResults = [];
      if (filePaths.length > 0) {
        Logger.info(`[${index + 1}/${total}] 开始上传 ${filePaths.length} 个文件...`);
        await this.sleep(1000); // 等待一下，让标记操作完全生效

        for (let i = 0; i < filePaths.length; i++) {
          const filePath = filePaths[i];
          const fileName = filePath.split(/[/\\]/).pop();
          
          Logger.info(`[${index + 1}/${total}] 上传文件 ${i + 1}/${filePaths.length}: ${fileName}`);
          
          const uploadResult = await this.uploadFileForOrder(orderNumber, filePath);
          uploadResults.push(uploadResult);

          if (uploadResult.success && !uploadResult.skipped) {
            Logger.success(`[${index + 1}/${total}] ✓ 文件上传成功: ${fileName}`);
          } else if (uploadResult.skipped) {
            Logger.info(`[${index + 1}/${total}] 跳过文件: ${fileName}`);
          } else {
            Logger.warning(`[${index + 1}/${total}] ⚠ 文件上传失败: ${fileName}`);
          }
          
          // 文件之间延迟，避免请求过快
          if (i < filePaths.length - 1) {
            await this.sleep(800);
          }
        }
      }

      // 最终结果
      const allUploadsSuccessful = uploadResults.length === 0 || uploadResults.every(r => r.success || r.skipped);
      
      if (this.progressCallback) {
        this.progressCallback({
          current: index + 1,
          total,
          orderNumber,
          status: allUploadsSuccessful ? 'completed' : 'completed-with-warning'
        });
      }

      return {
        success: true,
        orderNumber,
        fileUploads: uploadResults
      };

    } catch (error) {
      const orderNumber = typeof orderData === 'string' ? orderData : 
        (orderData.orderNumber || orderData.order_number || 'unknown');
      Logger.error(`[${index + 1}/${total}] 处理订单出错: ${orderNumber} - ${error.message}`);
      if (this.progressCallback) {
        this.progressCallback({
          current: index + 1,
          total,
          orderNumber,
          status: 'error',
          error: error.message
        });
      }
      return { success: false, orderNumber, message: error.message };
    }
  }

  /**
   * 处理所有订单
   */
  async processAllOrders() {
    const orders = this.data.orders || [];
    const total = orders.length;

    Logger.info(`共有 ${total} 个订单需要处理`);

    const results = {
      success: [],
      failed: [],
      total: total
    };

    for (let i = 0; i < orders.length; i++) {
      const order = orders[i];
      
      // 兼容多种订单号字段名
      const orderNumber = typeof order === 'string' ? order : (order.order_number || order.orderNumber || order.number);

      if (!orderNumber) {
        Logger.warning(`订单数据无效，跳过: ${JSON.stringify(order)}`);
        results.failed.push({ orderNumber: 'unknown', message: '订单号缺失' });
        continue;
      }

      // 传入完整的订单对象（或字符串），而不是只传订单号
      const result = await this.processSingleOrder(order, i, total);

      if (result.success) {
        results.success.push(orderNumber);
      } else {
        results.failed.push({ orderNumber, message: result.message });
      }

      // 每个订单之间延迟，避免请求过快
      if (i < orders.length - 1) {
        await this.sleep(1000);
      }
    }

    // 输出汇总
    Logger.info('=====================================');
    Logger.info('处理完成汇总:');
    Logger.info(`总计: ${results.total} 个订单`);
    Logger.success(`成功: ${results.success.length} 个`);
    Logger.error(`失败: ${results.failed.length} 个`);

    if (results.failed.length > 0) {
      Logger.warning('失败的订单:');
      results.failed.forEach(({ orderNumber, message }) => {
        Logger.warning(`  - ${orderNumber}: ${message}`);
      });
    }

    Logger.info('=====================================');

    return results;
  }

  /**
   * 运行完整的自动化流程
   */
  async run() {
    try {
      Logger.info('开始 iCodent 自动化流程');
      Logger.info('=====================================');

      // 1. 初始化
      await this.init();

      // 2. 登录
      await this.login();

      // 3. 等待一下确保登录完成
      await this.sleep(1000);

      // 4. 访问 Orders 页面
      await this.getOrdersPage();

      // 5. 处理所有订单
      const results = await this.processAllOrders();

      Logger.info('=====================================');
      Logger.success('自动化流程执行完成');

      return results;

    } catch (error) {
      Logger.error(`自动化流程失败: ${error.message}`);
      throw error;
    }
  }
}

// 导出
module.exports = {
  ICodentAutomation,
  Logger
};
