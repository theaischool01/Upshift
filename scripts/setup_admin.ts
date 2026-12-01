import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  const password = process.argv[3] || '';
  const role = (process.argv[4] || 'admin') as 'admin' | 'reviewer' | 'analyzer';
  const fullName = process.argv[5] || (role === 'admin' ? 'UpShift Administrator' : role === 'reviewer' ? 'UpShift Reviewer' : 'UpShift Analyzer');

  if (!email || !password) {
    // Just list existing profiles
    const { data, error } = await supabase.from('profiles').select('id, auth_user_id, email, full_name, role, is_active');
    if (error) {
      console.error('Error reading profiles:', error.message);
      process.exit(1);
    }
    console.log('Current profiles in public.profiles:', JSON.stringify(data, null, 2));
    return;
  }

  console.log(`Provisioning Supabase Auth user: ${email} (role: ${role})...`);

  // 1. Try signing in first in case user already exists in auth.users
  let authUserId = '';
  let needsEmailConfirmation = false;

  const signInRes = await supabase.auth.signInWithPassword({ email, password });
  if (signInRes.data?.user) {
    authUserId = signInRes.data.user.id;
    console.log('✓ Existing Supabase Auth user verified:', authUserId);
  } else {
    // 2. Sign up new Supabase Auth user
    const signUpRes = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, role } },
    });

    if (signUpRes.error) {
      console.error('Supabase Auth signUp error:', signUpRes.error.message);
      process.exit(1);
    }

    authUserId = signUpRes.data.user?.id || '';
    needsEmailConfirmation = !signUpRes.data.session;
    console.log('✓ Created Supabase Auth user:', authUserId);
    if (needsEmailConfirmation) {
      console.log('⚠️  Supabase Email Confirmation is ON for this project — confirm the email or disable "Confirm email" in Supabase Dashboard > Auth > Providers > Email.');
    }
  }

  // 3. Upsert into public.profiles
  const { data: existingProfile } = await supabase
    .from('profiles')
    .select('id')
    .eq('email', email)
    .maybeSingle();

  if (existingProfile) {
    const { error: updErr } = await supabase
      .from('profiles')
      .update({
        auth_user_id: authUserId,
        full_name: fullName,
        role,
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingProfile.id);

    if (updErr) console.error('Profile update error:', updErr.message);
    else console.log('✓ Updated existing profile in public.profiles');
  } else {
    const { error: insErr } = await supabase.from('profiles').insert({
      auth_user_id: authUserId,
      full_name: fullName,
      email,
      role,
      is_active: true,
    });

    if (insErr) console.error('Profile insert error:', insErr.message);
    else console.log('✓ Created profile in public.profiles');
  }
}

main().catch(console.error);
