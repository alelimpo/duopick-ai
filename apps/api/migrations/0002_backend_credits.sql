-- Thread Backend: contatore per il fair-use del pass illimitato e indice per
-- riconoscere le ricerche ripetute (stesso utente + stessa cache_key = non si paga due volte).
ALTER TABLE daily_usage ADD COLUMN pass_used INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_searches_user_cachekey ON searches(user_id, cache_key, status);
