import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function resetAllGigs() {
  console.log('Resetting gigs and workflow data in Supabase:', supabaseUrl);

  const tables = [
    'gig_clicks',
    'notification_events',
    'publication_records',
    'verification_checks',
    'review_records',
    'referral_records',
    'analyzer_assignments',
    'ai_validation_runs',
    'gig_status_history',
    'gigs',
    'raw_listings',
    'source_fetch_logs',
  ];

  for (const table of tables) {
    const { error } = await supabase
      .from(table)
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');

    if (error) {
      console.warn(`Warning clearing ${table}:`, error.message);
    } else {
      console.log(`✓ Cleared table: ${table}`);
    }
  }

  const { count } = await supabase.from('gigs').select('*', { count: 'exact', head: true });
  console.log(`\nRemaining gigs in Supabase: ${count ?? 'unknown'}`);
}

resetAllGigs().catch(console.error);
