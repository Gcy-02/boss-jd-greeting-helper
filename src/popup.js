const DEFAULTS = {
  resumeText: "",
  strengths: "",
  tone: "professional",
  avoidWords: "",
  maxGreetingLength: 110,
  useAi: false,
  aiEndpoint: "https://api.openai.com/v1/chat/completions",
  aiModel: "gpt-4.1-mini",
  aiApiKey: ""
};

const fields = {
  resumeText: document.getElementById("resumeText"),
  strengths: document.getElementById("strengths"),
  tone: document.getElementById("tone"),
  avoidWords: document.getElementById("avoidWords"),
  maxGreetingLength: document.getElementById("maxGreetingLength"),
  useAi: document.getElementById("useAi"),
  aiEndpoint: document.getElementById("aiEndpoint"),
  aiModel: document.getElementById("aiModel"),
  aiApiKey: document.getElementById("aiApiKey")
};

const apiFields = document.getElementById("apiFields");
const status = document.getElementById("status");
const saveButton = document.getElementById("saveButton");

init();

async function init() {
  const settings = await chrome.storage.local.get(DEFAULTS);
  fields.resumeText.value = settings.resumeText || "";
  fields.strengths.value = settings.strengths || "";
  fields.tone.value = settings.tone || DEFAULTS.tone;
  fields.avoidWords.value = settings.avoidWords || "";
  fields.maxGreetingLength.value = settings.maxGreetingLength || DEFAULTS.maxGreetingLength;
  fields.useAi.checked = Boolean(settings.useAi);
  fields.aiEndpoint.value = settings.aiEndpoint || DEFAULTS.aiEndpoint;
  fields.aiModel.value = settings.aiModel || DEFAULTS.aiModel;
  fields.aiApiKey.value = settings.aiApiKey || "";
  syncAiFields();
}

fields.useAi.addEventListener("change", syncAiFields);
saveButton.addEventListener("click", saveSettings);

function syncAiFields() {
  apiFields.hidden = !fields.useAi.checked;
}

async function saveSettings() {
  const maxGreetingLength = clamp(Number(fields.maxGreetingLength.value) || DEFAULTS.maxGreetingLength, 60, 180);

  await chrome.storage.local.set({
    resumeText: fields.resumeText.value.trim(),
    strengths: fields.strengths.value.trim(),
    tone: fields.tone.value,
    avoidWords: fields.avoidWords.value.trim(),
    maxGreetingLength,
    useAi: fields.useAi.checked,
    aiEndpoint: fields.aiEndpoint.value.trim() || DEFAULTS.aiEndpoint,
    aiModel: fields.aiModel.value.trim() || DEFAULTS.aiModel,
    aiApiKey: fields.aiApiKey.value.trim()
  });

  fields.maxGreetingLength.value = maxGreetingLength;
  status.textContent = "已保存";
  window.setTimeout(() => {
    status.textContent = "";
  }, 1600);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
