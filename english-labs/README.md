# LingoFlow 语流

面向成年人的极简英语学习应用，只做两件事：

- **同类词速刷**：数字、月份、季节、星期、颜色等语义组内连续出题，四选一释义，干扰项同样来自本组；答错或不认识的词回到本组队尾再刷一轮。
- **经典短文跟读**：先听整篇原音，再逐段跟读；设备支持时实时转写并做词级评分，不支持时可直接听原音后手动完成本段。

纯静态站点：手写 HTML/CSS/JS + ES modules，无框架、无依赖、无打包步骤。学习记录只保存在本机，无账号、无后端、无云同步。

## 访问

https://yangjinheng.github.io/english-labs/

本目录已并入 `yangjinheng.github.io` 仓库，与 AI Home（`/`）、撮合规则解读（`/match/`）一起由同一个 GitHub Pages 站点发布，不再单独构建或部署。

## 本地运行

```bash
cd english-labs
python3 -m http.server 8090
# 打开 http://127.0.0.1:8090/
```

## 测试

Node 18+，无第三方依赖：

```bash
cd english-labs
node --test
```

覆盖内容完整性、评分对齐、组内队列与进度存储，共 29 项。

## 安装到 iPhone

Safari 打开上面的地址 → 分享 → **添加到主屏幕**。之后从主屏幕启动即为全屏应用，断网可用（Service Worker 已缓存全部资源）。

## 目录

```
english-labs/
  index.html            入口
  css/styles.css        设计 token 与全部样式
  js/app.js             路由与页面
  js/content.js         119 词 / 8 篇短文数据
  js/store.js           本地进度存储
  js/session.js         组内出题队列
  js/scorer.js          跟读词级评分
  js/speech.js          TTS / ASR 封装
  js/icons.js           内联 SVG 图标
  sw.js                 离线缓存
  test/                 Node 单元测试
```

## 内容与边界

- 11 个同类词组、119 词；8 篇公版短文（Frost、Shakespeare、Henley、Lincoln、Austen、O. Henry、Aesop、Thoreau）。
- 发音用浏览器 `speechSynthesis`；跟读识别用 `SpeechRecognition`。音色、可用性和离线能力因设备/浏览器而异，识别不可用时降级路径始终可用。
- 评分只比较识别文本与原文的词级对齐，不评价音色或口音。
