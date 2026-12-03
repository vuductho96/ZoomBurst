import { skills, skillIds, type SkillId } from '../config/skills'
import { voiceConfig } from '../config/voice'
import type { CastResult } from '../skills/SkillManager'

export const normalizeCommand = (command: string) => command.normalize('NFC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').trim().replace(/\s+/g, ' ')

const aliasMap = new Map<string, Set<SkillId>>()
for (const id of skillIds) {
  for (const alias of skills[id].aliases) {
    const command = normalizeCommand(alias)
    let matches = aliasMap.get(command)
    if (!matches) aliasMap.set(command, matches = new Set())
    matches.add(id)
  }
}

export type RoutedCommand = CastResult | { kind: 'unknown' | 'ambiguous' | 'duplicate' }

export class VoiceCommandRouter {
  private readonly recent = new Map<SkillId, number>()
  constructor(private readonly cast: (id: SkillId) => CastResult, private readonly now = () => performance.now()) {}

  route(transcript: string): RoutedCommand {
    if (transcript.length > voiceConfig.maxTranscriptLength) return { kind: 'unknown' }
    const matches = aliasMap.get(normalizeCommand(transcript))
    if (!matches) return { kind: 'unknown' }
    if (matches.size !== 1) return { kind: 'ambiguous' }
    const [id] = matches
    const now = this.now()
    if (now - (this.recent.get(id) ?? -Infinity) < voiceConfig.dedupMs) return { kind: 'duplicate' }
    const result = this.cast(id)
    if (result.kind !== 'inactive') this.recent.set(id, now)
    return result
  }
  reset() { this.recent.clear() }
}
