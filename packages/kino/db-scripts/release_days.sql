-- Moves days that were saved a day early by servers west of UTC
UPDATE kino_movies SET release_date = release_date + 1 WHERE extract(timezone FROM release_date::timestamptz) < 0;
UPDATE kino_tv SET first_air_date = first_air_date + 1 WHERE extract(timezone FROM first_air_date::timestamptz) < 0;
UPDATE kino_seasons SET air_date = air_date + 1 WHERE extract(timezone FROM air_date::timestamptz) < 0;
UPDATE kino_episodes SET air_date = air_date + 1 WHERE extract(timezone FROM air_date::timestamptz) < 0;
