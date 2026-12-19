REVOKE EXECUTE ON FUNCTION public.get_tutorial_video_catalogue() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_tutorial_video_catalogue() TO service_role;