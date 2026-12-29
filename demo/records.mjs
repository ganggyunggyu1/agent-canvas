import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const append = (file, row) => appendFileSync(file, JSON.stringify(row) + '\n')
const folder = file => mkdirSync(dirname(file), { recursive: true })
const sample = file => readFileSync(new URL('images/' + file + '.webp', import.meta.url))

export const recorder = home => {
  const project = join(home, '.claude/projects/examples')
  const index = join(home, '.codex/session_index.jsonl')
  const cwd = join(home, 'examples')
  const origin = Date.now() - 15000
  let serial = 0
  const open = (key, title, codex = false, parent = '') => {
    const id = codex ? 'aaaaaaaa-aaaa-4aaa-bbbb-aaaaaaaaaaa' + key : key
    const file = codex ? join(home, '.codex/sessions/rollout-' + id + '.jsonl')
      : join(project, parent ? parent + '/subagents' : '', key + '.jsonl')
    folder(file)
    const log = (row, at = Date.now()) => append(file, { ...row, cwd, timestamp: new Date(at).toISOString() })
    if (codex) {
      append(index, { id, thread_name: title })
      log({ type: 'session_meta', payload: { cwd, source: 'exec' } })
    } else if (parent) writeFileSync(file.replace('.jsonl', '.meta.json'), JSON.stringify({ description: title }))
    else log({ type: 'custom-title', customTitle: title })

    let last, offset = 0
    const initial = origin - serial++ * 100
    const emit = (row, seed) => log(row, seed ? initial + offset++ : Date.now())
    let counter = 0
    const finish = seed => {
      if (last) emit(codex
        ? { type: 'response_item', payload: { type: 'function_call_output', call_id: last } }
        : { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: last }] } }, seed)
      last = null
    }
    const call = (name, input, seed = false) => {
      finish(seed)
      last = 'call-' + ++counter
      emit(codex
        ? { type: 'response_item', payload: { type: 'function_call', name, call_id: last, arguments: JSON.stringify(input) } }
        : { type: 'call-started', name, toolUseId: last, input }, seed)
    }
    const run = (label, seed = false) => call(codex ? 'exec_command' : 'Bash',
      { [codex ? 'cmd' : 'command']: 'node --test', description: label }, seed)
    const image = (name, source = name, seed = false) => {
      const path = join(cwd, name + '.webp')
      writeFileSync(path, sample(source))
      if (codex) call('view_image', { path }, seed)
      else call(seed ? 'Read' : 'Write', { file_path: path }, seed)
    }
    const code = (file, seed = false) => {
      const text = readFileSync(new URL('snippets/' + file, import.meta.url), 'utf8')
      const path = join(cwd, file)
      writeFileSync(path, text)
      call(seed ? 'Read' : 'Edit', { file_path: path, new_string: text.split('\n').slice(5, 11).join('\n') }, seed)
    }
    const send = target => {
      call('SendMessage', { recipient: target.id })
      finish()
    }
    const done = () => {
      finish()
      log({ type: 'event_msg', payload: { type: 'task_complete' } })
    }
    return { id, run, image, code, send, done }
  }
  mkdirSync(cwd)
  return open
}
