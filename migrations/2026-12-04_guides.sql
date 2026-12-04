-- Guides: curated, themed lists of catalogue places shown on Discover.
-- Created by hand by the owner in the Supabase table editor (no admin UI).
-- See docs/guides.md for how to add one.

create table if not exists guides (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  title text not null,
  subtitle text,
  curator text not null default 'Curated',
  credit text,
  emoji text,
  tint text not null default '#F6DDE2',
  cover_photo_url text,
  zone text,
  published boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists guide_places (
  guide_id uuid not null references guides(id) on delete cascade,
  experience_id uuid not null references experiences(id) on delete cascade,
  position int not null default 0,
  note text,
  primary key (guide_id, experience_id)
);
create index if not exists guide_places_guide_idx on guide_places (guide_id, position);

comment on table guides is 'Curated guides shown on Discover. Add rows by hand; set published = true to show one. See docs/guides.md.';
comment on column guides.slug is 'Short URL name, e.g. dua-lipa-date-nights. Used in share links (?guide=slug).';
comment on column guides.title is 'Card and page title, e.g. Best lidos in London.';
comment on column guides.subtitle is 'One or two sentences shown under the title on the guide page.';
comment on column guides.curator is 'Shown as "by {curator}". Curated by default, or a person, e.g. Dua Lipa.';
comment on column guides.credit is 'Optional credit line, e.g. Inspired by Time Out. Never copy their text.';
comment on column guides.emoji is 'One emoji for the round badge on the card, e.g. 🌹.';
comment on column guides.tint is 'Card colour: #F6DDE2 pink, #DCEFE6 mint, #E6E0F5 lilac, #F4F0D9 butter.';
comment on column guides.cover_photo_url is 'Optional. Defaults to the first place''s photo.';
comment on column guides.zone is 'Optional area: Central, North, East, South or West. Empty = shows for every area.';
comment on column guides.published is 'Only published guides with 3+ places appear in the app.';
comment on column guides.sort is 'Lower numbers show first; ties show newest first.';
comment on table guide_places is 'Places in each guide. experience_id is a venue id from experiences_public.';
comment on column guide_places.position is 'Order in the guide: 1, 2, 3…';
comment on column guide_places.note is 'Optional one line on why this place is in the guide.';

alter table guides enable row level security;
alter table guide_places enable row level security;

drop policy if exists "guides read published" on guides;
create policy "guides read published" on guides for select to authenticated using (published);

drop policy if exists "guide places read published" on guide_places;
create policy "guide places read published" on guide_places for select to authenticated
  using (exists (select 1 from guides g where g.id = guide_id and g.published));

-- Seed: one published guide per celebrity with 5+ tagged catalogue venues, so the
-- row isn't empty at launch. Re-runnable: skips guides that already exist.
with celebs as (
  select celebrity_tags[1] as celeb, array_agg(id order by google_rating desc nulls last) as ids
  from experiences_public
  where celebrity_tags is not null and array_length(celebrity_tags, 1) > 0 and photo_url is not null
  group by 1 having count(*) >= 5
), tints as (
  select celeb, ids, (array['#F6DDE2','#DCEFE6','#E6E0F5','#F4F0D9'])[1 + (row_number() over (order by celeb) - 1) % 4] as tint
  from celebs
), ins as (
  insert into guides (slug, title, subtitle, curator, emoji, tint, published, sort)
  select lower(regexp_replace(celeb, '[^a-zA-Z0-9]+', '-', 'g')) || '-picks',
         celeb || '''s London',
         'Places ' || split_part(celeb, ' ', 1) || ' has been spotted at or loves.',
         celeb, '⭐', tint, true, 10
  from tints
  on conflict (slug) do nothing
  returning id, curator
)
insert into guide_places (guide_id, experience_id, position)
select ins.id, u.id, u.pos
from ins join tints t on t.celeb = ins.curator
cross join lateral unnest(t.ids[1:12]) with ordinality as u(id, pos)
on conflict do nothing;
