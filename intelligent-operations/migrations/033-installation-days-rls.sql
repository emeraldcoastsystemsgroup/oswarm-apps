-- CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Keep installation day history inside the original caller scope.
ALTER TABLE operations_installation_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations_installation_days FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='operations_installation_days' AND policyname='operations_installation_days_owner') THEN
  CREATE POLICY operations_installation_days_owner ON operations_installation_days FOR ALL USING (user_sub = nullif(current_setting('oshal.current_sub',true),'')) WITH CHECK (user_sub = nullif(current_setting('oshal.current_sub',true),''));
 END IF;
END $$;
