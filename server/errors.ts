export class ApiError extends Error {
  status: number; code: string; retryable: boolean
  constructor(status: number, code: string, message: string, retryable = false) {
    super(message); this.status = status; this.code = code; this.retryable = retryable
  }
}
export const notFound = () => new ApiError(404, 'not_found', '찾을 수 없어요')
export const conflict = (m = '다른 화면에서 먼저 바뀌었어요. 최신 상태를 불러올게요') => new ApiError(409, 'version_conflict', m, true)
export const badState = (m: string) => new ApiError(409, 'invalid_state', m)
