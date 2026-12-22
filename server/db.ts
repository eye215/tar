export type Row = Record<string, any>
export interface Q { query<T = Row>(sql: string, params?: unknown[]): Promise<T[]> }
export interface Db extends Q { tx<T>(fn: (q: Q) => Promise<T>): Promise<T> }
/** jsonb 파라미터는 드라이버마다 직렬화가 달라 항상 문자열로 넘기고 SQL에서 ::text::jsonb 로 캐스팅한다. */
export const J = (v: unknown) => JSON.stringify(v)
