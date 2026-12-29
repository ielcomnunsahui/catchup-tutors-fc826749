ALTER TABLE public.videos ADD COLUMN sort_order integer;
WITH ordered AS (SELECT id,row_number() OVER (ORDER BY created_at,id)::integer AS position FROM public.videos) UPDATE public.videos v SET sort_order=o.position FROM ordered o WHERE v.id=o.id;
ALTER TABLE public.videos ALTER COLUMN sort_order SET NOT NULL;
CREATE INDEX videos_display_order_idx ON public.videos(sort_order,created_at,id);
CREATE FUNCTION public.prepare_video_order() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN PERFORM pg_advisory_xact_lock(918264); NEW.sort_order := (SELECT COALESCE(max(sort_order),0)+1 FROM public.videos); RETURN NEW; END; $$;
CREATE TRIGGER prepare_video_order BEFORE INSERT ON public.videos FOR EACH ROW EXECUTE FUNCTION public.prepare_video_order();
REVOKE ALL ON FUNCTION public.prepare_video_order() FROM PUBLIC;
CREATE FUNCTION public.set_video_order(p_video_id uuid,p_position integer) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE ids uuid[]; target integer;
BEGIN
IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only administrators can reorder lessons'; END IF;
IF p_position IS NULL OR p_position<1 THEN RAISE EXCEPTION 'Choose a positive lesson position'; END IF;
PERFORM pg_advisory_xact_lock(918264);
IF NOT EXISTS (SELECT 1 FROM public.videos WHERE id=p_video_id) THEN RAISE EXCEPTION 'This lesson no longer exists'; END IF;
SELECT COALESCE(array_agg(id ORDER BY sort_order,created_at,id),ARRAY[]::uuid[]) INTO ids FROM public.videos WHERE id<>p_video_id;
target:=least(p_position,cardinality(ids)+1);
ids:=COALESCE(ids[1:target-1],ARRAY[]::uuid[]) || ARRAY[p_video_id] || COALESCE(ids[target:cardinality(ids)],ARRAY[]::uuid[]);
UPDATE public.videos v SET sort_order=o.position FROM unnest(ids) WITH ORDINALITY AS o(id,position) WHERE v.id=o.id AND v.sort_order<>o.position;
END; $$;
REVOKE ALL ON FUNCTION public.set_video_order(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_video_order(uuid,integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.get_tutorial_video_catalogue() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
 'id',v.id,'title',v.title,'description',v.description,
 'program_id',v.program_id,'subject_id',v.subject_id,'topic_id',v.topic_id,
 'thumbnail_url',CASE WHEN v.access_level='premium' AND (v.thumbnail_url=v.provider_url OR (v.provider_id<>'' AND position(v.provider_id in COALESCE(v.thumbnail_url,''))>0)) THEN NULL ELSE v.thumbnail_url END,
 'duration_seconds',v.duration_seconds,'access_level',v.access_level,
 'can_watch',v.access_level='free' OR public.is_admin() OR EXISTS(SELECT 1 FROM public.premium_subscriptions s WHERE s.user_id=auth.uid() AND s.status='active' AND s.starts_at<=now() AND s.ends_at>=now())
 ) ORDER BY v.sort_order,v.created_at,v.id),'[]'::jsonb) FROM public.videos v WHERE v.is_published=true;
$$;
REVOKE ALL ON FUNCTION public.get_tutorial_video_catalogue() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_tutorial_video_catalogue() TO service_role;