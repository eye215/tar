import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { cardOf, ORIENTATION_KO } from '../../../shared/cards.ts'
import { commitDeck } from '../../../shared/commitment.ts'
import type { Reading, SealedDeck } from '../../../shared/schema.ts'
import { ApiError, api, get, messageOf, qc } from '../api.ts'
import { Cat } from '../Cat.tsx'
import { Confirm, Failed, Header, Loading, useToast } from '../ui.tsx'

export function Verify() {
  const { id } = useParams(), [params] = useSearchParams(), rid = params.get('r'), toast = useToast(), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false)
  const q = useQuery<{ deck: SealedDeck; hash: string } | null>({ queryKey: ['deck', id], queryFn: async () => {
    try { const deck = await api<SealedDeck>('GET', `/decks/${id}/sealed`); return { deck, hash: await commitDeck(deck) } } catch (e) { if (e instanceof ApiError && e.code === 'not_sealed') return null; throw e }
  } })
  // 공개 전에 받아 둔 해시와 비교해야 의미가 있으므로 리딩에 표시된 값을 기준으로 쓴다
  const r = useQuery<Reading>({ queryKey: ['reading', rid], queryFn: get(`/readings/${rid}`), enabled: !!rid })
  const expected = r.data?.deck?.commitment ?? q.data?.deck.commitment, picked = new Map(r.data?.cards.map(c => [c.slot, c.order]))
  const seal = async () => { setBusy(true); try { await api('POST', `/decks/${id}/seal`, { confirm: true }); setAsk(false); await qc.invalidateQueries() } catch (e) { toast(messageOf(e)); setAsk(false) } finally { setBusy(false) } }
  const ok = q.data && q.data.hash === expected
  return <><Header title="덱 확인" back={rid ? `/reading/${rid}` : true} /><div className="page">
    {q.error ? <Failed error={q.error} retry={() => q.refetch()} /> : q.isPending ? <Loading /> : <>
      <div className="panel"><p className="text-[14px] text-soft">카드를 고르기 전에 저장된 덱 확인 번호</p><code className="mt-1 block text-[14px] break-all">{expected ?? '…'}</code></div>
      {!q.data ? <div className="mt-6 flex flex-col items-center gap-3 text-center"><Cat mood="think" /><h2>덱 전체를 펼쳐 볼까요?</h2><p>78장의 순서를 모두 공개하고, 처음 저장한 덱이 그대로인지 이 기기에서 다시 계산해요. 펼친 덱에서는 보충 카드를 뽑을 수 없어요.</p><button className="btn-main" onClick={() => setAsk(true)}>덱 펼쳐서 확인하기</button></div>
        : <>
          <div className="mt-5 flex items-center gap-3" role="status"><Cat mood={q.data.deck.integrity === 'partial' ? 'think' : ok ? 'happy' : 'error'} size={84} className="shrink-0" /><div><h2>{q.data.deck.integrity === 'partial' ? '확인할 수 없는 덱이에요' : ok ? '처음 그대로예요' : '번호가 맞지 않아요'}</h2><p className="text-soft">{q.data.deck.integrity === 'partial' ? '다른 서버에서 복원한 백업이라 공개된 카드만 남아 있어요.' : ok ? '섞은 뒤로 카드 순서와 방향이 바뀌지 않았어요.' : '저장된 덱이 처음과 달라졌어요. 이 리딩은 참고만 해주세요.'}</p></div></div>
          <details className="mt-4"><summary className="flex min-h-11 cursor-pointer items-center underline">계산에 쓴 값 보기</summary><p className="text-[14px]">다시 계산한 번호 <code className="block break-all">{q.data.hash}</code>비밀 값(nonce) <code className="block break-all">{q.data.deck.nonce || '없음'}</code></p><p className="mt-2 text-[14px] text-soft">이 확인은 덱이 나중에 바뀌지 않았다는 뜻이에요. 섞기가 공정했다는 증명은 아니에요.</p></details>
          <h2 className="mt-6 mb-2">전체 순서</h2><ol className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">{q.data.deck.slots.map(s => <li key={s.slot} className={`flex gap-2 rounded-lg px-2 py-1 text-[15px] ${picked.has(s.slot) ? 'bg-lav' : ''}`}><span className="w-6 text-right text-soft tabular-nums">{s.slot}</span><span>{cardOf(s.cardId).name_ko}{s.orientation === 'reversed' && <span className="text-[13px] text-soft"> {ORIENTATION_KO.reversed}</span>}{picked.has(s.slot) && <span className="text-[13px]"> ({picked.get(s.slot)}번째 선택)</span>}</span></li>)}</ol>
        </>}
      {rid && <Link className="btn-line mt-6" to={`/reading/${rid}`}>리딩으로 돌아가기</Link>}
    </>}
    <Confirm open={ask} onClose={() => setAsk(false)} title="덱을 펼칠까요?" body="되돌릴 수 없어요. 이 덱에서는 더 이상 보충 카드를 뽑을 수 없고, 다음 질문부터는 새 덱을 써요." action="펼치기" busy={busy} onYes={seal} />
  </div></>
}
