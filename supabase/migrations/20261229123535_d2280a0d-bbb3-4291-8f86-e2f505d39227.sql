CREATE TABLE public.student_privacy_settings (
  user_id uuid PRIMARY KEY,
  share_quiz_insights boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.student_privacy_settings TO authenticated;
GRANT ALL ON public.student_privacy_settings TO service_role;
ALTER TABLE public.student_privacy_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Students read own privacy settings" ON public.student_privacy_settings
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Students create own privacy settings" ON public.student_privacy_settings
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Students update own privacy settings" ON public.student_privacy_settings
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
CREATE TRIGGER student_privacy_settings_updated_at BEFORE UPDATE ON public.student_privacy_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.tutor_student_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id uuid NOT NULL REFERENCES public.tutor_profiles(id) ON DELETE CASCADE,
  student_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'generating',
  content jsonb,
  attempts_through timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tutor_id, student_id)
);
CREATE INDEX tutor_student_briefs_student_id_idx ON public.tutor_student_briefs (student_id);
GRANT ALL ON public.tutor_student_briefs TO service_role;
ALTER TABLE public.tutor_student_briefs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "No direct access to tutor briefs" ON public.tutor_student_briefs
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE TRIGGER tutor_student_briefs_updated_at BEFORE UPDATE ON public.tutor_student_briefs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.clear_briefs_when_sharing_off() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.share_quiz_insights = false THEN
    DELETE FROM public.tutor_student_briefs WHERE student_id = NEW.user_id;
  END IF;
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.clear_briefs_when_sharing_off() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER student_privacy_clear_briefs AFTER INSERT OR UPDATE OF share_quiz_insights ON public.student_privacy_settings
  FOR EACH ROW EXECUTE FUNCTION public.clear_briefs_when_sharing_off();