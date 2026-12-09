DROP FUNCTION public.apply_referral_code(text);
CREATE FUNCTION public.apply_referral_code(p_user_id uuid, p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  user_created_at timestamptz;
  matching_code_id uuid;
  owner_user_id uuid;
  inserted_rows integer;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;
  SELECT created_at INTO user_created_at FROM auth.users WHERE id = p_user_id;
  IF user_created_at IS NULL OR user_created_at < now() - interval '1 hour' THEN
    RETURN false;
  END IF;
  SELECT id, user_id INTO matching_code_id, owner_user_id
  FROM public.referral_codes
  WHERE code = upper(btrim(coalesce(p_code, '')))
    AND is_active = true;
  IF matching_code_id IS NULL OR owner_user_id = p_user_id THEN
    RETURN false;
  END IF;
  INSERT INTO public.referrals (referral_code_id, referred_user_id)
  VALUES (matching_code_id, p_user_id)
  ON CONFLICT (referred_user_id) DO NOTHING;
  GET DIAGNOSTICS inserted_rows = ROW_COUNT;
  RETURN inserted_rows = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.apply_referral_code(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(uuid, text) TO service_role;

DROP FUNCTION public.get_my_referral_summary();
CREATE FUNCTION public.get_my_referral_summary(p_user_id uuid)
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
  WHERE c.user_id = p_user_id
  GROUP BY c.code;
$$;
REVOKE ALL ON FUNCTION public.get_my_referral_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_referral_summary(uuid) TO service_role;

DROP FUNCTION public.create_external_referral_code(text, text, text, text, text);
CREATE FUNCTION public.create_external_referral_code(
  p_full_name text,
  p_email text,
  p_phone text,
  p_organization text,
  p_notes text,
  p_created_by uuid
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
  IF p_created_by IS NULL OR nullif(btrim(p_full_name), '') IS NULL THEN
    RAISE EXCEPTION 'A signed-in administrator and name are required';
  END IF;
  LOOP
    candidate := 'CUT-' || substring(upper(md5(gen_random_uuid()::text)) FROM 1 FOR 6);
    inserted_code := NULL;
    INSERT INTO public.referral_codes (
      code, owner_type, external_name, external_email, external_phone, organization, notes, created_by
    ) VALUES (
      candidate, 'external', btrim(p_full_name), nullif(btrim(p_email), ''), nullif(btrim(p_phone), ''),
      nullif(btrim(p_organization), ''), nullif(btrim(p_notes), ''), p_created_by
    )
    ON CONFLICT (code) DO NOTHING
    RETURNING code INTO inserted_code;
    IF inserted_code IS NOT NULL THEN
      RETURN inserted_code;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.create_external_referral_code(text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_external_referral_code(text, text, text, text, text, uuid) TO service_role;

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
REVOKE ALL ON FUNCTION public.get_admin_referral_report() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_referral_report() TO service_role;