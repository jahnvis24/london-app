# Adding a guide

Guides are the tinted cards in the **Guides** row on Discover. Each one opens a page of
places that people can save one by one or all at once. There's no admin screen: you add
guides by hand in Supabase. A new guide appears in the app on the next reload. You don't
need to change any code.

A guide only shows when it's **published** and has **at least 3 places**.

## The quick way: SQL template

In Supabase, open **SQL Editor**, then **New query**. Paste this, edit the parts in
CAPITALS, and click **Run**. Venues are looked up by name, so type them as they appear in
the app.

```sql
with g as (
  insert into guides (slug, title, subtitle, curator, credit, emoji, tint, zone, published, sort)
  values (
    'best-lidos',                          -- short URL name, lowercase-with-dashes
    'Best lidos in London',                -- TITLE
    'Where to swim outdoors this summer.', -- one or two sentences, or null
    'Curated',                             -- shown as "by Curated", or a person's name
    null,                                  -- credit, e.g. 'Inspired by Time Out', or null
    '🏊',                                  -- one emoji
    '#DCEFE6',                             -- pink #F6DDE2 · mint #DCEFE6 · lilac #E6E0F5 · butter #F4F0D9
    null,                                  -- area: 'Central', 'North', 'East', 'South', 'West', or null for all
    true,                                  -- published
    0                                      -- order: lower shows first
  )
  returning id
),
picks(name, position, note) as (values
  ('London Fields Lido', 1, 'Heated all year, so it''s good even in winter.'),
  ('Brockwell Lido',     2, null),
  ('Parliament Hill Lido', 3, null)
)
insert into guide_places (guide_id, experience_id, position, note)
select g.id, e.id, p.position, p.note
from g, picks p
join lateral (
  select id from experiences_public
  where lower(name) = lower(p.name)
  order by (photo_url is not null) desc, created_at
  limit 1
) e on true;
```

The last step only adds venues it can find. To check what made it in, run this:

```sql
select gp.position, e.name
from guide_places gp
join guides g on g.id = gp.guide_id
join experiences_public e on e.id = gp.experience_id
where g.slug = 'best-lidos'
order by gp.position;
```

If a place is missing, it isn't in the catalogue yet or its name is spelled differently.
Search for it with `select id, name from experiences_public where name ilike '%lido%';`.

## The table editor way

1. **Table Editor → guides → Insert row.** Fill in title, curator, emoji, tint and slug,
   and set published to true. Copy the new row's `id`.
2. **Table Editor → experiences_public.** Search for each venue and copy its `id`.
3. **Table Editor → guide_places → Insert row**, once per venue. Paste the guide id and
   the venue id, and set position 1, 2, 3…. You can also add a one-line note.

## Editing and removing

- **Hide a guide:** set `published` to false.
- **Reorder places:** change `position`.
- **Delete a guide:** delete its row in `guides`. Its places are removed with it.
- **Cover photo:** set `cover_photo_url` to a photo link. When it's empty, the first
  place's photo is used.

## Rules

- **Write your own words.** You can credit a source like Time Out in `credit`, but don't
  copy their text or photos.
- **Area chips:** a guide with a `zone` only shows when that area, or "All London", is
  selected on Discover.
- **Sharing:** the share button sends a link like `https://london-app.vercel.app/?guide=best-lidos`.
