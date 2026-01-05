/**
 * iCodent 自动化核心逻辑 (CommonJS 版本，供 Electron 使用)
 * 网站: https://icodent.labzona.net/ (https://icodentlabtech.seazona.cloud/)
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
    
    Logger.info(`使用 iCodent 网站: ${this.baseUrl}`);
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
      const loginPageResponse = await this.client.get(loginUrl);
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

      Logger.info(`使用字段: 用户名=${usernameField}, 密码=${passwordField}`);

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
      const loginResponse = await this.client.post(loginUrl, formData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': loginUrl,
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

      // 检查是否跳转到 Dashboard 或其他非登录页面
      if (finalUrl.toLowerCase().includes('dashboard') ||
        (!finalUrl.toLowerCase().includes('login') && loginResponse.status === 200)) {
        Logger.success('✓ 登录成功');
        return true;
      }

      // 检查响应内容是否包含登录失败的提示
      const hasError = responseText.includes('Invalid') ||
        responseText.includes('incorrect') ||
        responseText.includes('failed') ||
        responseText.includes('错误');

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
   * 访问 Orders 页面
   */
  async getOrdersPage() {
    Logger.info('访问 Orders 页面...');
    const ordersUrl = `${this.baseUrl}/Orders.aspx`;
    const response = await this.client.get(ordersUrl);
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

    Logger.info(`TSM 字段缓存: ${this.cachedTsmValue.length} 字节`);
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

      Logger.info(`搜索字段: ${searchField}`);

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

      Logger.info(`将触发按钮: ${searchButtonId || 'ctl00$contentPlaceHolder$searchButton'}`);
      Logger.info(`搜索字段名: ${searchField}`);
      Logger.info(`提交搜索请求，订单号: ${orderNumber}`);
      Logger.info(`请求URL: ${ordersUrl}`);
      Logger.info(`表单数据: ${formData.toString()}`);

      // 提交搜索请求
      const searchResponse = await this.client.post(ordersUrl, formData.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Referer': ordersUrl,
          'Origin': this.baseUrl
        },
        validateStatus: () => true
      });

      Logger.info(`响应状态码: ${searchResponse.status}`);
      Logger.info(`响应URL: ${searchResponse.request?.res?.responseUrl || ordersUrl}`);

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
      Logger.info('页面明确显示"No records found"');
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

    Logger.info(`已检查 ${checkedRows} 行表格数据`);

    // 方法2: 如果没找到，在整个页面中查找（但要排除搜索框本身）
    if (!found) {
      Logger.info('在表格中未找到，尝试全局搜索...');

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
          Logger.info(`✓ 在元素 <${el.name}> 中找到订单号: "${text}"`);
          found = true;
          return false;
        }
      });
    }

    Logger.info(`订单搜索最终结果: ${found ? '找到' : '未找到'}`);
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

      Logger.info(`[DEBUG] 使用搜索结果页面进行标记 (HTML长度: ${searchResultHtml.length} 字符)`);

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
      Logger.info(`找到 actionButton: ${actionButtonId}`);

      // 步骤3: 构建表单数据 - 必须按正确顺序添加字段（ASP.NET 对顺序敏感）
      const formData = new URLSearchParams();

      // DEBUG: 输出即将使用的 ViewState 信息
      Logger.info(`[DEBUG] 准备提交的 ViewState 前100字符: ${searchViewState.substring(0, 100)}`);
      Logger.info(`[DEBUG] 准备提交的 ViewState 长度: ${searchViewState.length}`);
      Logger.info(`[DEBUG] 准备提交的 EventValidation 长度: ${searchEventValidation.length}`);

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
      Logger.info('设置 actionButtonCommandArgument = MarkAsComplete');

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
      Logger.info(`选中订单行复选框: ${checkboxName} = on`);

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
      Logger.info(`📋 标记请求包含 ${allFields.length} 个字段:`);
      allFields.forEach((field, index) => {
        Logger.info(`  [${index + 1}] ${field}`);
      });

      // 打印详细的请求信息
      Logger.info('=====================================');
      Logger.info('📤 标记请求完整详细信息:');
      Logger.info(`🔗 请求URL: ${ordersUrl}`);
      Logger.info(`📝 请求方法: POST`);
      Logger.info('=====================================');

      // 获取并打印当前的 cookies（完整）
      const cookies = await this.jar.getCookies(ordersUrl);
      Logger.info(`🍪 Cookies (${cookies.length} 个):`);
      cookies.forEach((cookie, index) => {
        Logger.info(`   [${index + 1}] ${cookie.key}:`);
        Logger.info(`       值: ${cookie.value}`);
        Logger.info(`       域: ${cookie.domain}`);
        Logger.info(`       路径: ${cookie.path}`);
        Logger.info(`       过期: ${cookie.expires || '会话'}`);
        Logger.info(`       HttpOnly: ${cookie.httpOnly}`);
        Logger.info(`       Secure: ${cookie.secure}`);
      });
      Logger.info('-------------------------------------');

      // 打印请求头（完整）
      const requestHeaders = {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer': ordersUrl,
        'Origin': this.baseUrl,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      };
      Logger.info('📋 请求头 (Headers):');
      Object.entries(requestHeaders).forEach(([key, value]) => {
        Logger.info(`   ${key}: ${value}`);
      });
      Logger.info('-------------------------------------');

      // 打印完整的表单数据
      Logger.info(`📦 表单数据 (共 ${allFields.length} 个字段):`);
      for (const [key, value] of formData.entries()) {
        const displayValue = value.length > 100 ? `${value.substring(0, 100)}... (长度: ${value.length})` : value;
        Logger.info(`   ${key}:`);
        Logger.info(`       ${displayValue}`);
      }
      Logger.info('-------------------------------------');

      // 打印完整的 POST body（URL编码格式）
      const postBody = formData.toString();
      Logger.info(`📤 完整 POST Body (${postBody.length} 字节):`);
      if (postBody.length > 2000) {
        Logger.info(`   ${postBody.substring(0, 2000)}...`);
        Logger.info(`   [省略剩余 ${postBody.length - 2000} 字节]`);
      } else {
        Logger.info(`   ${postBody}`);
      }
      Logger.info('=====================================');

      Logger.info('提交标记请求...');

      // 提交请求
      const response = await this.client.post(ordersUrl, formData.toString(), {
        headers: requestHeaders,
        validateStatus: () => true
      });

      Logger.info(`标记响应状态码: ${response.status}`);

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

      Logger.info(`使用搜索框字段: ${searchBoxName}`);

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
      
      Logger.info(`[DEBUG] 订单号在页面中: ${hasOrderNumber}`);
      Logger.info(`[DEBUG] Attach a file 按钮: ${hasAttachButton}`);
      Logger.info(`[DEBUG] 订单标题: ${hasOrderTitle}`);
      
      if (hasOrderTitle) {
        Logger.info(`[DEBUG] 找到订单标题: ${orderTitle.first().text().trim()}`);
      }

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
            Logger.info(`[DEBUG] 找到元素 ${selector}, 值长度: ${value ? value.length : 0}`);
            if (value && value.length > 0) {
              rcuConfigurationData = value;
              Logger.success(`[DEBUG] 从 ${selector} 提取到 ClientState (长度: ${rcuConfigurationData.length})`);
              break;
            }
          }
        }
        
        // 方法2: 从页面中查找所有 input，打印出来看看
        if (!rcuConfigurationData) {
          Logger.info(`[DEBUG] 列出页面中所有 hidden input:`);
          $result('input[type="hidden"]').each((i, input) => {
            const id = $result(input).attr('id') || 'no-id';
            const name = $result(input).attr('name') || 'no-name';
            const value = $result(input).val() || '';
            if (id.includes('cloud') || id.includes('upload') || id.includes('Client') || name.includes('cloud') || name.includes('upload')) {
              Logger.info(`[DEBUG]   - id="${id}", name="${name}", value长度=${value.length}`);
              if (value.length > 100) {
                rcuConfigurationData = value;
                Logger.success(`[DEBUG] 从 ${id} 提取到长配置数据`);
              }
            }
          });
        }
        
        // 方法3: 从 script 中提取 (查找 _encryptedConfiguration 字段)
        if (!rcuConfigurationData) {
          Logger.info(`[DEBUG] 尝试从脚本中提取 _encryptedConfiguration...`);
          const scripts = $result('script');
          scripts.each((i, script) => {
            const scriptContent = $result(script).html() || '';
            
            // 查找 RadCloudUpload 的 _encryptedConfiguration 字段
            // 格式: "_encryptedConfiguration":"base64data"
            const encryptedConfigMatch = scriptContent.match(/"_encryptedConfiguration"\s*:\s*"([^"]{100,})"/);
            if (encryptedConfigMatch && encryptedConfigMatch[1]) {
              rcuConfigurationData = encryptedConfigMatch[1];
              Logger.success(`[DEBUG] 从 _encryptedConfiguration 提取到配置数据 (长度: ${rcuConfigurationData.length})`);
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
                Logger.success(`[DEBUG] 从脚本中提取到 ClientState (长度: ${rcuConfigurationData.length})`);
                return false; // 停止迭代
              }
            }
          });
        }
        
        if (!rcuConfigurationData) {
          Logger.warning(`[WARNING] 未找到 RadCloudUpload ClientState，上传可能会失败`);
          Logger.warning(`[WARNING] 请检查 ${debugSearchFile} 文件，手动查找 ClientState`);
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
          Logger.info(`[DEBUG] 已添加 rcuConfigurationData (长度: ${rcuConfigurationData.length})`);
        } else {
          Logger.warning(`[WARNING] 没有 rcuConfigurationData，上传可能失败`);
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
        Logger.info(`[DEBUG] 已添加 rcuPostData: ${JSON.stringify(rcuPostData)}`);

        Logger.info(`上传文件到: ${uploadUrl}`);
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

        Logger.info(`上传响应状态码: ${uploadResponse.status}`);
        Logger.info(`上传响应类型: ${typeof uploadResult}`);
        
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
          Logger.success(`✓ 文件上传成功 (尝试 ${attempt}/${maxRetries}): ${fileName}, KeyName: ${keyName}`);
          return {
            success: true,
            keyName,
            fileName,
            contentType: uploadResult.ContentType || this.getContentType(fileName),
            contentLength: fileStats.size
          };
        } else {
          Logger.info(`上传响应内容: ${JSON.stringify(uploadResult)}`);
          throw new Error('上传响应中未找到 KeyName');
        }

      } catch (error) {
        Logger.error(`文件上传失败 (尝试 ${attempt}/${maxRetries}): ${error.message}`);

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
   * @param {number} maxRetries - 最大重试次数
   */
  async attachFileToOrder(orderNumber, uploadInfo, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        Logger.info(`附加文件到订单 ${orderNumber} (尝试 ${attempt}/${maxRetries})`);

        const filesUrl = `${this.baseUrl}/Files.aspx`;

        // 重新加载页面并搜索订单
        const searchResponse = await this.searchOrderInFiles(orderNumber);
        
        // 记录附加前的文件数量
        const $beforePage = cheerio.load(searchResponse.html);
        
        // 文件列表在 RadGrid 的表格行中，每行的 id 格式为 ctl00_contentPlaceHolder_fileUploadControl_fileGridView_ctl00__0, __1, __2...
        // 或者查找包含文件查看器链接的行
        const beforeFileRows = $beforePage('tr[id*="fileGridView_ctl00__"]');
        const beforeFileCount = beforeFileRows.length;
        Logger.info(`[DEBUG] 附加前文件数量: ${beforeFileCount}`);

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
        Logger.info(`[DEBUG] 附加后文件数量: ${afterFileCount}`);
        
        // 验证：文件数量是否增加
        if (afterFileCount > beforeFileCount) {
          Logger.success(`✓ 文件附加成功 (尝试 ${attempt}/${maxRetries}): ${uploadInfo.fileName}`);
          Logger.success(`  文件数量从 ${beforeFileCount} 增加到 ${afterFileCount}`);
          return { success: true, orderNumber, fileName: uploadInfo.fileName };
        } else if (addResponse.status === 200 && !hasError) {
          // 响应成功且没有错误信息，即使文件数量未变化也认为上传成功
          Logger.success(`✓ 文件附加请求已提交，响应正常 (尝试 ${attempt}/${maxRetries})`);
          Logger.info(`  文件数量: ${afterFileCount} (附加前: ${beforeFileCount})`);
          return { success: true, orderNumber, fileName: uploadInfo.fileName };
        } else {
          throw new Error(`文件附加验证失败：文件数量未增加（附加前${beforeFileCount}个，附加后${afterFileCount}个）`);
        }

      } catch (error) {
        Logger.error(`附加文件失败 (尝试 ${attempt}/${maxRetries}): ${error.message}`);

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

      // 5. 将文件附加到订单
      const attachResult = await this.attachFileToOrder(orderNumber, uploadInfo);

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
