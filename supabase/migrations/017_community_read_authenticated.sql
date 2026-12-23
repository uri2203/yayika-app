-- 017_community_read_authenticated.sql
--
-- WHY:
--   yayika_community_posts, _comments and _reactions had SELECT policies with
--   USING (true) and no TO clause, so the policy applied to PUBLIC, which
--   includes anon. The anon key ships inside the APK and the public web pages,
--   so the whole community feed was readable by anyone on the internet with a
--   single unauthenticated GET to /rest/v1/yayika_community_posts -- including
--   the raw user_id of each author. Verified against production on 2026-12-22:
--   the request returned HTTP 200 with a real post and its user_id.
--
-- WHAT THIS DOES:
--   1. Recreates the three SELECT policies restricted TO authenticated.
--   2. REVOKEs table privileges from anon as a second lock, the same pattern
--      yayika_profiles already relies on (an unprivileged role gets a 401
--      before RLS is even consulted).
--
-- NOT AFFECTED:
--   The app and the website read the feed through the ai-community edge
--   function, which uses SUPABASE_SERVICE_ROLE_KEY and bypasses both RLS and
--   these grants. The only direct client reads are deepConnectionService and
--   socialObligationsService in the app, which run with a signed-in session.

-- 1. Posts
DROP POLICY IF EXISTS "Anyone can view community posts" ON public.yayika_community_posts;
DROP POLICY IF EXISTS "Signed-in users can view community posts" ON public.yayika_community_posts;
CREATE POLICY "Signed-in users can view community posts"
  ON public.yayika_community_posts FOR SELECT
  TO authenticated
  USING (true);

-- 2. Reactions
DROP POLICY IF EXISTS "Anyone can view reactions" ON public.yayika_community_reactions;
DROP POLICY IF EXISTS "Signed-in users can view reactions" ON public.yayika_community_reactions;
CREATE POLICY "Signed-in users can view reactions"
  ON public.yayika_community_reactions FOR SELECT
  TO authenticated
  USING (true);

-- 3. Comments
DROP POLICY IF EXISTS "Anyone can view comments" ON public.yayika_community_comments;
DROP POLICY IF EXISTS "Signed-in users can view comments" ON public.yayika_community_comments;
CREATE POLICY "Signed-in users can view comments"
  ON public.yayika_community_comments FOR SELECT
  TO authenticated
  USING (true);

-- 4. Second lock: anon has no business touching these tables at all.
REVOKE ALL ON public.yayika_community_posts FROM anon;
REVOKE ALL ON public.yayika_community_comments FROM anon;
REVOKE ALL ON public.yayika_community_reactions FROM anon;

-- ROLLBACK (only if an anonymous read path is ever needed again):
-- GRANT SELECT ON public.yayika_community_posts TO anon;
-- and recreate the policy without the TO clause.
