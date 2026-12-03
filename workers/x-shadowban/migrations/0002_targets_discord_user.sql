-- 知らせるときにメンションする Discord のユーザー ID。公開の repo に書かないので D1 にだけ置く。NULL ならメンションしない
ALTER TABLE targets ADD COLUMN discord_user_id TEXT;
