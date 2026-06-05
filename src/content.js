const ROOT_ID = "boss-greeting-helper-root";
const MAX_JOB_TEXT = 8000;

init();

function init() {
  if (document.getElementById(ROOT_ID)) {
    return;
  }

  const root = document.createElement("div");
  root.id = ROOT_ID;

  const entry = document.createElement("button");
  entry.className = "boss-greeting-entry";
  entry.type = "button";
  entry.textContent = "Boss 招呼助手";

  const panel = createPanel();
  panel.hidden = true;

  entry.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) {
      refreshJobTitle(panel);
    }
  });

  root.append(entry, panel);
  document.documentElement.append(root);
}

function createPanel() {
  const panel = document.createElement("section");
  panel.className = "boss-greeting-panel";
  panel.innerHTML = `
    <header class="boss-greeting-header">
      <div class="boss-greeting-title">
        <strong>定制打招呼</strong>
        <span data-role="job-title">正在读取岗位信息...</span>
      </div>
      <button class="boss-greeting-close" type="button" title="关闭">×</button>
    </header>
    <div class="boss-greeting-body">
      <div class="boss-greeting-status" data-role="status"></div>
      <div class="boss-greeting-actions three">
        <button class="boss-greeting-button primary" type="button" data-action="generate">分析并生成</button>
        <button class="boss-greeting-button" type="button" data-action="refresh">重读 JD</button>
        <button class="boss-greeting-button" type="button" data-action="settings">设置</button>
      </div>
      <div class="boss-greeting-results" data-role="results">
        <div class="boss-greeting-empty">点击“分析并生成”，会先看 JD 和简历匹配点，再生成 3 条可复制话术。</div>
      </div>
    </div>
  `;

  panel.querySelector(".boss-greeting-close").addEventListener("click", () => {
    panel.hidden = true;
  });

  panel.querySelector('[data-action="settings"]').addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "boss-greeting:open-options" });
  });

  panel.querySelector('[data-action="refresh"]').addEventListener("click", () => {
    refreshJobTitle(panel);
    panel.querySelector('[data-role="status"]').textContent = "已重新读取当前页面 JD。";
  });

  panel.querySelector('[data-action="generate"]').addEventListener("click", () => {
    handleGenerate(panel);
  });

  refreshJobTitle(panel);
  return panel;
}

function refreshJobTitle(panel) {
  const job = extractJobInfo();
  const title = [job.jobName, job.companyName].filter(Boolean).join(" · ") || "当前岗位";
  panel.querySelector('[data-role="job-title"]').textContent = title;
}

async function handleGenerate(panel) {
  const status = panel.querySelector('[data-role="status"]');
  const results = panel.querySelector('[data-role="results"]');
  const generateButton = panel.querySelector('[data-action="generate"]');

  generateButton.disabled = true;
  status.textContent = "正在读取 JD 和简历...";
  results.innerHTML = "";

  try {
    const job = extractJobInfo();
    const settings = await chrome.storage.local.get({
      resumeText: "",
      tone: "professional",
      useAi: false,
      strengths: "",
      avoidWords: "",
      maxGreetingLength: 110
    });

    if (!settings.resumeText.trim()) {
      status.textContent = "还没有保存简历。请先点击“设置”。";
      results.innerHTML = '<div class="boss-greeting-empty">保存简历后再生成，会更贴合你的经历。</div>';
      return;
    }

    const analysis = analyzeFit(job, settings);
    renderAnalysis(results, analysis, job);

    let greetings;
    if (settings.useAi) {
      status.textContent = "正在调用 AI 生成...";
      greetings = await generateByAi(job, analysis);
    } else {
      status.textContent = "正在本地生成...";
      greetings = generateLocalGreetings(job, settings, analysis);
    }

    renderGreetings(results, greetings);
    status.textContent = `已基于 ${job.jobName || "当前岗位"} 生成，请确认后复制或插入。`;
  } catch (error) {
    status.textContent = `生成失败：${error.message || error}`;
    results.innerHTML = '<div class="boss-greeting-empty">可以检查简历设置、AI 配置，或刷新页面后再试。</div>';
  } finally {
    generateButton.disabled = false;
  }
}

async function generateByAi(job, analysis) {
  const response = await chrome.runtime.sendMessage({
    type: "boss-greeting:generate-ai",
    payload: {
      jobText: formatJobForPrompt(job),
      analysis
    }
  });

  if (!response?.ok) {
    throw new Error(response?.error || "AI 生成失败。");
  }

  return response.result;
}

function analyzeFit(job, settings) {
  const resumeText = normalizeText(settings.resumeText);
  const jobText = normalizeText(job.fullText);
  const strengths = parseList(settings.strengths);
  const matchedSkills = uniqueItems([
    ...getMatchedSkills(jobText, resumeText),
    ...strengths.filter((item) => includesLoose(jobText, item) || includesLoose(resumeText, item))
  ]).slice(0, 8);
  const jdSignals = getJdSignals(jobText).slice(0, 6);
  const resumeHighlights = getResumeHighlights(resumeText, matchedSkills).slice(0, 4);
  const missingSignals = jdSignals
    .filter((signal) => !matchedSkills.some((skill) => includesLoose(signal, skill)) && !includesLoose(resumeText, signal))
    .slice(0, 3);
  const score = estimateMatchScore(matchedSkills, jdSignals, resumeHighlights);

  return {
    score,
    matchedSkills,
    jdSignals,
    resumeHighlights,
    missingSignals,
    avoidWords: parseList(settings.avoidWords),
    maxGreetingLength: Number(settings.maxGreetingLength) || 110
  };
}

function estimateMatchScore(matchedSkills, jdSignals, resumeHighlights) {
  const raw = 48 + matchedSkills.length * 7 + resumeHighlights.length * 4 + Math.min(jdSignals.length, 4) * 2;
  return Math.max(45, Math.min(92, raw));
}

function generateLocalGreetings(job, settings, analysis) {
  const roleName = job.jobName || "这个岗位";
  const companyName = job.companyName || "贵司";
  const skillText = toHumanList(analysis.matchedSkills.slice(0, 3)) || "岗位相关能力";
  const jdText = toHumanList(analysis.jdSignals.slice(0, 2)) || "相关职责";
  const highlight = analysis.resumeHighlights[0] || `我有${skillText}相关经验`;

  const templates = {
    professional: [
      `您好，我关注到${companyName}${roleName}岗位，JD 中提到${jdText}。${highlight}，和岗位要求有交集，想进一步了解团队和岗位匹配度。`,
      `您好，我看了${roleName}的 JD，里面关于${jdText}的要求和我的经历比较接近。我有${skillText}相关实践，希望能投递简历并进一步交流。`,
      `您好，我对${companyName}${roleName}岗位很感兴趣。结合 JD 看，${skillText}和我的项目经历有交集，如果合适的话，想和您简单沟通一下。`
    ],
    warm: [
      `您好，刷到${companyName}${roleName}岗位，感觉 JD 里${jdText}和我的经历挺契合。${highlight}，想请您帮忙看看是否合适。`,
      `您好，我认真看了${roleName}的 JD，对岗位内容比较感兴趣。我过往有${skillText}经验，想进一步了解这个机会，方便聊聊吗？`,
      `您好，看到${companyName}在招${roleName}，JD 里的${jdText}正好是我比较熟悉的方向。我想投递试试，也期待和您沟通。`
    ],
    direct: [
      `您好，我想应聘${roleName}。JD 重点是${jdText}，我的经历覆盖${skillText}，岗位匹配度看起来不错，方便进一步沟通吗？`,
      `您好，关注到${companyName}${roleName}岗位。我具备${skillText}经验，和 JD 中${jdText}较匹配，想投递简历并了解后续流程。`,
      `您好，我看完 JD 后想投递${roleName}。核心要求${jdText}与我的${skillText}经验相关，方便沟通岗位细节吗？`
    ],
    confident: [
      `您好，我对${companyName}${roleName}岗位感兴趣。JD 中${jdText}与我的${skillText}经验匹配，过往能独立推进相关工作，想进一步沟通。`,
      `您好，我看了${roleName}JD，岗位需要${jdText}。我有${skillText}相关沉淀，能较快进入工作状态，方便聊一下岗位需求吗？`,
      `您好，${roleName}这个机会和我的方向很贴合。我过往在${skillText}上有实践，能对应 JD 里的${jdText}，希望有机会进一步交流。`
    ]
  };

  const avoidWords = analysis.avoidWords;
  const maxLength = analysis.maxGreetingLength;
  return (templates[settings.tone] || templates.professional)
    .map((text) => applyAvoidWords(text, avoidWords))
    .map((text) => trimGreeting(text, maxLength));
}

function applyAvoidWords(text, avoidWords) {
  let result = text;
  avoidWords.forEach((word) => {
    if (word) {
      result = result.replaceAll(word, "");
    }
  });
  return result.replace(/\s+/g, " ").replace(/，{2,}/g, "，").trim();
}

function trimGreeting(text, maxLength) {
  if (!maxLength || text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(40, maxLength - 1)).replace(/[，。；、\s]+$/, "")}。`;
}

function extractJobInfo() {
  const titleText = document.title.replace(/招聘.*$/, "").trim();
  const jobName = getText([
    ".job-primary .name",
    ".job-title",
    ".job-banner h1",
    ".info-primary .name",
    "[class*='job-title']",
    "h1"
  ]) || titleText;

  const companyName = getText([
    ".company-info .name",
    ".company-name",
    ".job-company-info .name",
    ".sider-company .company-name",
    "[ka='job-detail-company']",
    "[class*='company-name']"
  ]);

  const detailText = getJoinedText([
    ".job-detail",
    ".job-detail-section",
    ".job-sec",
    ".job-primary",
    ".job-banner",
    ".detail-content",
    ".job-op",
    "[class*='job-detail']",
    "[class*='detail-content']",
    "main"
  ]);

  const fallbackText = document.body?.innerText || "";
  const fullText = normalizeText(detailText || fallbackText).slice(0, MAX_JOB_TEXT);

  return {
    jobName: cleanupName(jobName),
    companyName: cleanupName(companyName),
    fullText
  };
}

function getText(selectors) {
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    const text = normalizeText(element?.innerText || element?.textContent || "");
    if (text) {
      return text;
    }
  }

  return "";
}

function getJoinedText(selectors) {
  const chunks = [];
  for (const selector of selectors) {
    document.querySelectorAll(selector).forEach((element) => {
      const text = normalizeText(element.innerText || element.textContent || "");
      if (text && !chunks.includes(text)) {
        chunks.push(text);
      }
    });
  }

  return chunks.join("\n");
}

function getMatchedSkills(jobText, resumeText) {
  const skills = [
    "JavaScript", "TypeScript", "React", "Vue", "Node.js", "Next.js", "Webpack", "Vite",
    "Java", "Spring", "Spring Boot", "Python", "Django", "Flask", "Go", "Golang",
    "C++", "C#", ".NET", "PHP", "Laravel", "MySQL", "PostgreSQL", "Redis", "MongoDB",
    "Elasticsearch", "Docker", "Kubernetes", "Linux", "Git", "CI/CD", "SQL",
    "微服务", "分布式", "高并发", "性能优化", "自动化测试", "爬虫", "数据可视化",
    "数据分析", "产品设计", "需求分析", "项目管理", "运营", "增长", "用户研究", "A/B测试",
    "机器学习", "深度学习", "NLP", "大模型", "LLM", "Prompt", "RAG", "小程序", "移动端",
    "销售", "客户成功", "电商", "新媒体", "内容运营", "社群运营", "SEO", "SEM"
  ];

  const lowerJob = jobText.toLowerCase();
  const lowerResume = resumeText.toLowerCase();

  return skills.filter((skill) => {
    const lowerSkill = skill.toLowerCase();
    return lowerJob.includes(lowerSkill) && lowerResume.includes(lowerSkill);
  });
}

function getJdSignals(jobText) {
  const signals = [];
  const patterns = [
    /(?:负责|参与|推进|建设|优化|设计|开发|维护|搭建|落地)[^。；;\n]{6,46}/g,
    /(?:熟悉|掌握|具备|了解|精通|优先)[^。；;\n]{4,36}/g,
    /(?:经验|能力|背景|意识|方法论)[^。；;\n]{4,36}/g
  ];

  for (const pattern of patterns) {
    const matches = jobText.match(pattern) || [];
    for (const match of matches) {
      const clean = match.replace(/\s+/g, "");
      if (clean.length >= 6 && !signals.includes(clean)) {
        signals.push(clean);
      }
      if (signals.length >= 8) {
        return signals;
      }
    }
  }

  return signals;
}

function getResumeHighlights(resumeText, matchedSkills) {
  const highlights = [];
  const sentences = resumeText
    .split(/[。；;\n]/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 8 && item.length <= 80);

  matchedSkills.forEach((skill) => {
    const sentence = sentences.find((item) => includesLoose(item, skill));
    if (sentence && !highlights.includes(sentence)) {
      highlights.push(sentence);
    }
  });

  if (!highlights.length) {
    highlights.push(...sentences.slice(0, 2));
  }

  return highlights;
}

function renderAnalysis(container, analysis, job) {
  const card = document.createElement("section");
  card.className = "boss-greeting-analysis";
  card.innerHTML = `
    <div class="boss-greeting-score">
      <span>匹配参考</span>
      <strong>${analysis.score}</strong>
    </div>
    <div class="boss-greeting-analysis-grid">
      ${renderChipGroup("匹配点", analysis.matchedSkills, "暂未识别到明显交集")}
      ${renderChipGroup("JD 重点", analysis.jdSignals.slice(0, 3), "JD 提取较少，可换到岗位详情页再试")}
      ${renderChipGroup("可补充", analysis.missingSignals, "暂无明显缺口")}
    </div>
    <p class="boss-greeting-note">已读取 ${job.fullText.length} 字 JD。该分数仅用于帮你取舍话术，不代表真实通过率。</p>
  `;
  container.append(card);
}

function renderChipGroup(title, items, emptyText) {
  const chips = items.length
    ? items.map((item) => `<span>${escapeHtml(item)}</span>`).join("")
    : `<em>${escapeHtml(emptyText)}</em>`;
  return `
    <div class="boss-greeting-chip-group">
      <b>${title}</b>
      <div>${chips}</div>
    </div>
  `;
}

function renderGreetings(container, greetings) {
  greetings.forEach((text, index) => {
    const card = document.createElement("article");
    card.className = "boss-greeting-card";

    const paragraph = document.createElement("p");
    paragraph.textContent = text;

    const actions = document.createElement("div");
    actions.className = "boss-greeting-card-actions";

    const copyButton = document.createElement("button");
    copyButton.className = "boss-greeting-small-button";
    copyButton.type = "button";
    copyButton.textContent = "复制";
    copyButton.addEventListener("click", () => copyText(text, copyButton));

    const insertButton = document.createElement("button");
    insertButton.className = "boss-greeting-small-button";
    insertButton.type = "button";
    insertButton.textContent = "插入";
    insertButton.addEventListener("click", () => insertGreeting(text, insertButton));

    actions.append(copyButton, insertButton);
    card.append(paragraph, actions);
    container.append(card);

    if (index === 0) {
      card.dataset.recommended = "true";
    }
  });
}

async function copyText(text, button) {
  await navigator.clipboard.writeText(text);
  flashButton(button, "已复制");
}

function insertGreeting(text, button) {
  const input = findChatInput();
  if (!input) {
    flashButton(button, "未找到输入框");
    return;
  }

  input.focus();
  if (input.isContentEditable) {
    input.textContent = text;
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  } else {
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  flashButton(button, "已插入");
}

function findChatInput() {
  const selectors = [
    "textarea",
    "[contenteditable='true']",
    ".chat-input",
    ".input-area textarea",
    ".message-input"
  ];

  for (const selector of selectors) {
    const candidates = Array.from(document.querySelectorAll(selector)).filter(isVisible);
    if (candidates.length) {
      return candidates[candidates.length - 1];
    }
  }

  return null;
}

function isVisible(element) {
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
}

function flashButton(button, text) {
  const original = button.textContent;
  button.textContent = text;
  window.setTimeout(() => {
    button.textContent = original;
  }, 1200);
}

function formatJobForPrompt(job) {
  return [
    `岗位：${job.jobName || "未知"}`,
    `公司：${job.companyName || "未知"}`,
    `JD：${job.fullText || "未知"}`
  ].join("\n");
}

function parseList(text) {
  return normalizeText(text)
    .split(/[,\n，、；;]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeText(text) {
  return String(text || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanupName(text) {
  return normalizeText(text)
    .split("\n")[0]
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function toHumanList(items) {
  const cleanItems = items.filter(Boolean).slice(0, 3);
  if (!cleanItems.length) {
    return "";
  }
  return cleanItems.join("、");
}

function includesLoose(text, keyword) {
  return normalizeText(text).toLowerCase().includes(normalizeText(keyword).toLowerCase());
}

function uniqueItems(items) {
  return Array.from(new Set(items.map((item) => normalizeText(item)).filter(Boolean)));
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
