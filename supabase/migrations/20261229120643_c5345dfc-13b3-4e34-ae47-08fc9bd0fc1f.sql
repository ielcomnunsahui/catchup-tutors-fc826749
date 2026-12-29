CREATE TABLE public.ai_tutor_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 action text NOT NULL DEFAULT 'chat' CHECK (action IN ('chat','steps','eli10','practice','resources')),
 status text NOT NULL DEFAULT 'generating' CHECK (status IN ('generating','completed','failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.ai_tutor_usage TO authenticated;
GRANT ALL ON public.ai_tutor_usage TO service_role;
ALTER TABLE public.ai_tutor_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Students read own AI tutor usage" ON public.ai_tutor_usage FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE INDEX ai_tutor_usage_user_day_idx ON public.ai_tutor_usage(user_id, created_at);
CREATE TRIGGER set_ai_tutor_usage_updated_at BEFORE UPDATE ON public.ai_tutor_usage FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE FUNCTION public.reserve_ai_tutor_message(p_user_id uuid, p_action text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE row_id uuid; premium boolean; used integer; daily_limit constant integer := 10;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 42));
 IF EXISTS (SELECT 1 FROM public.ai_tutor_usage WHERE user_id = p_user_id AND status = 'generating' AND created_at > now() - interval '3 minutes') THEN
  RETURN jsonb_build_object('state', 'busy');
 END IF;
 SELECT EXISTS (SELECT 1 FROM public.premium_subscriptions WHERE user_id = p_user_id AND status = 'active' AND starts_at <= now() AND ends_at >= now()) INTO premium;
 SELECT count(*) INTO used FROM public.ai_tutor_usage
  WHERE user_id = p_user_id AND status <> 'failed'
   AND created_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos';
 IF NOT premium AND used >= daily_limit THEN RETURN jsonb_build_object('state', 'limit', 'limit', daily_limit); END IF;
 INSERT INTO public.ai_tutor_usage(user_id, action) VALUES (p_user_id, p_action) RETURNING id INTO row_id;
 RETURN jsonb_build_object('state', 'reserved', 'id', row_id, 'remaining', CASE WHEN premium THEN NULL ELSE daily_limit - used - 1 END);
END $$;
REVOKE ALL ON FUNCTION public.reserve_ai_tutor_message(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_tutor_message(uuid, text) TO service_role;