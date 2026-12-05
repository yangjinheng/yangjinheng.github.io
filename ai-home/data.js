/* =========================================================
 * AI Home · 数据源
 * ---------------------------------------------------------
 * 新增站点：复制 sites 里任意一条，修改字段即可。
 * category 必须是下面 categories 中已有的 id。
 * links 可选，用于放 GitHub / 文档等次要入口。
 * ========================================================= */
window.AI_HOME_DATA = {
  updated: "2026-12-04",

  categories: [
    { id: "learning", name: "学习课程" },
    { id: "frontend", name: "前端开发" },
    { id: "scraping", name: "数据爬虫" },
    { id: "models", name: "模型平台" },
    { id: "research", name: "论文研究" },
    { id: "dev", name: "开发 API" },
    { id: "tools", name: "工具产品" },
    { id: "finance", name: "金融数据" },
  ],

  sites: [
    {
      id: "match-rules",
      name: "A股撮合规则与撮合算法",
      url: "../match/",
      domain: "yangjinheng.github.io",
      category: "finance",
      description:
        "把沪深交易所竞价交易规则整理成可交互的解读：集合竞价与连续竞价的成交价确定、价格优先与时间优先、市价申报类型，以及一个可加入订单观察订单簿变化的演示。",
      tags: ["A股", "撮合规则", "订单簿", "本站"],
    },
    {
      id: "lingoflow",
      name: "LingoFlow 语流",
      url: "../english-labs/",
      domain: "yangjinheng.github.io",
      category: "learning",
      description:
        "面向成年人的极简英语学习 PWA：同类词连续速刷、经典短文逐段跟读与词级评分。纯静态、离线可用，学习记录只保存在本机。",
      tags: ["英语学习", "PWA", "离线", "本站"],
    },
    {
      id: "modern-web-guidance",
      name: "Modern Web Guidance",
      url: "https://developer.chrome.com/docs/modern-web-guidance",
      category: "frontend",
      description:
        "Chrome 团队牵头、MDN 与多家浏览器厂商共建的现代 Web 开发指南。以 agent skills 的形式，把 Web 平台最佳实践和浏览器兼容性数据装进 AI 编码助手，覆盖 269 项现代特性与 206 个真实用例。",
      tags: ["Chrome", "Agent Skills", "Web 标准"],
      links: [
        {
          label: "GitHub",
          url: "https://github.com/GoogleChrome/modern-web-guidance",
        },
      ],
    },
    {
      id: "cs146s",
      name: "CS146S: The Modern Software Developer",
      url: "https://themodernsoftware.dev/",
      category: "learning",
      description:
        "Stanford 的前沿课程，讲如何与 AI 编码 agent 协作构建软件：agent 上下文与工具、可运行规格、人机反复构建与评估的循环，以及「工厂式」开发范式。讲师 Mihail Eric。",
      tags: ["Stanford", "AI Coding", "课程"],
    },
    {
      id: "scrapling",
      name: "Scrapling",
      url: "https://github.com/D4Vinci/Scrapling",
      category: "scraping",
      description:
        "现代化的 Python 爬虫框架，把快速 HTTP 请求、隐身浏览器自动化、解析与并发抓取合而为一。支持 JS 渲染、反爬处理、代理轮换、断点续爬，并提供 CLI 与 MCP 接口供 AI agent 调用。",
      tags: ["Python", "爬虫", "MCP"],
      links: [
        {
          label: "文档",
          url: "https://scrapling.readthedocs.io/en/latest/",
        },
      ],
    },
    {
      id: "hugging-face",
      name: "Hugging Face",
      url: "https://huggingface.co/",
      category: "models",
      description:
        "全球最大的开源 AI 社区与模型托管平台。汇集数十万模型、数据集与 Spaces 应用，是获取开源 LLM、嵌入模型、多模态模型和推理 Demo 的首选入口。",
      tags: ["开源模型", "Datasets", "Spaces"],
    },
    {
      id: "arxiv-cs-ai",
      name: "arXiv · cs.AI",
      url: "https://arxiv.org/list/cs.AI/recent",
      category: "research",
      description:
        "AI 领域最新预印本论文的主要发布地。cs.AI、cs.CL、cs.LG 等分类适合日常跟踪大模型、Agent 与多模态方向的前沿研究。",
      tags: ["论文", "预印本", "前沿"],
    },
    {
      id: "openai-platform",
      name: "OpenAI Platform",
      url: "https://platform.openai.com/docs",
      category: "dev",
      description:
        "OpenAI 官方开发者文档，覆盖模型能力、Responses API、工具调用、结构化输出、微调与评测，是构建 LLM 应用时最核心的参考手册。",
      tags: ["API", "LLM", "文档"],
    },
    {
      id: "anthropic-docs",
      name: "Anthropic Docs",
      url: "https://docs.anthropic.com/",
      category: "dev",
      description:
        "Claude API 与 Claude Code 的官方文档，包含提示工程、工具使用、MCP、Agent SDK 等实践指南，适合构建可靠的 agent 工作流。",
      tags: ["Claude", "API", "MCP"],
    },
    {
      id: "google-ai-studio",
      name: "Google AI Studio",
      url: "https://aistudio.google.com/",
      category: "tools",
      description:
        "在浏览器里直接试用 Gemini 全系模型、调试提示词、对比输出，并一键导出 API 代码的实验场，适合快速做原型验证。",
      tags: ["Gemini", "提示词", "原型"],
    },
    {
      id: "ollama",
      name: "Ollama",
      url: "https://ollama.com/",
      category: "tools",
      description:
        "一条命令即可在本地运行 Llama、Qwen、DeepSeek、Gemma 等开源模型。适合离线实验、隐私敏感场景和本地 agent 开发。",
      tags: ["本地模型", "开源", "CLI"],
      links: [
        {
          label: "GitHub",
          url: "https://github.com/ollama/ollama",
        },
      ],
    },
    {
      id: "model-context-protocol",
      name: "Model Context Protocol",
      url: "https://modelcontextprotocol.io/",
      category: "dev",
      description:
        "Anthropic 发起的开放协议，让 AI 应用以统一方式连接工具、数据源与外部服务。已成为 agent 生态的重要标准，文档内含 SDK 与示例服务器。",
      tags: ["MCP", "Agent", "协议"],
      links: [
        {
          label: "GitHub",
          url: "https://github.com/modelcontextprotocol",
        },
      ],
    },
    {
      id: "langchain",
      name: "LangChain",
      url: "https://python.langchain.com/",
      category: "dev",
      description:
        "构建 LLM 应用的主流开源框架，覆盖模型接入、检索、工具调用与可观测性；配合 LangGraph 可编排有状态的多 agent 工作流。",
      tags: ["框架", "RAG", "Agent"],
      links: [
        {
          label: "GitHub",
          url: "https://github.com/langchain-ai/langchain",
        },
      ],
    },
    {
      id: "prompt-engineering-guide",
      name: "Prompt Engineering Guide",
      url: "https://www.promptingguide.ai/",
      category: "learning",
      description:
        "系统整理提示工程技术的开源指南，涵盖 CoT、ReAct、RAG、自一致性等模式，每种技术都附论文出处与可运行示例，适合入门到进阶。",
      tags: ["提示工程", "教程", "论文"],
      links: [
        {
          label: "GitHub",
          url: "https://github.com/dair-ai/Prompt-Engineering-Guide",
        },
      ],
    },
    {
      id: "craft-anything",
      name: "Craft Anything",
      url: "https://github.com/storytold/craft-anything",
      category: "tools",
      description:
        "ArtCraft 团队开源的逆向与重建工具：先检查目标网站、应用或游戏的实际表现，再让编码 agent 按指定技术栈新建项目，并通过多轮比对逐步逼近原件。提供净室与深度两种模式、CLI 与 MCP 接口、内置 314 个工具，纯 Rust 实现，目前处于早期 alpha。",
      tags: ["Agent", "MCP", "Rust"],
      links: [
        {
          label: "中文说明",
          url: "https://github.com/storytold/craft-anything/blob/main/README.zh.md",
        },
      ],
    },
    {
      id: "sse-daily-data",
      name: "上交所 · 每日交易公开信息",
      url: "https://www.sse.com.cn/disclosure/diclosure/public/dailydata/",
      category: "finance",
      description:
        "上海证券交易所主板的每日交易公开信息（龙虎榜）官方入口，按交易日披露异动股票的买卖营业部与成交金额明细。数据自 2017 年起统计，成交仅含竞价交易，不含大宗交易与盘后固定价格交易。",
      tags: ["上交所", "A股", "龙虎榜"],
    },
    {
      id: "szse-disclosure",
      name: "深交所 · 信息披露",
      url: "https://www.szse.cn/disclosure/",
      category: "finance",
      description:
        "深圳证券交易所的信息披露入口，汇总上市公司公告、基金与债券公告、监管信息、交易公开信息、融资融券与交易日历等栏目，是获取深市披露文件与交易数据的官方起点。",
      tags: ["深交所", "A股", "公告"],
    },
  ],
};
