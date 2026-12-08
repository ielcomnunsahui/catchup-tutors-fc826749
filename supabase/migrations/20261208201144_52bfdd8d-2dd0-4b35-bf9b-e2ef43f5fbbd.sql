CREATE TABLE public.referral_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^CUT-[A-Z0-9]{6}$'),
  owner_type text NOT NULL CHECK (owner_type IN ('user', 'external')),
  user_id uuid,
  external_name text,
  external_email text,
  external_phone text,
  organization text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referral_codes_owner_details_check CHECK (
    (owner_type = 'user' AND user_id IS NOT NULL AND external_name IS NULL)
    OR (owner_type = 'external' AND user_id IS NULL AND nullif(btrim(external_name), '') IS NOT NULL)
  )
);
GRANT SELECT, UPDATE ON public.referral_codes TO authenticated;
GRANT ALL ON public.referral_codes TO service_role;
ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Referral owners and admins can read codes" ON public.referral_codes FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "Admins can update referral codes" ON public.referral_codes FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE TABLE public.referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_code_id uuid NOT NULL REFERENCES public.referral_codes(id) ON DELETE RESTRICT,
  referred_user_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.referrals TO authenticated;
GRANT ALL ON public.referrals TO service_role;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read referral signups" ON public.referrals FOR SELECT TO authenticated USING (public.is_admin());

CREATE TABLE public.referral_conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id uuid NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
  conversion_type text NOT NULL CHECK (conversion_type IN ('programme_enrolment', 'booking')),
  conversion_id uuid NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT referral_conversions_source_unique UNIQUE (conversion_type, conversion_id)
);
GRANT SELECT ON public.referral_conversions TO authenticated;
GRANT ALL ON public.referral_conversions TO service_role;
ALTER TABLE public.referral_conversions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can read referral conversions" ON public.referral_conversions FOR SELECT TO authenticated USING (public.is_admin());

CREATE UNIQUE INDEX referral_codes_one_per_user_idx ON public.referral_codes (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX referral_codes_active_idx ON public.referral_codes (code) WHERE is_active = true;
CREATE INDEX referrals_code_id_idx ON public.referrals (referral_code_id);
CREATE INDEX referral_conversions_referral_id_idx ON public.referral_conversions (referral_id);

CREATE TRIGGER set_referral_codes_updated_at BEFORE UPDATE ON public.referral_codes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_referrals_updated_at BEFORE UPDATE ON public.referrals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_referral_conversions_updated_at BEFORE UPDATE ON public.referral_conversions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.create_user_referral_code(_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  candidate text;
  inserted_id uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.referral_codes WHERE user_id = _user_id) THEN
    RETURN;
  END IF;
  LOOP
    candidate := 'CUT-' || substring(upper(md5(gen_random_uuid()::text)) FROM 1 FOR 6);
    inserted_id := NULL;
    INSERT INTO public.referral_codes (code, owner_type, user_id)
    VALUES (candidate, 'user', _user_id)
    ON CONFLICT (code) DO NOTHING
    RETURNING id INTO inserted_id;
    IF inserted_id IS NOT NULL THEN
      RETURN;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.create_user_referral_code(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.handle_referral_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  incoming_code text;
  matching_code_id uuid;
  owner_user_id uuid;
BEGIN
  PERFORM public.create_user_referral_code(NEW.id);
  incoming_code := upper(btrim(coalesce(NEW.raw_user_meta_data->>'referral_code', '')));
  IF incoming_code <> '' THEN
    SELECT id, user_id INTO matching_code_id, owner_user_id
    FROM public.referral_codes
    WHERE code = incoming_code AND is_active = true;
    IF matching_code_id IS NOT NULL AND owner_user_id IS DISTINCT FROM NEW.id THEN
      INSERT INTO public.referrals (referral_code_id, referred_user_id)
      VALUES (matching_code_id, NEW.id)
      ON CONFLICT (referred_user_id) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_referral_signup() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER on_auth_user_referral_signup AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_referral_signup();

DO $$
DECLARE
  existing_user record;
BEGIN
  FOR existing_user IN SELECT id FROM public.profiles LOOP
    PERFORM public.create_user_referral_code(existing_user.id);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_referral_code_active(p_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.referral_codes
    WHERE code = upper(btrim(coalesce(p_code, '')))
      AND is_active = true
  );
$$;
REVOKE ALL ON FUNCTION public.is_referral_code_active(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_referral_code_active(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  user_created_at timestamptz;
  matching_code_id uuid;
  owner_user_id uuid;
  inserted_rows integer;
BEGIN
  IF current_user_id IS NULL THEN
    RETURN false;
  END IF;
  SELECT created_at INTO user_created_at FROM auth.users WHERE id = current_user_id;
  IF user_created_at IS NULL OR user_created_at < now() - interval '1 hour' THEN
    RETURN false;
  END IF;
  SELECT id, user_id INTO matching_code_id, owner_user_id
  FROM public.referral_codes
  WHERE code = upper(btrim(coalesce(p_code, '')))
    AND is_active = true;
  IF matching_code_id IS NULL OR owner_user_id = current_user_id THEN
    RETURN false;
  END IF;
  INSERT INTO public.referrals (referral_code_id, referred_user_id)
  VALUES (matching_code_id, current_user_id)
  ON CONFLICT (referred_user_id) DO NOTHING;
  GET DIAGNOSTICS inserted_rows = ROW_COUNT;
  RETURN inserted_rows = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_referral_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_referral_summary()
RETURNS TABLE(code text, signups bigint, paid_referrals bigint, paid_conversions bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.code,
    count(DISTINCT r.id)::bigint AS signups,
    count(DISTINCT r.id) FILTER (
      WHERE EXISTS (SELECT 1 FROM public.referral_conversions cv WHERE cv.referral_id = r.id)
    )::bigint AS paid_referrals,
    count(DISTINCT cv.id)::bigint AS paid_conversions
  FROM public.referral_codes c
  LEFT JOIN public.referrals r
    ON r.referral_code_id = c.id
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.referred_user_id AND u.email_confirmed_at IS NOT NULL)
  LEFT JOIN public.referral_conversions cv ON cv.referral_id = r.id
  WHERE c.user_id = auth.uid()
  GROUP BY c.code;
$$;
REVOKE ALL ON FUNCTION public.get_my_referral_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_referral_summary() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_external_referral_code(
  p_full_name text,
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_organization text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  candidate text;
  inserted_code text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF nullif(btrim(p_full_name), '') IS NULL THEN
    RAISE EXCEPTION 'A name is required';
  END IF;
  LOOP
    candidate := 'CUT-' || substring(upper(md5(gen_random_uuid()::text)) FROM 1 FOR 6);
    inserted_code := NULL;
    INSERT INTO public.referral_codes (
      code, owner_type, external_name, external_email, external_phone, organization, notes, created_by
    ) VALUES (
      candidate, 'external', btrim(p_full_name), nullif(btrim(p_email), ''), nullif(btrim(p_phone), ''),
      nullif(btrim(p_organization), ''), nullif(btrim(p_notes), ''), auth.uid()
    )
    ON CONFLICT (code) DO NOTHING
    RETURNING code INTO inserted_code;
    IF inserted_code IS NOT NULL THEN
      RETURN inserted_code;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.create_external_referral_code(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_external_referral_code(text, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_admin_referral_report()
RETURNS TABLE(
  id uuid,
  code text,
  owner_type text,
  owner_name text,
  email text,
  phone text,
  organization text,
  notes text,
  is_active boolean,
  signup_count bigint,
  paid_referral_count bigint,
  paid_conversion_count bigint,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT
    c.id,
    c.code,
    c.owner_type,
    coalesce(c.external_name, p.full_name, 'Former account') AS owner_name,
    coalesce(c.external_email, p.email) AS email,
    coalesce(c.external_phone, p.phone) AS phone,
    c.organization,
    c.notes,
    c.is_active,
    coalesce(signups.signup_count, 0)::bigint,
    coalesce(signups.paid_referral_count, 0)::bigint,
    coalesce(conversions.paid_conversion_count, 0)::bigint,
    c.created_at
  FROM public.referral_codes c
  LEFT JOIN public.profiles p ON p.id = c.user_id
  LEFT JOIN LATERAL (
    SELECT
      count(*)::bigint AS signup_count,
      count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM public.referral_conversions cv WHERE cv.referral_id = r.id
      ))::bigint AS paid_referral_count
    FROM public.referrals r
    WHERE r.referral_code_id = c.id
      AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.referred_user_id AND u.email_confirmed_at IS NOT NULL)
  ) signups ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::bigint AS paid_conversion_count
    FROM public.referral_conversions cv
    JOIN public.referrals r ON r.id = cv.referral_id
    WHERE r.referral_code_id = c.id
      AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.referred_user_id AND u.email_confirmed_at IS NOT NULL)
  ) conversions ON true
  ORDER BY coalesce(signups.signup_count, 0) DESC, c.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.get_admin_referral_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_referral_report() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.track_programme_referral_conversion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  linked_referral_id uuid;
BEGIN
  IF NEW.payment_status <> 'paid' THEN
    DELETE FROM public.referral_conversions
    WHERE conversion_type = 'programme_enrolment' AND conversion_id = NEW.id;
    RETURN NEW;
  END IF;
  SELECT id INTO linked_referral_id FROM public.referrals WHERE referred_user_id = NEW.user_id;
  IF linked_referral_id IS NOT NULL THEN
    INSERT INTO public.referral_conversions (referral_id, conversion_type, conversion_id, paid_at)
    VALUES (linked_referral_id, 'programme_enrolment', NEW.id, coalesce(NEW.paid_at, now()))
    ON CONFLICT (conversion_type, conversion_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.track_programme_referral_conversion() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER track_programme_referral_payment AFTER INSERT OR UPDATE OF payment_status ON public.programme_enrolments FOR EACH ROW EXECUTE FUNCTION public.track_programme_referral_conversion();

CREATE OR REPLACE FUNCTION public.track_booking_referral_conversion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  linked_referral_id uuid;
BEGIN
  IF NEW.booking_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status <> 'paid' THEN
    DELETE FROM public.referral_conversions
    WHERE conversion_type = 'booking' AND conversion_id = NEW.id;
    RETURN NEW;
  END IF;
  SELECT id INTO linked_referral_id FROM public.referrals WHERE referred_user_id = NEW.user_id;
  IF linked_referral_id IS NOT NULL THEN
    INSERT INTO public.referral_conversions (referral_id, conversion_type, conversion_id, paid_at)
    VALUES (linked_referral_id, 'booking', NEW.id, coalesce(NEW.updated_at, now()))
    ON CONFLICT (conversion_type, conversion_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.track_booking_referral_conversion() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER track_booking_referral_payment AFTER INSERT OR UPDATE OF status ON public.payments FOR EACH ROW EXECUTE FUNCTION public.track_booking_referral_conversion();