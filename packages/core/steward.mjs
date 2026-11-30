/**
 * Steward command grammar.
 *
 * This is deliberately a small, deterministic command surface: workbench
 * conversation must trigger real actions, and the owner must be able to audit
 * every action. A conversational agent can later translate natural language
 * into these commands, but the commands themselves stay stable.
 */
const ALIASES = new Map([
  ['帮助', 'help'], ['help', 'help'],
  ['状态', 'status'], ['status', 'status'],
  ['项目', 'projects'], ['projects', 'projects'],
  ['卡片', 'cards'], ['cards', 'cards'],
  ['日报', 'digest'], ['摘要', 'digest'], ['digest', 'digest'],
  ['派单', 'dispatch'], ['dispatch', 'dispatch'],
  ['验收', 'accept'], ['accept', 'accept'],
  ['打回', 'reject'], ['reject', 'reject'],
  ['退回', 'return'], ['return', 'return'],
  ['建卡', 'create'], ['create', 'create'],
  ['审计', 'audit'], ['audit', 'audit'],
  ['暂停', 'pause'], ['pause', 'pause'],
  ['恢复', 'resume'], ['resume', 'resume'],
])

export function normalizeCommand(value) {
  return ALIASES.get(String(value ?? '').trim().toLowerCase()) ?? null
}

export function parseStewardCommand(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return { kind: 'empty', raw, command: null, argText: '' }
  const match = raw.match(/^\/([^\s]+)\s*(.*)$/su)
  if (match) {
    return {
      kind: 'command',
      raw,
      command: normalizeCommand(match[1]),
      argText: match[2].trim(),
    }
  }
  if (/状态|进展|怎么样|status/iu.test(raw)) {
    return { kind: 'command', raw, command: 'status', argText: '' }
  }
  if (/日报|摘要|digest/iu.test(raw)) {
    return { kind: 'command', raw, command: 'digest', argText: raw.replace(/.*?(日报|摘要|digest)\s*/iu, '').trim() }
  }
  if (/派单|dispatch/iu.test(raw)) {
    return { kind: 'command', raw, command: 'dispatch', argText: raw.replace(/.*?(派单|dispatch)\s*/iu, '').trim() }
  }
  if (/验收|accept/iu.test(raw)) {
    return { kind: 'command', raw, command: 'accept', argText: raw.replace(/.*?(验收|accept)\s*/iu, '').trim() }
  }
  return { kind: 'text', raw, command: null, argText: raw }
}

export function stewardHelpText() {
  return [
    '管家可执行：',
    '/status（状态）、/digest（日报）、/projects（项目）、/cards（卡片）',
    '/dispatch <卡片或序号>（派单）',
    '/accept <卡片或序号>（验收）、/reject <卡片或序号> <原因>（打回）',
    '/return <卡片或序号> [原因]（退回待办）',
    '/create <标题> | <需求>（在当前项目建卡）',
    '/audit <卡片或序号>（只读审计）',
    '/pause、/resume（暂停/恢复当前项目）',
    '',
    '所有动作会真正写入工作台；验收/打回仍记录为 owner 操作。',
  ].join('\n')
}
