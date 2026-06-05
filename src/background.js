const DEFAULT_ENDPOINT = "https://api.openai.com/v1/chat/completions";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "boss-greeting:open-options") {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type !== "boss-greeting:generate-ai") {
    return false;
  }

  generateWithAi(message.payload)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => sendResponse({ ok: false, error: error.message || String(error) }));

  return true;
});

async function generateWithAi(payload) {
  const settings = await chrome.storage.local.get({
    resumeText: "",
    tone: "professional",
    aiEndpoint: DEFAULT_ENDPOINT,
    aiModel: "gpt-4.1-mini",
    aiApiKey: "",
    strengths: "",
    avoidWords: "",
    maxGreetingLength: 110
  });

  if (!settings.aiApiKey) {
    throw new Error("还没有配置 API Key。");
  }

  const endpoint = settings.aiEndpoint || DEFAULT_ENDPOINT;
  const toneText = getToneText(settings.tone);
  const prompt = [
    "你是一位中文求职沟通助手。",
    "请根据候选人的简历和招聘 JD，生成 3 条 Boss 直聘开场打招呼话术。",
    "要求：",
    `1. 每条 60 到 ${settings.maxGreetingLength || 110} 个中文字符。`,
    "2. 语气自然，不夸张，不油腻，不要像模板。",
    "3. 明确提到 JD 中最相关的技能或业务点，并关联候选人经历。",
    "4. 不要编造简历里没有的信息。",
    `5. 语气偏好：${toneText}。`,
    "6. 不要代替用户发送消息，只生成候选话术。",
    settings.avoidWords ? `7. 避免使用这些表达：${settings.avoidWords}` : "",
    "",
    `岗位信息：${payload.jobText || "未知"}`,
    "",
    `候选人简历：${settings.resumeText || "未提供"}`,
    "",
    `候选人补充亮点：${settings.strengths || "未提供"}`,
    "",
    `本地匹配分析：${formatAnalysis(payload.analysis)}`
  ].join("\n");

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${settings.aiApiKey}`
    },
    body: JSON.stringify({
      model: settings.aiModel || "gpt-4.1-mini",
      messages: [
        { role: "system", content: "你擅长写克制、真实、具体的中文求职开场白。" },
        { role: "user", content: prompt }
      ],
      temperature: 0.7
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`AI 接口请求失败：${response.status} ${errorText.slice(0, 300)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("AI 接口没有返回可用内容。");
  }

  return splitAiResult(content);
}

function formatAnalysis(analysis) {
  if (!analysis) {
    return "未提供";
  }

  return [
    `匹配参考分：${analysis.score || "未知"}`,
    `匹配点：${(analysis.matchedSkills || []).join("、") || "未识别"}`,
    `JD重点：${(analysis.jdSignals || []).slice(0, 4).join("；") || "未识别"}`,
    `简历亮点：${(analysis.resumeHighlights || []).slice(0, 3).join("；") || "未识别"}`,
    `可补充点：${(analysis.missingSignals || []).slice(0, 3).join("；") || "无"}`
  ].join("\n");
}

function splitAiResult(content) {
  const lines = content
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)、])\s*/, "").trim())
    .filter(Boolean);

  if (lines.length >= 2) {
    return lines.slice(0, 3);
  }

  return [content];
}

function getToneText(tone) {
  const toneMap = {
    professional: "专业、简洁、有礼貌",
    warm: "真诚、热情但不冒进",
    direct: "直接、高信息密度",
    confident: "自信、结果导向"
  };

  return toneMap[tone] || toneMap.professional;
}
