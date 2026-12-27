-- 문맥 연결 영어 단어장. 모든 객체에 vocab_ 접두어를 붙여 다른 서비스와 같은 프로젝트를 써도 충돌하지 않게 한다.

create table public.vocab_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  expression text not null check (char_length(btrim(expression)) between 1 and 120),
  lemma text not null check (char_length(btrim(lemma)) between 1 and 120),
  part_of_speech text not null default '' check (char_length(part_of_speech) <= 80),
  meaning_ko text not null check (char_length(btrim(meaning_ko)) between 1 and 300),
  source_title text not null default '' check (char_length(source_title) <= 300),
  source_url text not null default '' check (source_url = '' or (source_url ~* '^https?://' and char_length(source_url) <= 2000)),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  warnings text[] not null default '{}',
  box int not null default 0 check (box between 0 and 6),
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index vocab_cards_user_due on public.vocab_cards (user_id, due_at);
create index vocab_cards_user_lemma on public.vocab_cards (user_id, lower(lemma));

-- 카드당 문장 2개. origin으로 사용자가 가져온 원문과 AI 생성문을 구분한다.
create table public.vocab_sentences (
  card_id uuid not null,
  user_id uuid not null default auth.uid(),
  kind text not null check (kind in ('context', 'generated')),
  en text not null check (char_length(btrim(en)) between 1 and 600),
  ko text not null check (char_length(btrim(ko)) between 1 and 600),
  en_origin text not null check (en_origin in ('source', 'ai', 'user')),
  ko_origin text not null check (ko_origin in ('ai', 'user')),
  alignment jsonb not null default '[]' check (jsonb_typeof(alignment) = 'array' and pg_column_size(alignment) <= 20000),
  primary key (card_id, kind),
  -- 복합 외래키: 다른 사용자의 카드에 문장을 붙일 수 없다.
  foreign key (card_id, user_id) references public.vocab_cards (id, user_id) on delete cascade,
  check ((kind = 'context') = (en_origin = 'source'))
);

create table public.vocab_review_events (
  id bigint generated always as identity primary key,
  card_id uuid not null,
  user_id uuid not null default auth.uid(),
  result text not null check (result in ('remembered', 'again')),
  box_before int not null,
  box_after int not null,
  reviewed_at timestamptz not null default now(),
  foreign key (card_id, user_id) references public.vocab_cards (id, user_id) on delete cascade
);
create index vocab_review_events_card on public.vocab_review_events (card_id);

create table public.vocab_ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index vocab_ai_usage_user_time on public.vocab_ai_usage (user_id, created_at);

-- RLS
alter table public.vocab_cards enable row level security;
alter table public.vocab_sentences enable row level security;
alter table public.vocab_review_events enable row level security;
alter table public.vocab_ai_usage enable row level security;

create policy vocab_cards_select on public.vocab_cards for select to authenticated using ((select auth.uid()) = user_id);
create policy vocab_cards_insert on public.vocab_cards for insert to authenticated with check ((select auth.uid()) = user_id);
create policy vocab_cards_update on public.vocab_cards for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy vocab_cards_delete on public.vocab_cards for delete to authenticated using ((select auth.uid()) = user_id);

create policy vocab_sentences_select on public.vocab_sentences for select to authenticated using ((select auth.uid()) = user_id);
create policy vocab_sentences_insert on public.vocab_sentences for insert to authenticated with check ((select auth.uid()) = user_id);
create policy vocab_sentences_update on public.vocab_sentences for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy vocab_sentences_delete on public.vocab_sentences for delete to authenticated using ((select auth.uid()) = user_id);

create policy vocab_events_select on public.vocab_review_events for select to authenticated using ((select auth.uid()) = user_id);
create policy vocab_events_insert on public.vocab_review_events for insert to authenticated with check ((select auth.uid()) = user_id);
create policy vocab_events_delete on public.vocab_review_events for delete to authenticated using ((select auth.uid()) = user_id);

-- 사용량 기록은 본인 조회만 허용하고, 쓰기는 아래 함수만 가능하다.
create policy vocab_usage_select on public.vocab_ai_usage for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.vocab_cards, public.vocab_sentences, public.vocab_review_events, public.vocab_ai_usage from anon, authenticated;
grant select, insert, update, delete on public.vocab_cards, public.vocab_sentences to authenticated;
grant select, insert, delete on public.vocab_review_events to authenticated;
grant select on public.vocab_ai_usage to authenticated;

-- 카드와 두 문장을 한 트랜잭션으로 저장한다. expected_updated_at이 다르면 다른 기기의 수정으로 보고 거부한다.
create function public.vocab_save_card(p_card jsonb, p_sentences jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := nullif(p_card ->> 'id', '')::uuid;
  v_tags text[] := array(select jsonb_array_elements_text(coalesce(p_card -> 'tags', '[]')));
  v_warnings text[] := array(select jsonb_array_elements_text(coalesce(p_card -> 'warnings', '[]')));
begin
  if jsonb_array_length(p_sentences) <> 2
     or (select count(distinct s ->> 'kind') from jsonb_array_elements(p_sentences) s) <> 2 then
    raise exception 'vocab: 현장 문장과 생성 문장이 모두 필요합니다.';
  end if;

  if v_id is null then
    insert into public.vocab_cards (expression, lemma, part_of_speech, meaning_ko, source_title, source_url, tags, warnings)
    values (btrim(p_card ->> 'expression'), btrim(p_card ->> 'lemma'), coalesce(p_card ->> 'part_of_speech', ''),
            btrim(p_card ->> 'meaning_ko'), coalesce(p_card ->> 'source_title', ''), coalesce(p_card ->> 'source_url', ''),
            v_tags, v_warnings)
    returning id into v_id;
  else
    update public.vocab_cards set
      expression = btrim(p_card ->> 'expression'), lemma = btrim(p_card ->> 'lemma'),
      part_of_speech = coalesce(p_card ->> 'part_of_speech', ''), meaning_ko = btrim(p_card ->> 'meaning_ko'),
      source_title = coalesce(p_card ->> 'source_title', ''), source_url = coalesce(p_card ->> 'source_url', ''),
      tags = v_tags, warnings = v_warnings, updated_at = now()
    where id = v_id
      and (p_card ->> 'expected_updated_at' is null or updated_at = (p_card ->> 'expected_updated_at')::timestamptz);
    if not found then
      raise exception 'vocab: 다른 기기에서 수정 또는 삭제된 카드입니다. 새로고침 후 다시 시도해 주십시오.';
    end if;
  end if;

  insert into public.vocab_sentences (card_id, kind, en, ko, en_origin, ko_origin, alignment)
  select v_id, s ->> 'kind', s ->> 'en', s ->> 'ko', s ->> 'en_origin', s ->> 'ko_origin', coalesce(s -> 'alignment', '[]')
  from jsonb_array_elements(p_sentences) s
  on conflict (card_id, kind) do update set
    en = excluded.en, ko = excluded.ko, en_origin = excluded.en_origin, ko_origin = excluded.ko_origin, alignment = excluded.alignment;

  return v_id;
end $$;

-- 간격 복습 규칙. 알고리즘을 바꿀 때는 이 함수만 교체한다.
create function public.vocab_next_review(p_box int, p_result text, out next_box int, out wait interval)
language sql immutable set search_path = '' as $$
  select b, (array['10 minutes', '1 day', '3 days', '7 days', '14 days', '30 days', '60 days']::interval[])[b + 1]
  from (select case when p_result = 'remembered' then least(p_box + 1, 6) else 0 end as b) x
$$;

create function public.vocab_review_card(p_card uuid, p_result text)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  v_box int;
  v_next record;
  v_due timestamptz;
begin
  select box into v_box from public.vocab_cards where id = p_card for update;
  if not found then raise exception 'vocab: 카드를 찾을 수 없습니다.'; end if;
  select * into v_next from public.vocab_next_review(v_box, p_result);
  v_due := now() + v_next.wait;
  update public.vocab_cards set box = v_next.next_box, due_at = v_due, last_reviewed_at = now() where id = p_card;
  insert into public.vocab_review_events (card_id, result, box_before, box_after)
  values (p_card, p_result, v_box, v_next.next_box);
  return v_due;
end $$;

-- AI 사용량 제한(분당 10회, 하루 100회)
create function public.vocab_consume_ai_quota()
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 0));
  delete from public.vocab_ai_usage where user_id = v_uid and created_at < now() - interval '2 days';
  if (select count(*) from public.vocab_ai_usage where user_id = v_uid and created_at > now() - interval '1 minute') >= 10
     or (select count(*) from public.vocab_ai_usage where user_id = v_uid and created_at > now() - interval '1 day') >= 100 then
    return false;
  end if;
  insert into public.vocab_ai_usage (user_id) values (v_uid);
  return true;
end $$;

revoke execute on function public.vocab_save_card(jsonb, jsonb), public.vocab_review_card(uuid, text),
  public.vocab_consume_ai_quota(), public.vocab_next_review(int, text) from public, anon;
grant execute on function public.vocab_save_card(jsonb, jsonb), public.vocab_review_card(uuid, text),
  public.vocab_consume_ai_quota(), public.vocab_next_review(int, text) to authenticated;

-- 기기 간 실시간 갱신
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.vocab_cards;
  end if;
end $$;
