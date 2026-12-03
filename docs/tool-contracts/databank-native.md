# 数据银行原生业务查询

这 16 个入口替代审查报告中 GO 的旧当前页能力。所有入口使用已登记商家会话和数据银行自身身份，通过浏览器原生同源请求取数；调用方不传标签、窗口、浏览器实例、Cookie 或接口地址，也不必先打开报表。品牌切换仍由用户在官方平台完成，`brand_id` 是核对当前已登记品牌的业务条件，不会代用户切换身份。

每个入口均必填字符串 `brand_id`。日期采用 `YYYY-MM-DD`，ID 使用字符串以保留精度。参数采用严格 schema。`date` 是官方接口的统计截止日；趋势接口返回官方截止该日提供的趋势窗口，不伪造服务端尚未证实的任意起止日期查询。AIPL 阶段可显式选取；品牌资产趋势保留原生各阶段序列。

| 工具 | 额外必填参数 | 可选参数及边界 |
|---|---|---|
| `taobao_databank_get_consumer_assets` | `date` | 无；品牌资产快照 |
| `taobao_databank_get_consumer_asset_trend` | `date` | 无；原生资产趋势窗口 |
| `taobao_databank_list_category_assets` | `date` | `keyword` 类目名称过滤；`offset`、`limit` 本地分页 |
| `taobao_databank_get_category_asset_detail` | `date`、`category_id` | 同一类目概况、对标、趋势一起返回 |
| `taobao_databank_get_category_consumer_overlap` | `date`、`category_id` | 分母为所选类目活跃消费者；保留原始比例精度 |
| `taobao_databank_get_opportunity_audiences` | `date` | 高潜、内容、流失机会人群及平台可用性标记 |
| `taobao_databank_list_industry_rankings` | `date` | `offset`、`limit` 本地分页；保留行业与排名原始口径 |
| `taobao_databank_get_journey_trend` | `date`、`stage_id` | `category_id`；阶段为 `1010` 认知、`1020` 兴趣、`1030` 购买、`1040` 忠诚 |
| `taobao_databank_get_asset_flow_cohorts` | `start_date`、`end_date` | `category_id`；返回期初与期末人群及人数 |
| `taobao_databank_get_asset_flow_transitions` | `start_date`、`end_date` | `category_id`；返回 `cohorts`、`current`、`previous` 及对比区间。沿用官网上一等长区间口径，上一期截止日等于本期起始日 |
| `taobao_databank_list_campaign_crowds` | 无 | `keyword` 默认空，`page` 默认 1；官方固定每页 10 条 |
| `taobao_databank_get_marketing_crowd_availability` | `crowd_id` | REPORT 权限检查后返回活动日期、覆盖人数及分析可用性；不代表完整营销效果报告 |
| `taobao_databank_get_campaign_crowd_source` | `crowd_id` | 返回已保存圈选规则、来源及日期 |
| `taobao_databank_list_campaign_calendar` | `date`、`year` | `keyword` 默认空，按活动名称本地过滤；`offset`、`limit` 本地分页；年份 2000–2100 |
| `taobao_databank_list_commodity_report_items` | `report_id`、`item_set_id`、`cycle` | `cycle` 为 `ONCE` 或 `CYCLE`；`CYCLE` 还必填 `date`。`offset`、`limit` 本地分页，补充所选商品的维度详情 |
| `taobao_databank_get_item_set_rules` | `item_set_id` | 返回原始交并差关系与条件树 |

`offset` 默认为 0；`limit` 默认为 50、取值 1–100。本地分页先请求官网完整有界列表，再返回页内记录，`total` 是该列表（适用时经过关键词过滤）的总数。活动人群列表采用服务端分页。

成功响应统一为 `platform`、`account_id`、`brand_id`、`status`、`query`、`data`。`query` 回显经校验的显式业务条件及默认值。`data` 保留平台 JSON 字段、单位、脱敏值和可用性标记；分页能力包装为 `total`、`has_more`、`rows`，报告成员包装为 `total`、`has_more`、`items`。原生整数超出 JavaScript 安全范围时保留数字源文本，禁止四舍五入后冒充准确 ID 或人数。`status: empty` 表示空数组、空页或空数据，不代表所有指标均为零。

无明确平台身份/权限证据的 HTTP 403 返回 `AUTH_UNVERIFIED`，不冒充已登录无权限。会话失效、权限不足、人工验证和身份改变分别返回 `AUTH_EXPIRED`、`PERMISSION_DENIED`、`PLATFORM_VERIFICATION`、`IDENTITY_MISMATCH`。固定 POST 仅用于官方只读计算查询，使用页面原生 CSRF/NVC SDK，不生成或搬运认证票据；计算尚未完成时返回读取错误，不自动轮询、创建人群或提交业务修改。

## 成功输出示例（合成 fixture）

下例只演示协议结构与默认参数，不是官网账号取数证据，也不是对平台全部原始字段的穷举定义。

```json
{
  "taobao_databank_get_consumer_assets": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01"
    },
    "data": {
      "customerVolume": {
        "value": 1234
      }
    }
  },
  "taobao_databank_get_consumer_asset_trend": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01"
    },
    "data": [
      {
        "date": "20261101",
        "customerVolume": 1234
      }
    ]
  },
  "taobao_databank_list_category_assets": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01",
      "offset": 0,
      "limit": 50
    },
    "data": {
      "total": 1,
      "has_more": false,
      "rows": [
        {
          "cateId": "3",
          "cateName": "示例类目",
          "customerVolume": 100
        }
      ]
    }
  },
  "taobao_databank_get_category_asset_detail": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01",
      "category_id": "3"
    },
    "data": {
      "overview": {
        "customerVolume": 100
      },
      "trend": [
        {
          "date": "20261101",
          "customerVolume": 100
        }
      ]
    }
  },
  "taobao_databank_get_category_consumer_overlap": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01",
      "category_id": "3"
    },
    "data": [
      {
        "cate2Name": "示例关联类目",
        "customerOverlapRatio": 0.2
      }
    ]
  },
  "taobao_databank_get_opportunity_audiences": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01"
    },
    "data": {
      "highPotentialVolume": 12
    }
  },
  "taobao_databank_list_industry_rankings": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01",
      "offset": 0,
      "limit": 50
    },
    "data": {
      "total": 1,
      "has_more": false,
      "rows": [
        {
          "name": "示例行业",
          "rank": 2
        }
      ]
    }
  },
  "taobao_databank_get_journey_trend": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01",
      "stage_id": "1030"
    },
    "data": [
      {
        "thedate": "20261101",
        "statusId": 1030,
        "uv": "20",
        "addUv": 3,
        "subUv": 2
      }
    ]
  },
  "taobao_databank_get_asset_flow_cohorts": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02"
    },
    "data": [
      {
        "cat": 0,
        "crowdId": "111",
        "cnt": 10
      },
      {
        "cat": 1,
        "crowdId": "222",
        "cnt": 12
      }
    ]
  },
  "taobao_databank_get_asset_flow_transitions": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02"
    },
    "data": {
      "cohorts": [
        {
          "cat": 0,
          "crowdId": "111",
          "cnt": 10
        },
        {
          "cat": 1,
          "crowdId": "222",
          "cnt": 12
        }
      ],
      "current": [
        {
          "fromCrowdId": "111",
          "toCrowdId": "222",
          "cnt": 3
        }
      ],
      "previous": [
        {
          "fromCrowdId": "111",
          "toCrowdId": "222",
          "cnt": 3
        }
      ],
      "previous_start_date": "2026-10-31",
      "previous_end_date": "2026-11-01"
    }
  },
  "taobao_databank_list_campaign_crowds": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "keyword": "",
      "page": 1
    },
    "data": {
      "total": 1,
      "page": 1,
      "list": [
        {
          "crowdId": "555",
          "name": "活动"
        }
      ]
    }
  },
  "taobao_databank_get_marketing_crowd_availability": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "crowd_id": "555"
    },
    "data": {
      "activity": {
        "startDate": "20261101",
        "endDate": "20261102"
      },
      "customers": [
        {
          "customerType": 0,
          "customerCount": 20
        }
      ],
      "availability": {
        "count": 20,
        "limit": 10
      }
    }
  },
  "taobao_databank_get_campaign_crowd_source": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "crowd_id": "555"
    },
    "data": {
      "crowdId": "555",
      "crowdName": "活动",
      "startTime": "20261101"
    }
  },
  "taobao_databank_list_campaign_calendar": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "date": "2026-11-01",
      "offset": 0,
      "limit": 50,
      "year": 2026,
      "keyword": ""
    },
    "data": {
      "total": 1,
      "has_more": false,
      "rows": [
        {
          "platformActivityId": "88",
          "activityName": "活动",
          "reportId": "99"
        }
      ]
    }
  },
  "taobao_databank_list_commodity_report_items": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "report_id": "99",
      "item_set_id": "88",
      "cycle": "ONCE",
      "offset": 1,
      "limit": 1
    },
    "data": {
      "total": 3,
      "has_more": true,
      "items": [
        {
          "item_id": "102",
          "details": {
            "id": "102",
            "brandId": "77",
            "name": "示例商品"
          }
        }
      ]
    }
  },
  "taobao_databank_get_item_set_rules": {
    "platform": "taobao_databank",
    "account_id": "fixture-merchant",
    "brand_id": "77",
    "status": "results",
    "query": {
      "brand_id": "77",
      "item_set_id": "88"
    },
    "data": {
      "id": "88",
      "operator": "AND",
      "conditions": [
        {
          "type": "CATEGORY",
          "value": "3"
        }
      ]
    }
  }
}
```

## 协议证据、验证及未完成验收

协议依据是历史已归档实现 `4e5aee8:src/cdp/databank-page.ts` 和官网 `26.11.0301` 的 [主路由](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/main.js)、[资产查询](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/6209.js)、[流转查询](https://assets.tbcdn.cn/s/v/base-tech-fe/new-assets-data-bank-client/26.11.0301/4674.js)。MCP→原生读取表达式→真实 Chrome→本地 HTTPS 的受控测试覆盖全部 16 个入口、显式参数、商品成员分页、当前/上期流转 POST、数字精度、身份不符、权限拒绝、失效和人工验证。测试只替换账号会话调度，不伪称官方平台验收。

本轮没有数据银行授权业务账号的成功取数证据。官网入口可用、原生 SDK 就绪、具体报表权限和源字段完整性仍须在有权限的账号下验收；这些限制不能通过合成响应消除。新功能没有新增登录实现，也没有追加跨平台 SSO 成功声明。

类目规模去重核对：旧表接口 `/quick/v1/asset/cateCustomerList` 与旧矩形图接口 `/asset/cate/volumes` 均返回 `cateId`、`cateName`、`customerVolume`；前者用 `date`、后者用 `thedate`。官网展示转换和旧测试证明字段同名，未证明两端服务端统计人群、日期可用范围及原始精度等价。缺少同品牌、同日且可授权读取的真实双端样本，因此结论是**尚不能去重认定**；不把矩形图旧能力标成已经恢复，也不额外注册一个未经验证的规模工具。需后续取得授权样本，逐类目比较 ID 集、原始人数及日期后再决定是否复用类目表。

原生响应若在外层 `scope`、`query`、`params` 明确回显了相矛盾的品牌、实体或筛选范围，返回 `IDENTITY_MISMATCH`。消费者资产、类目详情、活动人群来源和商品集规则的单实体根对象也校验其回显；不会用当前品牌或截止日强制限制行业比较行、重合类目和历史趋势点。
