import { CARDS } from '../shared/cards.ts'
import { J, type Q } from './db.ts'

export async function seedCards(q: Q) {
  await q.query(
    `insert into cards (id, arcana, suit, rank, name_ko, name_en, meanings)
     select x->>'id', x->>'arcana', x->>'suit', x->>'rank', x->>'name_ko', x->>'name_en',
       jsonb_build_object('upright', x->'upright', 'reversed', x->'reversed', 'symbol', x->'symbol')
     from jsonb_array_elements($1::text::jsonb) x
     on conflict (id) do update set name_ko = excluded.name_ko, name_en = excluded.name_en, meanings = excluded.meanings`,
    [J(CARDS)],
  )
}
