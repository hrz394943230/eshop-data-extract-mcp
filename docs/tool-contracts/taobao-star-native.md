# 淘宝星河原生业务查询契约

本文件只覆盖本轮恢复的新业务工具；`taobao_star_list_orders` 继续使用商家查询契约。

所有工具必须提供 `order_id`，复用已登记商家账户，在受管工作页发起官方浏览器请求。公共参数没有 tab_id、浏览器实例、窗口或当前报表选择。先验证操作员、资产账户、官方角色与原生订单详情，再验证报表权限。不会自动选择官方角色。

## 共同输入与输出

- 日期格式 YYYY-MM-DD，起始日期不得晚于结束日期。
- 通用分页默认 page=1、page_size=20，page_size 支持10/20/30/50；达人费用及作品交付见各工具说明。
- filters 默认空对象；效果筛选只接受标量且复核官方目录；商品转化仅接受 saleStatus；人群图表仅接受 target；人群下钻仅接受 grade。已保留旧协议测试覆盖的标量/数组口径，其他键在取得原生配置证据前拒绝。禁止覆盖订单、角色、日期、业务类型、分页等保留作用域。
- 公共结果为 platform、account_id、asset_member_id、order_id、display_order_id、media、query、report。query 是经过默认值展开的业务参数；report 保留不同报表的原生数据与配置，经过凭据脱敏。配置、汇总、趋势、rows 字段按所属工具出现。金额与指标单位以原生配置为准，不额外做推断换算。
- 非法内容、人群、状态或分组返回 REPORT_FILTER_INVALID；权限不足与未登录区分；原生身份或返回归属不符返回 IDENTITY_MISMATCH。验证码返回 PLATFORM_VERIFICATION 并停止后续请求。

## 验证边界

以下均为受控 HTTP 协议 fixture 的非空成功输出示例，不是官方账户正向验收。HTTP fixture 已覆盖全部14个新增入口和身份、权限、参数及安全停止分支；真实 Chrome HTTPS + MCP fixture 已覆盖公共 schema、效果汇总趋势、搜索词脱敏、画像跨域原生 Cookie 隔离与权限拒绝。真实官方星河账户已登录但待选角色；未代选，因此各报表真实权限、返回字段及跨域画像当前可用性仍未验证。跨域画像使用浏览器原生目标域Cookie，不复制Star凭据或改写Cookie域。

## taobao_star_get_order_effect

订单同口径效果汇总与趋势。必填 start_date/end_date、variant（promotion/feed_delivery/feed_effect）；可选 content_id、filters。投流模式必须匹配订单，filters 为已验证官方选项的标量。

最小调用：

```json
{
  "order_id": "301",
  "start_date": "2026-11-01",
  "end_date": "2026-11-02",
  "variant": "promotion"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_get_order_effect": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02",
      "variant": "promotion",
      "filters": {}
    },
    "report": {
      "summary": {
        "gmv": "123.00"
      },
      "trend": [
        {
          "date": "2026-11-01",
          "gmv": "123.00"
        }
      ]
    }
  }
}
```

## taobao_star_list_order_effect_details

订单效果分组明细。必填日期、variant、dimension（官方分组编码，字符串或整数）；可选 content_id、filters、page/page_size。

最小调用：

```json
{
  "order_id": "301",
  "start_date": "2026-11-01",
  "end_date": "2026-11-02",
  "variant": "promotion",
  "dimension": "content"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_effect_details": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02",
      "variant": "promotion",
      "dimension": "content",
      "filters": {},
      "page": 1,
      "page_size": 20
    },
    "report": {
      "rows": {
        "result": [
          {
            "gmv": "123.00"
          }
        ],
        "totalCount": 1
      }
    }
  }
}
```

## taobao_star_list_order_content_links

内容挂链和商品关联。可选 page/page_size；eventId 从原生订单详情的 settleSeqId 获取，不读取已选页面。

最小调用：

```json
{
  "order_id": "301"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_content_links": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "page": 1,
      "page_size": 20
    },
    "report": {
      "result": [
        {
          "itemId": "701",
          "eventId": "401"
        }
      ],
      "totalCount": 1
    }
  }
}
```

## taobao_star_list_order_feed_products

投流产品预算与状态。可选 status（官方任务状态编码）、page/page_size。

最小调用：

```json
{
  "order_id": "301"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_feed_products": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "page": 1,
      "page_size": 20
    },
    "report": {
      "result": [
        {
          "orderId": "301",
          "budget": "100.00"
        }
      ],
      "totalCount": 1
    }
  }
}
```

## taobao_star_list_order_talents

达人任务费用。可选 status（默认 all）、match、page；page_size 为10/20/40，默认20。费用汇总为同一订单总费用，不宣称为筛选后的行合计。

最小调用：

```json
{
  "order_id": "301"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_talents": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "page": 1,
      "page_size": 20,
      "status": "all"
    },
    "report": {
      "fees": {
        "totalFee": "200.00"
      },
      "rows": {
        "result": [
          {
            "gmv": "123.00"
          }
        ],
        "totalCount": 1
      }
    }
  }
}
```

## taobao_star_list_order_creator_info

达人作品交付信息。可选 page、filters。固定每页50；filters 使用原生达人字段白名单，包括 nick/koxId/koxStatusCode、交付审核状态和指标范围。

最小调用：

```json
{
  "order_id": "301"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_creator_info": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "filters": {},
      "page": 1
    },
    "report": {
      "rows": {
        "result": [
          {
            "gmv": "123.00"
          }
        ],
        "totalCount": 1
      }
    }
  }
}
```

## taobao_star_list_order_search_words

内容关联搜索词。可选 content_id，省略表示订单全部内容；提供时通过官方内容目录核验。

最小调用：

```json
{
  "order_id": "301"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_search_words": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301"
    },
    "report": [
      {
        "eventId": "401",
        "searchWord": "运动鞋",
        "value": 12
      }
    ]
  }
}
```

## taobao_star_list_order_top_items

订单归因成交商品排行。使用官方订单成交TOP排行的固定归因口径；不接受任意切换排名指标，不与全店TOP混淆。

最小调用：

```json
{
  "order_id": "301"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_top_items": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301"
    },
    "report": [
      {
        "eventId": "401",
        "itemId": "701",
        "payAmount": "123.00"
      }
    ]
  }
}
```

## taobao_star_get_order_conversion

转化人群指标。必填 owner_type（官方配置的人群编码，字符串或整数）；可选 content_id。空字符串仅在官网没有非空默认人群或存在明确空选项时表示全部；仅此口径允许原生 ownerType 为 null，命名人群必须严格匹配。响应保留官方配置定义。

最小调用：

```json
{
  "order_id": "301",
  "owner_type": "all"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_get_order_conversion": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "owner_type": "all"
    },
    "report": {
      "rows": [
        {
          "eventId": "401",
          "payRate": "0.12"
        }
      ]
    }
  }
}
```

## taobao_star_get_order_goods_conversion

任务商品转化。必填日期及 view（daily/summary）；可选 filters、page/page_size。daily 返回明细与趋势，两者共享同一任务商品范围；summary 返回汇总商品表，不额外查询趋势。

最小调用：

```json
{
  "order_id": "301",
  "start_date": "2026-11-01",
  "end_date": "2026-11-02",
  "view": "daily"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_get_order_goods_conversion": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02",
      "view": "daily",
      "filters": {},
      "page": 1,
      "page_size": 20
    },
    "report": {
      "rows": {
        "result": [
          {
            "gmv": "123.00"
          }
        ],
        "totalCount": 1
      },
      "trend": [
        {
          "date": "2026-11-01",
          "gmv": "123.00"
        }
      ]
    }
  }
}
```

## taobao_star_list_order_shop_top_items

全店TOP50商品。必填日期；可选 filters、page/page_size。order_id 限定分析入口及权限，业务统计范围为全店，不表示全部成交归因于该订单。

最小调用：

```json
{
  "order_id": "301",
  "start_date": "2026-11-01",
  "end_date": "2026-11-02"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_list_order_shop_top_items": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02",
      "filters": {},
      "page": 1,
      "page_size": 20
    },
    "report": {
      "rows": {
        "result": [
          {
            "itemId": "701",
            "gmv": "123.00"
          }
        ],
        "totalCount": 1
      }
    }
  }
}
```

## taobao_star_get_order_crowd_funnel

订单人群转化漏斗和维度下钻。必填 start_date/end_date，限定图表日期；可选 filters 与 detail。detail 为 {dimension,start_date,end_date,filters?,page?,page_size?}，下钻日期明确提供；原生年框权限不足返回 PERMISSION_DENIED。

最小调用：

```json
{
  "order_id": "301",
  "start_date": "2026-11-01",
  "end_date": "2026-11-02"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_get_order_crowd_funnel": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02",
      "filters": {}
    },
    "report": {
      "chart": {
        "result": [
          {
            "exposureCount": "1000",
            "payCount": "20"
          }
        ]
      }
    }
  }
}
```

## taobao_star_get_order_crowd_search

人群搜索词统计和维度下钻。必填 start_date/end_date，限定图表日期；可选 filters 和 detail（结构同漏斗）。搜索词图表沿官方固定前20口径；detail 单独分页，不把词云样式作为能力。

最小调用：

```json
{
  "order_id": "301",
  "start_date": "2026-11-01",
  "end_date": "2026-11-02"
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_get_order_crowd_search": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "start_date": "2026-11-01",
      "end_date": "2026-11-02",
      "filters": {}
    },
    "report": {
      "chart": [
        {
          "searchWord": "运动鞋",
          "searchPv": "12"
        }
      ]
    }
  }
}
```

## taobao_star_get_order_crowd_portrait

人群标签画像及同口径对比。必填 target（原生人群目录中的名称）、tag_ids（1–12）。可选 comparison、exclude_unknown（默认false）、view（默认order_crowd）。order_crowd 必填 days（15/30/90）和 media（red_book/bilibili/bytedance/tencent，可为空数组表示全部），禁止传入 start_date/end_date。legacy_event 必填 start_date/end_date，禁止传入 days/media；媒体从已核验订单读取。目标人群描述符由原生目录获取，不接受外部任意描述符。

最小调用：

```json
{
  "order_id": "301",
  "days": 30,
  "media": [
    "red_book"
  ],
  "target": "种草人群",
  "tag_ids": [
    "gender"
  ]
}
```

非空成功结果（受控 fixture）：

```json
{
  "taobao_star_get_order_crowd_portrait": {
    "platform": "taobao_star",
    "account_id": "101",
    "asset_member_id": "202",
    "order_id": "301",
    "display_order_id": "401",
    "media": "RED_BOOK",
    "query": {
      "order_id": "301",
      "days": 30,
      "media": [
        "red_book"
      ],
      "target": "种草人群",
      "tag_ids": [
        "gender"
      ],
      "view": "order_crowd",
      "exclude_unknown": false
    },
    "report": {
      "view": "order_crowd",
      "audiences": [
        {
          "audience": "种草人群",
          "coverage": {
            "coverage": 100
          },
          "tags": [
            {
              "tag_id": "gender",
              "distribution": {
                "chartDataFull": [
                  {
                    "optionName": "女性",
                    "rate": 0.6
                  }
                ]
              }
            }
          ]
        }
      ]
    }
  }
}
```
