// Translate 1.0 ACP events for Qwen Code 0.29 Web Shell.
// Only the preview channel uses this adapter. No prompt logs or project hooks.
'use strict';
const {spawn}=require('node:child_process');
const readline = require('node:readline');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { desktopMode, nativeMode, nativeModel, projectSession, routeCatalog } = require('./preview-compat.cjs');

const HOME = os.homedir();
const CONFIG_10 = path.join(HOME,'.qianqian','preview-config');
const readPreviewHookPolicy = async()=>({allowed:false});
const startDesktopScheduler = async()=>undefined;
const readDesktopExtensions = async()=>{throw Error('Not supported in preview')};
const kernel='10', VERBOSE=false;
const log=()=>{};
const args = process.argv.slice(2).filter(a=>!['--experimental-acp','--acp'].includes(a));
if(fs.existsSync(path.join(CONFIG_10,'settings.json')))args.push('--config-dir',CONFIG_10);
const child=spawn(require('./paths.cjs').entry('10'),['--acp',...args],{stdio:'pipe'});
child.on('error',()=>process.exit(1));
function configuredModel() {
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(CONFIG_10, 'settings.json'), 'utf8'));
    const split = settings.model.indexOf('/');
    const provider = settings.providers[settings.model.slice(0, split)];
    const id = settings.model.slice(split + 1);
    if (provider && id) {
      return { id, baseUrl: provider.baseUrl, contextLimit: provider.models?.find((m) => m.model === id)?.contextWindow };
    }
  } catch {
    // Older installations may only have the launcher environment.
  }
  return { id: process.env.OPENAI_MODEL || 'default', baseUrl: process.env.OPENAI_BASE_URL || '' };
}

// ---------------------------------------------------------------- 状态合成
// 下面每个返回值都照着 0.29.6 内核真实返回的 JSON 结构写，
// 只把跟具体进程相关的数据换成当前环境算出来的值。
let skillsCache = { at: 0, list: [] };
let sessionMeta = { id: null, models: null, modes: null, configOptions: null };
const previewSessions = new Map();

function previewState(sessionId) {
  if (!previewSessions.has(sessionId)) previewSessions.set(sessionId, {});
  return previewSessions.get(sessionId);
}

// 1.0 内核往外推的 session/update 攒在这里，供 qwen/status/session/transcript
// 合成时回放（1.0 自己不提供历史）。只留最近若干条，避免无限增长。
const TRANSCRIPT_MAX = 400;
const transcriptEventsBySession = new Map();

// ---- 1.0 推的 session/update 缺 _meta.executionLifecycle，守护进程靠这个把
// 每条 chunk 归到某一轮对话里；没有它，chunk 会被直接丢弃 —— 表现是内核明明
// 已经把话说完了，前端轮询 mid-turn-messages 却一直是空数组，界面停在
// 「处理中」不动。这里按 0.29.6 的真实形状补上。
//
// 0.29.6 的真实形状不是「每条 chunk 都带 lifecycle」，而是一轮对话前后各一条
// 空文本的 agent_message_chunk 把这一轮夹住：
//
//   agent_message_chunk   lifecycle.phase = "started"
//   agent_thought_chunk / agent_message_chunk    不带 lifecycle
//   agent_message_chunk   lifecycle.phase = "ended"（带 endedAt / durationMs / outcome）
//
// 早先这里给每条 chunk 都塞 phase:"started" 且从不发 ended，前端永远等不到这一
// 轮结算，界面就一直停在「处理中」。现在改成由垫片自己推开场 / 收尾两条标记，
// 中间的文本块原样透传。
const execSeqBySession = new Map();
const executionsBySession = new Map();

function nextPromptId(sessionId) {
  const sid = sessionId || '';
  const n = (execSeqBySession.get(sid) || 0) + 1;
  execSeqBySession.set(sid, n);
  return `${sid}########${n}`;
}

function sessionModel(sessionId) {
  const id = previewSessions.get(sessionId)?.models?.currentModelId;
  return routeCatalog(CONFIG_10).get(id)?.baseModelId || id || MODEL_ID;
}

function lifecycleOf(exec, phase, outcome) {
  const lc = {
    v: 1,
    kind: 'request',
    executionId: exec.executionId,
    sessionId: exec.sessionId,
    promptId: exec.promptId,
    model: exec.model,
    startedAt: exec.startedAt,
    phase,
  };
  if (phase === 'ended') {
    lc.endedAt = Date.now();
    lc.durationMs = lc.endedAt - exec.startedAt;
    lc.outcome = outcome || 'success';
  }
  return lc;
}

function emitLifecycleMarker(exec, phase, outcome) {
  if (!exec) return;
  const update = {
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: '' },
    _meta: { timestamp: Date.now(), executionLifecycle: lifecycleOf(exec, phase, outcome) },
  };
  recordTranscript(exec.sessionId, update);
  writeToParent({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: exec.sessionId, update },
  });
}

// 收到 session/prompt 时开一轮，并立刻把 started 标记推给守护进程 —— 必须早于
// 内核的任何 chunk，否则这一轮第一条 chunk 归属不到任何执行。
function beginExecution(sessionId) {
  trackSession(sessionId);
  const exec = {
    sessionId: sessionId || '',
    executionId: randomUUID(),
    promptId: nextPromptId(sessionId),
    startedAt: Date.now(),
    model: sessionModel(sessionId),
  };
  executionsBySession.set(exec.sessionId, exec);
  emitLifecycleMarker(exec, 'started');
  publishActiveWork();
  return exec;
}

function endExecution(sessionId, outcome) {
  const exec = executionsBySession.get(sessionId);
  executionsBySession.delete(sessionId);
  emitLifecycleMarker(exec, 'ended', outcome);
  publishActiveWork();
  queueMicrotask(() => drainPreviewPrompts(sessionId));
}

// ---- 守护进程在 initialize 里看到 qwen.daemon.activeWorkHeartbeat 之后，就等着
// 子进程定期推 qwen/notify/channel/active-work 来判断「这个内核手上有没有活儿」。
// 1.0 内核不发这条通知，于是守护进程侧 childHoldsAt 永远是 null，
// /session/:id/status 的 activeWorkState 一直停在 "unknown"，前端拿不到权威的会话
// 状态，transcript 加载与事件流订阅整条挂载链都不会启动 —— 表现就是消息发出去
// 之后界面一直停在「处理中」。这里替 1.0 按 0.29 的真实形状补发。
const ACTIVE_WORK_ENABLED = kernel === '10';
const ACTIVE_WORK_METHOD = 'qwen/notify/channel/active-work';
const ACTIVE_WORK_INTERVAL_MS = 15000;
const knownSessions = new Set();
const nativeWork = new Map();
const desktopSchedulers = new Map();
const scheduledPrompts = new Map();
const deferredForegroundPrompts = new Map();
const scheduledHostRequests = new Map();
const scheduledKernelRequests = new Map();
const previewForkCloses = new Map();
let activeWorkSeq = 0;
let activeWorkTimer = null;
let activeWorkRequest;

function previewSessionHolds(sessionId) {
  const holds = nativeWork.get(sessionId)?.slice() ?? [];
  const execution = executionsBySession.get(sessionId);
  if (execution) holds.push({ id: execution.executionId, category: 'agent' });
  for (const [id, request] of scheduledHostRequests) {
    if (request.sessionId === sessionId) holds.push({ id, category: 'notification' });
  }
  return holds;
}

function publishActiveWork() {
  if (!ACTIVE_WORK_ENABLED) return;
  const sessions = [];
  for (const sessionId of knownSessions) {
    sessions.push({ sessionId, holds: previewSessionHolds(sessionId) });
  }
  writeToParent({
    jsonrpc: '2.0',
    method: ACTIVE_WORK_METHOD,
    params: { v: 1, seq: ++activeWorkSeq, sessions },
  });
}

function trackSession(sessionId) {
  if (!ACTIVE_WORK_ENABLED || !sessionId) return;
  if (knownSessions.has(sessionId)) return;
  knownSessions.add(sessionId);
  publishActiveWork();
}

function startPersistedTasks(sessionId) {
  if (!sessionId || desktopSchedulers.has(sessionId)) return;
  const connection = startDesktopScheduler(workspaceCwd(), sessionId, {
    log,
    requestParent: (method, params) => scheduledRpc(scheduledHostRequests, sessionId, method, params),
    authorizeGate: async (command, signal) => {
      try {
        const result = await scheduledRpc(
          scheduledKernelRequests, sessionId, 'qwen-preview/session/scheduled-gate',
          { sessionId, command, cwd: workspaceCwd() }, signal,
        );
        return result?.allowed === true;
      } catch {
        return false;
      }
    },
    onFire: (job) => {
      if (!knownSessions.has(sessionId) || typeof job.prompt !== 'string' || !job.prompt.trim()) return;
      const queued = scheduledPrompts.get(sessionId) ?? [];
      queued.push(job);
      scheduledPrompts.set(sessionId, queued);
      drainPreviewPrompts(sessionId);
    },
  }).catch(() => log('persistent task scheduler unavailable'));
  desktopSchedulers.set(sessionId, connection);
}

function drainPreviewPrompts(sessionId) {
  if (!knownSessions.has(sessionId) || executionsBySession.has(sessionId)) return;
  const deferred = deferredForegroundPrompts.get(sessionId);
  if (deferred?.length) {
    const message = deferred.shift();
    if (!deferred.length) deferredForegroundPrompts.delete(sessionId);
    forwardPreviewPrompt(sessionId, message);
    return;
  }
  const queued = scheduledPrompts.get(sessionId);
  if (!queued?.length) return;
  const job = queued.shift();
  if (!queued.length) scheduledPrompts.delete(sessionId);
  const id = 'preview-scheduled:' + randomUUID();
  const params = {
    sessionId, prompt: [{ type: 'text', text: job.prompt }],
    ...(job.deliver ? { _meta: { 'qwen-preview/scheduled-delivery': true } } : {}),
  };
  const exec = beginExecution(sessionId);
  exec.scheduled = true;
  recordPromptStart(sessionId, params, exec.promptId);
  inFlight.set(id, { method: 'session/prompt', params, internal: true, deliver: job.deliver });
  writeToChild(JSON.stringify({ jsonrpc: '2.0', id, method: 'session/prompt', params }));
}

function startActiveWorkHeartbeat() {
  if (!ACTIVE_WORK_ENABLED || activeWorkTimer) return;
  publishActiveWork();
  activeWorkTimer = setInterval(() => {
    publishActiveWork();
    if (!knownSessions.size) return;
    activeWorkRequest = 'preview-active-work:' + randomUUID();
    writeToChild(JSON.stringify({
      jsonrpc: '2.0', id: activeWorkRequest, method: 'qwen-preview/channel/active-work', params: {},
    }));
  }, ACTIVE_WORK_INTERVAL_MS);
  if (typeof activeWorkTimer.unref === 'function') activeWorkTimer.unref();
}

function recordTranscript(sessionId, update) {
  if (!sessionId || !update) return;
  let transcriptEvents = transcriptEventsBySession.get(sessionId);
  if (!transcriptEvents) {
    transcriptEvents = [];
    transcriptEventsBySession.set(sessionId, transcriptEvents);
  }
  const ts = Date.now();
  transcriptEvents.push({
    v: 1,
    type: 'session_update',
    data: { ...update, _meta: { ...(update._meta || {}), timestamp: ts } },
    timestamp: ts,
  });
  if (transcriptEvents.length > TRANSCRIPT_MAX) {
    transcriptEvents.splice(0, transcriptEvents.length - TRANSCRIPT_MAX);
  }
}

function workspaceCwd() {
  return process.cwd();
}

// ---------------------------------------------------------------- transcript 落盘
// 为什么必须自己写：
//
//   守护进程的 GET /session/:id/turn-index 不走 ACP，它是直接读磁盘上的
//   ~/.qwen/projects/<sanitizeCwd(workspace)>/chats/<sessionId>.jsonl
//   （SessionTranscriptReader.getSessionFilePath）。0.29 内核自己会写这个文件，
//   1.0 内核只写它自己配置根里的 projects/<...>/<sessionId>/state.json，
//   于是守护进程 stat 不到文件 → ENOENT → SessionNotFoundError → 404。
//
//   turn-index 404 的后果不只是「历史列表空」：前端的 getTranscriptPage 依赖
//   turn-index 返回的 turns 才肯进入 transcript / mid-turn 渲染链路，缺了它
//   界面就一直停在「处理中」，哪怕内核早已把话说完了。
//
// 所以这里由垫片把 1.0 的对话按 0.29 的记录格式代写进同一个文件。
// 字段要求（照 0.29 索引构建器的真实校验）：
//   · 每条记录要有 uuid / parentUuid / sessionId / type / timestamp；
//   · sessionId 必须与文件名一致，否则整份索引被判 session mismatch；
//   · type:"user" 且带可见文本 → 产生一个导航 turn（navigationKindForRecord）；
//   · type:"assistant" 且有非 thought 的文本 → 挂成该 turn 的 finalAssistantRecordId；
//   · subtype:"turn_result" 且 systemPayload 合法 → 给 turn 补 promptId 并收尾。
//   · 必须至少有一条记录，否则索引构建抛 EmptySessionTranscriptError。
//
// 只在 1.0 内核下代写：0.29 内核自己就写这个文件，垫片再写一遍会让同一轮对话
// 在 turn-index 里出现两条重复的 turn。
const TRANSCRIPT_MIRROR_ENABLED = kernel === '10';

const { randomUUID } = require('node:crypto');

// 0.29 的 sanitizeCwd：非字母数字一律换成 '-'
function sanitizeCwd(cwd) {
  return String(cwd).replace(/[^a-zA-Z0-9]/g, '-');
}

function transcriptFilePath(sessionId) {
  const base = process.env.QWEN_RUNTIME_DIR || path.join(HOME, '.qwen');
  return path.join(base, 'projects', sanitizeCwd(workspaceCwd()), 'chats', `${sessionId}.jsonl`);
}

// 当前会话的落盘状态：上一条记录的 uuid（parentUuid 链）、当前 turn 的累积文本
const transcriptWriters = new Map();

function transcriptWriterFor(sessionId) {
  if (!TRANSCRIPT_MIRROR_ENABLED) return null;
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(sessionId)) return null;
  const cached = transcriptWriters.get(sessionId);
  if (cached) return cached;
  const transcriptWriter = {
    sessionId,
    lastUuid: null,
    filePath: transcriptFilePath(sessionId),
    // 当前 turn：用户记录 uuid、累积的助手文本、是否已落 assistant 记录
    turn: null,
    isSideChat: false,
  };
  // 续写已有文件时，parentUuid 要接在最后一条记录上，否则索引会认为有断层
  try {
    const existing = fs.readFileSync(transcriptWriter.filePath, 'utf8');
    const lines = existing.split('\n').filter((l) => l.trim());
    if (lines.length) {
      const last = JSON.parse(lines[lines.length - 1]);
      if (last && last.uuid) transcriptWriter.lastUuid = last.uuid;
      const first = JSON.parse(lines[0]);
      transcriptWriter.isSideChat = first.subtype === 'session_source' &&
        first.systemPayload?.sourceType === 'side_task';
    }
  } catch {
    /* 文件不存在或最后一行不完整，按新会话处理 */
  }
  transcriptWriters.set(sessionId, transcriptWriter);
  return transcriptWriter;
}

function appendTranscriptRecord(w, record) {
  if (!w) return null;
  const full = {
    uuid: randomUUID(),
    parentUuid: w.lastUuid,
    sessionId: w.sessionId,
    timestamp: new Date().toISOString(),
    cwd: workspaceCwd(),
    version: '0.29.6',
    ...record,
  };
  try {
    fs.mkdirSync(path.dirname(w.filePath), { recursive: true });
    fs.appendFileSync(w.filePath, JSON.stringify(full) + '\n');
    w.lastUuid = full.uuid;
    return full;
  } catch (e) {
    log(`transcript write failed: ${e.message}`);
    return null;
  }
}

// 新一轮提问：先落一条 user 记录（它就是导航 turn 的锚点）
function recordPromptStart(sessionId, params, promptId) {
  const w = transcriptWriterFor(sessionId);
  if (!w) return;
  const prompt = (params && params.prompt) || [];
  const text = prompt
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
  const invocation = (params && params._meta && params._meta['qwen-code/invocation']) || {};
  const daemonPromptId = invocation.promptId || randomUUID();

  appendTranscriptRecord(w, {
    type: 'user',
    provenance: 'real_user',
    executionContext: {
      modelId: sessionModel(sessionId),
      authType: 'openai',
      approvalMode: desktopMode(previewSessions.get(sessionId)?.modes?.currentModeId) || 'default',
    },
    daemonPromptId,
    message: { role: 'user', parts: text ? [{ text }] : [] },
    promptId,
  });

  w.turn = {
    promptId,
    daemonPromptId,
    model: sessionModel(sessionId),
    userUuid: w.lastUuid,
    text: '',
    thought: '',
    assistantWritten: false,
    startedAt: Date.now(),
  };
}

// 1.0 推 chunk 时累积文本；turn 结束时一次性落 assistant + turn_result
function recordUpdateChunk(sessionId, update) {
  const w = transcriptWriterFor(sessionId);
  if (!w || !w.turn || !update) return;
  const kind = update.sessionUpdate;
  const content = update.content || {};
  const text = typeof content.text === 'string' ? content.text : '';
  if (!text) return;
  if (kind === 'agent_thought_chunk') w.turn.thought += text;
  else if (kind === 'agent_message_chunk') w.turn.text += text;
}

function recordTurnEnd(sessionId, stopReason) {
  const w = transcriptWriterFor(sessionId);
  if (!w || !w.turn || w.turn.assistantWritten) return;
  const turn = w.turn;
  turn.assistantWritten = true;

  const parts = [];
  if (turn.thought.trim()) parts.push({ text: turn.thought, thought: true });
  if (turn.text.trim()) parts.push({ text: turn.text });

  // 没有可见文本就不写 assistant 记录：isAssistantPreviewCandidate 要求有非
  // thought 文本，写了空记录只会让索引多一条无用条目。
  if (parts.length) {
    appendTranscriptRecord(w, {
      type: 'assistant',
      provenance: 'assistant_output',
      model: turn.model,
      message: { role: 'model', parts },
    });
  }

  appendTranscriptRecord(w, {
    type: 'system',
    provenance: 'system',
    subtype: 'turn_result',
    promptId: turn.promptId,
    systemPayload: {
      promptId: turn.daemonPromptId,
      state: stopReason === 'error' ? 'failed' : stopReason === 'cancelled' ? 'cancelled' : 'completed',
      stopReason: stopReason || 'end_turn',
      startedAt: turn.startedAt,
      endedAt: Date.now(),
      promptText: '',
      resultText: turn.text,
    },
  });

  w.turn = null;
}

// ---- 1.0 内核没有「模型 / 模式 / 配置项」这三组状态，前端却每轮都要读。
// 下面按 0.29.6 的真实结构造一份，模型名从 1.0 自己的 session/new 结果里取
// （拿不到就退回 model.env 里的那个），保证界面上显示的和我们实际在跑的
// 是同一个模型。
const ACTIVE_MODEL = configuredModel();
const MODEL_ID = ACTIVE_MODEL.id;
const MODEL_RUNTIME_ID = `$runtime|openai|${MODEL_ID}(openai)`;

const MODE_LIST = [
  { id: 'plan', name: 'Plan', description: 'Analyze only, do not modify files or execute commands' },
  { id: 'default', name: 'Default', description: 'Require approval for file edits or shell commands' },
  { id: 'auto-edit', name: 'Auto Edit', description: 'Automatically approve file edits' },
  {
    id: 'auto',
    name: 'Auto',
    description: 'LLM classifier auto-approves safe actions, blocks risky ones',
  },
  { id: 'yolo', name: 'YOLO', description: 'Automatically approve all tools' },
];

// 1.0 内核自己那套模式 id -> 0.29/前端认的那套
const MODE_ID_MAP = {
  plan: 'plan',
  default: 'default',
  acceptEdits: 'auto-edit',
  autoEdit: 'auto-edit',
  'auto-edit': 'auto-edit',
  auto: 'auto',
  bypassPermissions: 'yolo',
  yolo: 'yolo',
};

function mapModeId(id) {
  return MODE_ID_MAP[id] || 'default';
}

function buildModels() {
  return {
    currentModelId: MODEL_RUNTIME_ID,
    availableModels: [
      {
        modelId: MODEL_RUNTIME_ID,
        name: MODEL_ID,
        description: null,
        _meta: {
          contextLimit: ACTIVE_MODEL.contextLimit ?? 262144,
          authType: 'openai',
          baseModelId: MODEL_ID,
          isRuntime: true,
        },
      },
    ],
  };
}

function buildModes(current) {
  const cur = MODE_LIST.some((m) => m.id === current) ? current : 'auto';
  return {
    currentModeId: cur,
    availableModes: MODE_LIST,
  };
}

function buildConfigOptions(current) {
  const cur = MODE_LIST.some((m) => m.id === current) ? current : 'auto';
  return [
    {
      id: 'mode',
      name: 'Mode',
      description: 'Session permission mode',
      category: 'mode',
      type: 'select',
      currentValue: cur,
      options: MODE_LIST.map((m) => ({ value: m.id, name: m.name, description: m.description })),
    },
  ];
}

function parseFrontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let val = kv[2].trim();
    if (!val) continue;
    if (/^['"].*['"]$/.test(val)) val = val.slice(1, -1);
    out[kv[1]] = val;
  }
  return out;
}

function scanSkills() {
  const now = Date.now();
  if (now - skillsCache.at < 30_000) return skillsCache.list;
  const roots = [
    { dir: path.join(workspaceCwd(), '.qwen/skills'), level: 'project' },
    { dir: path.join(HOME, '.qwen/skills'), level: 'user' },
    { dir: path.join(__dirname, '../node_modules/@qwen-code/qwen-code/bundled'), level: 'bundled' },
  ];
  const seen = new Set();
  const list = [];
  for (const root of roots) {
    let entries = [];
    try {
      entries = fs.readdirSync(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const file = path.join(root.dir, ent.name, 'SKILL.md');
      if (!fs.existsSync(file)) continue;
      let meta = {};
      try {
        meta = parseFrontMatter(fs.readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      const name = meta.name || ent.name;
      if (seen.has(name)) continue;
      seen.add(name);
      const item = {
        kind: 'skill',
        status: 'ok',
        name,
        description: meta.description || '',
        level: root.level,
        modelInvocable: meta['model-invocable'] !== 'false',
        installedPath: file,
      };
      if (meta['argument-hint']) item.argumentHint = meta['argument-hint'];
      list.push(item);
    }
  }
  skillsCache = { at: now, list };
  return list;
}

const HOOK_EVENTS = {
  PreToolUse: { description: 'Before tool execution', matcherKind: 'toolName' },
  PostToolUse: { description: 'After tool execution', matcherKind: 'toolName' },
  PostToolUseFailure: { description: 'After tool execution fails', matcherKind: 'toolName' },
  PostToolBatch: { description: 'After a batch of tool calls resolves' },
  Notification: { description: 'When notifications are sent', matcherKind: 'notificationType' },
  UserPromptSubmit: { description: 'When the user submits a prompt' },
  UserPromptExpansion: {
    description: 'When a slash command expands into a prompt',
    matcherKind: 'commandName',
  },
  SessionStart: { description: 'When a new session is started', matcherKind: 'sessionTrigger' },
  MessageDisplay: { description: 'Repeatedly, as the assistant reply streams' },
  Stop: { description: 'Right before Qwen Code concludes its response' },
  SubagentStart: { description: 'When a subagent is started', matcherKind: 'agentType' },
  SubagentStop: {
    description: 'Right before a subagent concludes its response',
    matcherKind: 'agentType',
  },
  PreCompact: { description: 'Before conversation compaction', matcherKind: 'trigger' },
  PostCompact: { description: 'After conversation compaction', matcherKind: 'trigger' },
  SessionEnd: { description: 'When a session is ending', matcherKind: 'sessionTrigger' },
  SessionDelete: { description: 'After an explicitly selected session is deleted' },
  PermissionRequest: {
    description: 'When a permission dialog is displayed',
    matcherKind: 'toolName',
  },
  PermissionDenied: { description: 'When a tool call is denied', matcherKind: 'toolName' },
  StopFailure: { description: 'When the turn ends due to an API error', matcherKind: 'error' },
  TodoCreated: { description: 'When a new todo item is created' },
  TodoCompleted: { description: 'When a todo item is marked as completed' },
  InstructionsLoaded: {
    description: 'When an instruction or context file is loaded',
    matcherKind: 'filePath',
  },
  FileChanged: {
    description: 'When a watched file is added, changed, or deleted',
    matcherKind: 'filePath',
  },
};

function providerSnapshot() {
  const { baseUrl, id: model, contextLimit } = ACTIVE_MODEL;
  const currentNativeId = previewSessions.get(sessionMeta.id)?.models?.currentModelId;
  const routes = [...routeCatalog(CONFIG_10).values()];
  const selected = routes.find((route) => route.nativeId === currentNativeId) ||
    routes.find((route) => route.baseModelId === model && route.baseUrl === baseUrl);
  const modelId = selected?.id || `${model}(openai)`;
  const providerUrl = selected?.baseUrl || baseUrl;
  return {
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    current: providerUrl ? { authType: 'openai', modelId, baseUrl: providerUrl } : { authType: 'openai', modelId },
    providers: [
      {
        kind: 'model_provider',
        status: 'ok',
        authType: 'openai',
        current: true,
        models: routes.length ? routes.map((route) => ({
          modelId: route.id, baseModelId: route.baseModelId, name: route.name,
          baseUrl: route.baseUrl, contextLimit: route.contextLimit,
          isCurrent: route.id === modelId, isRuntime: false,
        })) : [
          {
            modelId,
            baseModelId: model,
            name: model,
            contextLimit: contextLimit ?? 262144,
            isCurrent: true,
            isRuntime: true,
          },
        ],
      },
    ],
  };
}

function childRss() {
  try {
    const statm = fs.readFileSync(`/proc/${child.pid}/statm`, 'utf8').split(' ');
    return Number(statm[1]) * 4096;
  } catch {
    return process.memoryUsage().rss;
  }
}

const SYNTH = {
  // ------------------------------------------------ workspace 状态
  'qwen/status/workspace/skills': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    skills: scanSkills(),
  }),
  'qwen/status/workspace/mcp': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    // 必须是 completed：报 not_started 时前端会认为「还没开始发现 MCP」，
    // 于是每 250ms 发一次初始化请求，白白把 ACP 通道刷满。
    discoveryState: 'completed',
    servers: [],
    clientCount: 0,
    budgetMode: 'off',
    budgets: [],
  }),
  'qwen/status/workspace/hooks': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    disabled: false,
    hooks: [],
    events: HOOK_EVENTS,
  }),
  'qwen/status/workspace/tools': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    acpChannelLive: true,
    tools: [],
  }),
  'qwen/status/workspace/providers': () => providerSnapshot(),
  'qwen/status/workspace/extensions': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    extensions: [],
  }),
  'qwen/status/workspace/resource': () => ({ rssBytes: childRss(), cpuPercent: 0 }),
  'qwen/status/workspace/memory': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    files: [],
  }),
  'qwen/status/workspace/agents': () => ({
    v: 1,
    workspaceCwd: workspaceCwd(),
    initialized: true,
    agents: [],
  }),
  'qwen/status/workspace/mcp/tools': (p) => ({
    v: 1,
    serverName: (p && p.serverName) || '',
    tools: [],
  }),
  'qwen/status/workspace/mcp/resources': (p) => ({
    v: 1,
    serverName: (p && p.serverName) || '',
    resources: [],
  }),
  'qwen/status/workspace/preflight': () => {
    const skills = scanSkills();
    const prov = providerSnapshot();
    return {
      cells: [
        {
          kind: 'auth',
          locality: 'acp',
          status: process.env.OPENAI_API_KEY || process.env.OPENAI_BASE_URL ? 'ok' : 'error',
          detail: {
            source: 'openai',
            hasToken: Boolean(process.env.OPENAI_API_KEY),
            envVarCandidates: ['OPENAI_API_KEY'],
            presentVar: process.env.OPENAI_API_KEY ? 'OPENAI_API_KEY' : undefined,
          },
        },
        {
          kind: 'mcp_discovery',
          locality: 'acp',
          status: 'ok',
          detail: {
            discoveryState: 'not_started',
            total: 0,
            connected: 0,
            connecting: 0,
            disconnected: 0,
            unknown: 0,
          },
          hint: 'No MCP servers configured.',
        },
        { kind: 'skills', locality: 'acp', status: 'ok', detail: { count: skills.length } },
        {
          kind: 'providers',
          locality: 'acp',
          status: 'ok',
          detail: { count: prov.providers.length, providers: ['openai'] },
        },
        { kind: 'tool_registry', locality: 'acp', status: 'ok', detail: { count: 0 } },
        {
          kind: 'egress',
          status: 'not_started',
          locality: 'acp',
          hint: 'egress probing not yet implemented',
        },
      ],
    };
  },

  // ------------------------------------------------ session 状态
  //
  // 下面这些形状都是照 0.29.6 内核的真实响应逐字段对齐的（用
  // QWEN_SHIM_RECORD=<文件> 录一份真实响应即可复核）。字段名错一个字符，
  // 前端就会解引用到 undefined —— 轻则面板空白，重则整个渲染树被错误边界
  // 接住，界面直接变成「出了点问题」。
  'qwen/status/session/context': (p) => {
    const sid = (p && p.sessionId) || sessionMeta.id || '';
    const view = previewSessions.get(sid);
    const projected = view ? projectSession(view, CONFIG_10) : sessionMeta;
    return {
      v: 1,
      sessionId: sid,
      workspaceCwd: workspaceCwd(),
      canAcceptBackgroundNotifications: true,
      recovery: { kind: 'clean', canContinue: false },
      state: {
        // 前端 context() 里直接读 n.state._meta?.generatedUi，state 没有 _meta
        // 就是 TypeError。这一层必须给全。
        _meta: {
          generatedUi: { version: 1, enabled: true },
          authType: 'openai',
        },
        models: projected.models || buildModels(),
        modes: projected.modes || buildModes(),
        configOptions: projected.configOptions || buildConfigOptions(),
      },
      configOptions: projected.configOptions || buildConfigOptions(),
    };
  },
  'qwen/status/session/agent_trace': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    nodes: [],
    rootAgentIds: [],
    warnings: [],
  }),
  'qwen/status/session/tasks': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    now: Date.now(),
    tasks: [],
    scheduledTasks: [],
  }),
  'qwen/status/session/hooks': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    disabled: false,
    hooks: [],
    events: HOOK_EVENTS,
  }),
  'qwen/status/session/resources': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    resources: [],
  }),
  // 注意字段名：真实响应里是 availableCommands，不是 commands。
  // availableSkills 也不能省：前端 KK() 会无条件调 e.availableSkills.map(...)，
  // 缺字段直接抛 TypeError，整个会话连接在订阅事件流之前就崩掉，界面永远
  // 停在「处理中」。
  'qwen/status/session/supported_commands': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    availableCommands: previewSessions.get(p?.sessionId)?.availableCommands || [],
    availableSkills: scanSkills().filter((skill) => skill.status === 'ok'),
  }),
  'qwen/status/session/lsp': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    servers: [],
  }),
  'qwen/status/session/stats': (p) => ({
    v: 1,
    sessionId: (p && p.sessionId) || '',
    workspaceCwd: workspaceCwd(),
    sessionStartTimeMs: sessionMeta.startedAtMs || Date.now(),
    durationMs: Date.now() - (sessionMeta.startedAtMs || Date.now()),
    promptCount: 0,
    // models 必须是对象：前端会把 Object.values(models) 逐项累加用量，
    // 少这个字段就是 "Cannot convert undefined or null to object"。
    models: {},
    sources: [],
    tools: { totalCalls: 0, totalSuccess: 0, totalFail: 0, totalDurationMs: 0, byName: {} },
    files: { totalLinesAdded: 0, totalLinesRemoved: 0 },
    skills: { totalCalls: 0, totalSuccess: 0, totalFail: 0, byName: {} },
  }),
  'qwen/status/session/context_usage': (p) => ({ v: 1, sessionId: (p && p.sessionId) || '' }),

  // ------------------------------------------------ 旧前端需要的兼容状态
  'qwen/control/session/close': () => ({ ok: true }),
  // 会话来源登记。守护进程拿到响应后要确认 persisted=true 才认为会话已经
  // 落库；之前这里回的是 { source: null }，守护进程判定 invalid_ack（日志里
  // 是 "source_persistence_failed ... reason=invalid_ack sourcePersisted=false"），
  // 于是整个会话在守护进程侧查不到 —— /turn-index、事件流订阅全部
  // session_not_found，界面永远停在「处理中」。
  // 形状照 0.29.6 的真实响应：回显 sessionId 与传上来的 sourceType。
  'qwen/control/session/source': (p) => ({
    sessionId: (p && p.sessionId) || sessionMeta.id || '',
    sourceType: (p && p.sourceType) || 'default',
    persisted: true,
  }),
  // 1.0 没有「会话来源列表」，守护进程转发这一条时会直接 500（界面右上角来源
  // 面板报错）。按 0.29 的真实形状回空列表。
  'qwen/session/sources/list': () => ({ revision: 0, sources: [] }),
  'qwen/session/sources/copy': (p) => ({
    warnings: p?.attachmentIds?.length
      ? ['Preview does not copy source links for session attachments.']
      : [],
  }),
  // 会话历史：1.0 不提供，守护进程会当成「会话不存在」而让 /turn-index 报
  // session_not_found，事件流订阅同样拿不到会话。这里把桥接从 1.0 收到的
  // session/update 攒起来按 0.29 的形状回放，新会话就是空列表。
  'qwen/status/session/transcript': (p) => {
    const sid = (p && p.sessionId) || sessionMeta.id || '';
    const limit = Number((p && p.limit) || 1) || 1;
    const now = new Date().toISOString();
    return {
      v: 1,
      sessionId: sid,
      events: transcriptEventsBySession.get(sid)?.slice(-limit) ?? [],
      hasMore: false,
      startTime: previewSessions.get(sid)?.startedAtIso || now,
      lastUpdated: now,
    };
  },
  // 通道心跳。守护进程每 15 秒发一次，用来判断内核通道是不是还活着。
  // 1.0 不认识这个方法 → 守护进程判定「协议错误」→ 直接 kill 掉整个内核通道
  // 并拆掉会话（日志里是 "channel liveness failed
  // (acp_channel_liveness_protocol_error); killing channel"），于是所有
  // /session/:id/* 路由瞬间变成 not_found，事件流订阅 404，界面永远停在
  // 「处理中」。这是 1.0 内核「发消息没反应」最直接的根因。
  // nonce 原样回显即可。
  'qwen/status/channel/ping': (p) => ({ v: 1, nonce: (p && p.nonce) || 0 }),
  // 前端写的是 kn.goal().then(dn => dn.snapshot)，所以必须给 snapshot 这层，
  // 只回 { goal: null } 会让 snapshot 变成 undefined，后面整条链路拿不到值。
  'qwen/control/session/goal/get': () => ({
    snapshot: { v: 2, goal: null, activity: 'idle' },
    active: null,
  }),
  'qwen/control/workspace/mcp/initialize': () => ({
    v: 1,
    initialized: true,
    servers: [],
  }),
};


function synthesize(method, params) {
  const fn = SYNTH[method];
  if (fn) return fn(params || {});
  // 兜底：只给「前端轮询用、拿不到也无妨」的状态类方法回中性值。
  //
  // 注意不能无脑接住所有 qwen/status/*：守护进程对其中一部分（心跳、握手）
  // 是按协议严格校验的，回一个形状不对的结果和回 -32601 一样会被判定成
  // 协议错误，反而把通道杀掉。所以这里只放行明确是「状态快照」的那几个前缀。
  if (/^qwen\/status\/(workspace|session)\//.test(method)) {
    const sid = params && params.sessionId ? params.sessionId : '';
    return { v: 1, ...(sid ? { sessionId: sid } : { workspaceCwd: workspaceCwd() }), initialized: true };
  }
  return undefined;
}

// ---------------------------------------------------------------- 管道
const inFlight = new Map(); // id -> { method, params }，用来在 -32601 时就地替换
const initIds = new Set();
function writeToChild(line) {
  try {
    child.stdin.write(line + '\n');
  } catch (e) {
    log(`write-to-child failed: ${e.message}`);
  }
}

function writeToParent(obj) {
  try {
    process.stdout.write(JSON.stringify(obj) + '\n');
  } catch (e) {
    log(`write-to-parent failed: ${e.message}`);
  }
}

function forwardPreviewPrompt(sessionId, message) {
  const exec = beginExecution(sessionId);
  exec.daemonPromptId = message.params?._meta?.['qwen-code/invocation']?.promptId;
  recordPromptStart(sessionId, message.params, exec.promptId);
  if (message.id !== undefined) {
    inFlight.set(String(message.id), { method: message.method, params: message.params });
  }
  writeToChild(JSON.stringify(message));
}

function cancelDeferredPrompts(sessionId) {
  const pending = deferredForegroundPrompts.get(sessionId);
  if (!pending?.length) return false;
  deferredForegroundPrompts.delete(sessionId);
  for (const prompt of pending) {
    if (prompt.id === undefined) continue;
    writeToParent({ jsonrpc: '2.0', id: prompt.id, result: { stopReason: 'cancelled' } });
  }
  return true;
}

function scheduledRpc(pending, sessionId, method, params, signal) {
  return new Promise((resolve, reject) => {
    if (!knownSessions.has(sessionId) || signal?.aborted) {
      reject(Object.assign(new Error('Scheduled task session unavailable'), { definitive: true }));
      return;
    }
    const host = pending === scheduledHostRequests;
    const id = 'preview-cron:' + randomUUID();
    const finish = (error, result) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (!pending.delete(id)) return;
      if (host) publishActiveWork();
      if (error) reject(error);
      else resolve(result);
    };
    const abort = () => finish(new Error('Scheduled task request cancelled'));
    const timer = setTimeout(() => finish(new Error('Scheduled task request timed out')), host ? 45000 : 8000);
    timer.unref();
    signal?.addEventListener('abort', abort, { once: true });
    pending.set(id, { sessionId, finish });
    const request = { jsonrpc: '2.0', id, method, params };
    if (host) {
      publishActiveWork();
      writeToParent(request);
    } else {
      writeToChild(JSON.stringify(request));
    }
  });
}

function acceptScheduledResponse(pending, message) {
  if (!message || message.method !== undefined
    || typeof message.id !== 'string' || !message.id.startsWith('preview-cron:')) return false;
  const error = message.error && Object.assign(new Error('Scheduled request rejected'), {
    definitive: [-32601, -32602].includes(message.error.code),
  });
  pending.get(message.id)?.finish(error, message.result);
  return true;
}

function closePreviewFork(sessionId) {
  return new Promise((resolve, reject) => {
    const id = `preview-side-chat-close:${randomUUID()}`;
    const timer = setTimeout(() => {
      previewForkCloses.delete(id);
      reject(new Error('Timed out closing the preview fork before handoff.'));
    }, 8000);
    timer.unref();
    previewForkCloses.set(id, (message) => {
      clearTimeout(timer);
      previewForkCloses.delete(id);
      if (message.error || message.result?.ok !== true) {
        reject(new Error('Preview could not close the fork before handoff.'));
      } else {
        resolve();
      }
    });
    writeToChild(JSON.stringify({
      jsonrpc: '2.0', id, method: 'qwen/control/session/close', params: { sessionId },
    }));
  });
}

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    writeToChild(line); // 非 JSON 原样透传
    return;
  }
  if (kernel === '10' && acceptScheduledResponse(scheduledHostRequests, msg)) return;
  if (kernel === '10' && msg?.method === 'session/prompt') {
    const sessionId = msg.params?.sessionId || sessionMeta.id || '';
    if (executionsBySession.get(sessionId)?.scheduled || deferredForegroundPrompts.has(sessionId)) {
      const deferred = deferredForegroundPrompts.get(sessionId) ?? [];
      deferred.push(msg);
      deferredForegroundPrompts.set(sessionId, deferred);
    } else {
      forwardPreviewPrompt(sessionId, msg);
    }
    return;
  }
  if (kernel === '10' && ['session/cancel', 'craft/cancelPendingPrompt'].includes(msg?.method)
    && cancelDeferredPrompts(msg.params?.sessionId)) {
    if (msg.id !== undefined) writeToParent({ jsonrpc: '2.0', id: msg.id, result: { cancelled: true } });
    return;
  }
  if (kernel === '10' && msg?.method === 'qwen/control/session/close' && msg.params && msg.id !== undefined) {
    const { sessionId, onlyIfUnheld, retirementOperationId } = msg.params;
    // Preview cannot provide the daemon's strict flush receipt.
    if (retirementOperationId !== undefined) {
      writeToParent({
        jsonrpc: '2.0', id: msg.id,
        result: { sessionId, closed: false, retirementUnavailable: true, retirementOperationId },
      });
      return;
    }
    if (onlyIfUnheld) {
      const holds = previewSessionHolds(sessionId);
      if (holds.length) {
        writeToParent({ jsonrpc: '2.0', id: msg.id, result: { sessionId, closed: false, holds } });
        return;
      }
    }
  }
  if (msg && typeof msg.method === 'string') {
    if (msg.id !== undefined) {
      inFlight.set(String(msg.id), { method: msg.method, params: msg.params });
      if (msg.method === 'initialize') initIds.add(String(msg.id));
    }
    if (kernel === '10' && msg.params) {
      const params = msg.params;
      if (msg.method === 'qwen/control/session/side_task') {
        msg.method = 'session/fork';
        msg.params = {
          sessionId: params.sessionId,
          cwd: params.cwd || workspaceCwd(),
          mcpServers: [],
        };
        line = JSON.stringify(msg);
      } else if (msg.method === 'session/load' && transcriptWriterFor(params.sessionId)?.isSideChat) {
        msg.params = { ...params, _meta: { ...params._meta, 'qianqian/side-chat': true } };
        line = JSON.stringify(msg);
      } else if (msg.method === 'qwen/control/session/approval_mode') {
        const current = previewSessions.get(params.sessionId)?.modes?.currentModeId;
        const entry = inFlight.get(String(msg.id));
        if (entry) entry.previousMode = desktopMode(current) || 'default';
        msg.method = 'session/set_mode';
        msg.params = { sessionId: params.sessionId, modeId: nativeMode(params.mode) };
        line = JSON.stringify(msg);
      } else if (msg.method === 'session/set_mode') {
        msg.params = { ...params, modeId: nativeMode(params.modeId) };
        line = JSON.stringify(msg);
      } else if (msg.method === 'session/set_model') {
        msg.params = { ...params, modelId: nativeModel(params.modelId, CONFIG_10) };
        line = JSON.stringify(msg);
      } else if (msg.method === 'session/set_config_option' && ['mode', 'model'].includes(params.configId)) {
        const value = params.configId === 'mode' ? nativeMode(params.value) : nativeModel(params.value, CONFIG_10);
        msg.params = { ...params, value };
        line = JSON.stringify(msg);
      }
    }
    if (VERBOSE) log(`>> ${msg.method}${msg.id !== undefined ? ' #' + msg.id : ''}`);
  }
  writeToChild(line);
});

readline.createInterface({ input: child.stdout }).on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    process.stdout.write(line + '\n');
    return;
  }

  if (kernel === '10' && msg.method === 'qwen-preview/project-hooks/status' && msg.id !== undefined) {
    let result = { allowed: false };
    try {
      const cwd = msg.params?.cwd;
      if (typeof cwd === 'string' && fs.realpathSync(cwd) === fs.realpathSync(workspaceCwd())) {
        result = await readPreviewHookPolicy(cwd);
      }
    } catch {
      log('preview project hook policy unavailable');
    }
    writeToChild(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    return;
  }

  if (kernel === '10' && msg.method === 'qwen-preview/workspace/extensions' && msg.id !== undefined) {
    try {
      const cwd = msg.params?.cwd;
      if (typeof cwd !== 'string' || fs.realpathSync(cwd) !== fs.realpathSync(workspaceCwd())) {
        throw new Error('Workspace scope does not match');
      }
      const result = await readDesktopExtensions(cwd, msg.params.revisionOnly === true);
      writeToChild(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    } catch {
      writeToChild(JSON.stringify({
        jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Desktop extension store unavailable' },
      }));
    }
    return;
  }

  if (kernel === '10' && msg.method === 'qwen-preview/workflow/turn') {
    const { sessionId, promptId, phase, stopReason } = msg.params ?? {};
    if (!knownSessions.has(sessionId) || typeof promptId !== 'string') return;
    if (phase === 'started' && !executionsBySession.has(sessionId)) {
      const exec = beginExecution(sessionId);
      exec.workflowPromptId = promptId;
      recordPromptStart(sessionId, {
        prompt: [{ type: 'text', text: '运行所选工作流' }],
        _meta: { 'qwen-code/invocation': { promptId } },
      }, exec.promptId);
    } else if (phase === 'ended' && executionsBySession.get(sessionId)?.workflowPromptId === promptId) {
      recordTurnEnd(sessionId, stopReason);
      endExecution(sessionId, stopReason === 'error' ? 'error' : stopReason === 'cancelled' ? 'cancelled' : 'success');
    }
    return;
  }


  // 1.0 自己不提供会话历史，这里把它推的每一条 session/update 攒下来，
  // qwen/status/session/transcript 合成时才有东西可回放。
  if (msg && msg.method === 'session/update') {
    const upd = msg.params && msg.params.update;
    if (kernel === '10' && msg.params?.sessionId && upd) {
      const state = previewState(msg.params.sessionId);
      if (upd.sessionUpdate === 'available_commands_update') {
        state.availableCommands = upd.availableCommands;
      } else if (upd.sessionUpdate === 'config_option_update') {
        const model = upd.configOptions?.find((option) => option.id === 'model');
        if (model) {
          state.models = {
            currentModelId: model.currentValue,
            availableModels: model.options.map((option) => ({ modelId: option.value, name: option.name })),
          };
        }
        state.configOptions = upd.configOptions;
        upd.configOptions = projectSession(state, CONFIG_10).configOptions;
      } else if (upd.sessionUpdate === 'current_mode_update') {
        if (state.modes) state.modes.currentModeId = upd.currentModeId;
        upd.currentModeId = desktopMode(upd.currentModeId);
      }
    }
    if (kernel === '10') {
      recordTranscript(msg.params?.sessionId, upd);
      recordUpdateChunk(msg.params?.sessionId, upd);
    }
  }

  if (kernel === '10' && msg?.method === 'qwen/control/external_tool_guard/prepare' && msg.params) {
    const exec = executionsBySession.get(msg.params.sessionId);
    if (exec?.daemonPromptId && !String(msg.params.toolCallId).startsWith('scheduled-gate:')) {
      msg.params.promptId = exec.daemonPromptId;
    }
  }

  if (msg && msg.id !== undefined && msg.method === undefined) {
    if (kernel === '10' && acceptScheduledResponse(scheduledKernelRequests, msg)) return;
    if (typeof msg.id === 'string' && msg.id.startsWith('preview-side-chat-close:')) {
      previewForkCloses.get(msg.id)?.(msg);
      return;
    }
    if (typeof msg.id === 'string' && msg.id.startsWith('preview-active-work:')) {
      if (msg.id === activeWorkRequest && Array.isArray(msg.result?.sessions)) {
        nativeWork.clear();
        for (const entry of msg.result.sessions) {
          if (knownSessions.has(entry.sessionId)) nativeWork.set(entry.sessionId, entry.holds);
        }
        publishActiveWork();
      }
      return;
    }
    const key = String(msg.id);
    const entry = inFlight.get(key);
    inFlight.delete(key);
    if (kernel === '10' && entry?.method === 'qwen/control/session/side_task' && msg.result) {
      const { sessionId } = msg.result;
      const sourceId = entry.params.sessionId;
      try {
        // The desktop daemon restores the new side session itself.
        await closePreviewFork(sessionId);
      } catch (error) {
        writeToParent({
          jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: error.message },
        });
        return;
      }
      const writer = transcriptWriterFor(sessionId);
      const stored = appendTranscriptRecord(writer, {
        type: 'system',
        subtype: 'session_source',
        systemPayload: { sourceType: 'side_task', sourceId },
      });
      if (!stored) {
        writeToParent({
          jsonrpc: '2.0', id: msg.id,
          error: { code: -32603, message: 'Could not record the side chat source.' },
        });
        return;
      }
      writer.isSideChat = true;
      const title = entry.params.name || sessionId.slice(0, 8);
      msg.result = { newSessionId: sessionId, title, displayName: title };
    }
    if (kernel === '10' && entry && msg.result) {
      if (entry.method === 'qwen/control/session/approval_mode') {
        msg.result = { previous: entry.previousMode, current: entry.params.mode };
        if (entry.params.sessionId === sessionMeta.id) sessionMeta.approvalMode = entry.params.mode;
      } else if (entry.method === 'session/set_config_option') {
        const state = previewState(entry.params.sessionId);
        if (msg.result.configOptions) {
          state.configOptions = msg.result.configOptions;
          msg.result.configOptions = projectSession(state, CONFIG_10).configOptions;
        }
      } else if (entry.method === 'qwen/status/workspace/hooks' || entry.method === 'qwen/status/session/hooks') {
        for (const event of Object.keys(msg.result.events || {})) {
          if (Object.hasOwn(HOOK_EVENTS, event)) msg.result.events[event] = HOOK_EVENTS[event];
        }
      }
    }

    // 0) 一轮 prompt 结束：把累积的助手文本落成 assistant + turn_result 记录。
    // 没有这两条，turn-index 里这一轮就没有 finalAssistantRecordId，前端拿不到
    // 助手回复，界面会一直停在「处理中」。收尾的 ended 标记必须赶在响应转发给
    // 守护进程之前发出去，否则前端先看到响应、后看到 ended，会把这一轮当成
    // 还在跑。
    if (kernel === '10' && entry?.method === 'session/prompt') {
      const sid = (entry.params && entry.params.sessionId) || (sessionMeta && sessionMeta.id);
      if (msg.result) {
        recordTurnEnd(sid, msg.result.stopReason);
        endExecution(sid, msg.result.stopReason === 'cancelled' ? 'cancelled' : 'success');
      } else if (msg.error) {
        recordTurnEnd(sid, 'error');
        endExecution(sid, 'error');
      }
      if (entry.internal) {
        const text = msg.result?._meta?.['qwen-preview/final-delivery-text'];
        if (entry.deliver && msg.result?.stopReason === 'end_turn' && typeof text === 'string'
          && text.trim() && knownSessions.has(sid)) {
          void entry.deliver(text).then((response) => {
            if (response?.status === 'failed') log('scheduled channel delivery failed');
          }).catch(() => log('scheduled channel delivery request rejected'));
        }
        return;
      }
    }

    // 1) 握手补丁
    if (initIds.has(key)) {
      initIds.delete(key);
      if (msg.result) {
        const meta = (msg.result._meta = msg.result._meta || {});

        // 下面三个标记是守护进程决定「要不要给这个会话开事件流通道」的关键。
        // 1.0 的 initialize 完全不带它们，于是守护进程认为通道还没准备好，
        // /session/:id/events 永远不会建立，前端只能退化成一秒一次的 GET 轮询
        // —— 表现就是「消息发出去了，界面一直转圈不出字」。
        // 字段名与层级照 0.29.6 的真实握手响应逐个对齐。
        if (!meta['qwen.dev/sessionRetirementReceipt']) {
          meta['qwen.dev/sessionRetirementReceipt'] = 1;
        }
        if (!meta['qwen.daemon.channelStartupProfile']) {
          meta['qwen.daemon.channelStartupProfile'] = {
            v: 1,
            complete: true,
            phases: {
              processToProfilerReadyMs: 0,
              geminiImportMs: 0,
              argsParseMs: 0,
              settingsLoadMs: 0,
              configConstructionMs: 0,
              appInitializationMs: 0,
              acpImportMs: 0,
              bootstrapConfigInitializationMs: 0,
              transportSetupMs: 0,
              initializeHandlerMs: 0,
              unattributedMs: 0,
            },
            config: {
              extensionsInitialMs: 0,
              hooksMs: 0,
              skillsMs: 0,
              extensionsFinalMs: 0,
              hierarchicalMemoryMs: 0,
              toolRegistryMs: 0,
              ripgrepProbeMs: 0,
              toolWarmupMs: 0,
              otherMs: 0,
            },
            processToResponseMs: 0,
            responseBuiltAtEpochMs: Date.now(),
          };
        }
        if (!meta['qwen.daemon.activeWorkHeartbeat']) {
          meta['qwen.daemon.activeWorkHeartbeat'] = {
            v: 1,
            intervalMs: 15000,
            categories: ['agent', 'notification', 'shell', 'session', 'workflow', 'tool'],
          };
        }
        if (!meta['qwen.daemon.channelLiveness']) {
          meta['qwen.daemon.channelLiveness'] = { v: 1 };
        }
        startActiveWorkHeartbeat();
      }
    }

    // 2) 记住 session/new 的模型与模式，供 qwen/status/session/context 合成
    if (entry && (entry.method === 'session/new' ||
        kernel === '10' && ['session/load', 'session/resume'].includes(entry.method)) && msg.result) {
      // 1.0 的 session/new 不带 _meta，而 0.29 会带 _meta.generatedUi。前端把
      // 这个标记当作「会话是守护进程托管的」来用，缺了它会话在守护进程侧就
      // 登记不上 —— 表现为 /session/:id/turn-index 报 session_not_found，
      // 事件流订阅也拿不到会话，界面永远停在「处理中」。
      msg.result._meta = msg.result._meta || {};
      if (!msg.result._meta.generatedUi) {
        msg.result._meta.generatedUi = { version: 1, enabled: true };
      }

      // 1.0 的 modes 用的是它自己那一套 id（default / acceptEdits /
      // bypassPermissions），而 0.29 守护进程与前端只认 plan / default /
      // auto-edit / auto / yolo。id 对不上时前端会拿不到当前模式，初始化流程
      // 直接中断（后续的 transcript、事件流订阅都不会发起）。
      // 这里按语义映射过去，认不出来的值一律退回 default。
      const sessionId = msg.result.sessionId || entry.params?.sessionId;
      if (kernel === '10' && sessionId) {
        const state = previewState(sessionId);
        state.models = msg.result.models;
        state.modes = msg.result.modes;
        state.configOptions = msg.result.configOptions;
        state.startedAtIso = new Date().toISOString();
        Object.assign(msg.result, projectSession(state, CONFIG_10));
      }

      sessionMeta = {
        id: sessionId || null,
        models: msg.result.models || null,
        modes: msg.result.modes || null,
        configOptions: msg.result.configOptions || null,
        startedAtMs: Date.now(),
        startedAtIso: new Date().toISOString(),
      };
      trackSession(sessionMeta.id);
      if (kernel === '10') startPersistedTasks(sessionMeta.id);
    }

    if (kernel === '10' && entry?.method === 'qwen/control/session/close' && msg.result?.ok === true) {
      const sid = entry.params?.sessionId;
      // The daemon must retire the closed native session before the next attach.
      msg.result = { ...msg.result, sessionId: sid, closed: true };
      knownSessions.delete(sid);
      for (const pending of [scheduledHostRequests, scheduledKernelRequests]) {
        for (const request of pending.values()) {
          if (request.sessionId === sid) request.finish(new Error('Scheduled task session closed'));
        }
      }
      nativeWork.delete(sid);
      scheduledPrompts.delete(sid);
      cancelDeferredPrompts(sid);
      void desktopSchedulers.get(sid)?.then((stop) => stop?.());
      desktopSchedulers.delete(sid);
      executionsBySession.delete(sid);
      transcriptEventsBySession.delete(sid);
      transcriptWriters.delete(sid);
      previewSessions.delete(sid);
      publishActiveWork();
    }

    // 3) 内核不认识的方法：就地换成合成结果
    if (msg.error && msg.error.code === -32601 && entry) {
      const result = synthesize(entry.method, entry.params);
      if (result !== undefined) {
        log(`synth ${entry.method} (内核返回 -32601)`);
        delete msg.error;
        msg.result = result;
      }
    }
  }

  writeToParent(msg);
});

child.stderr.on('data', (b) => process.stderr.write(b));

child.on('error', (e) => {
  log(`child error: ${e.message}`);
  process.exit(127);
});

child.on('exit', (code, signal) => {
  log(`child exit kernel=${kernel} code=${code} signal=${signal}`);
  process.exit(code == null ? 0 : code);
});

process.stdin.on('close', () => {
  try {
    child.stdin.end();
  } catch {
    /* 已关闭 */
  }
});
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(sig, () => {
    try {
      child.kill(sig);
    } catch {
      /* 已退出 */
    }
  });
}
