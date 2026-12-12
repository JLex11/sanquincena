import { compactPrompt } from '../domain/localModel/compactPrompt'
import { LOCAL_MODEL_SYSTEM_PROMPT, type LocalModelTask } from '../domain/localModel/contract'
import { decodeV3, systemPromptV3 } from '../domain/localModel/v3'
import { DEFAULT_LOCAL_MODEL_FILENAME } from '../storage/localModelRepository'

// The configured URL may already point to an upgrade while the previous model is still in use.
const v31 = {
  preparePrompt: compactPrompt,
  systemPrompt: systemPromptV3('v31'),
  decode(task: LocalModelTask, raw: string) {
    const output = decodeV3(task, 'v31', raw)
    return output === null ? null : JSON.stringify(output)
  },
}

const legacy = {
  preparePrompt: (_task: LocalModelTask, prompt: string) => prompt,
  systemPrompt: LOCAL_MODEL_SYSTEM_PROMPT,
  decode: (_task: LocalModelTask, raw: string) => raw,
}

export function installedModelRuntime(modelFileName: string) {
  return modelFileName === DEFAULT_LOCAL_MODEL_FILENAME ? v31 : legacy
}
