-- CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.9: an installation's day history (installation-day:<source>:<day> rows, 15-minute buckets of its readings, fourteen days) in its own table. Until 1.9.9 they lived in operations_processing_config, where the native kernel read 2.0 MB of them for every small settings read.
CREATE TABLE IF NOT EXISTS operations_installation_days (
 user_sub text NOT NULL, id text NOT NULL, revision integer NOT NULL DEFAULT 1, record jsonb NOT NULL,
 PRIMARY KEY(user_sub,id)
);
