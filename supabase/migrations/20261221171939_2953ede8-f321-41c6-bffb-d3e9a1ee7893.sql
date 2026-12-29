CREATE TABLE public.ai_quiz_explanations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, question_id uuid NOT NULL REFERENCES public.quiz_questions(id) ON DELETE CASCADE,
 chosen_index integer NOT NULL CHECK (chosen_index BETWEEN -1 AND 9), status text NOT NULL DEFAULT 'generating' CHECK(status IN ('generating','completed','failed')), content text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,question_id,chosen_index)
);
GRANT SELECT ON public.ai_quiz_explanations TO authenticated;
GRANT ALL ON public.ai_quiz_explanations TO service_role;
ALTER TABLE public.ai_quiz_explanations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Students read own AI explanations" ON public.ai_quiz_explanations FOR SELECT TO authenticated USING(user_id=auth.uid());
CREATE INDEX ai_quiz_explanations_question_idx ON public.ai_quiz_explanations(question_id);
CREATE INDEX ai_quiz_explanations_usage_idx ON public.ai_quiz_explanations(user_id,created_at);
CREATE FUNCTION public.touch_ai_quiz_explanation() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
CREATE TRIGGER touch_ai_quiz_explanation BEFORE UPDATE ON public.ai_quiz_explanations FOR EACH ROW EXECUTE FUNCTION public.touch_ai_quiz_explanation();
CREATE FUNCTION public.reserve_ai_quiz_explanation(p_user_id uuid,p_question_id uuid,p_chosen_index integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE existing public.ai_quiz_explanations; row_id uuid; premium boolean; used integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 41));
 SELECT * INTO existing FROM public.ai_quiz_explanations WHERE user_id=p_user_id AND question_id=p_question_id AND chosen_index=p_chosen_index;
 IF FOUND THEN RETURN jsonb_build_object('state',existing.status,'id',existing.id,'content',existing.content); END IF;
 SELECT EXISTS(SELECT 1 FROM public.premium_subscriptions WHERE user_id=p_user_id AND status='active' AND starts_at<=now() AND ends_at>=now()) INTO premium;
 SELECT count(*) INTO used FROM public.ai_quiz_explanations WHERE user_id=p_user_id AND created_at >= date_trunc('day',now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos';
 IF NOT premium AND used>=5 THEN RETURN jsonb_build_object('state','limit'); END IF;
 INSERT INTO public.ai_quiz_explanations(user_id,question_id,chosen_index) VALUES(p_user_id,p_question_id,p_chosen_index) RETURNING id INTO row_id;
 RETURN jsonb_build_object('state','reserved','id',row_id);
END $$;
REVOKE ALL ON FUNCTION public.reserve_ai_quiz_explanation(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_ai_quiz_explanation(uuid,uuid,integer) TO service_role;