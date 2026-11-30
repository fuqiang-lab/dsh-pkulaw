![北大法宝 MCP 接入：一次 Token 配置后，模型调用形如 mcp__<服务名>__<工具名> 的法宝工具，检索结果带法宝原文链接](preview.svg)

需要 Token：在 <https://mcp.pkulaw.com/console/apps> 创建应用并生成 Access Token，
然后到**插件 → dsh-pkulaw → 详情页**的「Access Token」一栏填入并保存——它只会写进
DSH 凭据 `PKULAW_MCP_TOKEN`，保存后不再回显，并当场探活给出结论。也可以在应用外
设置同名环境变量，但那样要重启 DSH 才生效。

未配置时插件照常激活，但不连网、不注册任何法宝工具，并在提示词里要求模型说明未接入、
不编造条文与链接。
