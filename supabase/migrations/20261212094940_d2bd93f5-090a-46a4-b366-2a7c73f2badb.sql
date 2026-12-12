DROP POLICY IF EXISTS "Anyone can enrol" ON public.programme_enrolments;
CREATE POLICY "Anyone can enrol" ON public.programme_enrolments FOR INSERT TO anon, authenticated
WITH CHECK (user_id IS NOT DISTINCT FROM auth.uid() AND status = 'new' AND payment_status = 'unpaid'
  AND length(btrim(full_name)) > 0 AND length(btrim(email)) > 3 AND length(btrim(phone)) > 0);

DROP POLICY IF EXISTS "availability public read" ON public.tutor_availability;
CREATE POLICY "availability public read" ON public.tutor_availability FOR SELECT TO anon, authenticated
USING (is_active AND EXISTS (SELECT 1 FROM public.tutor_profiles t WHERE t.id = tutor_availability.tutor_id AND t.is_approved AND t.is_visible));

DROP POLICY IF EXISTS "anyone can submit student registration" ON public.summer_student_registrations;
CREATE POLICY "anyone can submit student registration" ON public.summer_student_registrations FOR INSERT TO anon, authenticated
WITH CHECK (status = 'pending' AND commit_excellence AND commit_character AND commit_proximity
  AND length(btrim(full_name)) > 0 AND length(btrim(email)) > 3 AND length(btrim(phone)) > 0);

DROP POLICY IF EXISTS "anyone can submit tutor volunteer" ON public.summer_tutor_volunteers;
CREATE POLICY "anyone can submit tutor volunteer" ON public.summer_tutor_volunteers FOR INSERT TO anon, authenticated
WITH CHECK (status = 'pending' AND commit_integrity AND commit_impact AND commit_reliability
  AND length(btrim(full_name)) > 0 AND length(btrim(email)) > 3 AND length(btrim(phone)) > 0);

DROP POLICY IF EXISTS "public free academic files" ON storage.objects;
DROP POLICY IF EXISTS "profile images authenticated read" ON storage.objects;
CREATE POLICY "profile images own read" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'profile-images' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin()));