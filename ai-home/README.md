# AI Home

一个零依赖的 AI 项目与资源索引首页。极简排版：黑白灰、留白分组、无卡片无阴影；收录课程、前端、爬虫、模型平台、开发文档与工具，支持搜索、分类筛选和深浅色主题。

## 本地打开

直接双击 `index.html` 即可。也可以起一个本地静态服务：

```bash
python3 -m http.server 4173
# 或 npx serve .
```

然后访问 <http://localhost:4173>。

## 新增 / 修改站点

所有内容都在 `data.js`：

1. 在 `sites` 数组里复制一条记录；
2. 填写 `name`、`url`、`category`、`description`、`tags`；
3. `category` 必须是 `categories` 中已有的 `id`（也可以新增分类）；
4. `links` 可选，用来放 GitHub、文档等次要入口；
5. 修改顶部的 `updated` 日期。

## 文件结构

| 文件 | 作用 |
| --- | --- |
| `index.html` | 页面结构 |
| `styles.css` | 极简样式（黑白灰、留白） |
| `data.js` | 站点数据（主要维护文件） |
| `app.js` | 搜索、筛选、主题切换与渲染逻辑 |

## 部署

纯静态文件，上传到 GitHub Pages、Cloudflare Pages、Vercel 或任意静态托管即可。
