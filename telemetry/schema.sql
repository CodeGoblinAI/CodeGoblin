-- CodeGoblin's anonymous usage numbers. Everything this database holds is listed here.

-- One row per install, per day, per surface: "the app was started". Nothing else is ever sent by the app.
CREATE TABLE IF NOT EXISTS starts (
  day TEXT NOT NULL,        -- 2026-12-12 (UTC), set by the server
  install TEXT NOT NULL,    -- a random id made on first start, not derived from anything about the machine or person
  surface TEXT NOT NULL,    -- terminal | web
  version TEXT NOT NULL,    -- 0.4.1
  os TEXT NOT NULL,         -- windows | macos | linux | other
  arch TEXT NOT NULL,       -- x64 | arm64 | other
  PRIMARY KEY (day, install, surface)
);

-- Public numbers collected once a day by the worker itself, so they are kept past the 14 days GitHub shows.
CREATE TABLE IF NOT EXISTS npm_downloads (
  day TEXT NOT NULL,
  package TEXT NOT NULL,
  downloads INTEGER NOT NULL,
  PRIMARY KEY (day, package)
);

CREATE TABLE IF NOT EXISTS github_traffic (
  day TEXT NOT NULL,
  repo TEXT NOT NULL,
  views INTEGER NOT NULL,
  view_uniques INTEGER NOT NULL,
  clones INTEGER NOT NULL,
  clone_uniques INTEGER NOT NULL,
  PRIMARY KEY (day, repo)
);

-- GitHub gives referrers only as a 14-day total; kept as that day's snapshot.
CREATE TABLE IF NOT EXISTS github_referrers (
  day TEXT NOT NULL,
  repo TEXT NOT NULL,
  referrer TEXT NOT NULL,
  count INTEGER NOT NULL,
  uniques INTEGER NOT NULL,
  PRIMARY KEY (day, repo, referrer)
);

CREATE TABLE IF NOT EXISTS github_repo (
  day TEXT NOT NULL,
  repo TEXT NOT NULL,
  stars INTEGER NOT NULL,
  forks INTEGER NOT NULL,
  PRIMARY KEY (day, repo)
);
