export const STYLES = { warm: '다정하게', balanced: '균형 있게', cool: '냉정하게', expert: '전문가처럼' } as const
export const DETAILS = { brief: '간단히', normal: '보통', deep: '깊이 있게' } as const
export const OUTCOMES = { happened: '일어났어요', partial: '일부만 일어났어요', not_happened: '일어나지 않았어요', ongoing: '진행 중이에요' } as const
export const AI_PROVIDERS: Record<string, string> = { openrouter: 'OpenRouter', gemini: 'Google Gemini', cloudflare: 'Cloudflare AI', nvidia: 'NVIDIA' }
export const AI_TASKS: Record<string, string> = { read: '일반 해석', deep: '심층 해석', chat: '이어서 묻기' }
