export const voiceLanguages = {
  'en-US': { name: 'English', short: 'EN' },
  'vi-VN': { name: 'Tiếng Việt', short: 'VI' },
} as const

export type VoiceLanguage = keyof typeof voiceLanguages
export const voiceConfig = {
  dedupMs: 900,
  retryMs: [400, 850, 1600],
  stopTimeoutMs: 2200,
  maxTranscriptLength: 80,
}
