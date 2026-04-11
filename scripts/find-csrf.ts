import CDP from 'chrome-remote-interface';

const targets = await CDP.List({ port: 9222 });
const page = targets.find((t: any) => t.type === 'page' && t.url.includes('one.alimama.com'));
if (!page) { console.log('未找到阿里妈妈页面'); process.exit(1); }

const client = await CDP({ port: 9222, target: page.id });
const { Runtime, Network } = client;

// 1. 从页面全局变量和 script 标签中查找
const result = await Runtime.evaluate({
  expression: `
    (function() {
      var checks = {};
      // 全局变量
      try { if (window.g_config) checks.g_config = JSON.stringify(window.g_config).slice(0, 500); } catch(e){}
      // cookie 中找 csrf
      checks.cookie_csrf = document.cookie.split(';').map(s=>s.trim()).filter(s => s.toLowerCase().includes('csrf'));
      // script 标签搜索
      var scripts = document.querySelectorAll('script');
      for (var i = 0; i < scripts.length; i++) {
        var text = scripts[i].textContent || '';
        if (text.includes('csrfId')) {
          var m = text.match(/csrfId[^a-zA-Z0-9]*([a-f0-9_]+)/);
          if (m) { checks.csrfFromScript = m[1]; break; }
          checks.csrfSnippet = text.substring(text.indexOf('csrfId') - 10, text.indexOf('csrfId') + 60);
          break;
        }
      }
      return JSON.stringify(checks, null, 2);
    })()
  `,
  returnByValue: true,
});
console.log('页面变量检查:', result.result.value);

// 2. 拦截一个已有的 API 请求看看真实的 csrfId 是什么格式
// 先看 performance entries
const perfResult = await Runtime.evaluate({
  expression: `
    (function() {
      var entries = performance.getEntriesByType('resource');
      var apiEntries = entries.filter(e => e.name.includes('csrfId') || e.name.includes('alimama.com'));
      return JSON.stringify(apiEntries.slice(0, 5).map(e => e.name), null, 2);
    })()
  `,
  returnByValue: true,
});
console.log('\nAPI 请求 (含csrfId):', perfResult.result.value);

await client.close();
