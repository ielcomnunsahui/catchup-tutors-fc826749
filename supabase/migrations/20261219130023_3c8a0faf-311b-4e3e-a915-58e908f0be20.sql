CREATE OR REPLACE FUNCTION public.get_tutorial_video_catalogue()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
 'id', v.id, 'title', v.title, 'description', v.description,
 'program_id', v.program_id, 'subject_id', v.subject_id, 'topic_id', v.topic_id,
 'thumbnail_url', CASE WHEN v.access_level = 'premium' AND (v.thumbnail_url = v.provider_url OR (v.provider_id <> '' AND position(v.provider_id in COALESCE(v.thumbnail_url, '')) > 0)) THEN NULL ELSE v.thumbnail_url END,
 'duration_seconds', v.duration_seconds, 'access_level', v.access_level,
 'can_watch', v.access_level = 'free' OR public.is_admin() OR EXISTS (
 SELECT 1 FROM public.premium_subscriptions s WHERE s.user_id = auth.uid() AND s.status = 'active' AND s.starts_at <= now() AND s.ends_at >= now()
 )
 ) ORDER BY v.created_at DESC), '[]'::jsonb)
 FROM public.videos v WHERE v.is_published = true;
$$;
REVOKE ALL ON FUNCTION public.get_tutorial_video_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_tutorial_video_catalogue() TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.get_tutorial_video_catalogue() IS 'Published lesson previews only; playback URLs and provider IDs are never returned. Existing videos RLS continues to authorize playback.';