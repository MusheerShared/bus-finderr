import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Refreshes rollup tables from raw, privacy-safe events.
 * Priority score for underserved cells is documented in SQL below.
 */
export async function refreshStats(): Promise<{ refreshedAt: string }> {
  const now = new Date().toISOString();

  await db.execute(sql`
    insert into daily_search_stats
      (day, searches, unique_sessions, no_route, errors, avg_walk_start_m, avg_walk_end_m,
       avg_best_total_mins, direct_share, transfer_share, updated_at)
    select
      created_at::date,
      count(*)::int,
      count(distinct session_id)::int,
      count(*) filter (where status = 'no_route')::int,
      count(*) filter (where status in ('error', 'not_found'))::int,
      coalesce(avg(best_walk_start_m), 0),
      coalesce(avg(best_walk_end_m), 0),
      coalesce(avg(best_total_mins), 0),
      case when count(*) = 0 then 0 else
        count(*) filter (where direct_count > 0 and indirect_count = 0)::float / count(*) end,
      case when count(*) = 0 then 0 else
        count(*) filter (where indirect_count > 0)::float / count(*) end,
      now()
    from search_events
    group by 1
    on conflict (day) do update set
      searches = excluded.searches,
      unique_sessions = excluded.unique_sessions,
      no_route = excluded.no_route,
      errors = excluded.errors,
      avg_walk_start_m = excluded.avg_walk_start_m,
      avg_walk_end_m = excluded.avg_walk_end_m,
      avg_best_total_mins = excluded.avg_best_total_mins,
      direct_share = excluded.direct_share,
      transfer_share = excluded.transfer_share,
      updated_at = now()
  `);

  await db.execute(sql`
    insert into daily_place_stats (day, dest_label_norm, dest_hex_id, searches, nearest_stop_id)
    select created_at::date, dest_label_norm, coalesce(dest_hex_id, 'unknown'),
           count(*)::int, min(dest_nearest_stop_id)
    from search_events
    group by 1, 2, 3
    on conflict (day, dest_label_norm, dest_hex_id) do update set
      searches = excluded.searches,
      nearest_stop_id = excluded.nearest_stop_id
  `);

  await db.execute(sql`
    insert into daily_route_stats (day, route_no, hour, weekday, views, selections)
    select
      e.created_at::date,
      r.route_no,
      extract(hour from e.created_at)::int,
      extract(isodow from e.created_at)::int,
      count(*) filter (where e.kind = 'viewed')::int,
      count(*) filter (where e.kind = 'selected')::int
    from itinerary_events e
    cross join lateral unnest(e.route_nos) as r(route_no)
    group by 1, 2, 3, 4
    on conflict (day, route_no, hour, weekday) do update set
      views = excluded.views,
      selections = excluded.selections
  `);

  await db.execute(sql`
    insert into daily_od_flows (day, origin_hex_id, dest_hex_id, searches)
    select created_at::date, origin_hex_id, dest_hex_id, count(*)::int
    from search_events
    where origin_hex_id is not null and dest_hex_id is not null
    group by 1, 2, 3
    on conflict (day, origin_hex_id, dest_hex_id) do update set
      searches = excluded.searches
  `);

  await db.execute(sql`
    insert into daily_stop_usage (day, stop_id, boardings, alightings, nearest_searches)
    select day, stop_id, sum(boardings)::int, sum(alightings)::int, sum(nearest_searches)::int
    from (
      select created_at::date as day, board_stop_id as stop_id,
             count(*)::int as boardings, 0 as alightings, 0 as nearest_searches
      from itinerary_events where board_stop_id is not null group by 1, 2
      union all
      select created_at::date, alight_stop_id, 0, count(*)::int, 0
      from itinerary_events where alight_stop_id is not null group by 1, 2
      union all
      select created_at::date, dest_nearest_stop_id, 0, 0, count(*)::int
      from search_events where dest_nearest_stop_id is not null group by 1, 2
    ) parts
    group by 1, 2
    on conflict (day, stop_id) do update set
      boardings = excluded.boardings,
      alightings = excluded.alightings,
      nearest_searches = excluded.nearest_searches
  `);

  // priority = searches × (0.4·noRouteShare + 0.3·transferShare + 0.3·min(avgEndWalk/1000, 1))
  await db.execute(sql`
    insert into unmet_demand_cells
      (hex_id, searches, no_route_share, transfer_share, avg_end_walk_m, priority_score, updated_at)
    select
      dest_hex_id,
      count(*)::int,
      count(*) filter (where status = 'no_route')::float / greatest(count(*), 1),
      count(*) filter (where indirect_count > 0)::float / greatest(count(*), 1),
      coalesce(avg(best_walk_end_m), 0),
      count(*) * (
        0.4 * (count(*) filter (where status = 'no_route')::float / greatest(count(*), 1)) +
        0.3 * (count(*) filter (where indirect_count > 0)::float / greatest(count(*), 1)) +
        0.3 * least(coalesce(avg(best_walk_end_m), 0) / 1000.0, 1.0)
      ),
      now()
    from search_events
    where dest_hex_id is not null
    group by 1
    on conflict (hex_id) do update set
      searches = excluded.searches,
      no_route_share = excluded.no_route_share,
      transfer_share = excluded.transfer_share,
      avg_end_walk_m = excluded.avg_end_walk_m,
      priority_score = excluded.priority_score,
      updated_at = now()
  `);

  return { refreshedAt: now };
}

/** Delete raw events older than 12 months; rollups are kept. */
export async function applyRetention(): Promise<{ deleted: boolean }> {
  const cutoff = sql`now() - interval '12 months'`;
  await db.execute(sql`delete from client_events where created_at < ${cutoff}`);
  await db.execute(
    sql`delete from itinerary_events where created_at < ${cutoff}`,
  );
  await db.execute(sql`delete from search_events where created_at < ${cutoff}`);
  return { deleted: true };
}
